import { createHash } from 'node:crypto';

// Which parts of each analysis can be reviewed. Every reviewable item gets an `id`, stored on
// the item itself, that reviews point to.

const quotesOf = (list) => (list ?? []).map((c) => c.quote).filter(Boolean);

const SECTIONS = {
  contradictions: (r) =>
    (r.contradictions ?? []).map((c) => ({ section: 'contradiction', item: c, label: c.title, quotes: quotesOf(c.statements) })),
  legal: (r) => [
    ...(r.offences ?? []).flatMap((o) =>
      (o.elements ?? []).map((e) => ({ section: 'element', item: e, label: `${o.offence}: ${e.element}`, quotes: quotesOf(e.evidence) }))
    ),
    ...(r.defences ?? []).map((d) => ({ section: 'defence', item: d, label: d.defence, quotes: quotesOf(d.evidence) })),
  ],
  brief: (r) => [
    ...['keyFacts', 'prosecutionPoints', 'defencePoints'].flatMap((section) =>
      (r[section] ?? []).map((p) => ({ section, item: p, label: p.point, quotes: quotesOf(p.citations) }))
    ),
    ...(r.chronology ?? []).map((c) => ({ section: 'chronology', item: c, label: `${c.date} — ${c.event}`, quotes: quotesOf(c.citations) })),
  ],
};

export const REVIEW_KINDS = Object.keys(SECTIONS);

/** @returns {{ section: string, item: object, label: string, quotes: string[] }[]} */
export function reviewItems(kind, result) {
  return result && Object.hasOwn(SECTIONS, kind) ? SECTIONS[kind](result) : [];
}

export function findItem(kind, result, itemId) {
  return reviewItems(kind, result).find((x) => x.item.id === itemId) ?? null;
}

// ---- Matching items across re-runs. Claude words things differently each time, so an item is
// the "same" if it has the same headline, or cites mostly the same quotes with a related
// headline, or has a very similar headline.

const norm = (s) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
const words = (s) => new Set(norm(s).split(' ').filter((w) => w.length > 2));

function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const x of a) if (b.has(x)) shared++;
  return shared / (a.size + b.size - shared);
}

// Two quotes match if one contains the other (models trim quotes differently) or they share most words
function sameQuote(a, b) {
  const [x, y] = [norm(a), norm(b)];
  return Boolean(x && y) && (x.includes(y) || y.includes(x) || jaccard(words(x), words(y)) >= 0.6);
}

function quoteOverlap(a, b) {
  if (!a.length || !b.length) return 0;
  const matched = a.filter((q) => b.some((r) => sameQuote(q, r))).length;
  return matched / Math.max(a.length, b.length);
}

export function similarity(a, b) {
  if (a.section !== b.section) return 0;
  if (norm(a.label) === norm(b.label)) return 1;
  const label = jaccard(words(a.label), words(b.label));
  const quotes = quoteOverlap(a.quotes, b.quotes);
  if (quotes >= 0.5 && label >= 0.15) return 0.5 + 0.3 * quotes + 0.2 * label;
  if (label >= 0.6) return 0.4 + 0.4 * label;
  return 0;
}

// Same content, same id, so ids for an analysis saved before reviews existed are stable
function contentId(entry, taken) {
  const base = createHash('sha256').update(`${entry.section}\n${norm(entry.label)}`).digest('base64url').slice(0, 10);
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return id;
}

/**
 * Gives every reviewable item in `result` an id (mutating it). An item that matches a known item
 * (one from the previous run of this analysis, or one that has a review) takes over its id, so
 * reviews follow their item to the new run.
 * @param known {{ id: string, section: string, label: string, quotes: string[] }[]}
 */
export function assignItemIds(kind, result, known = []) {
  const items = reviewItems(kind, result);
  const pairs = [];
  items.forEach((it, i) =>
    known.forEach((k, j) => {
      const score = similarity(it, k);
      if (score > 0) pairs.push([score, i, j]);
    })
  );
  pairs.sort((a, b) => b[0] - a[0] || a[1] - b[1] || a[2] - b[2]);

  const ids = new Array(items.length).fill(null);
  const usedIds = new Set();
  for (const [, i, j] of pairs) {
    if (ids[i] || usedIds.has(known[j].id)) continue;
    ids[i] = known[j].id;
    usedIds.add(known[j].id);
  }
  // Don't hand a new item the id of a known one it didn't match
  const taken = new Set([...usedIds, ...known.map((k) => k.id)]);
  items.forEach((it, i) => {
    it.item.id = ids[i] ?? contentId(it, taken);
    taken.add(it.item.id);
  });
  return result;
}

/** Known items for matching: the previous result's items plus every existing review's snapshot */
export function knownItems(kind, previous, reviews = []) {
  const byId = new Map();
  for (const r of reviews) byId.set(r.itemId, { id: r.itemId, section: r.section, label: r.label, quotes: r.quotes ?? [] });
  for (const x of reviewItems(kind, previous)) {
    if (x.item.id && !byId.has(x.item.id)) byId.set(x.item.id, { id: x.item.id, section: x.section, label: x.label, quotes: x.quotes });
  }
  return [...byId.values()];
}

export const hasAllIds = (kind, result) => reviewItems(kind, result).every((x) => x.item.id);
