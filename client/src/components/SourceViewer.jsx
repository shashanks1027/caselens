import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { api } from '../api.js';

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

function highlight(text, quote) {
  if (!quote) return text;
  const norm = (s) => s.replace(/\s+/g, ' ').trim().toLowerCase();
  const q = norm(quote).slice(0, 120);
  if (q.length < 4) return text;
  // Map positions in the whitespace-collapsed text back to the original
  const map = [];
  let flat = '';
  for (let i = 0; i < text.length; i++) {
    if (/\s/.test(text[i])) {
      if (flat.endsWith(' ')) continue;
      flat += ' ';
    } else flat += text[i].toLowerCase();
    map.push(i);
  }
  const at = flat.indexOf(q);
  if (at < 0) return text;
  const start = map[at];
  const end = map[Math.min(at + norm(quote).length, map.length) - 1] + 1;
  return (
    <>
      {text.slice(0, start)}
      <mark>{text.slice(start, end)}</mark>
      {text.slice(end)}
    </>
  );
}

function SourcePanel({ target, onClose }) {
  const [doc, setDoc] = useState(docCache.get(target.documentId) || null);
  const [page, setPage] = useState(target.page || 1);
  const [error, setError] = useState('');
  const markRef = useRef(null);
  const panelRef = useRef(null);
  const closeRef = useRef(null);
  const titleId = useId();

  // Move focus into the panel, and give it back to whatever opened it on close
  useEffect(() => {
    const opener = document.activeElement;
    closeRef.current?.focus();
    return () => opener?.focus?.();
  }, []);

  useEffect(() => {
    setPage(target.page || 1);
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

  useEffect(() => {
    markRef.current?.querySelector('mark')?.scrollIntoView({ block: 'center' });
  }, [doc, page]);

  const total = doc?.pages?.length || 0;
  const text = doc?.pages?.[page - 1] ?? '';

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside
        ref={panelRef}
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="drawer-head">
          <div>
            <strong id={titleId}>{doc?.filename || target.filename || 'Document'}</strong>
            {total > 0 && <div className="muted small" aria-live="polite">Page {page} of {total}</div>}
          </div>
          <button ref={closeRef} className="btn btn-ghost" onClick={onClose} aria-label="Close source">
            ✕
          </button>
        </div>
        {error && <p className="error">{error}</p>}
        {!doc && !error && <p className="muted">Loading…</p>}
        {doc && (
          <>
            <div className="page-text" ref={markRef} tabIndex={0} aria-label={`Text of page ${page}`}>
              {text ? highlight(text, page === target.page ? target.quote : null) : <span className="muted">No text on this page.</span>}
            </div>
            <div className="drawer-foot">
              <button className="btn btn-ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                ← Previous
              </button>
              <button className="btn btn-ghost" disabled={page >= total} onClick={() => setPage(page + 1)}>
                Next →
              </button>
            </div>
          </>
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
