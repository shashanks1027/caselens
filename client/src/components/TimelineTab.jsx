import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Cite } from './SourceViewer.jsx';

function formatDate(date) {
  if (!date) return 'Date unknown';
  const parts = date.split('-');
  const d = new Date(Date.UTC(+parts[0], (+parts[1] || 1) - 1, +parts[2] || 1));
  if (Number.isNaN(d.getTime())) return date;
  const opts = { timeZone: 'UTC', year: 'numeric', ...(parts[1] && { month: 'long' }), ...(parts[2] && { day: 'numeric', weekday: 'short' }) };
  return d.toLocaleDateString(undefined, opts);
}

export default function TimelineTab({ caseId, readyCount, docsKey }) {
  const [events, setEvents] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');

  useEffect(() => {
    api(`/cases/${caseId}/timeline`)
      .then((d) => setEvents(d.events))
      .catch((e) => setError(e.message));
  }, [caseId, docsKey]);

  if (error) return <p className="error">{error}</p>;
  if (!readyCount) return <p className="muted center pad">Upload documents to build the timeline.</p>;
  if (!events) return <p className="muted">Loading…</p>;
  if (!events.length) return <p className="muted center pad">No dated events were found in the documents.</p>;

  const q = filter.trim().toLowerCase();
  const shown = q
    ? events.filter((e) => [e.description, e.location, e.source, e.filename, ...(e.people || [])].join(' ').toLowerCase().includes(q))
    : events;

  // Group consecutive events on the same date
  const groups = [];
  for (const e of shown) {
    const last = groups.at(-1);
    if (last && last.date === e.date) last.items.push(e);
    else groups.push({ date: e.date, items: [e] });
  }

  return (
    <section>
      <div className="toolbar">
        <input type="search" placeholder="Filter by person, place, word…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <span className="muted small">
          {shown.length} of {events.length} events from {readyCount} document{readyCount === 1 ? '' : 's'}
        </span>
      </div>
      <ol className="timeline">
        {groups.map((g, i) => (
          <li key={i} className="tl-group">
            <div className="tl-date">{formatDate(g.date)}</div>
            <ul className="plain">
              {g.items.map((e, j) => (
                <li key={j} className="tl-item">
                  <div className="tl-time">{e.time || ''}{e.approximate && <span className="approx" title="Approximate">≈</span>}</div>
                  <div className="tl-body">
                    <p>{e.description}</p>
                    <p className="muted small">
                      {e.location && <>{e.location} · </>}
                      According to {e.source || 'the document'} · <Cite c={e} />
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </section>
  );
}
