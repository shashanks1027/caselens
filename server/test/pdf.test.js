import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractPages, chunkPages, withPageMarkers, normalizeText } from '../src/services/pdf.js';
import { makePdf } from './helpers/pdf.js';

test('extracts text page by page from a PDF', async () => {
  const pdf = makePdf(['First page: the witness arrived at 9 pm.', 'Second page: the knife was recovered.']);
  const { pageCount, pages } = await extractPages(pdf, 'application/pdf', 'statement.pdf');
  assert.equal(pageCount, 2);
  assert.match(pages[0], /witness arrived at 9 pm/);
  assert.match(pages[1], /knife was recovered/);
});

test('a PDF with no text layer yields empty pages', async () => {
  const { pageCount, pages } = await extractPages(makePdf(['']), 'application/pdf', 'scan.pdf');
  assert.equal(pageCount, 1);
  assert.equal(pages.join('').trim(), '');
});

test('rejects garbage passed off as a PDF', async () => {
  await assert.rejects(extractPages(Buffer.from('not a pdf'), 'application/pdf', 'x.pdf'));
});

test('plain text splits on form feeds when present', async () => {
  const { pages } = await extractPages(Buffer.from('page one\fpage two'), 'text/plain', 'notes.txt');
  assert.deepEqual(pages, ['page one', 'page two']);
});

test('long plain text is split into ~5,000-character sections on paragraph breaks', async () => {
  const para = 'word '.repeat(400).trim(); // ~2,000 chars
  const text = Array.from({ length: 6 }, () => para).join('\n\n');
  const { pages } = await extractPages(Buffer.from(text), 'text/plain', 'long.txt');
  assert.ok(pages.length >= 3, `expected several sections, got ${pages.length}`);
  assert.ok(pages.every((p) => p.length <= 7500));
  assert.equal(pages.join('\n\n'), normalizeText(text));
});

test('binary content is not accepted as text', async () => {
  await assert.rejects(extractPages(Buffer.from([0, 1, 2, 0]), 'text/plain', 'x.txt'));
});

test('chunks never cross a page boundary and overlap within a page', () => {
  const page1 = Array.from({ length: 60 }, (_, i) => `Sentence number ${i} on page one.`).join(' ');
  const chunks = chunkPages([page1, 'Short page two.'], { size: 400, overlap: 80 });
  const p1 = chunks.filter((c) => c.page === 1);
  assert.ok(p1.length > 3);
  assert.deepEqual(chunks.at(-1), { page: 2, text: 'Short page two.' });
  // Every sentence on page 1 appears in some chunk
  for (let i = 0; i < 60; i++) assert.ok(p1.some((c) => c.text.includes(`number ${i} on`)), `sentence ${i} lost`);
  assert.ok(p1.every((c) => c.text.length <= 400));
});

test('empty pages produce no chunks', () => {
  assert.deepEqual(chunkPages(['', '  ']), []);
});

test('page markers are 1-based', () => {
  assert.equal(withPageMarkers(['a', '']), '[Page 1]\na\n\n[Page 2]\n(no text on this page)');
});

test('textToPdf writes a real PDF: one page per input page, wrapped lines, special characters kept', async () => {
  const { textToPdf } = await import('../src/services/textPdf.js');
  const long = 'The witness said that the man ran towards the park and not the bus stand, which is about two hundred metres away from the tea stall.';
  const pdf = textToPdf(['HEADING\nFirst page (with brackets) \\ and “quotes” — ₹500 café', long], { footer: (n, t) => `Page ${n} of ${t}` });
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  const { pageCount, pages } = await extractPages(pdf, 'application/pdf', 'gen.pdf');
  assert.equal(pageCount, 2);
  assert.match(pages[0], /First page \(with brackets\) \\ and “quotes” — Rs 500 café/);
  assert.match(pages[0], /Page 1 of 2/);
  // Wrapped onto more than one line, but no words lost
  assert.ok(pages[1].includes('\n'));
  assert.equal(pages[1].replace(/\s+/g, ' ').replace(/ Page 2 of 2$/, ''), long);
  assert.throws(() => textToPdf(['line\n'.repeat(80)]), /too long/);
});
