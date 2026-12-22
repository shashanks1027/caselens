import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import CaseForm from '../components/CaseForm.jsx';

const fmt = (d) => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

export default function CasesPage() {
  const [cases, setCases] = useState(null);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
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

  return (
    <>
      <div className="page-head">
        <h1>Cases</h1>
        {!creating && (
          <button className="btn btn-primary" onClick={() => setCreating(true)}>
            New case
          </button>
        )}
      </div>

      {creating && (
        <div className="card">
          <h2>New case</h2>
          <CaseForm submitLabel="Create case" onSubmit={create} onCancel={() => setCreating(false)} />
        </div>
      )}

      {error && <p className="error">{error}</p>}
      {cases === null && !error && <p className="muted">Loading…</p>}
      {cases?.length === 0 && !creating && (
        <div className="empty">
          <h2>No cases yet</h2>
          <p className="muted">Create a case, upload its statements and reports, and CaseLens will build the timeline and analysis.</p>
          <button className="btn btn-primary" onClick={() => setCreating(true)}>
            Create your first case
          </button>
        </div>
      )}

      <div className="case-grid">
        {cases?.map((c) => (
          <Link key={c._id} to={`/cases/${c._id}`} className="card case-card">
            <h3>{c.title}</h3>
            {c.description && <p className="muted clamp">{c.description}</p>}
            <div className="case-meta">
              <span>{c.documentCount} document{c.documentCount === 1 ? '' : 's'}</span>
              <span>Updated {fmt(c.updatedAt)}</span>
            </div>
          </Link>
        ))}
      </div>
    </>
  );
}
