import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useOpenSource } from './SourceViewer.jsx';
import { matches } from './TimelineTab.jsx';

const ROLE_ORDER = ['accused', 'suspect', 'victim', 'deceased', 'complainant', 'informant', 'eyewitness', 'witness'];
const roleRank = (p) => Math.min(...p.roles.map((r) => (ROLE_ORDER.includes(r) ? ROLE_ORDER.indexOf(r) : 99)), 99);

export default function PeopleTab({ caseId, readyCount, docsKey, onShowTimeline }) {
  const [people, setPeople] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');
  const openSource = useOpenSource();

  useEffect(() => {
    api(`/cases/${caseId}/people`)
      .then((d) => setPeople(d.people))
      .catch((e) => setError(e.message));
  }, [caseId, docsKey]);

  if (error) return <p className="error">{error}</p>;
  if (!readyCount) return <p className="muted center pad">Upload documents to see the people named in them.</p>;
  if (!people) return <p className="muted">Loading…</p>;
  if (!people.length) return <p className="muted center pad">No people were identified in the documents.</p>;

  // Key players first (accused, victim, witnesses), then by how often they come up
  const sorted = [...people].sort((a, b) => roleRank(a) - roleRank(b));
  const shown = filter.trim() ? sorted.filter((p) => matches([p.name, p.roles.join(' '), p.description].join(' '), filter)) : sorted;

  return (
    <section>
      <div className="toolbar">
        <input
          type="search"
          placeholder="Filter by name or role…"
          aria-label="Filter people"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <span className="muted small">
          {shown.length} of {people.length} people across {readyCount} document{readyCount === 1 ? '' : 's'}
        </span>
      </div>
      <ul className="people-grid plain">
        {shown.map((p) => (
          <li key={p.key} className="card person">
            <div className="person-head">
              <h3>{p.name}</h3>
              {p.roles.length > 0 && (
                <span className="tags">
                  {p.roles.map((r) => (
                    <span key={r} className={`tag role${/accused|suspect/.test(r) ? ' role-accused' : /victim|deceased/.test(r) ? ' role-victim' : ''}`}>
                      {r}
                    </span>
                  ))}
                </span>
              )}
            </div>
            {p.description && <p className="small">{p.description}</p>}
            <p className="muted small person-docs">
              Named in
              {p.documents.map((d) => (
                <button key={d.documentId} type="button" className="cite" onClick={() => openSource({ documentId: d.documentId, page: 1, filename: d.filename })}>
                  {d.filename}
                </button>
              ))}
            </p>
            {p.eventCount > 0 && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onShowTimeline(p.name)}>
                {p.eventCount} event{p.eventCount === 1 ? '' : 's'} on the timeline →
              </button>
            )}
          </li>
        ))}
      </ul>
      {shown.length === 0 && <p className="muted center pad">Nobody matches "{filter}".</p>}
    </section>
  );
}
