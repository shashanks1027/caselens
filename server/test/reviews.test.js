import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assignItemIds, knownItems, reviewItems, similarity } from '../src/services/reviews.js';
import { SAMPLE_ANALYSES } from '../src/sample/sampleCase.js';

const clone = (x) => structuredClone(x);
const point = (p, quotes = []) => ({ point: p, citations: quotes.map((quote) => ({ doc: 'D1', page: 1, quote })) });
const brief = (over) => ({ keyFacts: [], prosecutionPoints: [], defencePoints: [], chronology: [], ...over });

test('lists the reviewable items of each analysis', () => {
  const contradictions = reviewItems('contradictions', SAMPLE_ANALYSES.contradictions);
  assert.equal(contradictions.length, SAMPLE_ANALYSES.contradictions.contradictions.length);
  const legal = reviewItems('legal', SAMPLE_ANALYSES.legalMapping);
  const elements = SAMPLE_ANALYSES.legalMapping.offences.flatMap((o) => o.elements).length;
  assert.equal(legal.length, elements + SAMPLE_ANALYSES.legalMapping.defences.length);
  assert.ok(legal[0].label.includes(SAMPLE_ANALYSES.legalMapping.offences[0].offence));
  const b = SAMPLE_ANALYSES.brief;
  assert.equal(reviewItems('brief', b).length, b.keyFacts.length + b.prosecutionPoints.length + b.defencePoints.length + b.chronology.length);
  assert.deepEqual(reviewItems('brief', null), []);
  assert.deepEqual(reviewItems('constructor', {}), []);
});

test('ids are unique and depend only on content', () => {
  const a = assignItemIds('brief', clone(SAMPLE_ANALYSES.brief));
  const b = assignItemIds('brief', clone(SAMPLE_ANALYSES.brief));
  const ids = reviewItems('brief', a).map((x) => x.item.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(ids, reviewItems('brief', b).map((x) => x.item.id));
  // Two identical points still get different ids
  const dup = assignItemIds('brief', brief({ keyFacts: [point('Same'), point('Same')] }));
  assert.notEqual(dup.keyFacts[0].id, dup.keyFacts[1].id);
});

test('a re-run keeps ids for items that are reworded or reordered, and gives new items new ids', () => {
  const first = assignItemIds('brief', brief({ keyFacts: [point('The knife was found in a drain', ['knife recovered from the drain']), point('Death between 22:00 and 23:00')] }));
  const [knife, death] = first.keyFacts.map((p) => p.id);

  const second = assignItemIds(
    'brief',
    brief({
      keyFacts: [
        point('Death occurred between 22:00 and 23:00'), // reworded, no quotes: headline is close enough
        point('A knife was recovered from a drain nearby', ['A knife recovered from the drain near the park']), // same evidence
        point('Nobody saw the stabbing'), // new
      ],
    }),
    knownItems('brief', first)
  );
  assert.equal(second.keyFacts[0].id, death);
  assert.equal(second.keyFacts[1].id, knife);
  assert.ok(![knife, death].includes(second.keyFacts[2].id));
});

test('items only match within the same section, and unrelated items never match', () => {
  const pro = { section: 'prosecutionPoints', label: 'Motive: a loan dispute', quotes: ['he owed money'] };
  assert.equal(similarity(pro, { ...pro, section: 'defencePoints' }), 0);
  assert.equal(similarity(pro, { ...pro }), 1);
  assert.equal(similarity(pro, { section: 'prosecutionPoints', label: 'The weapon was never found', quotes: [] }), 0);
  // Same quotes but an unrelated headline isn't enough
  assert.equal(similarity(pro, { section: 'prosecutionPoints', label: 'Witness credibility', quotes: ['he owed money'] }), 0);
});

test('when two new items could match one old one, the closer match wins', () => {
  const old = assignItemIds('brief', brief({ keyFacts: [point('Ramesh saw the argument at 9:15 pm', ['at about 9:15 in the night'])] }));
  const id = old.keyFacts[0].id;
  const next = assignItemIds(
    'brief',
    brief({ keyFacts: [point('Ramesh heard shouting later', ['at about 9:15 in the night']), point('Ramesh saw the argument at 9:15 pm', ['at about 9:15 in the night'])] }),
    knownItems('brief', old)
  );
  assert.equal(next.keyFacts[1].id, id);
  assert.notEqual(next.keyFacts[0].id, id);
});
