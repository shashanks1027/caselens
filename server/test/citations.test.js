import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkQuotes } from '../src/services/citations.js';

const docs = [
  { _id: 'a', filename: 'a.pdf', pages: ['Statement of A. I saw the accused at the station.', 'Later I went home and slept.'] },
  { _id: 'b', filename: 'b.pdf', pages: ['Statement of B. I heard shouting near the market at about eleven.'] },
  { _id: 'scan', filename: 'scan.pdf', pages: ['', ''] },
];
const cite = (documentId, page, quote) => ({ doc: 'D?', documentId, filename: `${documentId}.pdf`, page, quote });

test('marks quotes found on the cited page', () => {
  const r = { items: [{ citations: [cite('a', 1, 'I saw the accused at the station')] }] };
  assert.deepEqual(checkQuotes(r, docs), { exact: 1, partial: 0, missing: 0, moved: 0 });
  assert.deepEqual(r.items[0].citations[0], { ...cite('a', 1, 'I saw the accused at the station'), check: 'exact' });
});

test('points a citation at the page or document the quote is really on, keeping what was cited', () => {
  const r = [cite('a', 1, 'I went home and slept'), cite('a', 2, 'I heard shouting near the market')];
  assert.deepEqual(checkQuotes(r, docs), { exact: 2, partial: 0, missing: 0, moved: 2 });
  assert.deepEqual([r[0].page, r[0].cited], [2, { documentId: 'a', filename: 'a.pdf', page: 1 }]);
  assert.deepEqual([r[1].documentId, r[1].filename, r[1].page, r[1].check], ['b', 'b.pdf', 1, 'exact']);
  assert.equal(r[1].cited.documentId, 'a');
});

test('close matches are looked for only in the cited document', () => {
  const r = [cite('b', 1, 'I heard loud shouting near the market at eleven'), cite('a', 1, 'I heard loud shouting near the market at eleven')];
  checkQuotes(r, docs);
  assert.equal(r[0].check, 'partial');
  assert.ok(r[0].match >= 0.6 && r[0].match < 1);
  assert.equal(r[1].check, 'missing');
  assert.equal(r[1].documentId, 'a');
});

test('quotes in a document with no text are left unchecked; citations without quotes are skipped', () => {
  const r = [cite('scan', 1, 'anything at all'), { documentId: 'a', page: 1 }, cite('a', 1, '')];
  assert.deepEqual(checkQuotes(r, docs), { exact: 0, partial: 0, missing: 0, moved: 0 });
  assert.equal(r[0].check, undefined);
});

test('checking again starts from what was cited', () => {
  const r = [cite('a', 1, 'I went home and slept')];
  checkQuotes(r, docs);
  const moved = { ...docs[0], pages: ['I went home and slept.', 'Nothing.'] };
  checkQuotes(r, [moved]);
  assert.deepEqual([r[0].page, r[0].cited, r[0].check], [1, undefined, 'exact']);
});

test('extraction statements are checked within their own document', () => {
  const x = { statements: [{ speaker: 'A', quote: 'went home and slept', page: 1 }, { speaker: 'A', quote: 'I heard shouting', page: 1 }] };
  checkQuotes(x, [docs[0]], { document: docs[0] });
  assert.deepEqual(x.statements[0], { speaker: 'A', quote: 'went home and slept', page: 2, cited: { page: 1 }, check: 'exact' });
  assert.equal(x.statements[1].check, 'missing');
});
