// The sample case is hand-written, so check that every citation in it points at real text
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SAMPLE_DOCUMENTS, SAMPLE_ANALYSES, SAMPLE_CHAT } from '../src/sample/sampleCase.js';
import { checkQuotes } from '../src/services/citations.js';

// The sample brief has two deliberate slips, to show how quote checking flags them: a quote cited
// on the wrong page, and a reworded one
const SLIPS = [
  { quote: 'The street light near the medical shop was not working that night', check: 'exact', page: 2, cited: 1 },
  { quote: 'I did not see a knife in his hands', check: 'partial', page: 2, cited: undefined },
];
const isSlip = (c) => SLIPS.some((s) => s.quote === c.quote && (s.cited ?? s.page) === c.page);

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

test('every quote in the sample analyses and chat is on the page it cites, apart from the deliberate slips', () => {
  let n = 0;
  for (const c of citations([SAMPLE_ANALYSES, SAMPLE_CHAT.citations])) {
    const quote = c.quote ?? c.excerpt;
    if (isSlip(c)) continue;
    assert.ok(pageText(c.doc, c.page).includes(norm(quote)), `"${quote}" is not on ${c.doc} p.${c.page}`);
    n++;
  }
  assert.ok(n > 30, `only ${n} citations checked`);
});

// The sample's citations, with documentId and filename as attachSources adds them
function sampleCitations(pages) {
  const docs = SAMPLE_DOCUMENTS.map((d, i) => ({ _id: `D${i + 1}`, filename: d.filename, pages: pages[i] }));
  const analyses = structuredClone(SAMPLE_ANALYSES);
  for (const c of citations(analyses)) Object.assign(c, { documentId: c.doc, filename: docs[Number(c.doc.slice(1)) - 1].filename });
  return { docs, analyses };
}

test('quote checking finds every sample quote, and flags exactly the deliberate slips', () => {
  const { docs, analyses } = sampleCitations(SAMPLE_DOCUMENTS.map((d) => d.pages));
  const stats = checkQuotes(analyses, docs);
  assert.deepEqual(stats, { exact: 33, partial: 1, missing: 0, moved: 1 });
  const all = [...citations(analyses)];
  assert.ok(all.every((c) => c.check), 'every citation checked');
  const flagged = all.filter((c) => c.check !== 'exact' || c.cited).map((c) => ({ quote: c.quote, check: c.check, page: c.page, cited: c.cited?.page }));
  assert.deepEqual(flagged, SLIPS);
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
    if (isSlip(c)) continue;
    const page = pdfPages[Number(c.doc.slice(1)) - 1][c.page - 1];
    assert.ok(norm(page).includes(norm(quote)), `"${quote}" is not in the PDF text of ${c.doc} p.${c.page}`);
  }
  // Checking against the PDFs' text gives the same results as against the source text
  const fromText = sampleCitations(SAMPLE_DOCUMENTS.map((d) => d.pages));
  const fromPdf = sampleCitations(pdfPages);
  checkQuotes(fromText.analyses, fromText.docs);
  checkQuotes(fromPdf.analyses, fromPdf.docs);
  assert.deepEqual(fromPdf.analyses, fromText.analyses);
});
