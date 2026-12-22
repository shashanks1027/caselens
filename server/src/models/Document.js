import mongoose from 'mongoose';

const chunkSchema = new mongoose.Schema(
  {
    page: { type: Number, required: true },
    text: { type: String, required: true },
  },
  { _id: false }
);

const documentSchema = new mongoose.Schema(
  {
    case: { type: mongoose.Schema.Types.ObjectId, ref: 'Case', required: true, index: true },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    filename: { type: String, required: true },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
    pageCount: { type: Number, required: true },
    // Full text, one entry per page (index 0 = page 1)
    pages: { type: [String], default: [] },
    // Overlapping retrieval chunks used by the cited Q&A
    chunks: { type: [chunkSchema], default: [] },
    status: { type: String, enum: ['processing', 'ready', 'failed'], default: 'processing', index: true },
    error: { type: String },
    // The original PDF in GridFS (services/files.js), for the page viewer. Null for text files
    // and for documents uploaded before originals were kept.
    fileId: { type: mongoose.Schema.Types.ObjectId, default: null },
    // Structured facts Claude pulled out of the document (see services/claude.js ExtractionSchema)
    extraction: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { timestamps: true }
);

export default mongoose.model('Document', documentSchema);
