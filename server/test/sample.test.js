// The sample case is hand-written, so check that every citation in it points at real text
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SAMPLE_DOCUMENTS, SAMPLE_ANALYSES, SAMPLE_CHAT } from '../src/sample/sampleCase.js';

const norm = (s) => s.replace(/\s+/g, ' ').trim();

function* citations(v) {
  if (Array.isArray(v)) for (const x of v) yield* citations(x);
  else if (v && typeof v === 'object') {
    if (typeof v.doc === 'string') yield v;
    for (const x of Object.values(v)) yield* citations(x);
  }
}

function pageText(ref, page) {
  const doc = SAMPLE_DOCUMENTS[Number(ref.slice(1)) - 1];
  assert.ok(doc, `${ref} is not a sample document`);
  const text = doc.pages[page - 1];
  assert.ok(text !== undefined, `${ref} has no page ${page}`);
  return norm(text);
}

test('every quote in the sample analyses and chat is on the page it cites', () => {
  let n = 0;
  for (const c of citations([SAMPLE_ANALYSES, SAMPLE_CHAT.citations])) {
    const quote = c.quote ?? c.excerpt;
    assert.ok(pageText(c.doc, c.page).includes(norm(quote)), `"${quote}" is not on ${c.doc} p.${c.page}`);
    n++;
  }
  assert.ok(n > 30, `only ${n} citations checked`);
});

test('every extracted statement and event in the sample documents cites a real page', () => {
  for (const [i, d] of SAMPLE_DOCUMENTS.entries()) {
    for (const s of d.extraction.statements) {
      assert.ok(norm(d.pages[s.page - 1] ?? '').includes(norm(s.quote)), `${d.filename}: "${s.quote}" not on p.${s.page}`);
    }
    for (const e of [...d.extraction.events, ...d.extraction.evidence]) {
      assert.ok(e.page >= 1 && e.page <= d.pages.length, `${d.filename} (D${i + 1}): bad page ${e.page}`);
    }
  }
});

test('the chat answer only uses citation numbers it defines', () => {
  const used = [...SAMPLE_CHAT.answer.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1]));
  assert.deepEqual([...new Set(used)].sort(), SAMPLE_CHAT.citations.map((c) => c.n));
});

test('the sample PDFs contain every cited quote on the cited page, as the viewer will search them', async () => {
  const { textToPdf } = await import('../src/services/textPdf.js');
  const { extractPages } = await import('../src/services/pdf.js');
  const pdfPages = [];
  for (const d of SAMPLE_DOCUMENTS) pdfPages.push((await extractPages(textToPdf(d.pages), 'application/pdf', d.filename)).pages);
  for (const c of citations([SAMPLE_ANALYSES, SAMPLE_CHAT.citations])) {
    const quote = c.quote ?? c.excerpt;
    const page = pdfPages[Number(c.doc.slice(1)) - 1][c.page - 1];
    assert.ok(norm(page).includes(norm(quote)), `"${quote}" is not in the PDF text of ${c.doc} p.${c.page}`);
  }
});
