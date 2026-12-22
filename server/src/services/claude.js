import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import * as z from 'zod';
import { config } from '../config.js';
import { HttpError } from '../middleware/error.js';

// ---------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------

let client;
// Credentials come from ANTHROPIC_API_KEY (or an `ant auth login` profile in development)
export function getClient() {
  return (client ??= new Anthropic());
}
// Lets tests swap in a fake that never touches the network
export function setClientForTests(fake) {
  client = fake;
}

const SHARED_SYSTEM = `You are CaseLens, a meticulous research assistant for criminal case files, used by lawyers, investigators and law students.

Ground rules:
- Work only from the documents provided. Never invent facts, names, dates, page numbers or quotations.
- Every factual claim must be traceable to a document and page. Quotes must be verbatim from the text.
- Stay neutral. Report what the material supports for both prosecution and defence.
- Say plainly when the material is silent, ambiguous or inconsistent, rather than guessing.
- Distinguish what a person asserts ("the witness says X") from what is established.
- Use the document ids exactly as given (D1, D2, ...) and 1-based page numbers from the [Page N] markers.`;

// Calls Claude with a Zod schema for the output and returns the validated object.
async function structured({ system = SHARED_SYSTEM, content, schema, effort, maxTokens = 16000, label }) {
  const params = {
    model: config.CLAUDE_MODEL,
    max_tokens: maxTokens,
    system,
    messages: [{ role: 'user', content }],
    output_config: { effort, format: betaZodOutputFormat(schema) },
    // Server-side refusal fallback: if a safety classifier declines (case files describe
    // violent crime), the API re-runs the request on a fallback model in the same call.
    ...(config.CLAUDE_FALLBACKS ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {}),
  };

  for (let attempt = 1; ; attempt++) {
    let res;
    try {
      // Streaming avoids HTTP timeouts on long analyses; finalMessage() assembles and parses it
      res = await getClient().beta.messages.stream(params).finalMessage();
    } catch (err) {
      if (err instanceof Anthropic.APIError) throw toHttpError(err, label);
      if (err instanceof Anthropic.CredentialsError) {
        console.error('No Claude API credentials:', err.message);
        throw new HttpError(500, 'The AI service is not configured (set ANTHROPIC_API_KEY on the server).');
      }
      // Output that failed to parse against the schema: one retry, then give up
      if (attempt < 2) continue;
      throw new HttpError(502, `Claude returned an unreadable ${label}. Try again.`);
    }

    switch (res.stop_reason) {
      case 'end_turn':
        if (res.parsed_output) return res.parsed_output;
        break;
      case 'refusal':
        throw new HttpError(422, `Claude declined to produce the ${label} for this material.`);
      case 'max_tokens':
        throw new HttpError(502, `The ${label} was too long and got cut off. Try with fewer documents.`);
      case 'model_context_window_exceeded':
        throw new HttpError(413, `The case material is too large for one ${label}. Remove some documents and retry.`);
      default:
        // schema_enforcement_failed and anything unexpected: discard and retry once
        break;
    }
    if (attempt >= 2) throw new HttpError(502, `Claude could not produce a valid ${label}. Try again.`);
  }
}

function toHttpError(err, label) {
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
    console.error('Claude API credentials problem:', err.message);
    return new HttpError(500, 'The AI service is not configured correctly (check ANTHROPIC_API_KEY).');
  }
  if (err instanceof Anthropic.RateLimitError) {
    return new HttpError(503, 'The AI service is busy right now. Wait a minute and try again.');
  }
  if (err instanceof Anthropic.BadRequestError) {
    console.error(`Claude rejected the ${label} request:`, err.message);
    if (/too long|context|tokens/i.test(err.message)) {
      return new HttpError(413, `The material is too large for one ${label}. Remove some documents and retry.`);
    }
    return new HttpError(502, `The AI service rejected the ${label} request.`);
  }
  console.error(`Claude API error during ${label}:`, err.status, err.message);
  return new HttpError(502, 'The AI service failed. Try again shortly.');
}

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

