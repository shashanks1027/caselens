import { config } from '../config.js';
import { HttpError } from '../middleware/error.js';
import { withPageMarkers } from './pdf.js';

function attr(s) {
  return String(s ?? '').replace(/[&"<>]/g, (c) => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' })[c]);
}

function fullBlock(ref, d) {
  const type = d.extraction?.documentType ? ` type="${attr(d.extraction.documentType)}"` : '';
  return `<document id="${ref}" filename="${attr(d.filename)}"${type} pages="${d.pages?.length ?? d.pageCount ?? 0}">\n${withPageMarkers(d.pages || [])}\n</document>`;
}

// Compact stand-in for a document's full text, built from its extraction
function digestBlock(ref, d) {
  const x = d.extraction || {};
  const lines = [`<document id="${ref}" filename="${attr(d.filename)}" type="${attr(x.documentType || 'Unknown')}">`];
  if (x.title) lines.push(`Title: ${x.title}`);
  if (x.documentDate) lines.push(`Date: ${x.documentDate}`);
  if (x.author) lines.push(`Author: ${x.author}`);
  if (x.summary) lines.push(`Summary: ${x.summary}`);
  if (x.people?.length) lines.push('People:', ...x.people.map((p) => `- ${p.name} (${p.role}): ${p.description}`));
  if (x.events?.length) {
    lines.push(
      'Events:',
      ...x.events.map(
        (e) => `- [p.${e.page}] ${[e.date, e.time].filter(Boolean).join(' ') || 'undated'}${e.approximate ? ' (approx.)' : ''}: ${e.description} (source: ${e.source})`
      )
    );
  }
  if (x.statements?.length) {
    lines.push('Statements:', ...x.statements.map((s) => `- [p.${s.page}] ${s.speaker}: ${s.claim} — "${s.quote}"`));
  }
  if (x.evidence?.length) lines.push('Evidence:', ...x.evidence.map((e) => `- [p.${e.page}] ${e.item}: ${e.description}`));
  lines.push('</document>');
  return lines.join('\n');
}

/**
 * Builds the text sent to Claude for case-wide analyses.
 * Uses each document's full paged text when it fits, otherwise falls back to the
 * per-document extractions (which still carry page references).
 * @returns {{ text: string, mode: 'full' | 'digest', refs: {ref: string, documentId: string, filename: string}[] }}
 */
export function buildCorpus(docs, { maxChars = config.MAX_CORPUS_CHARS } = {}) {
  const ordered = [...docs].sort((a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0));
  const refs = ordered.map((d, i) => ({ ref: `D${i + 1}`, documentId: String(d._id), filename: d.filename }));

  const full = ordered.map((d, i) => fullBlock(refs[i].ref, d)).join('\n\n');
  if (full.length <= maxChars) return { text: full, mode: 'full', refs };

  const digest = ordered.map((d, i) => digestBlock(refs[i].ref, d)).join('\n\n');
  if (digest.length <= maxChars) return { text: digest, mode: 'digest', refs };

  throw new HttpError(413, 'This case has too much material for one analysis. Remove or split some documents.');
}

// "2024-03-05" / "2024-03" / "2024" (+ optional "HH:MM") -> sortable number; null if unparseable
export function dateSortKey(date, time) {
  if (!date) return null;
  const m = /^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?/.exec(String(date).trim());
  let y, mo, d;
  if (m) {
    [y, mo, d] = [Number(m[1]), Number(m[2] || 1), Number(m[3] || 1)];
  } else {
    const parsed = new Date(date);
    if (Number.isNaN(parsed.getTime())) return null;
    [y, mo, d] = [parsed.getUTCFullYear(), parsed.getUTCMonth() + 1, parsed.getUTCDate()];
  }
  const t = /^(\d{1,2}):(\d{2})/.exec(time || '');
  const minutes = t ? Number(t[1]) * 60 + Number(t[2]) : 0;
  return Date.UTC(y, mo - 1, d) + minutes * 60_000;
}

/**
 * Merges the events every document's extraction found into one chronology.
 * Dated events come first in time order; undated ones follow in document order.
 */
export function buildTimeline(docs) {
  const events = [];
  for (const d of docs) {
    for (const e of d.extraction?.events || []) {
      events.push({
        date: e.date ?? null,
        time: e.time ?? null,
        approximate: Boolean(e.approximate),
        description: e.description,
        location: e.location ?? null,
        people: e.people || [],
        source: e.source || null,
        page: e.page,
        documentId: String(d._id),
        filename: d.filename,
        documentType: d.extraction?.documentType || null,
        sortKey: dateSortKey(e.date, e.time),
      });
    }
  }
  const dated = events.filter((e) => e.sortKey !== null).sort((a, b) => a.sortKey - b.sortKey);
  const undated = events.filter((e) => e.sortKey === null);
  return [...dated, ...undated].map(({ sortKey, ...e }) => e);
}

// ---------------------------------------------------------------------------
// People mentioned across the case
// ---------------------------------------------------------------------------

const HONORIFIC = /^(mr|mrs|ms|miss|dr|prof|shri|sri|smt|kumari|si|asi|psi|insp|inspector|constable|const|hc|pc|sgt|det|officer)\s+/;

// "SI Kavita Rane" and "Kavita Rane." are the same person; "Kavita" alone is not merged
export function personKey(name) {
  let k = String(name ?? '')
    .toLowerCase()
    .replace(/[.,'’"()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  while (HONORIFIC.test(k)) k = k.replace(HONORIFIC, '');
  return k;
}

/**
 * Merges the people from every document's extraction into one list, with the documents that
 * mention each person and how many timeline events involve them.
 */
export function buildPeople(docs) {
  const people = new Map();
  const entry = (name) => {
    const key = personKey(name);
    if (!key) return null;
    if (!people.has(key)) people.set(key, { key, name, roles: [], description: '', documents: [], eventCount: 0 });
    const p = people.get(key);
    if (name.length > p.name.length) p.name = name; // keep the fullest form, e.g. with a title
    return p;
  };
  const addDoc = (p, d) => {
    if (!p.documents.some((x) => x.documentId === String(d._id))) p.documents.push({ documentId: String(d._id), filename: d.filename });
  };

  for (const d of docs) {
    for (const x of d.extraction?.people || []) {
      const p = entry(x.name);
      if (!p) continue;
      const role = String(x.role ?? '').trim().toLowerCase();
      if (role && !p.roles.includes(role)) p.roles.push(role);
      if (x.description && x.description.length > p.description.length) p.description = x.description;
      addDoc(p, d);
    }
    for (const e of d.extraction?.events || []) {
      const seen = new Set();
      for (const name of e.people || []) {
        const p = entry(name);
        if (!p || seen.has(p.key)) continue;
        seen.add(p.key);
        p.eventCount += 1;
        addDoc(p, d);
      }
    }
  }

  return [...people.values()].sort(
    (a, b) => b.documents.length - a.documents.length || b.eventCount - a.eventCount || a.name.localeCompare(b.name)
  );
}

// ---------------------------------------------------------------------------
// Is a cached analysis still current?
// ---------------------------------------------------------------------------

// Identifies the exact set of processed documents an analysis was run on (pass only the ready
// ones). Reprocessing a document changes its updatedAt, so that also makes the analysis out of date.
export function documentsBasis(readyDocs) {
  return readyDocs
    .map((d) => `${d._id}@${new Date(d.updatedAt).getTime()}`)
    .sort()
    .join(',');
}

// 'none' | 'current' | 'outdated'
export function analysisState(saved, docs) {
  if (!saved) return 'none';
  const ready = docs.filter((d) => d.status === 'ready');
  // Results saved before `basis` existed only recorded how many documents they used
  const current = saved.basis !== undefined ? saved.basis === documentsBasis(ready) : saved.documentCount === ready.length;
  return current ? 'current' : 'outdated';
}
