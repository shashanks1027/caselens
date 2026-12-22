import { useState } from 'react';
import { api } from '../api.js';
import { Cite, Cites } from './SourceViewer.jsx';

const META = {
  contradictions: {
    field: 'contradictions',
    title: 'Contradictions',
    intro: 'Finds conflicts between statements and evidence across all documents: times, places, identities, sequence of events.',
    min: 2,
  },
  legal: {
    field: 'legalMapping',
    title: 'Legal mapping',
    intro: 'Breaks each offence into the elements the prosecution must prove and weighs the evidence for each.',
    min: 1,
  },
  brief: {
    field: 'brief',
    title: 'Case brief',
    intro: 'A five-minute summary: parties, key facts, chronology, and the strongest points on each side.',
    min: 1,
  },
};

export default function AnalysisTab({ kind, caseData, readyCount, onResult }) {
  const meta = META[kind];
  const [fresh, setFresh] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const result = fresh || caseData.analysis?.[meta.field];

  async function run() {
    setBusy(true);
    setError('');
    try {
      const d = await api(`/cases/${caseData._id}/analysis/${kind}`, { method: 'POST' });
      setFresh(d.result);
      onResult();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const enough = readyCount >= meta.min;
  return (
    <section>
      <div className="analysis-head">
        <p className="muted">{meta.intro}</p>
        <button className="btn btn-primary" onClick={run} disabled={busy || !enough}>
          {busy ? 'Analysing…' : result ? 'Run again' : `Run ${meta.title.toLowerCase()}`}
        </button>
      </div>
      {!enough && (
        <p className="notice">{meta.min === 2 ? 'Needs at least two processed documents.' : 'Upload and process a document first.'}</p>
      )}
      {busy && <p className="notice">Claude is reading the whole case file. This usually takes one to three minutes.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {result && (
        <>
          <p className="muted small">
            Generated {new Date(result.generatedAt).toLocaleString()} from {result.documentCount} document{result.documentCount === 1 ? '' : 's'}
            {result.corpusMode === 'digest' && ' (using document digests: the full text was too long)'}
          </p>
          {result.stale && <p className="notice">Documents changed while this ran, so it wasn't saved. Run it again for an up-to-date result.</p>}
          {kind === 'contradictions' && <Contradictions r={result} />}
          {kind === 'legal' && <Legal r={result} />}
          {kind === 'brief' && <Brief r={result} />}
          <p className="disclaimer">AI-generated research aid. Check every point against the source documents. Not legal advice.</p>
        </>
      )}
    </section>
  );
}

function Contradictions({ r }) {
  return (
    <>
      <p className="lead-sm">{r.summary}</p>
      {r.contradictions.length === 0 && <p className="muted">No material contradictions found.</p>}
      {r.contradictions.map((c, i) => (
        <article key={i} className="card finding">
          <header>
            <span className={`badge sev-${c.severity}`}>{c.severity}</span>
            <span className="muted small">{c.category}</span>
            <h3>{c.title}</h3>
          </header>
          <p>{c.explanation}</p>
          <div className="versus">
            {c.statements.map((s, j) => (
              <blockquote key={j}>
                <p>“{s.quote}”</p>
                <footer>
                  {s.speaker} · <Cite c={s} />
                </footer>
              </blockquote>
            ))}
          </div>
          {c.possibleReconciliation && (
            <p className="small"><strong>Possible explanation:</strong> {c.possibleReconciliation}</p>
          )}
          <p className="small"><strong>Follow up:</strong> {c.followUp}</p>
        </article>
      ))}
    </>
  );
}

const STATUS_CLASS = { supported: 'ok', 'partially supported': 'partial', unsupported: 'missing', contradicted: 'bad' };

function Legal({ r }) {
  return (
    <>
      <p className="small"><strong>Jurisdiction:</strong> {r.jurisdictionAssumed}</p>
      {r.offences.map((o, i) => (
        <article key={i} className="card">
          <h3>{o.offence}</h3>
          <p className="muted small">{o.basis}</p>
          <div className="elements">
            {o.elements.map((e, j) => (
              <div key={j} className="element">
                <div className="element-head">
                  <span className={`status status-${STATUS_CLASS[e.status] || 'missing'}`}>{e.status}</span>
                  <strong>{e.element}</strong>
                </div>
                <p className="small">{e.analysis}</p>
                <Cites list={e.evidence} />
              </div>
            ))}
          </div>
          <p><strong>Assessment:</strong> {o.assessment}</p>
        </article>
      ))}
      {r.defences?.length > 0 && (
        <article className="card">
          <h3>Possible defences</h3>
          {r.defences.map((d, i) => (
            <div key={i} className="element">
              <strong>{d.defence}</strong>
              <p className="small">{d.analysis}</p>
              <Cites list={d.evidence} />
            </div>
          ))}
        </article>
      )}
      {r.evidentiaryGaps?.length > 0 && (
        <article className="card">
          <h3>Evidence you'd expect but is missing</h3>
          <ul>{r.evidentiaryGaps.map((g, i) => <li key={i}>{g}</li>)}</ul>
        </article>
      )}
    </>
  );
}

function Points({ title, list }) {
  if (!list?.length) return null;
  return (
    <>
      <h3>{title}</h3>
      <ul className="points">
        {list.map((p, i) => (
          <li key={i}>
            {p.point} <Cites list={p.citations} />
          </li>
        ))}
      </ul>
    </>
  );
}

function Brief({ r }) {
  return (
    <article className="card brief">
      <h2>{r.caption}</h2>
      <p>{r.overview}</p>
      {r.parties?.length > 0 && (
        <>
          <h3>Parties</h3>
          <table className="table">
            <tbody>
              {r.parties.map((p, i) => (
                <tr key={i}>
                  <td><strong>{p.name}</strong></td>
                  <td className="muted">{p.role}</td>
                  <td>{p.notes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <Points title="Key facts" list={r.keyFacts} />
      {r.chronology?.length > 0 && (
        <>
          <h3>Chronology</h3>
          <ul className="points">
            {r.chronology.map((c, i) => (
              <li key={i}>
                <strong>{c.date}</strong> — {c.event} <Cites list={c.citations} />
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="two-col">
        <div><Points title="Prosecution's strongest points" list={r.prosecutionPoints} /></div>
        <div><Points title="Defence's strongest points" list={r.defencePoints} /></div>
      </div>
      {r.openQuestions?.length > 0 && (
        <>
          <h3>Open questions</h3>
          <ul>{r.openQuestions.map((q, i) => <li key={i}>{q}</li>)}</ul>
        </>
      )}
      {r.nextSteps?.length > 0 && (
        <>
          <h3>Next steps</h3>
          <ol>{r.nextSteps.map((q, i) => <li key={i}>{q}</li>)}</ol>
        </>
      )}
      <button className="btn btn-ghost no-print" onClick={() => window.print()}>Print or save as PDF</button>
    </article>
  );
}
