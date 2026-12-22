// Finds a quoted passage in text. The server uses it to check every quote Claude cites against
// the documents, and the browser uses it to highlight the quote, so the two always agree.
//
// Text is compared word by word: letters and digits, ignoring case, accents, spacing and
// punctuation, because PDF text and Claude's quotes rarely agree on quote marks, dashes, line
// breaks or commas. As in legal quoting, "..." or "…" in a quote, and words in [square
// brackets], stand for words left out or replaced.

const WORD = /[\p{L}\p{N}\p{M}]+/gu;
const ELISION = /\s*(?:\.\s*\.\s*\.|…|\[[^\]]*\])\s*/u;
const MAX_GAP = 60; // words that one "..." or "[...]" can stand for
// Shortest run of words that counts towards a close match: two words, or one of 4+ letters
// (so "the" or "a" alone never count)
const MIN_RUN = 2;
const MIN_WORD = 4;
const MIN_ANCHOR = 3; // a close match needs at least this many words in a row
export const CLOSE = 0.6; // share of the quote's words a close match must have, in order

const norm = (w) => w.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/**
 * Splits text into words, remembering where each one is.
 * @param {string[]} segments  pieces of one text in reading order (PDF text items, or pages)
 */
export function prepareText(segments) {
  const words = []; // { w, seg, start, endSeg, end }
  segments.forEach((text, seg) => {
    for (const m of String(text ?? '').matchAll(WORD)) {
      const start = m.index;
      const end = start + m[0].length;
      const prev = words.at(-1);
      // A word broken across a line with a hyphen ("identi-\nfication") is one word
      if (prev && /^\p{Ll}/u.test(m[0]) && /^[-\u00ad]\s*$/u.test(between(segments, prev, seg, start)) && between(segments, prev, seg, start) !== '-') {
        prev.w += norm(m[0]);
        prev.endSeg = seg;
        prev.end = end;
        continue;
      }
      words.push({ w: norm(m[0]), seg, start, endSeg: seg, end });
    }
  });
  const index = new Map();
  words.forEach((t, i) => {
    const list = index.get(t.w);
    if (list) list.push(i);
    else index.set(t.w, [i]);
  });
  return { segments, words, index };
}

// The text between the end of one word and the start of the next; a break between segments
// counts as a space
function between(segments, prev, seg, start) {
  if (prev.endSeg === seg) return segments[seg].slice(prev.end, start);
  let s = segments[prev.endSeg].slice(prev.end) + ' ';
  for (let k = prev.endSeg + 1; k < seg; k++) s += segments[k] + ' ';
  return s + segments[seg].slice(0, start);
}

const quoteWords = (s) => prepareText([s]).words.map((t) => t.w);

/**
 * @param {string[] | ReturnType<typeof prepareText>} text  the segments, or prepareText(segments)
 *   when the same text is searched many times
 * @param {string} quote
 * @param {{ near?: number, exactOnly?: boolean }} options  near: when the quote is there more
 *   than once, prefer the match starting closest to this segment
 * @returns {null | {
 *   quality: 'exact' | 'partial',  // partial: only some of the words match, in order
 *   coverage: number,              // share of the quote's words matched (1 for exact)
 *   segment: number,               // where the match starts
 *   ranges: { segment: number, start: number, end: number }[],  // character ranges to highlight
 * }}
 */
export function matchQuote(text, quote, { near = 0, exactOnly = false } = {}) {
  const t = Array.isArray(text) ? prepareText(text) : text;
  const parts = String(quote ?? '')
    .split(ELISION)
    .map(quoteWords)
    .filter((p) => p.length);
  const n = parts.reduce((s, p) => s + p.length, 0);
  if (!n || !t.words.length) return null;

  const distance = (runs) => Math.abs(t.words[runs[0][0]].seg - near);
  const exact = exactMatches(t, parts);
  if (exact.length) {
    const runs = exact.reduce((a, b) => (distance(b) < distance(a) ? b : a));
    return result(t, runs, 'exact', 1, runs);
  }
  if (exactOnly) return null;

  const close = closeMatch(t, parts.flat(), distance);
  if (!close || close.matched / n < CLOSE) return null;
  // Highlight the whole stretch of text the matched words come from
  const first = close.runs[0][0];
  const lastRun = close.runs.at(-1);
  return result(t, close.runs, 'partial', close.matched / n, [[first, lastRun[0] + lastRun[1] - first]]);
}

