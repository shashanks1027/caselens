import { Router } from 'express';
import { z } from 'zod';
import Case from '../models/Case.js';
import Document from '../models/Document.js';
import ChatMessage from '../models/ChatMessage.js';
import Review from '../models/Review.js';
import { validate } from '../middleware/validate.js';
import { aiLimiter } from '../middleware/rateLimit.js';
import { ah, HttpError } from '../middleware/error.js';
import { analysisState, buildCorpus, buildPeople, buildTimeline, documentsBasis } from '../services/corpus.js';
import { topChunks } from '../services/retrieval.js';
import * as ai from '../services/claude.js';
import { createSampleCase } from '../sample/createSample.js';
import { deleteFilesQuietly } from '../services/files.js';
import { assignItemIds, findItem, hasAllIds, knownItems } from '../services/reviews.js';
import { checkQuotes } from '../services/citations.js';

const router = Router();

const fields = {
  title: z.string().trim().min(3, 'Title must be at least 3 characters').max(150),
  description: z.string().trim().max(2000),
  jurisdiction: z.string().trim().max(120),
  charges: z.string().trim().max(1000),
};

const createSchema = z.object({
  title: fields.title,
  description: fields.description.optional().default(''),
  jurisdiction: fields.jurisdiction.optional().default(''),
  charges: fields.charges.optional().default(''),
});

// No defaults here: with Zod 4 a defaulted field inside .partial() is filled in when absent,
// which would wipe e.g. the description whenever only the title is edited.
const updateSchema = z
  .object(fields)
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

// Loads a case owned by the current user, or 404s
async function loadCase(req) {
  const c = await Case.findOne({ _id: req.params.id, owner: req.userId });
  if (!c) throw new HttpError(404, 'Case not found');
  return c;
}

// Case-wide AI analyses, cached on the case
const ANALYSES = {
  contradictions: ai.findContradictions,
  legal: ai.mapLegalElements,
  brief: ai.generateBrief,
};
const FIELD = { contradictions: 'contradictions', legal: 'legalMapping', brief: 'brief' };

// Brings analyses saved by older versions up to date, once: every reviewable item needs an id,
// and every quote is checked against the documents. Both are derived from the content, so two
// requests doing this at the same time agree, and the conditional update never overwrites a
// newer run.
async function upgradeAnalyses(c) {
  let docs = null;
  for (const [kind, field] of Object.entries(FIELD)) {
    const saved = c.analysis?.[field];
    if (!saved || (saved.quotesChecked && hasAllIds(kind, saved))) continue;
    const upgraded = structuredClone(saved);
    if (!upgraded.quotesChecked) {
      docs ??= await Document.find({ case: c._id }).select('filename pages').lean();
      checkQuotes(upgraded, docs);
      upgraded.quotesChecked = true;
    }
    assignItemIds(kind, upgraded);
    await Case.updateOne({ _id: c._id, [`analysis.${field}.generatedAt`]: saved.generatedAt }, { $set: { [`analysis.${field}`]: upgraded } });
    c.set(`analysis.${field}`, upgraded);
  }
}

// Analyses in progress, "caseId:kind" -> start time. One run per case and type at a time;
// a second click would only double the bill.
const running = new Map();

// Per analysis: 'none' | 'current' | 'outdated', and when it started if it's running now
function analysisStatus(c, docs) {
  return Object.fromEntries(
    Object.entries(FIELD).map(([kind, field]) => [
      kind,
      { state: analysisState(c.analysis?.[field], docs), runningSince: running.get(`${c._id}:${kind}`) ?? null },
    ])
  );
}

const DOC_STATUS_FIELDS = 'case status updatedAt';

router.get(
  '/',
  ah(async (req, res) => {
    const summary = {};
    for (const field of Object.values(FIELD)) {
      for (const k of ['basis', 'documentCount']) summary[`analysis.${field}.${k}`] = 1;
    }
    const cases = await Case.find({ owner: req.userId })
      .sort({ updatedAt: -1 })
      .select({ title: 1, description: 1, jurisdiction: 1, charges: 1, sample: 1, createdAt: 1, updatedAt: 1, ...summary })
      .lean();
    const docs = await Document.find({ case: { $in: cases.map((c) => c._id) } }).select(DOC_STATUS_FIELDS).lean();

    res.json({
      cases: cases.map(({ analysis, ...c }) => {
        const own = docs.filter((d) => String(d.case) === String(c._id));
        const count = (status) => own.filter((d) => d.status === status).length;
        const status = analysisStatus({ ...c, analysis }, own);
        return {
          ...c,
          documentCount: own.length,
          documents: { ready: count('ready'), processing: count('processing'), failed: count('failed') },
          analyses: Object.fromEntries(Object.entries(status).map(([kind, s]) => [kind, s.runningSince ? 'running' : s.state])),
        };
      }),
    });
  })
);

// Adds the fictional sample case (already processed and analysed) to the user's account
router.post(
  '/sample',
  ah(async (req, res) => {
    const { case: c, created } = await createSampleCase(req.userId);
    res.status(created ? 201 : 200).json({ case: c });
  })
);

