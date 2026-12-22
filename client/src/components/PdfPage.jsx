import { useEffect, useRef, useState } from 'react';
import { loadPdf, pdfjs } from '../lib/pdf.js';
import { findQuote } from '../lib/quote.js';
import Spinner from './Spinner.jsx';

// Largest canvas iOS Safari will draw (16.7M pixels); sharper on high-DPI screens up to that
const MAX_CANVAS_PIXELS = 16_777_216;

// Measures text in the font family pdf.js reports for each run of text, so a highlight can
// start and end at the right letters rather than at an even share of the line's width
let measureCtx = null;
function measure(text, family) {
  measureCtx ??= document.createElement('canvas').getContext('2d');
  measureCtx.font = `100px ${family}`;
  return measureCtx.measureText(text).width;
}

// Screen rectangle for characters [start, end) of a PDF text item
function rectFor(item, start, end, viewport, Util, styles) {
  const tx = Util.transform(viewport.transform, item.transform);
  const fontHeight = Math.hypot(tx[2], tx[3]);
  if (!fontHeight || Math.abs(tx[1]) > fontHeight * 0.05) return null; // rotated text: skip
  const style = styles[item.fontName] || {};
  const family = style.fontFamily || 'sans-serif';
  const width = item.width * viewport.scale;
  const full = measure(item.str, family);
  const x0 = full ? (measure(item.str.slice(0, start), family) / full) * width : 0;
  const x1 = full ? (measure(item.str.slice(0, end), family) / full) * width : width;
  const ascent = style.ascent || 0.8;
  return {
    left: tx[4] + x0 - 1,
    top: tx[5] - fontHeight * ascent - 1,
    width: x1 - x0 + 2,
    height: fontHeight * 1.08 + 2,
  };
}

/**
 * One page of an original PDF, fitted to the available width (times `zoom`), with the quote
 * highlighted. Reports onFound(true/false) once it has looked for the quote.
 */
export default function PdfPage({ documentId, filename, pageNumber, quote, zoom, onFound, onError }) {
  const scrollRef = useRef(null);
  const hostRef = useRef(null);
  const [width, setWidth] = useState(0);
  const [pdf, setPdf] = useState(null);
  const [page, setPage] = useState({ size: null, rects: [], busy: true, for: null });
  // Highlights belong to one page and quote; never show them for another
  const showingFor = `${pageNumber}|${quote ?? ''}`;
  const rects = page.for === showingFor ? page.rects : [];

  useEffect(() => {
    let live = true;
    setPdf(null);
    loadPdf(documentId)
      .then((d) => live && setPdf(d))
      .catch((e) => live && onError(e.message));
    return () => {
      live = false;
    };
  }, [documentId, onError]);

  // Fit to the available width. The first size applies at once; later ones (dragging the docked
  // pane's edge) wait until the size settles, so the page isn't redrawn on every pixel.
  useEffect(() => {
    const el = scrollRef.current;
    let timer = null;
    let measured = false;
    const apply = () => setWidth(el.clientWidth - 32);
    const ro = new ResizeObserver(() => {
      clearTimeout(timer);
      if (measured) timer = setTimeout(apply, 150);
      else {
        measured = true;
        apply();
      }
    });
    ro.observe(el);
    return () => {
      clearTimeout(timer);
      ro.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!pdf || width <= 0) return;
    let cancelled = false;
    let task = null;
    setPage((p) => ({ ...p, busy: true }));
    (async () => {
      const [{ Util }, pdfPage] = await Promise.all([pdfjs(), pdf.getPage(pageNumber)]);
      const scale = (width / pdfPage.getViewport({ scale: 1 }).width) * zoom;
      const viewport = pdfPage.getViewport({ scale });
      const ratio = Math.min(window.devicePixelRatio || 1, Math.sqrt(MAX_CANVAS_PIXELS / (viewport.width * viewport.height)));

      // Draw on a fresh canvas and swap it in when done, so zooming doesn't flash blank
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width * ratio);
      canvas.height = Math.floor(viewport.height * ratio);
      canvas.style.width = `${viewport.width}px`;
      canvas.style.height = `${viewport.height}px`;
      task = pdfPage.render({ canvas, viewport, transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0] });
      await task.promise;

      let rects = [];
      let found = null;
      if (quote) {
        const content = await pdfPage.getTextContent();
        const items = content.items.filter((i) => typeof i.str === 'string');
        const match = findQuote(items.map((i) => i.str), quote);
        rects = (match || []).map((m) => rectFor(items[m.segment], m.start, m.end, viewport, Util, content.styles)).filter(Boolean);
        found = rects.length > 0;
      }
      if (cancelled) return;
      hostRef.current?.replaceChildren(canvas);
      setPage({ size: { width: viewport.width, height: viewport.height }, rects, busy: false, for: `${pageNumber}|${quote ?? ''}` });
      onFound(found);
    })().catch((e) => {
      if (!cancelled && e?.name !== 'RenderingCancelledException') onError(e.message || 'Could not display this page');
    });
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [pdf, pageNumber, width, zoom, quote, onFound, onError]);

  // Bring the highlight into view
  useEffect(() => {
    const first = rects[0];
    const el = scrollRef.current;
    if (first && el) el.scrollTo({ top: Math.max(0, first.top - el.clientHeight / 3), left: Math.max(0, first.left - 40) });
  }, [rects]);

  return (
    <div className="pdf-scroll" ref={scrollRef}>
      <div
        className="pdf-stage"
        style={page.size ? { width: page.size.width, height: page.size.height } : undefined}
        aria-busy={page.busy}
        data-highlighted={rects.length ? quote : undefined}
      >
        <div ref={hostRef} className="pdf-canvas" role="img" aria-label={`Page ${pageNumber} of ${filename}`} />
        {rects.map((r, i) => (
          <div key={i} className="pdf-mark" aria-hidden="true" style={{ left: r.left, top: r.top, width: r.width, height: r.height }} />
        ))}
        {page.busy && (
          <div className="pdf-loading">
            <Spinner /> {pdf ? 'Rendering page…' : 'Loading the original PDF…'}
          </div>
        )}
      </div>
    </div>
  );
}
