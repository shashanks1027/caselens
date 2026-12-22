import { createContext, useContext, useId, useState } from 'react';
import { FILTERS, STATUSES, matchesFilter, reviewKey, summarize } from '../lib/reviews.js';

// Reviews for the whole case: { list, byKey, save(kind, itemId, patch), remove(kind, itemId) }
export const ReviewContext = createContext(null);
// The analysis being shown: { kind, filter, enabled, touched: Set, touch(id), quoteIssues: Set }
export const ReviewScope = createContext(null);

/**
 * Whether an item passes the current filter. Items reviewed since the filter was chosen stay
 * visible until it changes, so marking one doesn't make it vanish from under the pointer.
 */
export function isShown(id, scope, reviews) {
  if (!scope || scope.filter === 'all' || scope.touched.has(id)) return true;
  if (scope.filter === 'quotes') return scope.quoteIssues.has(id);
  return matchesFilter(reviews?.byKey.get(reviewKey(scope.kind, id))?.status, scope.filter);
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const short = (s, n = 90) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const STATUS = Object.fromEntries(STATUSES.map((s) => [s.id, s]));
const QUOTE_FILTER = { id: 'quotes', label: 'Quote problems' };

function useItem(id) {
  const reviews = useContext(ReviewContext);
  const scope = useContext(ReviewScope);
  const review = reviews && scope && id ? reviews.byKey.get(reviewKey(scope.kind, id)) : null;
  return { reviews, scope, review, status: review?.status ?? null };
}

export function useVisible(id) {
  const { reviews, scope } = useItem(id);
  return isShown(id, scope, reviews);
}

// True while a status filter is on: parts of an analysis that can't be reviewed are hidden
export function useFiltering() {
  const scope = useContext(ReviewScope);
  return Boolean(scope && scope.filter !== 'all');
}

/** Class for an item's container: shows its review status (border colour, dimmed if dismissed) */
export function useReviewClass(id) {
  const { status } = useItem(id);
  return status ? `reviewed reviewed-${status}` : '';
}

export function StatusTag({ status, className = '' }) {
  if (!status) return null;
  return <span className={`review-tag review-tag-${status} ${className}`}>{STATUS[status].label}</span>;
}

/**
 * Verified / Disputed / Dismissed toggles and a note, for one item. `compact` is for list items:
 * icon buttons and the status as a tag.
 */
export function ReviewControls({ id, label, compact = false }) {
  const { reviews, scope, review, status } = useItem(id);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const noteId = useId();
  if (!reviews || !scope?.enabled || !id) return null;
  const note = review?.note ?? '';

  async function save(patch) {
    setError('');
    setSaving(true);
    scope.touch(id);
    try {
      await reviews.save(scope.kind, id, patch);
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      setSaving(false);
    }
  }
  const saveNote = async (text) => {
    if (await save({ note: text.trim() })) setEditing(false);
  };

  return (
    <div className={`review ${compact ? 'review-compact' : ''}`}>
      {compact ? <StatusTag status={status} /> : <StatusTag status={status} className="print-only" />}
      {note && !editing && (
        <p className="review-note">
          <span className="review-note-label">Note:</span> {note}
        </p>
      )}
      {editing && (
        <div className="review-note-edit">
          <label htmlFor={noteId} className="sr-only">
            Note on: {short(label)}
          </label>
          <textarea
            id={noteId}
            value={draft}
            rows={compact ? 2 : 3}
            maxLength={2000}
            autoFocus
            placeholder="What did you check, and what did you find?"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                setEditing(false);
              } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                saveNote(draft);
              }
            }}
          />
          <div className="review-note-actions">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => saveNote(draft)} disabled={saving}>
              Save note
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(false)}>
              Cancel
            </button>
            {note && (
              <button type="button" className="link-btn small" onClick={() => saveNote('')} disabled={saving}>
                Delete note
              </button>
            )}
          </div>
        </div>
      )}
      <div className="review-actions" role="group" aria-label={`Review: ${short(label)}`}>
        {STATUSES.map((s) => (
          <button
            key={s.id}
            type="button"
            className={`review-btn review-btn-${s.id}`}
            aria-pressed={status === s.id}
            aria-label={compact ? s.label : undefined}
            title={status === s.id ? `${s.label}. Click again to clear.` : `${s.label}: ${s.hint.toLowerCase()}`}
            onClick={() => save({ status: status === s.id ? null : s.id })}
          >
            <span aria-hidden="true">{s.icon}</span>
            {!compact && <span>{s.label}</span>}
          </button>
        ))}
        {!editing && (
          <button
            type="button"
            className="review-btn review-btn-note"
            aria-label={compact ? (note ? 'Edit note' : 'Add note') : undefined}
            title={note ? 'Edit note' : 'Add note'}
            onClick={() => {
              setDraft(note);
              setEditing(true);
            }}
          >
            <span aria-hidden="true">✎</span>
            {!compact && <span>{note ? 'Edit note' : 'Add note'}</span>}
          </button>
        )}
        {error && (
          <span className="error small" role="alert">
            Couldn&apos;t save: {error}
          </span>
        )}
      </div>
    </div>
  );
}

