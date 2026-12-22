// Quote matching is shared with the server, which uses it to check citations, so a quote the
// server found is one the viewer can highlight
import { matchQuote } from '../../../shared/quoteMatch.js';

export { matchQuote };

/** Character ranges to highlight, per segment, or null if the quote isn't there */
export const findQuote = (segments, quote) => matchQuote(segments, quote)?.ranges ?? null;