router.post(
  '/',
  validate(createSchema),
  ah(async (req, res) => {
    const c = await Case.create({ ...req.body, owner: req.userId });
    res.status(201).json({ case: c });
  })
);

router.get(
  '/:id',
  ah(async (req, res) => {
    const c = await loadCase(req);
    await upgradeAnalyses(c);
    const docs = await Document.find({ case: c._id }).select(DOC_STATUS_FIELDS).lean();
    res.json({ case: c, analysisStatus: analysisStatus(c, docs) });
  })
);

router.patch(
  '/:id',
  validate(updateSchema),
  ah(async (req, res) => {
    const c = await loadCase(req);
    Object.assign(c, req.body);
    await c.save();
    res.json({ case: c });
  })
);

router.delete(
  '/:id',
  ah(async (req, res) => {
    const c = await loadCase(req);
    const files = (await Document.find({ case: c._id }).select('fileId').lean()).map((d) => d.fileId);
    await Promise.all([
      Document.deleteMany({ case: c._id }),
      ChatMessage.deleteMany({ case: c._id }),
      Review.deleteMany({ case: c._id }),
      c.deleteOne(),
    ]);
    await deleteFilesQuietly(files);
    res.status(204).end();
  })
);

// ---------- Timeline (derived from per-document extractions; no extra AI call) ----------
router.get(
  '/:id/timeline',
  ah(async (req, res) => {
    const c = await loadCase(req);
    const docs = await Document.find({ case: c._id, status: 'ready' }).select('filename extraction').lean();
    res.json({ events: buildTimeline(docs) });
  })
);

// ---------- People named across the documents (from the extractions; no extra AI call) ----------
router.get(
  '/:id/people',
  ah(async (req, res) => {
    const c = await loadCase(req);
    const docs = await Document.find({ case: c._id, status: 'ready' }).sort({ createdAt: 1 }).select('filename extraction').lean();
    res.json({ people: buildPeople(docs) });
  })
);

// ---------- Run a case-wide AI analysis ----------
const readyBasis = async (caseId) =>
  documentsBasis(await Document.find({ case: caseId, status: 'ready' }).select('updatedAt').lean());

router.post(
  '/:id/analysis/:kind',
  aiLimiter,
  ah(async (req, res) => {
    // hasOwn: "constructor" or "toString" must not resolve to Object.prototype methods
    if (!Object.hasOwn(ANALYSES, req.params.kind)) throw new HttpError(404, 'Unknown analysis type');
    const fn = ANALYSES[req.params.kind];
    const c = await loadCase(req);
    const key = `${c._id}:${req.params.kind}`;
    if (running.has(key)) throw new HttpError(409, 'This analysis is already running');

    running.set(key, new Date());
    try {
      const docs = await Document.find({ case: c._id, status: 'ready' })
        .select('filename pages pageCount extraction createdAt updatedAt')
        .lean();
      if (!docs.length) throw new HttpError(400, 'Upload and process at least one document first');
      if (req.params.kind === 'contradictions' && docs.length < 2)
        throw new HttpError(400, 'Contradiction analysis needs at least two documents');

      const caseInfo = { title: c.title, description: c.description, jurisdiction: c.jurisdiction, charges: c.charges };
      const basis = documentsBasis(docs);
      const result = await fn({ caseInfo, corpus: buildCorpus(docs) });
      checkQuotes(result, docs);
      // Items that match the previous run, or an existing review, keep their id, so reviews
      // follow them to the new result
      const reviews = await Review.find({ case: c._id, kind: req.params.kind }).select('itemId section label quotes').lean();
      assignItemIds(req.params.kind, result, knownItems(req.params.kind, c.analysis?.[FIELD[req.params.kind]], reviews));
      const payload = {
        ...result,
        generatedAt: new Date(),
        documentCount: docs.length,
        documentIds: docs.map((d) => String(d._id)),
        basis,
        quotesChecked: true,
      };

      // Only cache if the documents didn't change while Claude was working. $set on the one
      // field (not save()) so concurrent analyses of the same case don't overwrite each other.
      const unchanged = (await readyBasis(c._id)) === basis;
      if (unchanged) await Case.updateOne({ _id: c._id }, { $set: { [`analysis.${FIELD[req.params.kind]}`]: payload } });
      res.json({ result: { ...payload, stale: !unchanged } });
    } finally {
      running.delete(key);
    }
  })
);

