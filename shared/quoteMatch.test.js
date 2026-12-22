import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchQuote, prepareText } from './quoteMatch.js';

const marked = (segments, m) => m.ranges.map((r) => segments[r.segment].slice(r.start, r.end));

test('finds a quote ignoring case, spacing, punctuation and quote styles, across segments', () => {
  const items = ['On 12 January 2025 at about 9:15 in the', 'night I saw Deepak Arora, who said “Give', 'my money back.”'];
  const m = matchQuote(items, 'at about 9.15 in the night, I saw deepak ARORA');
  assert.equal(m.quality, 'exact');
  assert.deepEqual(marked(items, m), ['at about 9:15 in the', 'night I saw Deepak Arora']);
  assert.deepEqual(marked(items, matchQuote(items, '"Give my money back"')), ['Give', 'my money back']);
});

test('joins words hyphenated across a line, but not real hyphens', () => {
  const pages = ['The identi-\nfication parade was held on a well-known date.'];
  assert.equal(matchQuote(pages, 'identification parade')?.quality, 'exact');
  assert.equal(matchQuote(pages, 'a well-known date')?.quality, 'exact');
  assert.equal(matchQuote(['soft\u00adware'], 'software')?.quality, 'exact');
  assert.equal(matchQuote(['22:00 - and later'], '22:00 and later')?.quality, 'exact');
});

test('"..." and [brackets] stand for left-out or replaced words', () => {
  const text = ['I saw him run towards the bus stand, and then I went back to my stall to close it for the night.'];
  const m = matchQuote(text, 'I saw [Vikram] run towards the bus stand … I went back to my stall');
  assert.equal(m.quality, 'exact');
  assert.deepEqual(marked(text, m), ['I saw', 'run towards the bus stand', 'I went back to my stall']);
  // The parts must be in order
  assert.notEqual(matchQuote(text, 'my stall ... I saw him')?.quality, 'exact');
});

test('a reworded quote is a close match, with the passage it came from highlighted', () => {
  const text = ['Death is estimated to have occurred between 22:00 and 23:00 hrs on 12 January 2025, in my opinion.'];
  const m = matchQuote(text, 'Death occurred between 22:00 and 23:00 on 12 January 2025');
  assert.equal(m.quality, 'partial');
  assert.ok(m.coverage >= 0.8, String(m.coverage));
  assert.deepEqual(marked(text, m), ['Death is estimated to have occurred between 22:00 and 23:00 hrs on 12 January 2025']);
  // The opening words alone, if they're most of the quote
  const start = matchQuote(text, 'Death is estimated to have occurred between 10 and 11 pm');
  assert.equal(start.quality, 'partial');
  assert.ok(marked(text, start)[0].startsWith('Death is estimated'));
});

test('no match when too few of the words are there, or not in order', () => {
  const text = ['Ramesh says he saw a man in a red jacket near the tea stall.'];
  assert.equal(matchQuote(text, 'a knife was recovered from the drain'), null);
  assert.equal(matchQuote(text, 'Sunita saw a man in a dark blue jacket running towards the park'), null);
  assert.equal(matchQuote(text, 'tea stall near the jacket red a in man'), null);
  assert.equal(matchQuote(text, 'a red jacket', { exactOnly: true })?.quality, 'exact');
  assert.equal(matchQuote(text, 'a blue jacket', { exactOnly: true }), null);
  assert.equal(matchQuote([], 'anything'), null);
  assert.equal(matchQuote(text, ' … '), null);
});

test('prefers the match nearest the given segment, and reports where it starts', () => {
  const pages = prepareText(['He said no.', 'Nothing here.', 'He said no.', 'He said no.']);
  assert.equal(matchQuote(pages, 'he said no').segment, 0);
  assert.equal(matchQuote(pages, 'he said no', { near: 2 }).segment, 2);
  assert.equal(matchQuote(pages, 'he said no', { near: 1 }).segment, 0);
});

test('accents and letters outside English', () => {
  assert.equal(matchQuote(['Le café était fermé.'], 'le cafe etait ferme')?.quality, 'exact');
  assert.equal(matchQuote(['उसने कहा कि वह घर गया'], 'वह घर गया')?.quality, 'exact');
});
