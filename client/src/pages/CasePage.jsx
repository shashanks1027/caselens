import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import CaseForm from '../components/CaseForm.jsx';
import DocumentsTab from '../components/DocumentsTab.jsx';
import TimelineTab from '../components/TimelineTab.jsx';
import AnalysisTab from '../components/AnalysisTab.jsx';
import ChatTab from '../components/ChatTab.jsx';
import { SourceProvider } from '../components/SourceViewer.jsx';

const TABS = [
  { id: 'documents', label: 'Documents' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'contradictions', label: 'Contradictions' },
  { id: 'legal', label: 'Legal mapping' },
  { id: 'brief', label: 'Brief' },
  { id: 'chat', label: 'Ask' },
];

export default function CasePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((t) => t.id === params.get('tab')) ? params.get('tab') : 'documents';
  const [c, setCase] = useState(null);
  const [docs, setDocs] = useState([]);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const tabsRef = useRef(null);

  // On narrow screens the tab bar scrolls sideways: keep the selected tab visible
  useEffect(() => {
    const bar = tabsRef.current;
    const active = bar?.querySelector('.active');
    if (bar && active) bar.scrollLeft = Math.max(0, active.offsetLeft - bar.offsetLeft - 16);
  }, [tab, c]);

  const refreshCase = useCallback(() => api(`/cases/${id}`).then((d) => setCase(d.case)), [id]);
  const refreshDocs = useCallback(() => api(`/cases/${id}/documents`).then((d) => setDocs(d.documents)), [id]);

  useEffect(() => {
    Promise.all([refreshCase(), refreshDocs()]).catch((e) => setError(e.message));
  }, [refreshCase, refreshDocs]);

  // While anything is processing, poll; when it finishes the cached analyses were cleared server-side
  const processing = docs.some((d) => d.status === 'processing');
  useEffect(() => {
    if (!processing) return;
    const t = setInterval(() => {
      refreshDocs().then(refreshCase).catch(() => {});
    }, 3000);
    return () => clearInterval(t);
  }, [processing, refreshDocs, refreshCase]);

  async function save(values) {
    const d = await api(`/cases/${id}`, { method: 'PATCH', body: values });
    setCase(d.case);
    setEditing(false);
  }

  async function remove() {
    if (!confirm(`Delete "${c.title}" and all its documents? This can't be undone.`)) return;
    await api(`/cases/${id}`, { method: 'DELETE' });
    navigate('/');
  }

  if (error) return <p className="error">{error}</p>;
  if (!c) return <p className="muted">Loading…</p>;

  const ready = docs.filter((d) => d.status === 'ready');

  return (
    <SourceProvider>
      {editing ? (
        <div className="card">
          <h2>Edit case</h2>
          <CaseForm initial={c} submitLabel="Save" onSubmit={save} onCancel={() => setEditing(false)} />
        </div>
      ) : (
        <div className="case-head">
          <div>
            <h1>{c.title}</h1>
            {c.description && <p className="muted">{c.description}</p>}
            {(c.jurisdiction || c.charges) && (
              <p className="small tags">
                {c.jurisdiction && <span className="tag">{c.jurisdiction}</span>}
                {c.charges && <span className="tag">{c.charges}</span>}
              </p>
            )}
          </div>
          <div className="actions">
            <button className="btn btn-ghost" onClick={() => setEditing(true)}>
              Edit
            </button>
            <button className="btn btn-ghost danger" onClick={remove}>
              Delete
            </button>
          </div>
        </div>
      )}

      <nav className="tabs" role="tablist" ref={tabsRef}>
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            className={tab === t.id ? 'tab active' : 'tab'}
            onClick={() => setParams({ tab: t.id }, { replace: true })}
          >
            {t.label}
            {t.id === 'documents' && docs.length > 0 && <span className="count">{docs.length}</span>}
          </button>
        ))}
      </nav>

      {processing && tab !== 'documents' && (
        <p className="notice">Some documents are still being processed. Results will update when they finish.</p>
      )}

      {tab === 'documents' && <DocumentsTab caseId={id} docs={docs} setDocs={setDocs} refresh={() => refreshDocs().then(refreshCase)} />}
      {tab === 'timeline' && <TimelineTab caseId={id} readyCount={ready.length} docsKey={ready.map((d) => d._id + d.updatedAt).join()} />}
      {['contradictions', 'legal', 'brief'].includes(tab) && (
        <AnalysisTab key={tab} kind={tab} caseData={c} readyCount={ready.length} onResult={refreshCase} />
      )}
      {tab === 'chat' && <ChatTab caseId={id} readyCount={ready.length} />}
    </SourceProvider>
  );
}