const isoDate = 'ISO 8601 date: YYYY-MM-DD, or YYYY-MM / YYYY when only that much is known';

export const ExtractionSchema = z.object({
  documentType: z
    .string()
    .describe('e.g. "Witness statement", "Police report", "FIR", "Charge sheet", "Forensic report", "Medical report", "Interview transcript", "Court order", "Other"'),
  title: z.string().describe('Short descriptive title, e.g. "Statement of Ravi Kumar (eyewitness)"'),
  documentDate: z.string().nullable().describe(`Date the document was made. ${isoDate}. null if not stated`),
  author: z.string().nullable().describe('Who made or signed the document, if stated'),
  summary: z.string().describe('Neutral 3-6 sentence summary of what the document says'),
  people: z.array(
    z.object({
      name: z.string(),
      role: z.string().describe('e.g. accused, complainant, victim, eyewitness, investigating officer, doctor, expert'),
      description: z.string().describe('What this document says about them, in one sentence'),
    })
  ),
  events: z
    .array(
      z.object({
        date: z.string().nullable().describe(`${isoDate}. null if the document gives no date`),
        time: z.string().nullable().describe('24-hour HH:MM if stated, else null'),
        approximate: z.boolean().describe('true if the date or time is estimated, relative ("two days later") or a range'),
        description: z.string().describe('What happened, in one or two sentences'),
        location: z.string().nullable(),
        people: z.array(z.string()).describe('Names of people involved'),
        source: z.string().describe('Who asserts this, e.g. "Eyewitness R. Kumar" or "Investigating officer"'),
        page: z.number().int().describe('Page where this is stated'),
      })
    )
    .describe('Every dated or datable event, including the offence itself and investigation steps'),
  statements: z
    .array(
      z.object({
        speaker: z.string(),
        claim: z.string().describe('The factual claim, paraphrased closely'),
        quote: z.string().describe('Short verbatim quote supporting the claim'),
        page: z.number().int(),
      })
    )
    .describe('Specific factual claims attributed to a person (times, places, identities, actions, quantities): the raw material for spotting contradictions'),
  evidence: z
    .array(
      z.object({
        item: z.string().describe('e.g. "Kitchen knife", "CCTV footage", "Blood sample"'),
        description: z.string().describe('What it is, where it came from, what it shows'),
        page: z.number().int(),
      })
    )
    .describe('Physical, forensic, digital and documentary evidence mentioned'),
});

const Citation = z.object({
  doc: z.string().describe('Document id, e.g. "D2"'),
  page: z.number().int(),
  quote: z.string().describe('Short verbatim quote from that page'),
});

export const ContradictionsSchema = z.object({
  summary: z.string().describe('Two or three sentences on how consistent the material is overall'),
  contradictions: z.array(
    z.object({
      title: z.string().describe('Short headline, e.g. "Time of the attack: 9 pm vs 11 pm"'),
      category: z.enum(['timeline', 'identity', 'location', 'sequence of events', 'physical evidence', 'quantity or description', 'other']),
      severity: z.enum(['high', 'medium', 'low']).describe('high = goes to a core issue such as identity or the act itself'),
      explanation: z.string().describe('Exactly what conflicts and why it matters'),
      statements: z
        .array(
          z.object({
            doc: z.string(),
            page: z.number().int(),
            speaker: z.string(),
            quote: z.string().describe('Verbatim quote'),
          })
        )
        .describe('The two or more conflicting statements'),
      possibleReconciliation: z.string().nullable().describe('An innocent explanation if one is plausible, else null'),
      followUp: z.string().describe('What an investigator or lawyer should check next'),
    })
  ),
});