const runAt = (words, i, part) => part.every((w, k) => words[i + k]?.w === w);

// Every place where all the parts appear in order, each within MAX_GAP words of the last
function exactMatches(t, parts) {
  const found = [];
  for (const i of t.index.get(parts[0][0]) ?? []) {
    if (!runAt(t.words, i, parts[0])) continue;
    const runs = [[i, parts[0].length]];
    for (const part of parts.slice(1)) {
      const from = runs.at(-1)[0] + runs.at(-1)[1];
      let hit = -1;
      for (let j = from; j <= from + MAX_GAP && j < t.words.length; j++) {
        if (runAt(t.words, j, part)) {
          hit = j;
          break;
        }
      }
      if (hit < 0) break;
      runs.push([hit, part.length]);
    }
    if (runs.length === parts.length) found.push(runs);
    if (found.length >= 50) break;
  }
  return found;
}

// The longest runs of quote words q[qa..qb) found in a row in the text's words [da..db)
function longestRuns(t, q, qa, qb, da, db, useIndex) {
  let best = [];
  let bestLen = 0;
  for (let qi = qa; qi < qb; qi++) {
    if (qb - qi < Math.max(bestLen, 1)) break;
    const positions = useIndex ? (t.index.get(q[qi]) ?? []) : range(da, db).filter((i) => t.words[i].w === q[qi]);
    for (const i of positions) {
      if (i < da || i >= db) continue;
      let len = 0;
      while (qi + len < qb && i + len < db && t.words[i + len].w === q[qi + len]) len++;
      if (len > bestLen) {
        bestLen = len;
        best = [{ qi, i, len }];
      } else if (len === bestLen && best.length < 20) best.push({ qi, i, len });
    }
  }
  return best;
}

const range = (a, b) => Array.from({ length: Math.max(0, b - a) }, (_, k) => a + k);

// Matches the rest of the quote, q[qa..qb), within the text's words [da..db), in order
function fill(t, q, qa, qb, da, db) {
  if (qb <= qa || db <= da) return [];
  const [run] = longestRuns(t, q, qa, qb, da, db, false);
  if (!run || (run.len < MIN_RUN && q[run.qi].length < MIN_WORD)) return [];
  return [...fill(t, q, qa, run.qi, da, run.i), [run.i, run.len], ...fill(t, q, run.qi + run.len, qb, run.i + run.len, db)];
}

// The best in-order alignment of the quote's words around its longest run found in the text
function closeMatch(t, q, distance) {
  let best = null;
  for (const a of longestRuns(t, q, 0, q.length, 0, t.words.length, true)) {
    if (a.len < Math.min(MIN_ANCHOR, q.length)) break;
    const before = a.qi;
    const after = q.length - a.qi - a.len;
    const runs = [
      ...fill(t, q, 0, a.qi, Math.max(0, a.i - 2 * before - 5), a.i),
      [a.i, a.len],
      ...fill(t, q, a.qi + a.len, q.length, a.i + a.len, Math.min(t.words.length, a.i + a.len + 2 * after + 5)),
    ];
    const matched = runs.reduce((s, r) => s + r[1], 0);
    if (!best || matched > best.matched || (matched === best.matched && distance(runs) < distance(best.runs))) best = { runs, matched };
  }
  return best;
}

function result(t, runs, quality, coverage, highlight) {
  const ranges = [];
  for (const [i, len] of highlight) {
    const a = t.words[i];
    const b = t.words[i + len - 1];
    for (let seg = a.seg; seg <= b.endSeg; seg++) {
      const text = t.segments[seg];
      let start = seg === a.seg ? a.start : 0;
      let end = seg === b.endSeg ? b.end : text.length;
      // Don't let a highlight start or end on a space
      while (start < end && /\s/.test(text[start])) start++;
      while (end > start && /\s/.test(text[end - 1])) end--;
      if (end > start) ranges.push({ segment: seg, start, end });
    }
  }
  return { quality, coverage, segment: t.words[runs[0][0]].seg, ranges };
}
