import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import CaseForm from '../components/CaseForm.jsx';
import Spinner from '../components/Spinner.jsx';
import { matches } from '../components/TimelineTab.jsx';

const fmt = (d) => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

const ANALYSES = [
  ['contradictions', 'Contradictions'],
  ['legal', 'Legal'],
  ['brief', 'Brief'],
];
const STATE = {
  current: { mark: '✓', label: 'up to date' },
  outdated: { mark: '●', label: 'out of date' },
  running: { mark: '…', label: 'running' },
  none: { mark: '○', label: 'not run yet' },
};

function CaseCard({ c }) {
  const docs = c.documents || { ready: c.documentCount, processing: 0, failed: 0 };
  return (
    <Link to={`/cases/${c._id}`} className="card case-card">
      <div className="case-card-title">
        <h3>{c.title}</h3>
        {c.sample && <span className="tag tag-sample">Sample</span>}
      </div>
      {c.description && <p className="muted clamp">{c.description}</p>}
      {c.charges && <p className="small case-charges">{c.charges}</p>}
      <div className="case-docs small">
        <span>
          {c.documentCount} document{c.documentCount === 1 ? '' : 's'}
        </span>
        {docs.processing > 0 && (
          <span className="info">
            <Spinner /> {docs.processing} processing
          </span>
        )}
        {docs.failed > 0 && <span className="danger">{docs.failed} failed</span>}
      </div>
      {c.analyses && (
        <ul className="analysis-chips plain" aria-label="Analyses">
          {ANALYSES.map(([kind, label]) => {
            const state = c.analyses[kind] || 'none';
            return (
              <li key={kind} className={`chip chip-${state}`} title={`${label}: ${STATE[state].label}`}>
                <span aria-hidden="true">{STATE[state].mark}</span> {label}
                <span className="sr-only">: {STATE[state].label}</span>
              </li>
            );
          })}
        </ul>
      )}
      <div className="case-meta">
        <span>{c.jurisdiction}</span>
        <span>Updated {fmt(c.updatedAt)}</span>
      </div>
    </Link>
  );
}

export default function CasesPage() {
  const [cases, setCases] = useState(null);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [loadingSample, setLoadingSample] = useState(false);
  const [filter, setFilter] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    api('/cases')
      .then((d) => setCases(d.cases))
      .catch((e) => setError(e.message));
  }, []);

  async function create(values) {
    const d = await api('/cases', { method: 'POST', body: values });
    navigate(`/cases/${d.case._id}`);
  }

  async function openSample() {
    setLoadingSample(true);
    setError('');
    try {
      const d = await api('/cases/sample', { method: 'POST' });
      navigate(`/cases/${d.case._id}?tab=contradictions`);
    } catch (e) {
      setError(e.message);
      setLoadingSample(false);
    }
  }

  const hasSample = cases?.some((c) => c.sample);
  const sampleButton = (cls) => (
    <button className={cls} onClick={openSample} disabled={loadingSample}>
      {loadingSample ? 'Loading sample…' : 'Explore a sample case'}
    </button>
  );

  const shown = cases && filter.trim()
    ? cases.filter((c) => matches([c.title, c.description, c.charges, c.jurisdiction].join(' '), filter))
    : cases;

  return (
    <>
      <div className="page-head">
        <h1>Cases</h1>
        {!creating && (
          <div className="actions">
            {cases?.length > 0 && !hasSample && sampleButton('btn btn-ghost')}
            <button className="btn btn-primary" onClick={() => setCreating(true)}>
              New case
            </button>
          </div>
        )}
      </div>

      {creating && (
        <div className="card">
          <h2>New case</h2>
          <CaseForm submitLabel="Create case" onSubmit={create} onCancel={() => setCreating(false)} />
        </div>
      )}

      {error && <p className="error" role="alert">{error}</p>}
      {cases === null && !error && <p className="muted">Loading…</p>}
      {cases?.length === 0 && !creating && (
        <div className="empty">
          <h2>No cases yet</h2>
          <p className="muted">
            Create a case, upload its statements and reports, and CaseLens will build the timeline and analysis.
            <br />
            Or open a fictional sample case that's already analysed, to see what you'll get.
          </p>
          <div className="actions center-actions">
            <button className="btn btn-primary" onClick={() => setCreating(true)}>
              Create your first case
            </button>
            {sampleButton('btn btn-ghost')}
          </div>
        </div>
      )}

      {cases?.length > 3 && (
        <div className="toolbar">
          <input
            type="search"
            placeholder="Search cases by title, charge, description…"
            aria-label="Search cases"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          {filter && (
            <span className="muted small">
              {shown.length} of {cases.length} cases
            </span>
          )}
        </div>
      )}

      <div className="case-grid">
        {shown?.map((c) => (
          <CaseCard key={c._id} c={c} />
        ))}
      </div>
      {filter && shown?.length === 0 && <p className="muted center pad">No cases match "{filter}".</p>}
    </>
  );
}
