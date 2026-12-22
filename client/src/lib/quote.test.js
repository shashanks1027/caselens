import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findQuote } from './quote.js';

test('finds a quote inside one piece of text', () => {
  const text = 'I closed my stall at about 9:45 and went home.';
  assert.deepEqual(findQuote([text], 'closed my stall'), [{ segment: 0, start: 2, end: 17 }]);
});

test('matches across pieces, ignoring case, whitespace and quote styles', () => {
  const items = ['On 12 January 2025 at about 9:15 in the', 'night I saw Deepak Arora, who said “Give', 'my money back.”'];
  const r = findQuote(items, 'at about 9:15 in the night I saw deepak ARORA');
  assert.deepEqual(r, [
    { segment: 0, start: 19, end: 39 },
    { segment: 1, start: 0, end: 24 },
  ]);
  const q = findQuote(items, '"Give my money back."');
  assert.deepEqual(q.map((x) => x.segment), [1, 2]);
  assert.equal(items[2].slice(q[1].start, q[1].end), 'my money back.”');
});

test('falls back to the opening words when the end of the quote differs', () => {
  const text = 'The time of death is estimated to be between 22:00 and 23:00 on 12 January 2025.';
  const r = findQuote([text], 'The time of death is estimated to be between 10 and 11 pm');
  assert.ok(r);
  assert.ok(text.slice(r[0].start, r[0].end).startsWith('The time of death is estimated'));
});

test('returns null when the quote is absent or too short to be meaningful', () => {
  assert.equal(findQuote(['Nothing to see here.'], 'a knife was recovered'), null);
  assert.equal(findQuote(['abc'], 'ab'), null);
  assert.equal(findQuote([], 'anything at all'), null);
});
