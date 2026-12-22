import Case from '../models/Case.js';
import Document from '../models/Document.js';
import ChatMessage from '../models/ChatMessage.js';
import { chunkPages } from '../services/pdf.js';
import { attachSources } from '../services/claude.js';
import { documentsBasis } from '../services/corpus.js';
import { deleteFilesQuietly, newFileId, saveFile } from '../services/files.js';
import { textToPdf } from '../services/textPdf.js';
import { assignItemIds } from '../services/reviews.js';
import { checkQuotes } from '../services/citations.js';
import { SAMPLE_CASE, SAMPLE_DOCUMENTS, SAMPLE_ANALYSES, SAMPLE_CHAT } from './sampleCase.js';

// Gives the user their own copy of the sample case, already processed and analysed.
// Returns the existing copy if they already have one.
export async function createSampleCase(owner) {
  const existing = await Case.findOne({ owner, sample: true });
  if (existing) return { case: existing, created: false };

  const c = await Case.create({ ...SAMPLE_CASE, owner, sample: true });
  const fileIds = [];
  try {
    const docs = [];
    // One at a time so createdAt keeps the D1..D4 order that the analyses cite
    for (const d of SAMPLE_DOCUMENTS) {
      const extraction = structuredClone(d.extraction);
      checkQuotes(extraction, [d], { document: d });
      // A real PDF of the same text, so the sample opens in the page viewer like an upload
      const pdf = textToPdf(d.pages, { footer: (n, total) => `Fictional sample document for CaseLens  ·  ${d.filename}  ·  Page ${n} of ${total}` });
      const fileId = newFileId();
      await saveFile(fileId, pdf, { filename: d.filename, contentType: 'application/pdf', owner, caseId: c._id });
      fileIds.push(fileId);
      docs.push(
        await Document.create({
          case: c._id,
          owner,
          filename: d.filename,
          mimeType: 'application/pdf',
          size: pdf.length,
          pageCount: d.pages.length,
          pages: d.pages,
          chunks: chunkPages(d.pages),
          fileId,
          status: 'ready',
          extraction,
        })
      );
    }

    const corpus = {
      mode: 'full',
      refs: docs.map((d, i) => ({ ref: `D${i + 1}`, documentId: String(d._id), filename: d.filename })),
    };
    const meta = {
      generatedAt: new Date(),
      documentCount: docs.length,
      documentIds: docs.map((d) => String(d._id)),
      basis: documentsBasis(docs),
    };
    const analysis = {};
    const KIND = { contradictions: 'contradictions', legalMapping: 'legal', brief: 'brief' };
    for (const [field, result] of Object.entries(SAMPLE_ANALYSES)) {
      const checked = attachSources(result, corpus);
      checkQuotes(checked, docs);
      analysis[field] = assignItemIds(KIND[field], { ...checked, ...meta, quotesChecked: true });
    }
    await Case.updateOne({ _id: c._id }, { $set: { analysis } });

    const { citations } = attachSources({ citations: SAMPLE_CHAT.citations }, corpus);
    await ChatMessage.create({ case: c._id, role: 'user', content: SAMPLE_CHAT.question });
    await ChatMessage.create({
      case: c._id,
      role: 'assistant',
      content: SAMPLE_CHAT.answer,
      citations: citations.map(({ n, documentId, filename, page, excerpt }) => ({ n, documentId, filename, page, excerpt })),
    });
  } catch (err) {
    // Don't leave a half-built sample behind
    await Promise.all([Document.deleteMany({ case: c._id }), ChatMessage.deleteMany({ case: c._id }), c.deleteOne()]);
    await deleteFilesQuietly(fileIds);
    throw err;
  }
  return { case: await Case.findById(c._id), created: true };
}
