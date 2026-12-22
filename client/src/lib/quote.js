// Finds a quoted passage in text that may be split into pieces (a page of PDF text comes as
// many small items). Matching ignores case, whitespace and curly-vs-straight quote marks and
// dashes, because quotes from Claude and text from PDFs rarely agree on those.

const FOLD = { '‘': "'", '’': "'", '‚': "'", '“': '"', '”': '"', '„': '"', '–': '-', '—': '-', '\u00ad': '' };
const fold = (ch) => (FOLD[ch] ?? ch).toLowerCase();
const isSpace = (ch) => /\s/.test(ch);

function normalize(s) {
  let out = '';
  for (const ch of s) {
    const c = fold(ch);
    if (isSpace(c)) {
      if (out && !out.endsWith(' ')) out += ' ';
    } else out += c;
  }
  return out.trim();
}

/**
 * @param {string[]} segments  pieces of text in reading order; each boundary counts as a space
 * @param {string} quote
 * @returns {{ segment: number, start: number, end: number }[] | null}  the matched character
 *   range within each segment the quote spans, or null if it isn't there
 */
export function findQuote(segments, quote) {
  const q = normalize(quote || '');
  if (q.length < 4) return null;

  // Flatten to one normalized string, remembering where each character came from
  let flat = '';
  const from = []; // from[i] = [segment, index] for flat[i]; index -1 marks a boundary space
  segments.forEach((seg, si) => {
    for (let ci = 0; ci < seg.length; ci++) {
      const c = fold(seg[ci]);
      if (!c) continue;
      if (isSpace(c)) {
        if (flat && !flat.endsWith(' ')) {
          flat += ' ';
          from.push([si, -1]);
        }
      } else {
        flat += c;
        from.push([si, ci]);
      }
    }
    if (flat && !flat.endsWith(' ')) {
      flat += ' ';
      from.push([si, -1]);
    }
  });

  // The whole quote; failing that, its opening words (models sometimes trim or tweak the end)
  let at = flat.indexOf(q);
  let length = q.length;
  for (const n of [60, 40, 24]) {
    if (at >= 0) break;
    const head = q.length > n ? q.slice(0, n).replace(/ \S*$/, '') : q.replace(/ \S*$/, '');
    if (head.length < 12) break;
    at = flat.indexOf(head);
    length = head.length;
  }
  if (at < 0) return null;

  const ranges = new Map();
  for (let i = at; i < at + length; i++) {
    const [si, ci] = from[i];
    if (ci < 0) continue;
    const r = ranges.get(si);
    if (r) r.end = ci + 1;
    else ranges.set(si, { segment: si, start: ci, end: ci + 1 });
  }
  // Don't let a highlight start or end on a space
  return [...ranges.values()]
    .map((r) => {
      const text = segments[r.segment];
      while (r.start < r.end && isSpace(text[r.start])) r.start++;
      while (r.end > r.start && isSpace(text[r.end - 1])) r.end--;
      return r;
    })
    .filter((r) => r.end > r.start);
}
