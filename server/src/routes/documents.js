import { Router } from 'express';
import multer from 'multer';
import Case from '../models/Case.js';
import Document from '../models/Document.js';
import { config } from '../config.js';
import { ah, HttpError } from '../middleware/error.js';
import { aiLimiter } from '../middleware/rateLimit.js';
import { extractPages, chunkPages, isPdf } from '../services/pdf.js';
import { clearAnalysesUsing, enqueue, isQueued } from '../services/jobs.js';
import { deleteFilesQuietly, fileInfo, newFileId, openFile, saveFile } from '../services/files.js';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 10 },
  defParamCharset: 'utf8', // keep non-ASCII filenames intact
  fileFilter: (req, file, cb) => {
    const ok = ['application/pdf', 'text/plain'].includes(file.mimetype) || /\.(pdf|txt)$/i.test(file.originalname);
    cb(ok ? null : new HttpError(400, `Unsupported file type: ${file.originalname} (PDF or TXT only)`), ok);
  },
});

const LIST_FIELDS = '-pages -chunks';

async function ownedCase(req, id) {
  const c = await Case.findOne({ _id: id, owner: req.userId });
  if (!c) throw new HttpError(404, 'Case not found');
  return c;
}

async function ownedDoc(req) {
  const d = await Document.findOne({ _id: req.params.docId, owner: req.userId });
  if (!d) throw new HttpError(404, 'Document not found');
  return d;
}

// Upload one or more documents to a case
router.post(
  '/cases/:id/documents',
  aiLimiter,
  upload.array('files', 10),
  ah(async (req, res) => {
    const c = await ownedCase(req, req.params.id);
    if (!req.files?.length) throw new HttpError(400, 'No files uploaded (form field name: "files")');

    // Parse every file before saving any, so one bad file doesn't leave the others half-created
    const parsed = [];
    for (const f of req.files) {
      let result;
      try {
        result = await extractPages(f.buffer, f.mimetype, f.originalname);
      } catch {
        throw new HttpError(400, `Could not read ${f.originalname}. Is it a valid PDF or text file?`);
      }
      const chars = result.pages.reduce((n, p) => n + p.length, 0);
      if (chars > config.MAX_DOC_CHARS) {
        throw new HttpError(413, `${f.originalname} has too much text to analyse in one go. Split it into smaller files.`);
      }
      parsed.push({ f, ...result });
    }

    // Keep the original PDFs for the page viewer. Saved before the records, and removed again
    // if anything fails, so there's never a document pointing at a missing file.
    for (const p of parsed) p.fileId = isPdf(p.f.mimetype, p.f.originalname) ? newFileId() : null;
    const saved = [];
    let created;
    try {
      for (const p of parsed.filter((x) => x.fileId)) {
        await saveFile(p.fileId, p.f.buffer, { filename: p.f.originalname, contentType: 'application/pdf', owner: req.userId, caseId: c._id });
        saved.push(p.fileId);
      }
      created = await Document.insertMany(
        parsed.map(({ f, pageCount, pages, fileId }) => ({
          case: c._id,
          owner: req.userId,
          filename: f.originalname,
          mimeType: f.mimetype,
          size: f.size,
          pageCount,
          pages,
          chunks: chunkPages(pages),
          fileId,
        }))
      );
    } catch (err) {
      await deleteFilesQuietly(saved);
      throw err;
    }
    await Case.updateOne({ _id: c._id }, { $set: { updatedAt: new Date() } });

    // Extraction runs in the background, one document at a time; the client polls status
    created.forEach((d) => enqueue(d._id));

    const docs = await Document.find({ _id: { $in: created.map((d) => d._id) } }).select(LIST_FIELDS);
    res.status(201).json({ documents: docs });
  })
);

router.get(
  '/cases/:id/documents',
  ah(async (req, res) => {
    const c = await ownedCase(req, req.params.id);
    const documents = await Document.find({ case: c._id }).select(LIST_FIELDS).sort({ createdAt: 1 });
    res.json({ documents });
  })
);

router.get(
  '/documents/:docId',
  ah(async (req, res) => {
    const doc = await Document.findOne({ _id: req.params.docId, owner: req.userId }).select('-chunks');
    if (!doc) throw new HttpError(404, 'Document not found');
    res.json({ document: doc });
  })
);

// The original PDF. Sent as a download with a sandboxing CSP, so even if it were opened
// directly it couldn't run anything in this site's origin; the viewer renders it with pdf.js.
router.get(
  '/documents/:docId/file',
  ah(async (req, res) => {
    const doc = await Document.findOne({ _id: req.params.docId, owner: req.userId }).select('filename fileId').lean();
    if (!doc) throw new HttpError(404, 'Document not found');
    const info = doc.fileId && (await fileInfo(doc.fileId));
    if (!info) throw new HttpError(404, 'The original file is not stored for this document');

    const ascii = doc.filename.replace(/[^\x20-\x7e]|["\\]/g, '_');
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Length': String(info.length),
      'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(doc.filename)}`,
      'Content-Security-Policy': "sandbox; default-src 'none'",
      'Cache-Control': 'private, max-age=3600',
    });
    const stream = openFile(doc.fileId);
    stream.once('error', (err) => (res.headersSent ? res.destroy(err) : res.status(500).json({ error: { message: 'Could not read the stored file' } })));
    stream.pipe(res);
  })
);

router.post(
  '/documents/:docId/reprocess',
  aiLimiter,
  ah(async (req, res) => {
    const doc = await ownedDoc(req);
    if (isQueued(doc._id)) throw new HttpError(409, 'This document is already being processed');
    doc.status = 'processing';
    doc.error = undefined;
    await doc.save();
    enqueue(doc._id);
    res.json({ document: { _id: doc._id, status: doc.status } });
  })
);

router.delete(
  '/documents/:docId',
  ah(async (req, res) => {
    const doc = await ownedDoc(req);
    await doc.deleteOne();
    await deleteFilesQuietly([doc.fileId]);
    await clearAnalysesUsing(doc.case, doc._id);
    await Case.updateOne({ _id: doc.case }, { $set: { updatedAt: new Date() } });
    res.status(204).end();
  })
);

export default router;
