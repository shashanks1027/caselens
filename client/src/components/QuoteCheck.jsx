import { QUOTE_STATUS, quoteCounts, quoteStatus } from '../lib/citations.js';

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function QuoteMark({ status }) {
  const s = QUOTE_STATUS[status];
  if (!s) return null;
  return (
    <span className={`quote-mark tone-${s.tone}`} aria-hidden="true">
      {s.icon}
    </span>
  );
}

/** "✓ 33 of 35 quotes found in the documents · ≈ 1 worded differently · ! 1 not found" */
export function QuoteSummary({ result, onShowProblems }) {
  const n = quoteCounts(result);
  if (!n.total) return null;
  const found = n.found + n.otherPage;
  const problems = [
    ['otherDoc', n.otherDoc, 'in a different document from the one cited'],
    ['partial', n.partial, 'worded differently from the source'],
    ['missing', n.missing, 'not found'],
  ].filter(([, count]) => count);
  return (
    <p className="quote-summary">
      <span>
        <QuoteMark status="found" /> {found === n.total ? <>All {plural(n.total, 'quote')}</> : <>{found} of {plural(n.total, 'quote')}</>} found in the
        documents{n.otherPage > 0 && <> ({plural(n.otherPage, 'page number')} corrected)</>}
      </span>
      {problems.map(([status, count, text]) => (
        <span key={status}>
          <QuoteMark status={status} /> {count} {text}
        </span>
      ))}
      {problems.length > 0 && onShowProblems && (
        <button type="button" className="link-btn no-print" onClick={onShowProblems}>
          Show {problems.reduce((s, [, c]) => s + c, 0) === 1 ? 'it' : 'them'}
        </button>
      )}
    </p>
  );
}

/** In the source pane: what the quote check found, when it's worth knowing */
export function QuoteNotice({ target, onOpenCited }) {
  const status = quoteStatus(target);
  if (!status || status === 'found') return null;
  const tone = { otherPage: '', otherDoc: 'notice-warn', partial: 'notice-warn', missing: 'notice-bad' }[status];
  const pct = target.match ? ` (${Math.round(target.match * 100)}% of its words, in order)` : '';
  return (
    <p className={`notice ${tone} drawer-note quote-notice`} role="status">
      <QuoteMark status={status} />{' '}
      {status === 'otherPage' && (
        <>
          Cited as page {target.cited.page}. The quote is on page {target.page}, shown here.
        </>
      )}
      {status === 'otherDoc' && (
        <>
          Cited as {target.cited.filename}, page {target.cited.page}, but the quote is in this document, on page {target.page}.{' '}
          <button type="button" className="link-btn" onClick={onOpenCited}>
            Open the cited page
          </button>
        </>
      )}
      {status === 'partial' && <>Only part of the quote matches this page{pct}. The closest passage is highlighted. Compare the wording before relying on it.</>}
      {status === 'missing' && (
        <>These words weren&apos;t found in this document or anywhere else in the case. Claude may have paraphrased or got them wrong. Check the page before relying on them.</>
      )}
    </p>
  );
}
