// Loads and caches original PDFs for the source viewer. pdf.js (~1.7 MB with its worker) is
// only downloaded the first time a page view is opened.
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { apiBlob } from '../api.js';

let lib = null;
export function pdfjs() {
  lib ??= import('pdfjs-dist').then((m) => {
    m.GlobalWorkerOptions.workerSrc = workerUrl;
    return m;
  });
  return lib;
}

// Fonts, character maps and image decoders, copied to /pdfjs by vite.config.js
const ASSETS = {
  cMapUrl: '/pdfjs/cmaps/',
  cMapPacked: true,
  standardFontDataUrl: '/pdfjs/standard_fonts/',
  wasmUrl: '/pdfjs/wasm/',
  iccUrl: '/pdfjs/iccs/',
};

const MAX_OPEN = 4;
const open = new Map(); // documentId -> Promise<PDFDocumentProxy>, least recently used first

export function loadPdf(documentId) {
  if (open.has(documentId)) {
    const p = open.get(documentId);
    open.delete(documentId);
    open.set(documentId, p);
    return p;
  }
  const p = (async () => {
    const [{ getDocument }, blob] = await Promise.all([pdfjs(), apiBlob(`/documents/${documentId}/file`)]);
    return getDocument({ data: new Uint8Array(await blob.arrayBuffer()), ...ASSETS }).promise;
  })();
  p.catch(() => open.delete(documentId));
  open.set(documentId, p);
  while (open.size > MAX_OPEN) {
    const [oldest, doc] = open.entries().next().value;
    open.delete(oldest);
    doc.then((d) => d.destroy()).catch(() => {});
  }
  return p;
}

// Signing out drops everything that belonged to the previous user
export function closeAllPdfs() {
  for (const doc of open.values()) doc.then((d) => d.destroy()).catch(() => {});
  open.clear();
}

export async function downloadOriginal(documentId, filename) {
  const blob = await apiBlob(`/documents/${documentId}/file`);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
