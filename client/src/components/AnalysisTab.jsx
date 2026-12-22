import { useEffect, useState } from 'react';
import { Cite, Cites } from './SourceViewer.jsx';
import Spinner, { formatElapsed } from './Spinner.jsx';

export const ANALYSIS_KINDS = ['contradictions', 'legal', 'brief'];
export const ANALYSIS_FIELD = { contradictions: 'contradictions', legal: 'legalMapping', brief: 'brief' };
export const minDocs = (kind) => META[kind].min;

const META = {
  contradictions: {
    title: 'Contradictions',
    intro: 'Finds conflicts between statements and evidence across all documents: times, places, identities, sequence of events.',
    gives: [
      'Each conflict with the clashing quotes side by side, linked to their pages',
      'How serious it is, and an innocent explanation where there is one',
      'What to check next to resolve it',
    ],
    min: 2,
  },
  legal: {
    title: 'Legal mapping',
    intro: 'Breaks each offence into the elements the prosecution must prove and weighs the evidence for each.',
    gives: [
      'Each charge split into its legal elements',
      'For each element: supported, partly supported, unsupported or contradicted, with the evidence',
      'Possible defences, and evidence you would expect but is missing',
    ],
    min: 1,
  },
  brief: {
    title: 'Case brief',
    intro: 'A five-minute summary: parties, key facts, chronology, and the strongest points on each side.',
    gives: [
      'Parties and their roles, key facts and a short chronology',
      "The prosecution's and the defence's strongest points",
      'Open questions and suggested next steps',
    ],
    min: 1,
  },
};

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function Elapsed({ since }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return <span className="tabular">{formatElapsed(now - new Date(since).getTime())}</span>;
}

export default function AnalysisTab({ kind, result, state, runningSince, error, onRun, readyCount, processingCount }) {
  const meta = META[kind];
  const enough = readyCount >= meta.min;
  const running = Boolean(runningSince);

  const runButton = (
    <button className="btn btn-primary" onClick={onRun} disabled={running || !enough}>
      {running ? (
        <>
          <Spinner /> Analysing…
        </>
      ) : result ? (
        'Run again'
      ) : (
        `Run ${meta.title.toLowerCase()}`
      )}
    </button>
  );
  const processingHint = processingCount > 0 && !running && (
    <p className="muted small">
      {plural(processingCount, 'document')} still processing won't be included. You can wait, or run it again later.
    </p>
  );

  // Nothing yet: explain what this produces instead of showing an empty page
  if (!result && !running) {
    return (
      <section className="card intro-card">
        <h2>{meta.title}</h2>
        <p className="muted">{meta.intro}</p>
        <h3 className="small-heading">You'll get</h3>
        <ul className="gives">
          {meta.gives.map((g) => (
            <li key={g}>{g}</li>
          ))}
        </ul>
        {error && <p className="error" role="alert">{error}</p>}
        {enough ? (
          <>
            <div className="intro-run">
              {runButton}
              <span className="muted small">Usually takes 1–3 minutes. You can keep using the other tabs.</span>
            </div>
            {processingHint}
          </>
        ) : (
          <p className="notice">
            {meta.min === 2 ? 'Needs at least two processed documents.' : 'Upload a document on the Documents tab first.'}
          </p>
        )}
      </section>
    );
  }

  return (
    <section>
      <div className="analysis-head">
        <p className="muted">{meta.intro}</p>
        {runButton}
      </div>
      {processingHint}
      {running && (
        <div className="card running-card" role="status">
          <Spinner />
          <div>
            <strong>Claude is reading the whole case file</strong>
            <p className="muted small">
              <Elapsed since={runningSince} /> elapsed · usually 1–3 minutes. You can switch tabs; the result will appear here.
            </p>
          </div>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      {result && (
        <div className={running ? 'dimmed' : undefined}>
          <p className="muted small">
            Generated {new Date(result.generatedAt).toLocaleString()} from {plural(result.documentCount, 'document')}
            {result.corpusMode === 'digest' && ' (using document digests: the full text was too long)'}
          </p>
          {result.stale ? (
            <p className="notice notice-warn">Documents changed while this ran, so it wasn't saved. Run it again for an up-to-date result.</p>
          ) : (
            state === 'outdated' && (
              <p className="notice notice-warn">
                Out of date: documents have been added or reprocessed since this was generated. Run it again to include them.
              </p>
            )
          )}
          {kind === 'contradictions' && <Contradictions r={result} />}
          {kind === 'legal' && <Legal r={result} />}
          {kind === 'brief' && <Brief r={result} />}
          <p className="disclaimer">AI-generated research aid. Check every point against the source documents. Not legal advice.</p>
        </div>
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
