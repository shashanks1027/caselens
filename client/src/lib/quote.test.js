import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findQuote } from './quote.js';

// The matching itself is tested in shared/quoteMatch.test.js
test('gives the ranges to highlight, or null', () => {
  const text = 'I closed my stall at about 9:45 and went home.';
  assert.deepEqual(findQuote([text], 'closed my stall'), [{ segment: 0, start: 2, end: 17 }]);
  assert.equal(findQuote(['Nothing to see here.'], 'a knife was recovered'), null);
  assert.equal(findQuote([], 'anything at all'), null);
});