// ---------- Reviews: verified / disputed / dismissed, with a note, per analysis item ----------
const reviewBody = z
  .object({
    status: z.enum(['verified', 'disputed', 'dismissed']).nullable(),
    note: z.string().trim().max(2000, 'Keep notes under 2,000 characters'),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

const reviewJson = (r, current) => ({
  kind: r.kind,
  itemId: r.itemId,
  status: r.status,
  note: r.note,
  section: r.section,
  label: r.label,
  updatedAt: r.updatedAt,
  // false: the analysis was re-run (or dropped) and nothing in it matches this review any more
  current,
});

function reviewTarget(req) {
  const { kind, itemId } = req.params;
  if (!Object.hasOwn(FIELD, kind)) throw new HttpError(404, 'Unknown analysis type');
  if (!/^[\w-]{1,40}$/.test(itemId)) throw new HttpError(404, 'Item not found');
  return { kind, itemId };
}

router.get(
  '/:id/reviews',
  ah(async (req, res) => {
    const c = await loadCase(req);
    await upgradeAnalyses(c);
    const reviews = await Review.find({ case: c._id }).sort({ updatedAt: -1 }).lean();
    res.json({ reviews: reviews.map((r) => reviewJson(r, Boolean(findItem(r.kind, c.analysis?.[FIELD[r.kind]], r.itemId)))) });
  })
);

router.put(
  '/:id/reviews/:kind/:itemId',
  validate(reviewBody),
  ah(async (req, res) => {
    const { kind, itemId } = reviewTarget(req);
    const c = await loadCase(req);
    await upgradeAnalyses(c);
    const found = findItem(kind, c.analysis?.[FIELD[kind]], itemId);
    if (!found) throw new HttpError(404, 'This item is no longer in the analysis');

    const where = { case: c._id, kind, itemId };
    const existing = await Review.findOne(where).lean();
    const status = 'status' in req.body ? req.body.status : (existing?.status ?? null);
    const note = 'note' in req.body ? req.body.note : (existing?.note ?? '');
    // Cleared both: nothing left to keep
    if (!status && !note) {
      await Review.deleteOne(where);
      return res.json({ review: null });
    }
    const update = { $set: { owner: req.userId, status, note, section: found.section, label: found.label.slice(0, 600), quotes: found.quotes.slice(0, 10) } };
    const upsert = () => Review.findOneAndUpdate(where, update, { upsert: true, returnDocument: 'after', runValidators: true }).lean();
    let review;
    try {
      review = await upsert();
    } catch (err) {
      // Two saves of a new review at once: the other one created it, so update that
      if (err.code !== 11000) throw err;
      review = await upsert();
    }
    res.json({ review: reviewJson(review, true) });
  })
);

router.delete(
  '/:id/reviews/:kind/:itemId',
  ah(async (req, res) => {
    const { kind, itemId } = reviewTarget(req);
    const c = await loadCase(req);
    await Review.deleteOne({ case: c._id, kind, itemId });
    res.status(204).end();
  })
);

// ---------- Chat with the case (retrieval + cited answers) ----------
const chatSchema = z.object({ question: z.string().trim().min(2, 'Ask a longer question').max(2000) });

router.get(
  '/:id/chat',
  ah(async (req, res) => {
    const c = await loadCase(req);
    const messages = await ChatMessage.find({ case: c._id }).sort({ createdAt: 1 }).lean();
    res.json({ messages });
  })
);

router.delete(
  '/:id/chat',
  ah(async (req, res) => {
    const c = await loadCase(req);
    await ChatMessage.deleteMany({ case: c._id });
    res.status(204).end();
  })
);

router.post(
  '/:id/chat',
  aiLimiter,
  validate(chatSchema),
  ah(async (req, res) => {
    const c = await loadCase(req);
    const docs = await Document.find({ case: c._id, status: 'ready' }).select('filename chunks').lean();
    if (!docs.length) throw new HttpError(400, 'Upload and process at least one document first');

    const allChunks = docs.flatMap((d) =>
      d.chunks.map((ch) => ({ documentId: String(d._id), filename: d.filename, page: ch.page, text: ch.text }))
    );
    const excerpts = topChunks(allChunks, req.body.question, 8);
    const history = (await ChatMessage.find({ case: c._id }).sort({ createdAt: -1 }).limit(6).lean()).reverse();

    const { answer = '', usedExcerpts = [] } = await ai.answerQuestion({ question: req.body.question, excerpts, history });
    if (!answer.trim()) throw new HttpError(502, 'Claude returned an empty answer. Try rephrasing the question.');

    // Citations for every [n] in the answer, plus anything the model said it used
    const cited = new Set(usedExcerpts);
    for (const m of answer.matchAll(/\[(\d+)\]/g)) cited.add(Number(m[1]));
    const citations = [...cited]
      .filter((n) => n >= 1 && n <= excerpts.length)
      .sort((a, b) => a - b)
      .map((n) => {
        const e = excerpts[n - 1];
        return { n, documentId: e.documentId, filename: e.filename, page: e.page, excerpt: e.text.slice(0, 400) };
      });

    // Saved one after the other so createdAt keeps them in order
    const userMsg = await ChatMessage.create({ case: c._id, role: 'user', content: req.body.question });
    const assistantMsg = await ChatMessage.create({ case: c._id, role: 'assistant', content: answer, citations });
    res.status(201).json({ messages: [userMsg, assistantMsg] });
  })
);

export default router;
