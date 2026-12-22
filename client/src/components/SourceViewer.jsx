import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { api } from '../api.js';
import { closeAllPdfs, downloadOriginal } from '../lib/pdf.js';
import { findQuote } from '../lib/quote.js';
import PdfPage from './PdfPage.jsx';

const SourceContext = createContext(() => {});
export const useOpenSource = () => useContext(SourceContext);

// Opens a side panel showing the cited page, with the quote highlighted when it can be found
export function SourceProvider({ children }) {
  const [target, setTarget] = useState(null);
  const open = useCallback((t) => setTarget(t), []);
  return (
    <SourceContext.Provider value={open}>
      {children}
      {target && <SourcePanel target={target} onClose={() => setTarget(null)} />}
    </SourceContext.Provider>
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
        <>
          {text.slice(0, match[0].start)}
          <mark>{text.slice(match[0].start, match[0].end)}</mark>
          {text.slice(match[0].end)}
        </>
      ) : (
        text
      )}
    </div>
  );
}

function SourcePanel({ target, onClose }) {
  const [doc, setDoc] = useState(docCache.get(target.documentId) || null);
  const [page, setPage] = useState(target.page || 1);
  const [error, setError] = useState('');
  const [view, setViewState] = useState(readView);
  const [zoom, setZoom] = useState(1);
  const [pdfError, setPdfError] = useState('');
  const [found, setFound] = useState(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const panelRef = useRef(null);
  const closeRef = useRef(null);
  const titleId = useId();

  const setView = (v) => {
    setViewState(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* not remembered; fine */
    }
  };

  // Move focus into the panel, and give it back to whatever opened it on close
  useEffect(() => {
    const opener = document.activeElement;
    closeRef.current?.focus();
    return () => opener?.focus?.();
  }, []);

  useEffect(() => {
    setPage(target.page || 1);
    setPdfError('');
    setZoom(1);
    if (docCache.has(target.documentId)) return setDoc(docCache.get(target.documentId));
    setDoc(null);
    api(`/documents/${target.documentId}`)
      .then((d) => {
        docCache.set(target.documentId, d.document);
        setDoc(d.document);
      })
      .catch((e) => setError(e.message));
  }, [target]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
      // Keep Tab inside the panel while it's open
      if (e.key === 'Tab' && panelRef.current) {
        const els = [...panelRef.current.querySelectorAll('button:not(:disabled), [href], [tabindex]:not([tabindex="-1"])')];
        if (!els.length) return;
        const [first, last] = [els[0], els.at(-1)];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        } else if (!panelRef.current.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const onFound = useCallback((f) => setFound(f), []);
  const onPdfError = useCallback((msg) => setPdfError((msg || 'Could not display the original PDF').replace(/[.\s]+$/, '')), []);
  useEffect(() => setFound(null), [page, target]);

  const total = doc?.pageCount || doc?.pages?.length || 0;
  const quote = page === target.page ? target.quote : null;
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

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside
        ref={panelRef}
        className={`drawer ${showPdf ? 'drawer-wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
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
        {showPdf && quote && found === false && (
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
        {doc &&
          (showPdf ? (
            <PdfPage documentId={doc._id} filename={doc.filename} pageNumber={page} quote={quote} zoom={zoom} onFound={onFound} onError={onPdfError} />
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
      </aside>
    </div>
  );
}

// Small clickable source reference: "witness.pdf p.3"
export function Cite({ c, label }) {
  const open = useOpenSource();
  if (!c?.documentId) {
    return c?.doc ? <span className="cite cite-dead">{c.doc} p.{c.page}</span> : null;
  }
  return (
    <button
      type="button"
      className="cite"
      title={c.quote || c.excerpt || ''}
      onClick={() => open({ documentId: c.documentId, page: c.page, quote: c.quote || c.excerpt, filename: c.filename })}
    >
      {label ?? `${c.filename} p.${c.page}`}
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
