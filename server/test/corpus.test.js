import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCorpus, buildTimeline, dateSortKey } from '../src/services/corpus.js';
import { attachSources } from '../src/services/claude.js';

const ev = (date, time, description, page = 1) => ({ date, time, approximate: false, description, people: [], source: 'X', page });

const docs = [
  {
    _id: 'd1',
    filename: 'fir.pdf',
    createdAt: '2024-01-01',
    pages: ['Complaint lodged.', 'Second page.'],
    extraction: { documentType: 'FIR', summary: 'A complaint.', events: [ev('2024-03-05', '23:15', 'Complaint lodged'), ev(null, null, 'Undated note', 2)] },
  },
  {
    _id: 'd2',
    filename: 'witness.pdf',
    createdAt: '2024-01-02',
    pages: ['I saw him at nine.'],
    extraction: { documentType: 'Witness statement', summary: 'Saw the accused.', events: [ev('2024-03-05', '21:00', 'Saw the accused'), ev('2024-03', null, 'Moved to the area')] },
  },
];

test('dateSortKey handles full, partial and timed dates', () => {
  assert.ok(dateSortKey('2024-03') < dateSortKey('2024-03-05'));
  assert.ok(dateSortKey('2024-03-05', '21:00') < dateSortKey('2024-03-05', '23:15'));
  assert.equal(dateSortKey(null), null);
  assert.equal(dateSortKey('sometime last year'), null);
  assert.ok(dateSortKey('5 March 2024') !== null);
});

test('timeline merges documents in date order with undated events last', () => {
  const t = buildTimeline(docs);
  assert.deepEqual(
    t.map((e) => e.description),
    ['Moved to the area', 'Saw the accused', 'Complaint lodged', 'Undated note']
  );
  assert.equal(t[1].filename, 'witness.pdf');
  assert.equal(t[1].documentId, 'd2');
  assert.equal(t[0].sortKey, undefined);
});

test('corpus uses full paged text when it fits, with stable D-refs in upload order', () => {
  const c = buildCorpus([...docs].reverse(), { maxChars: 10_000 });
  assert.equal(c.mode, 'full');
  assert.deepEqual(c.refs.map((r) => [r.ref, r.filename]), [['D1', 'fir.pdf'], ['D2', 'witness.pdf']]);
  assert.match(c.text, /<document id="D1" filename="fir.pdf" type="FIR" pages="2">\n\[Page 1\]\nComplaint lodged\./);
});

test('corpus falls back to extraction digests when full text is too long', () => {
  const big = docs.map((d) => ({ ...d, pages: ['x'.repeat(5000)] }));
  const c = buildCorpus(big, { maxChars: 2000 });
  assert.equal(c.mode, 'digest');
  assert.match(c.text, /\[p\.1\] 2024-03-05 21:00: Saw the accused/);
  assert.doesNotMatch(c.text, /xxxxx/);
});

test('corpus that cannot fit even as digests is rejected with 413', () => {
  assert.throws(() => buildCorpus(docs, { maxChars: 50 }), (e) => e.status === 413);
});

test('filenames are escaped inside corpus attributes', () => {
  const c = buildCorpus([{ ...docs[0], filename: 'a"b<c>.pdf' }], { maxChars: 10_000 });
  assert.match(c.text, /filename="a&quot;b&lt;c&gt;.pdf"/);
});

test('attachSources adds documentId and filename to every D-ref citation', () => {
  const corpus = buildCorpus(docs, { maxChars: 10_000 });
  const out = attachSources({ items: [{ point: 'p', citations: [{ doc: 'D2', page: 1, quote: 'q' }, { doc: 'D9', page: 1, quote: 'q' }] }] }, corpus);
  assert.deepEqual(out.items[0].citations[0], { doc: 'D2', page: 1, quote: 'q', documentId: 'd2', filename: 'witness.pdf' });
  assert.equal(out.items[0].citations[1].documentId, undefined, 'unknown refs are left alone');
  assert.equal(out.corpusMode, 'full');
});

test('personKey ignores titles, punctuation and case', async () => {
  const { personKey } = await import('../src/services/corpus.js');
  assert.equal(personKey('SI Kavita Rane'), 'kavita rane');
  assert.equal(personKey('Dr. Meera  Iyer'), 'meera iyer');
  assert.equal(personKey('Mr Dr John'), 'john');
  assert.equal(personKey('Drake'), 'drake');
  assert.equal(personKey(''), '');
});

test('buildPeople merges people across documents and counts their events', async () => {
  const { buildPeople } = await import('../src/services/corpus.js');
  const people = buildPeople([
    {
      _id: 'd1',
      filename: 'fir.pdf',
      extraction: {
        people: [{ name: 'Ravi Kumar', role: 'Witness', description: 'Saw it' }],
        events: [{ description: 'x', people: ['Ravi Kumar', 'Mr. Ravi Kumar'] }, { description: 'y', people: ['Asha'] }],
      },
    },
    {
      _id: 'd2',
      filename: 'stmt.pdf',
      extraction: { people: [{ name: 'Mr. Ravi Kumar', role: 'witness', description: 'Saw the accused run' }], events: [] },
    },
  ]);
  assert.equal(people.length, 2);
  const [ravi, asha] = people;
  assert.equal(ravi.name, 'Mr. Ravi Kumar');
  assert.deepEqual(ravi.roles, ['witness']);
  assert.equal(ravi.description, 'Saw the accused run');
  assert.deepEqual(ravi.documents.map((d) => d.filename), ['fir.pdf', 'stmt.pdf']);
  assert.equal(ravi.eventCount, 1, 'two spellings in one event count once');
  assert.deepEqual([asha.name, asha.roles, asha.eventCount], ['Asha', [], 1]);
});

test('analysisState compares against the documents an analysis used', async () => {
  const { analysisState, documentsBasis } = await import('../src/services/corpus.js');
  const t = new Date('2024-01-01');
  const a = { _id: 'a', status: 'ready', updatedAt: t };
  const b = { _id: 'b', status: 'ready', updatedAt: t };
  const failed = { _id: 'c', status: 'failed', updatedAt: t };
  const saved = { basis: documentsBasis([a, b]) };
  assert.equal(analysisState(null, [a]), 'none');
  assert.equal(analysisState(saved, [b, a, failed]), 'current');
  assert.equal(analysisState(saved, [a]), 'outdated');
  assert.equal(analysisState(saved, [a, { ...b, updatedAt: new Date('2024-02-01') }]), 'outdated');
  // Older results without a basis fall back to the document count
  assert.equal(analysisState({ documentCount: 2 }, [a, b]), 'current');
});
