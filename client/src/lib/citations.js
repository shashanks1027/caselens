// What the server's quote check (server/src/services/citations.js) found for a citation, in
// words for marks, notices and summaries

export const QUOTE_STATUS = {
  found: { icon: '✓', tone: 'ok', label: 'Quote found', issue: false },
  otherPage: { icon: '✓', tone: 'ok', label: 'Quote found, page corrected', issue: false },
  otherDoc: { icon: '⇄', tone: 'warn', label: 'Quote is in a different document', issue: true },
  partial: { icon: '≈', tone: 'warn', label: 'Wording differs from the source', issue: true },
  missing: { icon: '!', tone: 'bad', label: 'Quote not found', issue: true },
};

/** found / otherPage / otherDoc / partial / missing, or null if the quote wasn't checked */
export function quoteStatus(c) {
  if (!c?.check) return null;
  if (c.check === 'missing') return 'missing';
  if (c.check === 'partial') return 'partial';
  if (c.cited?.documentId && c.cited.documentId !== c.documentId) return 'otherDoc';
  if (c.cited) return 'otherPage';
  return 'found';
}

/** A sentence on what was found, for a tooltip or a notice */
export function describeQuote(c) {
  switch (quoteStatus(c)) {
    case 'found':
      return 'Quote found on this page (checked automatically).';
    case 'otherPage':
      return `Quote found on page ${c.page}. It was cited as page ${c.cited.page}.`;
    case 'otherDoc':
      return `Quote found in ${c.filename}, page ${c.page}. It was cited as ${c.cited.filename}, page ${c.cited.page}.`;
    case 'partial':
      return `Only part of the quote matches the source${c.match ? ` (${Math.round(c.match * 100)}% of its words, in order)` : ''}. Compare the wording before relying on it.`;
    case 'missing':
      return 'These words weren’t found in the case documents. Claude may have paraphrased or got them wrong. Check before relying on them.';
    default:
      return '';
  }
}

/** Every checked citation in a value (an analysis, or one item of it) */
export function* checkedCitations(v) {
  if (Array.isArray(v)) for (const x of v) yield* checkedCitations(x);
  else if (v && typeof v === 'object') {
    if (v.check) yield v;
    for (const x of Object.values(v)) if (x && typeof x === 'object') yield* checkedCitations(x);
  }
}

export const hasQuoteIssue = (v) => [...checkedCitations(v)].some((c) => QUOTE_STATUS[quoteStatus(c)].issue);

/** Counts by status, for a summary */
export function quoteCounts(v) {
  const counts = { total: 0, found: 0, otherPage: 0, otherDoc: 0, partial: 0, missing: 0 };
  for (const c of checkedCitations(v)) {
    counts.total++;
    counts[quoteStatus(c)]++;
  }
  return counts;
}
