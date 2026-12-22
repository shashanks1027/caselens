import { matchQuote, prepareText } from '../../../shared/quoteMatch.js';

/**
 * Checks every quote Claude cites against the text of the case's documents. Each citation with a
 * quote gets `check`:
 *   - 'exact':   the quote is in the documents, word for word
 *   - 'partial': only part of it matches, in order (reworded, or the end differs);
 *                `match` is the share of its words found
 *   - 'missing': not found; Claude paraphrased or got it wrong
 * If the quote is on another page, or in another document, than the one cited, the citation is
 * pointed at where it really is, and `cited` keeps what Claude gave. A close match is only looked
 * for in the cited document: a similar passage elsewhere isn't evidence of a wrong citation.
 *
 * Citations are changed in place. Quotes in a document with no text to check against are left
 * unchecked.
 *
 * @param {object} value  an analysis result, or a document's extraction
 * @param {{ _id: unknown, filename: string, pages?: string[] }[]} docs
 * @param {{ document?: object }} options  document: the one every citation is in, for an
 *   extraction (its citations carry only a page)
 */
export function checkQuotes(value, docs, { document } = {}) {
  const texts = new Map();
  const textOf = (d) => {
    const id = String(d._id);
    if (!texts.has(id)) texts.set(id, prepareText(d.pages ?? []));
    return texts.get(id);
  };
  const byId = new Map(docs.map((d) => [String(d._id), d]));
  const stats = { exact: 0, partial: 0, missing: 0, moved: 0 };

  const check = (c) => {
    const cited = document ?? byId.get(String(c.documentId));
    const near = Math.max(0, (Number(c.page) || 1) - 1);
    const others = document ? [] : docs.filter((d) => d !== cited);

    let found = null;
    for (const d of [cited, ...others]) {
      if (!d) continue;
      const m = matchQuote(textOf(d), c.quote, { near: d === cited ? near : 0, exactOnly: true });
      if (m) {
        found = { d, m };
        break;
      }
    }
    if (!found && cited) {
      const m = matchQuote(textOf(cited), c.quote, { near });
      if (m) found = { d: cited, m };
    }

    if (!found) {
      if (!cited || !textOf(cited).words.length) return; // nothing to check against
      c.check = 'missing';
      stats.missing++;
      return;
    }
    const { d, m } = found;
    const page = m.segment + 1;
    if (d !== cited || page !== c.page) {
      stats.moved++;
      if (document) {
        c.cited = { page: c.page };
      } else {
        c.cited = { documentId: c.documentId, filename: c.filename, page: c.page };
        c.documentId = String(d._id);
        c.filename = d.filename;
      }
      c.page = page;
    }
    c.check = m.quality;
    if (m.quality === 'partial') c.match = Math.round(m.coverage * 100) / 100;
    stats[m.quality]++;
  };

  const walk = (v) => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!v || typeof v !== 'object') return;
    if (typeof v.quote === 'string' && v.quote.trim() && (document || v.documentId)) {
      // A re-check starts from what Claude cited
      if (v.cited) {
        Object.assign(v, v.cited);
        delete v.cited;
      }
      delete v.check;
      delete v.match;
      check(v);
    }
    Object.values(v).forEach(walk);
  };
  walk(value);
  return stats;
}
