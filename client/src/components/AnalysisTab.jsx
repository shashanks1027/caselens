import { useContext, useEffect, useMemo, useState } from 'react';
import { Cite, Cites } from './SourceViewer.jsx';
import Spinner, { formatElapsed } from './Spinner.jsx';
import { EarlierReviews, ReviewContext, ReviewControls, ReviewScope, ReviewSummary, isShown, useFiltering, useReviewClass, useVisible } from './Review.jsx';
import { QuoteSummary } from './QuoteCheck.jsx';
import { itemsOf } from '../lib/reviews.js';
import { hasQuoteIssue } from '../lib/citations.js';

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
  const reviews = useContext(ReviewContext);
  const [filter, setFilterState] = useState('all');
  // Items reviewed since the filter was picked: they stay in view until it changes
  const [touched, setTouched] = useState(() => new Set());
  const setFilter = (f) => {
    setFilterState(f);
    setTouched(new Set());
  };
  const scope = useMemo(
    () => ({
      kind,
      filter,
      // An unsaved (stale) result has nothing to attach reviews to
      enabled: Boolean(result && !result.stale),
      touched,
      touch: (id) => setTouched((t) => (t.has(id) ? t : new Set(t).add(id))),
      quoteIssues: new Set(itemsOf(kind, result).filter((x) => hasQuoteIssue(x.item)).map((x) => x.id)),
    }),
    [kind, filter, result, touched]
  );
  const shown = reviews && result ? itemsOf(kind, result).filter((x) => isShown(x.id, scope, reviews)).length : 0;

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
          <ReviewScope.Provider value={scope}>
            {scope.enabled && <ReviewSummary kind={kind} result={result} filter={filter} onFilter={setFilter} shown={shown} />}
            {result.quotesChecked && <QuoteSummary result={result} onShowProblems={scope.enabled ? () => setFilter('quotes') : null} />}
            {kind === 'contradictions' && <Contradictions r={result} />}
            {kind === 'legal' && <Legal r={result} />}
            {kind === 'brief' && <Brief r={result} />}
            {scope.enabled && <EarlierReviews kind={kind} />}
          </ReviewScope.Provider>
          <p className="disclaimer">AI-generated research aid. Check every point against the source documents. Not legal advice.</p>
        </div>
      )}
    </section>
  );
}

function Contradictions({ r }) {
  const filtering = useFiltering();
  return (
    <>
      {!filtering && <p className="lead-sm">{r.summary}</p>}
      {r.contradictions.length === 0 && <p className="muted">No material contradictions found.</p>}
      {r.contradictions.map((c, i) => (
        <Contradiction key={c.id ?? i} c={c} />
      ))}
    </>
  );
}

function Contradiction({ c }) {
  const visible = useVisible(c.id);
  const reviewClass = useReviewClass(c.id);
  if (!visible) return null;
  return (
    <article className={`card finding ${reviewClass}`}>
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
      <ReviewControls id={c.id} label={c.title} />
    </article>
  );
}

const STATUS_CLASS = { supported: 'ok', 'partially supported': 'partial', unsupported: 'missing', contradicted: 'bad' };

function Legal({ r }) {
  const filtering = useFiltering();
  return (
    <>
      {!filtering && <p className="small"><strong>Jurisdiction:</strong> {r.jurisdictionAssumed}</p>}
      {r.offences.map((o, i) => (
        <Offence key={i} o={o} />
      ))}
      {r.defences?.length > 0 && (
        <Group title="Possible defences" list={r.defences}>
          {r.defences.map((d, i) => (
            <Element key={d.id ?? i} id={d.id} label={d.defence}>
              <strong>{d.defence}</strong>
              <p className="small">{d.analysis}</p>
              <Cites list={d.evidence} />
            </Element>
          ))}
        </Group>
      )}
      {!filtering && r.evidentiaryGaps?.length > 0 && (
        <article className="card">
          <h3>Evidence you'd expect but is missing</h3>
          <ul>{r.evidentiaryGaps.map((g, i) => <li key={i}>{g}</li>)}</ul>
        </article>
      )}
    </>
  );
}