export const LegalMappingSchema = z.object({
  jurisdictionAssumed: z.string().describe('The legal system the analysis uses, and why'),
  offences: z.array(
    z.object({
      offence: z.string().describe('Offence name and statutory section, e.g. "Murder - s.103 BNS" or "Burglary - Theft Act 1968 s.9"'),
      basis: z.string().describe('Charged, or suggested by the facts'),
      elements: z.array(
        z.object({
          element: z.string().describe('One ingredient the prosecution must prove'),
          status: z.enum(['supported', 'partially supported', 'unsupported', 'contradicted']),
          analysis: z.string(),
          evidence: z.array(Citation),
        })
      ),
      assessment: z.string().describe('Overall strength of the case on this offence'),
    })
  ),
  defences: z.array(
    z.object({
      defence: z.string().describe('e.g. alibi, self-defence, mistaken identity, procedural lapse'),
      analysis: z.string(),
      evidence: z.array(Citation),
    })
  ),
  evidentiaryGaps: z.array(z.string()).describe('Evidence that is missing but would normally be expected'),
});

const Point = z.object({ point: z.string(), citations: z.array(Citation) });

export const BriefSchema = z.object({
  caption: z.string().describe('One-line case caption'),
  overview: z.string().describe('One paragraph: who, what, when, where, and the current state of the case'),
  parties: z.array(z.object({ name: z.string(), role: z.string(), notes: z.string() })),
  keyFacts: z.array(Point),
  chronology: z.array(z.object({ date: z.string(), event: z.string(), citations: z.array(Citation) })),
  prosecutionPoints: z.array(Point).describe("The prosecution's strongest points"),
  defencePoints: z.array(Point).describe("The defence's strongest points and the case's weaknesses"),
  openQuestions: z.array(z.string()),
  nextSteps: z.array(z.string()).describe('Concrete investigation or preparation steps'),
});

export const AnswerSchema = z.object({
  answer: z.string().describe('The answer, with [n] markers after each claim citing excerpt numbers'),
  usedExcerpts: z.array(z.number().int()).describe('Excerpt numbers the answer relies on'),
});

// ---------------------------------------------------------------------------
// Per-document extraction
// ---------------------------------------------------------------------------

export async function extractDocument({ filename, pagedText }) {
  return structured({
    label: 'document extraction',
    effort: config.CLAUDE_EFFORT_EXTRACT,
    schema: ExtractionSchema,
    content: [
      {
        type: 'text',
        text: `<document filename="${escapeAttr(filename)}">\n${pagedText}\n</document>`,
      },
      {
        type: 'text',
        text: `Extract the structured facts from this case document. Be exhaustive about events, factual claims by named people, and evidence: later steps build the case timeline and contradiction analysis from your output alone. Use the [Page N] markers for page numbers. Use empty arrays where there is nothing to report.`,
      },
    ],
  });
}

// ---------------------------------------------------------------------------
// Case-wide analyses. `corpus` comes from services/corpus.js buildCorpus().
// ---------------------------------------------------------------------------

function caseHeader(caseInfo) {
  const lines = [`Case: ${caseInfo.title}`];
  if (caseInfo.description) lines.push(`Description: ${caseInfo.description}`);
  if (caseInfo.jurisdiction) lines.push(`Jurisdiction: ${caseInfo.jurisdiction}`);
  if (caseInfo.charges) lines.push(`Charges / offences under consideration: ${caseInfo.charges}`);
  return lines.join('\n');
}

// The corpus block is cached, so re-running the same analysis within a few minutes (a retry
// after a parse failure, or "Run again") re-reads it cheaply. The three analyses don't share
// the entry: each uses a different structured-output schema, and changing the output format
// starts the cache over.
function analysisContent(caseInfo, corpus, task) {
  return [
    { type: 'text', text: `${caseHeader(caseInfo)}\n\n${corpus.text}`, cache_control: { type: 'ephemeral' } },
    {
      type: 'text',
      text:
        (corpus.mode === 'digest'
          ? 'Note: the full text was too long, so each document is given as a structured digest with page references.\n\n'
          : '') + task,
    },
  ];
}

