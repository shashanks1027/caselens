// The reviewable items of each analysis: the same ones the server gives ids to
// (server/src/services/reviews.js)

const SECTIONS = {
  contradictions: (r) => (r.contradictions ?? []).map((c) => ({ id: c.id, section: 'contradiction', item: c })),
  legal: (r) => [
    ...(r.offences ?? []).flatMap((o) => (o.elements ?? []).map((e) => ({ id: e.id, section: 'element', item: e }))),
    ...(r.defences ?? []).map((d) => ({ id: d.id, section: 'defence', item: d })),
  ],
  brief: (r) => [
    ...['keyFacts', 'prosecutionPoints', 'defencePoints', 'chronology'].flatMap((section) => (r[section] ?? []).map((p) => ({ id: p.id, section, item: p }))),
  ],
};

export const STATUSES = [
  { id: 'verified', label: 'Verified', icon: '✓', hint: 'Checked against the source and agree' },
  { id: 'disputed', label: 'Disputed', icon: '?', hint: 'Disagree, or needs more checking' },
  { id: 'dismissed', label: 'Dismissed', icon: '✕', hint: 'Not relevant, or not a real issue' },
];

export const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'open', label: 'To review' },
  ...STATUSES.map((s) => ({ id: s.id, label: s.label })),
];

export const reviewKey = (kind, itemId) => `${kind}:${itemId}`;

export function itemsOf(kind, result) {
  return result && Object.hasOwn(SECTIONS, kind) ? SECTIONS[kind](result).filter((x) => x.id) : [];
}

/** Counts by status for the items of one analysis. `byKey` maps reviewKey -> review */
export function summarize(kind, result, byKey) {
  const counts = { total: 0, reviewed: 0, open: 0, verified: 0, disputed: 0, dismissed: 0 };
  for (const { id } of itemsOf(kind, result)) {
    counts.total++;
    const status = byKey.get(reviewKey(kind, id))?.status;
    if (status) {
      counts.reviewed++;
      counts[status]++;
    } else counts.open++;
  }
  return counts;
}

// A note alone doesn't count as reviewed: the item still needs a verdict
export function matchesFilter(status, filter) {
  if (filter === 'all') return true;
  if (filter === 'open') return !status;
  return status === filter;
}
