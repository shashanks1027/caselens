import { test } from 'node:test';
import assert from 'node:assert/strict';
import { itemsOf, matchesFilter, reviewKey, summarize } from './reviews.js';

const legal = {
  offences: [{ offence: 'Murder', elements: [{ id: 'e1' }, { id: 'e2' }] }, { offence: 'Theft', elements: [{ id: 'e3' }] }],
  defences: [{ id: 'd1' }],
};

test('lists reviewable items with ids, and nothing for unknown kinds', () => {
  assert.deepEqual(itemsOf('legal', legal).map((x) => x.id), ['e1', 'e2', 'e3', 'd1']);
  assert.deepEqual(itemsOf('brief', { keyFacts: [{ id: 'k' }], chronology: [{ id: 'c' }], prosecutionPoints: [{}] }).map((x) => x.id), ['k', 'c']);
  assert.deepEqual(itemsOf('constructor', {}), []);
  assert.deepEqual(itemsOf('legal', null), []);
});

test('summarizes review progress; a note without a verdict is still open', () => {
  const byKey = new Map([
    [reviewKey('legal', 'e1'), { status: 'verified' }],
    [reviewKey('legal', 'e3'), { status: 'dismissed' }],
    [reviewKey('legal', 'd1'), { status: null, note: 'look again' }],
    [reviewKey('brief', 'e2'), { status: 'disputed' }], // other analysis: ignored
  ]);
  assert.deepEqual(summarize('legal', legal, byKey), { total: 4, reviewed: 2, open: 2, verified: 1, disputed: 0, dismissed: 1 });
});

test('filters by status', () => {
  assert.ok(matchesFilter(undefined, 'all'));
  assert.ok(matchesFilter(undefined, 'open'));
  assert.ok(matchesFilter(null, 'open'));
  assert.ok(!matchesFilter('verified', 'open'));
  assert.ok(matchesFilter('disputed', 'disputed'));
  assert.ok(!matchesFilter('disputed', 'verified'));
});
