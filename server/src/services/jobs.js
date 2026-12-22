import Case from '../models/Case.js';
import Document from '../models/Document.js';
import { extractDocument } from './claude.js';
import { checkQuotes } from './citations.js';
import { withPageMarkers } from './pdf.js';

// In-process queue that runs document extraction one document at a time (keeps within
// Claude rate limits). Documents left in "processing" by a restart are re-queued on boot
// by resumePending(). For multiple server instances, swap this for a real job queue.

const queue = [];
const queued = new Set();
let running = false;
let idleWaiters = [];

export function enqueue(docId) {
  const id = String(docId);
  if (queued.has(id)) return;
  queued.add(id);
  queue.push(id);
  if (!running) drain();
}

export function isQueued(docId) {
  return queued.has(String(docId));
}

async function drain() {
  running = true;
  while (queue.length) {
    const id = queue.shift();
    try {
      await processDocument(id);
    } catch (err) {
      // Never let a database hiccup become an unhandled rejection that kills the server
      console.error(`Processing document ${id} failed unexpectedly:`, err);
    } finally {
      queued.delete(id);
    }
  }
  running = false;
  idleWaiters.splice(0).forEach((resolve) => resolve());
}

// Resolves once the queue is empty (used by tests and graceful shutdown)
export function whenIdle() {
  return running ? new Promise((resolve) => idleWaiters.push(resolve)) : Promise.resolve();
}

// Drops the cached analyses that were built from this document (they would cite a document
// that no longer exists). Analyses that didn't use it are kept.
export async function clearAnalysesUsing(caseId, docId) {
  const c = await Case.findById(caseId).select('analysis').lean();
  const $set = {};
  for (const [field, saved] of Object.entries(c?.analysis || {})) {
    if (saved && (!saved.documentIds || saved.documentIds.includes(String(docId)))) $set[`analysis.${field}`] = null;
  }
  if (Object.keys($set).length) await Case.updateOne({ _id: caseId }, { $set });
}

export async function processDocument(docId) {
  const doc = await Document.findById(docId).select('case filename pages').lean();
  if (!doc) return; // deleted before its turn came

  let update;
  try {
    if (!doc.pages.join('').trim()) {
      throw new Error('No selectable text found. Scanned PDFs need OCR before upload.');
    }
    const extraction = await extractDocument({ filename: doc.filename, pagedText: withPageMarkers(doc.pages) });
    checkQuotes(extraction, [doc], { document: doc });
    update = { $set: { status: 'ready', extraction }, $unset: { error: 1 } };
  } catch (err) {
    update = { $set: { status: 'failed', error: err.message } };
  }

  // updateOne rather than save(): the document may have been deleted while Claude was working.
  // Cached case analyses are kept; the API reports them as out of date until they're re-run.
  await Document.updateOne({ _id: doc._id }, update);
}

export async function resumePending() {
  const pending = await Document.find({ status: 'processing' }).select('_id').sort({ createdAt: 1 }).lean();
  pending.forEach((d) => enqueue(d._id));
  return pending.length;
}