/** "8 of 14 reviewed", a progress bar, and filters by status */
export function ReviewSummary({ kind, result, filter, onFilter, shown }) {
  const reviews = useContext(ReviewContext);
  const scope = useContext(ReviewScope);
  if (!reviews) return null;
  const counts = { ...summarize(kind, result, reviews.byKey), quotes: scope?.quoteIssues.size ?? 0 };
  if (!counts.total) return null;
  // Items whose quotes didn't check out: only offered when there are some
  const filters = counts.quotes || filter === 'quotes' ? [...FILTERS, QUOTE_FILTER] : FILTERS;
  const current = filters.find((f) => f.id === filter);
  return (
    <div className="review-summary">
      <div className="review-progress">
        <span>
          <strong>
            {counts.reviewed} of {counts.total}
          </strong>{' '}
          reviewed
        </span>
        <span className="progress" role="progressbar" aria-label="Review progress" aria-valuemin={0} aria-valuemax={counts.total} aria-valuenow={counts.reviewed}>
          <span style={{ width: `${(counts.reviewed / counts.total) * 100}%` }} />
        </span>
      </div>
      <div className="review-filters" role="group" aria-label="Show items">
        {filters.map((f) => {
          const n = f.id === 'all' ? counts.total : counts[f.id];
          return (
            <button
              key={f.id}
              type="button"
              className={f.id === 'quotes' ? 'filter-chip filter-chip-warn' : 'filter-chip'}
              aria-pressed={filter === f.id}
              disabled={n === 0 && filter !== f.id}
              onClick={() => onFilter(f.id)}
            >
              {f.label} <span className="filter-count">{n}</span>
            </button>
          );
        })}
      </div>
      {filter !== 'all' && shown === 0 && (
        <p className="notice review-empty" role="status">
          {filter === 'open'
            ? 'Everything here has been reviewed.'
            : filter === 'quotes'
              ? 'No quote problems here.'
              : `Nothing is marked ${current.label.toLowerCase()}.`}{' '}
          <button type="button" className="link-btn" onClick={() => onFilter('all')}>
            Show all
          </button>
        </p>
      )}
    </div>
  );
}

/** Reviews whose item isn't in the latest run. Kept in case it comes back; can be deleted. */
export function EarlierReviews({ kind }) {
  const reviews = useContext(ReviewContext);
  const [error, setError] = useState('');
  const orphans = reviews?.list.filter((r) => r.kind === kind && !r.current) ?? [];
  if (!orphans.length) return null;
  return (
    <details className="card earlier-reviews">
      <summary>
        {plural(orphans.length, 'review')} from an earlier run {orphans.length === 1 ? "doesn't" : "don't"} match anything in this one
      </summary>
      <p className="muted small">They come back automatically if a later run finds the same item again.</p>
      {error && (
        <p className="error small" role="alert">
          {error}
        </p>
      )}
      <ul className="plain">
        {orphans.map((r) => (
          <li key={r.itemId}>
            <div>
              <StatusTag status={r.status} /> {r.label}
              {r.note && <p className="review-note">{r.note}</p>}
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => reviews.remove(kind, r.itemId).catch((e) => setError(e.message))}
              aria-label={`Delete review of: ${short(r.label)}`}
            >
              Delete
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}
