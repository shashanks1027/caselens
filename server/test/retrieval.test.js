import { test } from 'node:test';
import assert from 'node:assert/strict';
import { topChunks, tokenize } from '../src/services/retrieval.js';

const chunks = [
  { documentId: 'a', text: 'The accused was seen near the railway station at 10 pm by the ticket clerk.' },
  { documentId: 'a', text: 'The weather that evening was dry and the street lights were working.' },
  { documentId: 'b', text: 'A kitchen knife with blood stains was recovered from the drain behind the house.' },
  { documentId: 'b', text: 'The post-mortem report lists three stab wounds to the abdomen.' },
  { documentId: 'c', text: 'Witness Meera says she heard shouting around 11 pm.' },
];

test('tokenize drops stopwords and folds simple plurals', () => {
  assert.deepEqual(tokenize('The witnesses were stabbed'), ['witness', 'stabb']);
});

test('ranks the chunk that matches the question first', () => {
  assert.match(topChunks(chunks, 'Where was the knife recovered?', 3)[0].text, /kitchen knife/);
  assert.match(topChunks(chunks, 'How many stab wounds?', 3)[0].text, /stab wounds/);
  assert.match(topChunks(chunks, 'What time did Meera hear shouting', 3)[0].text, /Meera/);
});

test('returns at most k chunks, only matching ones when there are matches', () => {
  const r = topChunks(chunks, 'knife', 8);
  assert.equal(r.length, 1);
});

test('with no lexical match, takes opening chunks from each document in turn', () => {
  const r = topChunks(chunks, 'summarise everything', 3);
  assert.deepEqual(
    r.map((c) => c.documentId),
    ['a', 'b', 'c']
  );
});

test('handles an empty corpus', () => {
  assert.deepEqual(topChunks([], 'anything'), []);
});
