import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { closeAllPdfs, downloadOriginal } from '../lib/pdf.js';
import { findQuote } from '../lib/quote.js';
import { QUOTE_STATUS, describeQuote, quoteStatus } from '../lib/citations.js';
import PdfPage from './PdfPage.jsx';
import { QuoteNotice } from './QuoteCheck.jsx';

const SourceContext = createContext({ open: () => {}, active: null });
export const useOpenSource = () => useContext(SourceContext).open;

// Wide enough for the case and the page side by side
const DOCK_QUERY = '(min-width: 1100px)';
const DOCK_MIN = 400;
const CONTENT_MIN = 560;
const DOCK_KEY = 'caselens.dockWidth';
const clamp = (n, lo, hi) => Math.min(Math.max(n, lo), hi);

// Was the last thing the person did a key press or a pointer action? Decides whether opening
// a source moves focus into the docked pane (keyboard) or leaves it on the citation (mouse).
let lastInput = 'pointer';
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', () => (lastInput = 'keyboard'), true);
  window.addEventListener('pointerdown', () => (lastInput = 'pointer'), true);
}

function useMediaQuery(query) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const onChange = () => setMatches(mq.matches);
    mq.addEventListener('change', onChange);
    onChange();
    return () => mq.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}

// The docked pane's width: the person's choice if they've dragged it, otherwise ~42% of the
// window, always leaving the case at least CONTENT_MIN wide
function useDockWidth() {
  const [preferred, setPreferred] = useState(() => {
    try {
      return Number(localStorage.getItem(DOCK_KEY)) || null;
    } catch {
      return null;
    }
  });
  const [viewport, setViewport] = useState(() => window.innerWidth);
  useEffect(() => {
    const onResize = () => setViewport(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const max = Math.max(DOCK_MIN, viewport - CONTENT_MIN);
  const width = clamp(preferred ?? clamp(Math.round(viewport * 0.42), 440, 760), DOCK_MIN, max);
  const save = useCallback((w) => {
    setPreferred(w);
    try {
      if (w == null) localStorage.removeItem(DOCK_KEY);
      else localStorage.setItem(DOCK_KEY, String(Math.round(w)));
    } catch {
      /* not remembered; fine */
    }
  }, []);
  return { width, min: DOCK_MIN, max, setWidth: setPreferred, save };
}

/**
 * Shows the cited page with the quote highlighted. On wide screens it's a pane docked beside
 * the case, so citations can be checked one after another; otherwise a modal panel.
 */
export function SourceProvider({ children }) {
  const [target, setTarget] = useState(null);
  const [announcement, setAnnouncement] = useState('');
  const wide = useMediaQuery(DOCK_QUERY);
  const dock = useDockWidth();
  const openerRef = useRef(null);
  const paneRef = useRef(null);
  const docked = wide && Boolean(target);

  const open = useCallback(
    (t) => {
      openerRef.current = document.activeElement;
      setTarget({ ...t, viaKeyboard: lastInput === 'keyboard' });
      const s = quoteStatus(t);
      const note = s && s !== 'found' ? `. ${QUOTE_STATUS[s].label}` : '';
      if (wide) setAnnouncement(`Showing ${t.filename || 'the source'}, page ${t.page || 1}, in the source pane${note}`);
    },
    [wide]
  );

  const close = useCallback(() => {
    const opener = openerRef.current;
    const focusWasInPane = paneRef.current?.contains(document.activeElement);
    setTarget(null);
    setAnnouncement('');
    // A modal always hands focus back; a docked pane only if focus was in it
    if ((!wide || focusWasInPane) && opener?.isConnected) opener.focus();
  }, [wide]);

  // Make room for the docked pane, and keep the citation that opened it in view as the case reflows
  useEffect(() => {
    if (!docked) return;
    const root = document.documentElement;
    root.style.setProperty('--topbar-h', `${document.querySelector('.topbar')?.offsetHeight ?? 0}px`);
    root.classList.add('source-docked');
    const opener = openerRef.current;
    const frame = requestAnimationFrame(() => {
      opener?.scrollIntoView?.({ block: 'nearest' });
    });
    return () => {
      cancelAnimationFrame(frame);
      root.classList.remove('source-docked');
    };
  }, [docked]);

  useEffect(() => {
    document.documentElement.style.setProperty('--dock-width', `${dock.width}px`);
  }, [dock.width]);

  const value = useMemo(() => ({ open, active: target }), [open, target]);
  return (
    <SourceContext.Provider value={value}>
      {children}
      <div className="sr-only" aria-live="polite">
        {announcement}
      </div>
      {target && <SourcePanel target={target} onClose={close} docked={wide} dock={dock} panelRef={paneRef} opener={openerRef} />}
    </SourceContext.Provider>
  );
}

// Drag handle on the docked pane's left edge. Arrow keys resize it too; double-click resets.
function ResizeHandle({ dock }) {
  const onPointerDown = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const root = document.documentElement;
    root.classList.add('resizing');
    let latest = dock.width;
    const move = (ev) => {
      latest = clamp(window.innerWidth - ev.clientX, dock.min, Math.max(DOCK_MIN, window.innerWidth - CONTENT_MIN));
      dock.setWidth(latest);
    };
    const end = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      root.classList.remove('resizing');
      dock.save(latest);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  };
  const onKeyDown = (e) => {
    const step = e.shiftKey ? 120 : 40;
    const next = { ArrowLeft: dock.width + step, ArrowRight: dock.width - step, Home: dock.min, End: dock.max }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    dock.save(clamp(next, dock.min, dock.max));
  };
  return (
    <div
      className="dock-resize"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize source pane"
      aria-valuemin={dock.min}
      aria-valuemax={dock.max}
      aria-valuenow={Math.round(dock.width)}
      tabIndex={0}
      title="Drag to resize. Double-click to reset."
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      onDoubleClick={() => dock.save(null)}
    />
  );
}

const docCache = new Map();

// Signing out forgets documents fetched for the previous user
export function clearSourceCache() {
  docCache.clear();
  closeAllPdfs();
}

const VIEW_KEY = 'caselens.sourceView';
const ZOOMS = [0.75, 1, 1.25, 1.5, 2, 2.5];

function readView() {
  try {
    return localStorage.getItem(VIEW_KEY) === 'text' ? 'text' : 'page';
  } catch {
    return 'page';
  }
}

// Text with the given character ranges marked
function withMarks(text, ranges) {
  const out = [];
  let at = 0;
  ranges.forEach((r, i) => {
    out.push(text.slice(at, r.start), <mark key={i}>{text.slice(r.start, r.end)}</mark>);
    at = r.end;
  });
  out.push(text.slice(at));
  return out;
}

function TextPage({ text, quote, page }) {
  const ref = useRef(null);
  const match = quote ? findQuote([text], quote) : null;
  useEffect(() => {
    ref.current?.querySelector('mark')?.scrollIntoView({ block: 'center' });
  }, [text, quote]);
  return (
    <div className="page-text" ref={ref} tabIndex={0} aria-label={`Text of page ${page}`}>
      {!text ? (
        <span className="muted">No text on this page.</span>
      ) : match ? (
        withMarks(text, match)
      ) : (
        text
      )}
    </div>
  );
}

function SourcePanel({ target, onClose, docked, dock, panelRef, opener }) {
  const { open } = useContext(SourceContext);
  const docId = target.documentId;
  // The docked pane stays open while the person clicks from citation to citation, so state that
  // belongs to one citation or one document is stored with what it belongs to, and ignored as
  // soon as the citation changes. (Resetting it in an effect would leave one render, and any
  // async work started in it, mixing the new citation with the old document.)
  const [loaded, setLoaded] = useState(null);
  const [nav, setNav] = useState({ target, page: target.page || 1 });
  const [zoomFor, setZoomFor] = useState({ docId, zoom: 1 });
  const [pdfErrorFor, setPdfErrorFor] = useState({ docId: null, message: '' });
  const [foundFor, setFoundFor] = useState({ key: null, found: null });
  const [error, setError] = useState('');
  const [view, setViewState] = useState(readView);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const closeRef = useRef(null);
  const titleId = useId();

  const doc = (loaded?._id === docId ? loaded : docCache.get(docId)) || null;
  const page = nav.target === target ? nav.page : target.page || 1;
  const setPage = (p) => setNav({ target, page: p });
  // Zoom carries over between citations in the same document
  const zoom = zoomFor.docId === docId ? zoomFor.zoom : 1;
  const setZoom = (z) => setZoomFor({ docId, zoom: z });
  const pdfError = pdfErrorFor.docId === docId ? pdfErrorFor.message : '';
  const quote = page === target.page ? target.quote : null;
  const findKey = `${docId}:${page}:${quote ?? ''}`;
  const found = foundFor.key === findKey ? foundFor.found : null;

  const setView = (v) => {
    setViewState(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* not remembered; fine */
    }
  };

  // A modal takes focus. The docked pane takes it only when opened from the keyboard, so mouse
  // users can keep clicking citations; the provider hands focus back on close.
  useEffect(() => {
    if (!docked || target.viaKeyboard) closeRef.current?.focus();
  }, [target, docked]);

  useEffect(() => {
    setError('');
    if (docCache.has(docId)) return;
    let live = true;
    api(`/documents/${docId}`)
      .then((d) => {
        docCache.set(docId, d.document);
        if (live) setLoaded(d.document);
      })
      .catch((e) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [docId]);

  useEffect(() => {
    const onKey = (e) => {
      const pane = panelRef.current;
      if (!pane) return;
      const inside = pane.contains(document.activeElement);
      // Docked, Escape only applies inside the pane (menus elsewhere use it too)
      if (e.key === 'Escape' && (!docked || inside)) return onClose();
      if (e.key !== 'Tab') return;
      const els = [...pane.querySelectorAll('button:not(:disabled), [href], [tabindex]:not([tabindex="-1"])')].filter((el) => !el.classList.contains('dock-resize'));
      if (!els.length) return;
      const [first, last] = [els[0], els.at(-1)];
      if (docked) {
        // Shift+Tab out of the pane goes back to the citation that opened it
        if (e.shiftKey && document.activeElement === first && opener.current?.isConnected) {
          e.preventDefault();
          opener.current.focus();
        }
        return;
      }
      // Modal: keep Tab inside the panel while it's open
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      } else if (!inside) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, docked, panelRef, opener]);

  const onFound = useCallback((f) => setFoundFor({ key: findKey, found: f }), [findKey]);
  const onPdfError = useCallback(
    (msg) => setPdfErrorFor({ docId, message: (msg || 'Could not display the original PDF').replace(/[.\s]+$/, '') }),
    [docId]
  );

  const total = doc?.pageCount || doc?.pages?.length || 0;
  // A citation can name a page the document doesn't have
  const noSuchPage = total > 0 && page > total;
  const hasFile = Boolean(doc?.fileId);
  const showPdf = hasFile && view === 'page' && !pdfError;

  const download = async () => {
    setDownloading(true);
    setDownloadError('');
    try {
      await downloadOriginal(doc._id, doc.filename);
    } catch (e) {
      setDownloadError(`Download failed: ${e.message}`);
    } finally {
      setDownloading(false);
    }
  };

  // Same element structure in both modes, so switching (e.g. resizing the window) keeps the
  // page, zoom and view
  return (
    <div className={docked ? 'dock-host' : 'drawer-backdrop'} onClick={docked ? undefined : onClose}>
      <aside
        ref={panelRef}
        className={`drawer ${docked ? 'docked' : showPdf ? 'drawer-wide' : ''}`}
        role={docked ? 'complementary' : 'dialog'}
        aria-modal={docked ? undefined : 'true'}
        aria-label={docked ? 'Source document' : undefined}
        aria-labelledby={docked ? undefined : titleId}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="drawer-head">
          <div className="drawer-title">
            <strong id={titleId}>{doc?.filename || target.filename || 'Document'}</strong>
            {total > 0 && <div className="muted small" aria-live="polite">Page {page} of {total}</div>}
          </div>
          <button ref={closeRef} className="btn btn-ghost" onClick={onClose} aria-label="Close source">
            ✕
          </button>
        </div>
        {hasFile && (
          <div className="drawer-tools">
            <div className="segmented" role="group" aria-label="View">
              <button type="button" aria-pressed={view === 'page'} onClick={() => setView('page')}>
                Page
              </button>
              <button type="button" aria-pressed={view === 'text'} onClick={() => setView('text')}>
                Text
              </button>
            </div>
            {showPdf && (
              <div className="zoom" role="group" aria-label="Zoom">
                <button type="button" className="btn btn-ghost btn-sm" disabled={zoom <= ZOOMS[0]} onClick={() => setZoom(ZOOMS[ZOOMS.indexOf(zoom) - 1])} aria-label="Zoom out">
                  −
                </button>
                <button type="button" className="btn btn-ghost btn-sm zoom-level" onClick={() => setZoom(1)} title="Fit to width" aria-label={`Zoom ${Math.round(zoom * 100)}%, reset to fit width`}>
                  {Math.round(zoom * 100)}%
                </button>
                <button type="button" className="btn btn-ghost btn-sm" disabled={zoom >= ZOOMS.at(-1)} onClick={() => setZoom(ZOOMS[ZOOMS.indexOf(zoom) + 1])} aria-label="Zoom in">
                  +
                </button>
              </div>
            )}
            <button type="button" className="btn btn-ghost btn-sm" onClick={download} disabled={downloading}>
              {downloading ? 'Downloading…' : 'Download PDF'}
            </button>
          </div>
        )}
        {error && <p className="error drawer-note">{error}</p>}
        {downloadError && (
          <p className="error drawer-note" role="alert">
            {downloadError}
          </p>
        )}
        {pdfError && view === 'page' && (
          <p className="notice notice-warn drawer-note" role="status">
            {pdfError}. Showing the extracted text instead.
          </p>
        )}
        {page === target.page && (
          <QuoteNotice
            target={target}
            onOpenCited={() => open({ documentId: target.cited.documentId, page: target.cited.page, filename: target.cited.filename })}
          />
        )}
        {showPdf && quote && found === false && quoteStatus(target) !== 'missing' && (
          <p className="notice drawer-note" role="status">
            {findQuote([doc?.pages?.[page - 1] ?? ''], quote) ? (
              <>
                Couldn&apos;t mark the quote on the page image.{' '}
                <button type="button" className="link-btn" onClick={() => setView('text')}>
                  Find it in the text view
                </button>
              </>
            ) : (
              'Couldn’t find the quoted words on this page. Check the citation against the page.'
            )}
          </p>
        )}
        {!doc && !error && <p className="muted drawer-note">Loading…</p>}
        {noSuchPage && (
          <p className="notice notice-warn drawer-note" role="status">
            There&apos;s no page {page}: this document has {total === 1 ? '1 page' : `${total} pages`}.
          </p>
        )}
        {doc &&
          !noSuchPage &&
          (showPdf ? (
            <PdfPage key={doc._id} documentId={doc._id} filename={doc.filename} pageNumber={page} quote={quote} zoom={zoom} onFound={onFound} onError={onPdfError} />
          ) : (
            <TextPage text={doc.pages?.[page - 1] ?? ''} quote={quote} page={page} />
          ))}
        {doc && (
          <div className="drawer-foot">
            <button className="btn btn-ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              ← Previous
            </button>
            {target.quote && target.page && page !== target.page && (
              <button className="btn btn-ghost btn-sm" onClick={() => setPage(target.page)}>
                Back to cited page {target.page}
              </button>
            )}
            <button className="btn btn-ghost" disabled={page >= total} onClick={() => setPage(page + 1)}>
              Next →
            </button>
          </div>
        )}
        {docked && <ResizeHandle dock={dock} />}
      </aside>
    </div>
  );
}

// Small clickable source reference: "witness.pdf p.3"
export function Cite({ c, label }) {
  const { open, active } = useContext(SourceContext);
  if (!c?.documentId) {
    return c?.doc ? <span className="cite cite-dead">{c.doc} p.{c.page}</span> : null;
  }
  const quote = c.quote || c.excerpt || '';
  const showing = active?.documentId === c.documentId && active.page === c.page && (active.quote || '') === quote;
  // What the server's check of the quote found
  const status = quoteStatus(c);
  const info = status && QUOTE_STATUS[status];
  const classes = ['cite', info && info.tone !== 'ok' && `cite-${info.tone}`, showing && 'cite-active'].filter(Boolean).join(' ');
  return (
    <button
      type="button"
      className={classes}
      aria-current={showing ? 'true' : undefined}
      title={[quote && `“${quote}”`, describeQuote(c)].filter(Boolean).join('\n')}
      onClick={() =>
        open({ documentId: c.documentId, page: c.page, quote: c.quote || c.excerpt, filename: c.filename, check: c.check, cited: c.cited, match: c.match })
      }
    >
      {info && (
        <span className="cite-mark" aria-hidden="true">
          {info.icon}
        </span>
      )}
      {label ?? `${c.filename} p.${c.page}`}
      {info && <span className="sr-only"> ({info.label})</span>}
    </button>
  );
}

export function Cites({ list }) {
  if (!list?.length) return null;
  return (
    <span className="cites">
      {list.map((c, i) => (
        <Cite key={i} c={c} />
      ))}
    </span>
  );
}
