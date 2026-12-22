import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import CaseForm from '../components/CaseForm.jsx';
import DocumentsTab from '../components/DocumentsTab.jsx';
import TimelineTab from '../components/TimelineTab.jsx';
import PeopleTab from '../components/PeopleTab.jsx';
import AnalysisTab, { ANALYSIS_FIELD, ANALYSIS_KINDS, minDocs } from '../components/AnalysisTab.jsx';
import ChatTab from '../components/ChatTab.jsx';
import Menu from '../components/Menu.jsx';
import Spinner from '../components/Spinner.jsx';
import ErrorBoundary from '../components/ErrorBoundary.jsx';
import { SourceProvider } from '../components/SourceViewer.jsx';
import { ReviewContext } from '../components/Review.jsx';
import { reviewKey } from '../lib/reviews.js';

const TABS = [
  { id: 'documents', label: 'Documents' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'people', label: 'People' },
  { id: 'contradictions', label: 'Contradictions' },
  { id: 'legal', label: 'Legal mapping' },
  { id: 'brief', label: 'Brief' },
  { id: 'chat', label: 'Ask' },
];

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export default function CasePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((t) => t.id === params.get('tab')) ? params.get('tab') : 'documents';
  const [c, setCase] = useState(null);
  const [status, setStatus] = useState({});
  const [docs, setDocs] = useState([]);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  // Analyses started from this page: kind -> start time. Kept here, not in the tab, so a run
  // carries on (and stays visible) while you look at other tabs.
  const [runs, setRuns] = useState({});
  const [runErrors, setRunErrors] = useState({});
  // A result that wasn't saved because documents changed mid-run: shown, flagged as stale
  const [unsaved, setUnsaved] = useState({});
  const [reviews, setReviews] = useState([]);
  const tabsRef = useRef(null);

  const select = (tabId, extra = {}) => setParams({ tab: tabId, ...extra }, { replace: true });

  // On narrow screens the tab bar scrolls sideways: keep the selected tab visible
  useEffect(() => {
    const bar = tabsRef.current;
    const active = bar?.querySelector('[aria-selected="true"]');
    if (bar && active) bar.scrollLeft = Math.max(0, active.offsetLeft - bar.offsetLeft - 16);
  }, [tab, c]);

  const refreshCase = useCallback(
    () =>
      api(`/cases/${id}`).then((d) => {
        setCase(d.case);
        setStatus(d.analysisStatus || {});
      }),
    [id]
  );
  const refreshDocs = useCallback(() => api(`/cases/${id}/documents`).then((d) => setDocs(d.documents)), [id]);
  const refreshReviews = useCallback(() => api(`/cases/${id}/reviews`).then((d) => setReviews(d.reviews)), [id]);

  // Reviews move to the new items, or stop matching, whenever an analysis is replaced or dropped
  const generated = ANALYSIS_KINDS.map((k) => c?.analysis?.[ANALYSIS_FIELD[k]]?.generatedAt ?? '').join();
  const hasCase = Boolean(c);
  useEffect(() => {
    if (hasCase) refreshReviews().catch(() => {});
  }, [generated, hasCase, refreshReviews]);

  const reviewValue = useMemo(() => {
    const same = (kind, itemId) => (r) => r.kind === kind && r.itemId === itemId;
    return {
      list: reviews,
      byKey: new Map(reviews.filter((r) => r.current).map((r) => [reviewKey(r.kind, r.itemId), r])),
      async save(kind, itemId, patch) {
        // Show the change at once; on failure, reload what the server has
        setReviews((list) => {
          const old = list.find(same(kind, itemId));
          const next = { kind, itemId, status: null, note: '', current: true, ...old, ...patch };
          const rest = list.filter((r) => !same(kind, itemId)(r));
          return next.status || next.note ? [next, ...rest] : rest;
        });
        try {
          const d = await api(`/cases/${id}/reviews/${kind}/${itemId}`, { method: 'PUT', body: patch });
          setReviews((list) => {
            const rest = list.filter((r) => !same(kind, itemId)(r));
            return d.review ? [d.review, ...rest] : rest;
          });
        } catch (e) {
          refreshReviews().catch(() => {});
          throw e;
        }
      },
      async remove(kind, itemId) {
        await api(`/cases/${id}/reviews/${kind}/${itemId}`, { method: 'DELETE' });
        setReviews((list) => list.filter((r) => !same(kind, itemId)(r)));
      },
    };
  }, [reviews, id, refreshReviews]);

  useEffect(() => {
    Promise.all([refreshCase(), refreshDocs()]).catch((e) => setError(e.message));
  }, [refreshCase, refreshDocs]);

  // Poll while documents are processing, or while an analysis started elsewhere (another tab,
  // or before a reload) is still running on the server
  const processing = docs.filter((d) => d.status === 'processing').length;
  const failed = docs.filter((d) => d.status === 'failed').length;
  const ready = docs.filter((d) => d.status === 'ready');
  const runningElsewhere = ANALYSIS_KINDS.some((k) => status[k]?.runningSince && !runs[k]);
  useEffect(() => {
    if (!processing && !runningElsewhere) return;
    const t = setInterval(() => {
      refreshDocs().then(refreshCase).catch(() => {});
    }, processing ? 3000 : 5000);
    return () => clearInterval(t);
  }, [processing, runningElsewhere, refreshDocs, refreshCase]);

  const runAnalysis = useCallback(
    async (kind) => {
      setRuns((r) => ({ ...r, [kind]: Date.now() }));
      setRunErrors((e) => ({ ...e, [kind]: '' }));
      try {
        const d = await api(`/cases/${id}/analysis/${kind}`, { method: 'POST' });
        setUnsaved((u) => ({ ...u, [kind]: d.result.stale ? d.result : null }));
        await refreshCase();
      } catch (e) {
        setRunErrors((x) => ({ ...x, [kind]: e.message }));
      } finally {
        setRuns(({ [kind]: _, ...rest }) => rest);
      }
    },
    [id, refreshCase]
  );

  const runningSince = (kind) => runs[kind] ?? status[kind]?.runningSince ?? null;
  const toRun = ANALYSIS_KINDS.filter((k) => ready.length >= minDocs(k) && status[k]?.state !== 'current' && !runningSince(k));
  const runningCount = ANALYSIS_KINDS.filter(runningSince).length;

  function runAll() {
    // In parallel: each analysis has its own output schema, so they can't share Claude's
    // prompt cache and running them one after another would only take longer
    toRun.forEach(runAnalysis);
  }

  async function save(values) {
    const d = await api(`/cases/${id}`, { method: 'PATCH', body: values });
    setCase(d.case);
    setEditing(false);
  }

  async function remove() {
    if (!confirm(`Delete "${c.title}" and all its documents? This can't be undone.`)) return;
    try {
      await api(`/cases/${id}`, { method: 'DELETE' });
      navigate('/');
    } catch (e) {
      alert(e.message);
    }
  }

  function onTabKey(e) {
    const i = TABS.findIndex((t) => t.id === tab);
    const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: TABS.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    const t = TABS[(next + TABS.length) % TABS.length];
    select(t.id);
    tabsRef.current?.querySelector(`#tab-${t.id}`)?.focus();
  }

  if (error) return <p className="error">{error}</p>;
  if (!c) return <p className="muted">Loading…</p>;

  function tabStatus(t) {
    if (t.id === 'documents') {
      return (
        <>
          {docs.length > 0 && <span className="count">{docs.length}</span>}
          {processing > 0 && <Spinner />}
          {failed > 0 && <span className="tab-mark tab-mark-bad" aria-hidden="true">!</span>}
          {failed > 0 && <span className="sr-only">({plural(failed, 'document')} failed)</span>}
        </>
      );
    }
    if (!ANALYSIS_KINDS.includes(t.id)) return null;
    if (runningSince(t.id)) return <><Spinner /><span className="sr-only">(running)</span></>;
    if (runErrors[t.id]) return <><span className="tab-mark tab-mark-bad" aria-hidden="true">!</span><span className="sr-only">(failed)</span></>;
    const state = status[t.id]?.state;
    if (state === 'current') return <><span className="tab-mark tab-mark-ok" aria-hidden="true">✓</span><span className="sr-only">(up to date)</span></>;
    if (state === 'outdated') return <><span className="tab-mark tab-mark-warn" aria-hidden="true" title="Out of date">●</span><span className="sr-only">(out of date)</span></>;
    return null;
  }

  return (
    <SourceProvider>
    <ReviewContext.Provider value={reviewValue}>
      {editing ? (
        <div className="card">
          <h2>Edit case</h2>
          <CaseForm initial={c} submitLabel="Save" onSubmit={save} onCancel={() => setEditing(false)} />
        </div>
      ) : (
        <div className="case-head">
          <div className="case-head-main">
            <h1>{c.title}</h1>
            {c.description && <p className="muted">{c.description}</p>}
            {(c.jurisdiction || c.charges || c.sample) && (
              <p className="small tags">
                {c.sample && <span className="tag tag-sample">Sample case</span>}
                {c.jurisdiction && <span className="tag">{c.jurisdiction}</span>}
                {c.charges && <span className="tag">{c.charges}</span>}
              </p>
            )}
          </div>
          <div className="actions">
            {(toRun.length > 0 || runningCount > 0) && (
              <button className="btn btn-primary" onClick={runAll} disabled={runningCount > 0}>
                {runningCount > 0 ? (
                  <>
                    <Spinner /> Running {runningCount === 1 ? '1 analysis' : `${runningCount} analyses`}…
                  </>
                ) : toRun.every((k) => status[k]?.state === 'outdated') ? (
                  'Update analyses'
                ) : (
                  'Run all analyses'
                )}
              </button>
            )}
            <Menu
              label="Case actions"
              items={[
                { label: 'Edit details', onSelect: () => setEditing(true) },
                { label: 'Delete case', onSelect: remove, danger: true },
              ]}
            />
          </div>
        </div>
      )}

      {(processing > 0 || failed > 0) && (
        <p className="case-status small" role="status">
          {processing > 0 && (
            <span>
              <Spinner /> Processing {plural(processing, 'document')}. Results update when they finish.
            </span>
          )}
          {failed > 0 && (
            <button type="button" className="link-btn danger" onClick={() => select('documents')}>
              {plural(failed, 'document')} couldn't be read
            </button>
          )}
        </p>
      )}

      <nav className="tabs" role="tablist" aria-label="Case sections" ref={tabsRef} onKeyDown={onTabKey}>
        {TABS.map((t) => (
          <button
            key={t.id}
            id={`tab-${t.id}`}
            role="tab"
            aria-selected={tab === t.id}
            aria-controls="tab-panel"
            tabIndex={tab === t.id ? 0 : -1}
            className={tab === t.id ? 'tab active' : 'tab'}
            onClick={() => select(t.id)}
          >
            {t.label}
            {tabStatus(t)}
          </button>
        ))}
      </nav>

      <div id="tab-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        <ErrorBoundary resetKey={tab}>
        {tab === 'documents' && <DocumentsTab caseId={id} docs={docs} setDocs={setDocs} refresh={() => refreshDocs().then(refreshCase)} />}
        {tab === 'timeline' && (
          <TimelineTab
            caseId={id}
            readyCount={ready.length}
            docsKey={ready.map((d) => d._id + d.updatedAt).join()}
            filter={params.get('q') || ''}
            onFilter={(q) => select('timeline', q ? { q } : {})}
          />
        )}
        {tab === 'people' && (
          <PeopleTab
            caseId={id}
            readyCount={ready.length}
            docsKey={ready.map((d) => d._id + d.updatedAt).join()}
            onShowTimeline={(name) => select('timeline', { q: name })}
          />
        )}
        {ANALYSIS_KINDS.includes(tab) && (
          <AnalysisTab
            key={tab}
            kind={tab}
            result={unsaved[tab] || c.analysis?.[ANALYSIS_FIELD[tab]]}
            state={status[tab]?.state}
            runningSince={runningSince(tab)}
            error={runErrors[tab]}
            onRun={() => runAnalysis(tab)}
            readyCount={ready.length}
            processingCount={processing}
          />
        )}
        {tab === 'chat' && <ChatTab caseId={id} readyCount={ready.length} />}
        </ErrorBoundary>
      </div>
    </ReviewContext.Provider>
    </SourceProvider>
  );
}
