import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeQuote, hasQuoteIssue, quoteCounts, quoteStatus } from './citations.js';

const found = { documentId: 'a', filename: 'a.pdf', page: 1, quote: 'q', check: 'exact' };
const otherPage = { ...found, page: 2, cited: { documentId: 'a', filename: 'a.pdf', page: 1 } };
const otherDoc = { ...found, documentId: 'b', filename: 'b.pdf', cited: { documentId: 'a', filename: 'a.pdf', page: 3 } };
const partial = { ...found, check: 'partial', match: 0.72 };
const missing = { ...found, check: 'missing' };

test('reads what the check found', () => {
  assert.deepEqual([found, otherPage, otherDoc, partial, missing, { page: 1 }].map(quoteStatus), ['found', 'otherPage', 'otherDoc', 'partial', 'missing', null]);
  // An extraction statement: corrected page, no documents
  assert.equal(quoteStatus({ page: 2, check: 'exact', cited: { page: 1 } }), 'otherPage');
  assert.match(describeQuote(otherDoc), /found in b\.pdf, page 1\. It was cited as a\.pdf, page 3/);
  assert.match(describeQuote(partial), /72% of its words/);
  assert.equal(describeQuote({}), '');
});

test('counts checked citations and spots items with problems', () => {
  const analysis = { items: [{ citations: [found, otherPage] }, { statements: [otherDoc, partial, missing] }, { citations: [{ page: 1 }] }] };
  assert.deepEqual(quoteCounts(analysis), { total: 5, found: 1, otherPage: 1, otherDoc: 1, partial: 1, missing: 1 });
  assert.equal(hasQuoteIssue(analysis.items[0]), false);
  assert.equal(hasQuoteIssue(analysis.items[1]), true);
  assert.equal(hasQuoteIssue({ citations: [otherDoc] }), true);
});