// A card that disappears when a filter leaves none of its items
function Group({ title, list, children }) {
  if (!useAnyVisible(list)) return null;
  return (
    <article className="card">
      <h3>{title}</h3>
      {children}
    </article>
  );
}

function Offence({ o }) {
  const filtering = useFiltering();
  if (!useAnyVisible(o.elements)) return null;
  return (
    <article className="card">
      <h3>{o.offence}</h3>
      <p className="muted small">{o.basis}</p>
      <div className="elements">
        {o.elements.map((e, j) => (
          <Element key={e.id ?? j} id={e.id} label={`${o.offence}: ${e.element}`}>
            <div className="element-head">
              <span className={`status status-${STATUS_CLASS[e.status] || 'missing'}`}>{e.status}</span>
              <strong>{e.element}</strong>
            </div>
            <p className="small">{e.analysis}</p>
            <Cites list={e.evidence} />
          </Element>
        ))}
      </div>
      {!filtering && <p><strong>Assessment:</strong> {o.assessment}</p>}
    </article>
  );
}

function Element({ id, label, children }) {
  const visible = useVisible(id);
  const reviewClass = useReviewClass(id);
  if (!visible) return null;
  return (
    <div className={`element ${reviewClass}`}>
      {children}
      <ReviewControls id={id} label={label} />
    </div>
  );
}

function Point({ id, label, children }) {
  const visible = useVisible(id);
  const reviewClass = useReviewClass(id);
  if (!visible) return null;
  return (
    <li className={reviewClass}>
      <div className="point-row">
        <div className="point-text">{children}</div>
        <ReviewControls id={id} label={label} compact />
      </div>
    </li>
  );
}

// Does a filter leave any of these items showing? (Same rule as useVisible, for a whole list)
function useAnyVisible(list) {
  const scope = useContext(ReviewScope);
  const reviews = useContext(ReviewContext);
  if (!list?.length) return false;
  return list.some((p) => isShown(p.id, scope, reviews));
}

function Points({ title, list }) {
  const any = useAnyVisible(list);
  if (!any) return null;
  return (
    <>
      <h3>{title}</h3>
      <ul className="points">
        {list.map((p, i) => (
          <Point key={p.id ?? i} id={p.id} label={p.point}>
            {p.point} <Cites list={p.citations} />
          </Point>
        ))}
      </ul>
    </>
  );
}

function Brief({ r }) {
  const filtering = useFiltering();
  const anyChronology = useAnyVisible(r.chronology);
  return (
    <article className="card brief">
      {!filtering && (
        <>
          <h2>{r.caption}</h2>
          <p>{r.overview}</p>
        </>
      )}
      {!filtering && r.parties?.length > 0 && (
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
      {anyChronology && (
        <>
          <h3>Chronology</h3>
          <ul className="points">
            {r.chronology.map((c, i) => (
              <Point key={c.id ?? i} id={c.id} label={`${c.date} — ${c.event}`}>
                <strong>{c.date}</strong> — {c.event} <Cites list={c.citations} />
              </Point>
            ))}
          </ul>
        </>
      )}
      <div className="two-col">
        <div><Points title="Prosecution's strongest points" list={r.prosecutionPoints} /></div>
        <div><Points title="Defence's strongest points" list={r.defencePoints} /></div>
      </div>
      {!filtering && r.openQuestions?.length > 0 && (
        <>
          <h3>Open questions</h3>
          <ul>{r.openQuestions.map((q, i) => <li key={i}>{q}</li>)}</ul>
        </>
      )}
      {!filtering && r.nextSteps?.length > 0 && (
        <>
          <h3>Next steps</h3>
          <ol>{r.nextSteps.map((q, i) => <li key={i}>{q}</li>)}</ol>
        </>
      )}
      <button className="btn btn-ghost no-print" onClick={() => window.print()}>Print or save as PDF</button>
    </article>
  );
}