export async function findContradictions({ caseInfo, corpus }) {
  const result = await structured({
    label: 'contradiction analysis',
    effort: config.CLAUDE_EFFORT_ANALYSIS,
    maxTokens: 32000,
    schema: ContradictionsSchema,
    content: analysisContent(
      caseInfo,
      corpus,
      `Find every genuine contradiction or material inconsistency between the documents, and within a single document where a person contradicts themselves. Compare times, dates, places, identities, descriptions of people and objects, quantities, the sequence of events, and what physical or forensic evidence shows versus what witnesses say.

Report only real conflicts. Minor wording differences, or one document simply omitting a detail, are not contradictions. Order by severity, most serious first. Quote each conflicting statement verbatim with its document id and page.`
    ),
  });
  return attachSources(result, corpus);
}

export async function mapLegalElements({ caseInfo, corpus }) {
  const result = await structured({
    label: 'legal mapping',
    effort: config.CLAUDE_EFFORT_ANALYSIS,
    maxTokens: 32000,
    schema: LegalMappingSchema,
    content: analysisContent(
      caseInfo,
      corpus,
      `Map the evidence to the legal elements of each offence.

1. Identify the offences: those charged (from the case details or a charge sheet in the documents) and any others the facts clearly suggest.
2. Use the stated jurisdiction. If none is stated, infer it from the documents (statutes cited, police forms, place names) and say so in jurisdictionAssumed.
3. Break each offence into the elements the prosecution must prove, and for each element weigh the evidence for and against, with citations.
4. List realistic defences the material raises, and evidence you would normally expect that is missing.

Cite statutory sections only where you are confident of them. This is research support for a qualified lawyer, not legal advice.`
    ),
  });
  return attachSources(result, corpus);
}

export async function generateBrief({ caseInfo, corpus }) {
  const result = await structured({
    label: 'case brief',
    effort: config.CLAUDE_EFFORT_ANALYSIS,
    maxTokens: 32000,
    schema: BriefSchema,
    content: analysisContent(
      caseInfo,
      corpus,
      `Write a case brief a lawyer could read in five minutes before a hearing. Be concrete and specific, with citations for every fact. Give a balanced view: the prosecution's strongest points and the defence's strongest points. Keep the chronology to the events that matter (at most about 25), in date order.`
    ),
  });
  return attachSources(result, corpus);
}

// ---------------------------------------------------------------------------
// Cited Q&A
// ---------------------------------------------------------------------------

export async function answerQuestion({ question, excerpts, history = [] }) {
  const excerptText = excerpts
    .map((e, i) => `<excerpt n="${i + 1}" file="${escapeAttr(e.filename)}" page="${e.page}">\n${e.text}\n</excerpt>`)
    .join('\n\n');
  const historyText = history.length
    ? `<conversation_so_far>\n${history
        .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
        .join('\n\n')}\n</conversation_so_far>\n\n`
    : '';

  return structured({
    label: 'answer',
    effort: config.CLAUDE_EFFORT_CHAT,
    schema: AnswerSchema,
    content: `${historyText}<excerpts>\n${excerptText}\n</excerpts>

Question: ${question}

Answer using only the excerpts above. Put a citation marker like [2] after every sentence that states a fact from the excerpts, using the excerpt numbers. If the excerpts don't contain the answer, say so clearly and suggest what document or detail would answer it. Be concise.`,
  });
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function escapeAttr(s) {
  return String(s).replace(/[&"<>]/g, (c) => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' })[c]);
}

// Adds documentId + filename next to every { doc: "D3", ... } citation so the client can link to it
export function attachSources(value, corpus) {
  const byRef = new Map(corpus.refs.map((r) => [r.ref, r]));
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') {
      const out = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
      if (typeof out.doc === 'string' && byRef.has(out.doc)) {
        const r = byRef.get(out.doc);
        out.documentId = r.documentId;
        out.filename = r.filename;
      }
      return out;
    }
    return v;
  };
  return { ...walk(value), corpusMode: corpus.mode };
}
