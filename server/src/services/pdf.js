import { extractText, getDocumentProxy } from 'unpdf';

const TEXT_SECTION_CHARS = 5000;

// Collapses the ragged whitespace PDF text extraction produces while keeping paragraph breaks
export function normalizeText(text) {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Plain text has no pages: use form feeds if present, otherwise ~5,000-character sections
// split on paragraph boundaries, so citations still point somewhere specific.
function splitTextIntoPages(text) {
  if (text.includes('\f')) return text.split('\f').map(normalizeText);
  const paragraphs = normalizeText(text).split('\n\n');
  const pages = [];
  let current = '';
  for (const p of paragraphs) {
    if (current && current.length + p.length + 2 > TEXT_SECTION_CHARS) {
      pages.push(current);
      current = '';
    }
    current = current ? `${current}\n\n${p}` : p;
    // A single huge paragraph still gets cut
    while (current.length > TEXT_SECTION_CHARS * 1.5) {
      pages.push(current.slice(0, TEXT_SECTION_CHARS));
      current = current.slice(TEXT_SECTION_CHARS);
    }
  }
  if (current) pages.push(current);
  return pages.length ? pages : [''];
}

export function isPdf(mimetype, filename) {
  return mimetype === 'application/pdf' || /\.pdf$/i.test(filename);
}

// Returns { pageCount, pages: string[] } where pages[0] is page 1
export async function extractPages(buffer, mimetype, filename) {
  if (isPdf(mimetype, filename)) {
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    try {
      const { totalPages, text } = await extractText(pdf, { mergePages: false });
      return { pageCount: totalPages, pages: text.map(normalizeText) };
    } finally {
      await pdf.destroy?.();
    }
  }
  const text = buffer.toString('utf8');
  if (text.includes('\u0000')) throw new Error('Binary file is not plain text');
  const pages = splitTextIntoPages(text);
  return { pageCount: pages.length, pages };
}

// Splits each page into overlapping chunks for retrieval. Chunks never cross a page
// boundary, so every citation maps to exactly one page.
export function chunkPages(pages, { size = 1200, overlap = 200 } = {}) {
  const chunks = [];
  pages.forEach((pageText, i) => {
    const text = pageText.trim();
    if (!text) return;
    let start = 0;
    while (start < text.length) {
      let end = Math.min(start + size, text.length);
      if (end < text.length) {
        // Prefer to end on a sentence, then on whitespace
        const window = text.slice(start + Math.floor(size * 0.6), end);
        const sentence = Math.max(window.lastIndexOf('. '), window.lastIndexOf('.\n'), window.lastIndexOf('? '));
        const space = window.lastIndexOf(' ');
        const cut = sentence >= 0 ? sentence + 1 : space;
        if (cut > 0) end = start + Math.floor(size * 0.6) + cut;
      }
      chunks.push({ page: i + 1, text: text.slice(start, end).trim() });
      if (end >= text.length) break;
      start = Math.max(end - overlap, start + 1);
    }
  });
  return chunks;
}

// Text with explicit page markers so Claude can cite page numbers
export function withPageMarkers(pages) {
  return pages.map((p, i) => `[Page ${i + 1}]\n${p.trim() || '(no text on this page)'}`).join('\n\n');
}
