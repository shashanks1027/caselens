import { useRef, useState } from 'react';
import { api } from '../api.js';
import { useOpenSource } from './SourceViewer.jsx';

const size = (b) => (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const STATUS = { processing: 'Processing…', ready: 'Ready', failed: 'Failed' };

export default function DocumentsTab({ caseId, docs, setDocs, refresh }) {
  const input = useRef(null);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null);
  const openSource = useOpenSource();

  async function upload(fileList) {
    const files = [...fileList];
    if (!files.length) return;
    const form = new FormData();
    files.forEach((f) => form.append('files', f));
    setBusy(true);
    setError('');
    try {
      const d = await api(`/cases/${caseId}/documents`, { method: 'POST', form });
      setDocs((prev) => [...prev, ...d.documents]);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  async function act(fn) {
    setError('');
    try {
      await fn();
      await refresh();
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <section>
      <div
        className={`dropzone${drag ? ' drag' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          upload(e.dataTransfer.files);
        }}
        onClick={() => input.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && input.current?.click()}
      >
        <input ref={input} type="file" accept=".pdf,.txt,application/pdf,text/plain" multiple hidden onChange={(e) => upload(e.target.files)} />
        <strong>{busy ? 'Uploading…' : 'Drop PDFs or text files here, or click to choose'}</strong>
        <span className="muted small">Up to 10 files at once, 15 MB each. Scanned PDFs need OCR first.</span>
      </div>
      {error && <p className="error" role="alert">{error}</p>}

      {docs.length === 0 ? (
        <p className="muted center pad">No documents yet. Upload witness statements, police reports, forensic reports, charge sheets…</p>
      ) : (
        <ul className="doc-list">
          {docs.map((d) => (
            <li key={d._id} className="card doc">
              <div className="doc-row">
                <button className="doc-name" onClick={() => setOpen(open === d._id ? null : d._id)} aria-expanded={open === d._id}>
                  <span className="doc-title">{d.extraction?.title || d.filename}</span>
                  <span className="muted small">
                    {d.filename} · {d.pageCount} page{d.pageCount === 1 ? '' : 's'} · {size(d.size)}
                    {d.extraction?.documentType && ` · ${d.extraction.documentType}`}
                  </span>
                </button>
                <span className={`badge badge-${d.status}`}>{STATUS[d.status]}</span>
                <div className="doc-actions">
                  <button className="btn btn-ghost btn-sm" onClick={() => openSource({ documentId: d._id, page: 1, filename: d.filename })}>
                    View
                  </button>
                  {d.status !== 'processing' && (
                    <button className="btn btn-ghost btn-sm" onClick={() => act(() => api(`/documents/${d._id}/reprocess`, { method: 'POST' }))}>
                      Re-run
                    </button>
                  )}
                  <button
                    className="btn btn-ghost btn-sm danger"
                    onClick={() => confirm(`Remove ${d.filename}?`) && act(() => api(`/documents/${d._id}`, { method: 'DELETE' }))}
                  >
                    Remove
                  </button>
                </div>
              </div>
              {d.status === 'failed' && <p className="error small">{d.error}</p>}
              {open === d._id && d.extraction && <Extraction x={d.extraction} doc={d} />}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Extraction({ x, doc }) {
  const openSource = useOpenSource();
  const go = (page, quote) => openSource({ documentId: doc._id, page, quote, filename: doc.filename });
  return (
    <div className="extraction">
      <p>{x.summary}</p>
      {x.people?.length > 0 && (
        <>
          <h4>People</h4>
          <ul className="plain">
            {x.people.map((p, i) => (
              <li key={i}>
                <strong>{p.name}</strong> <span className="muted">({p.role})</span> — {p.description}
              </li>
            ))}
          </ul>
        </>
      )}
      {x.statements?.length > 0 && (
        <>
          <h4>Key statements</h4>
          <ul className="plain">
            {x.statements.slice(0, 12).map((s, i) => (
              <li key={i}>
                <strong>{s.speaker}:</strong> {s.claim}{' '}
                <button className="cite" onClick={() => go(s.page, s.quote)}>p.{s.page}</button>
              </li>
            ))}
          </ul>
        </>
      )}
      {x.evidence?.length > 0 && (
        <>
          <h4>Evidence mentioned</h4>
          <ul className="plain">
            {x.evidence.map((e, i) => (
              <li key={i}>
                <strong>{e.item}</strong> — {e.description} <button className="cite" onClick={() => go(e.page)}>p.{e.page}</button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
