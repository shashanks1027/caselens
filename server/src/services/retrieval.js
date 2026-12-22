// Lexical retrieval (BM25) over document chunks. No embeddings service needed;
// good at the exact names, dates and places that dominate case-file questions.

const STOPWORDS = new Set(
  `a an and are as at be been but by did do does for from had has have he her his how i if in into is it its
  me my of on or our she so than that the their them then there these they this those to was we were what
  when where which who whom why will with would you your about after before any can could should said says`.split(/\s+/)
);

export function tokenize(text) {
  return (text.toLowerCase().normalize('NFKD').match(/[\p{L}\p{N}]+/gu) || [])
    .filter((t) => t.length > 1 && !STOPWORDS.has(t))
    .map(stem);
}

// Tiny suffix stripper so "witnesses" matches "witness" and "stabbed" matches "stab"
function stem(t) {
  if (t.length <= 4 || /^\d+$/.test(t)) return t;
  return t.replace(/(ing|edly|ed|es|s|ly)$/, '') || t;
}

/**
 * Returns the k chunks most relevant to the query, best first.
 * @param {{text: string}[]} chunks
 * @param {string} query
 * @param {number} k
 */
export function topChunks(chunks, query, k = 8, { k1 = 1.4, b = 0.75 } = {}) {
  if (!chunks.length) return [];
  const qTerms = [...new Set(tokenize(query))];
  const docs = chunks.map((c) => tokenize(c.text));
  const avgLen = docs.reduce((s, d) => s + d.length, 0) / docs.length || 1;

  const df = new Map();
  for (const d of docs) for (const t of new Set(d)) df.set(t, (df.get(t) || 0) + 1);

  const N = docs.length;
  const scored = docs.map((terms, i) => {
    const tf = new Map();
    for (const t of terms) tf.set(t, (tf.get(t) || 0) + 1);
    let score = 0;
    for (const q of qTerms) {
      const f = tf.get(q);
      if (!f) continue;
      const idf = Math.log(1 + (N - df.get(q) + 0.5) / (df.get(q) + 0.5));
      score += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * terms.length) / avgLen)));
    }
    return { i, score };
  });

  const ranked = scored.filter((s) => s.score > 0).sort((a, b2) => b2.score - a.score);
  if (ranked.length) return ranked.slice(0, k).map((s) => chunks[s.i]);
  // Nothing matched lexically (e.g. "summarise the case"): take the opening chunks of each document in turn
  return roundRobinByDocument(chunks, k);
}

function roundRobinByDocument(chunks, k) {
  const groups = new Map();
  for (const c of chunks) {
    const key = c.documentId ?? '';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(c);
  }
  const queues = [...groups.values()];
  const out = [];
  for (let round = 0; out.length < k && queues.some((q) => q.length > round); round++) {
    for (const q of queues) if (q[round] && out.length < k) out.push(q[round]);
  }
  return out;
}
