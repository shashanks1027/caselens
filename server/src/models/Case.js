import mongoose from 'mongoose';

const caseSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 150 },
    description: { type: String, default: '', maxlength: 2000 },
    // Optional context that sharpens the legal mapping
    jurisdiction: { type: String, default: '', maxlength: 120 },
    charges: { type: String, default: '', maxlength: 1000 },
    // The built-in fictional example case (see src/sample)
    sample: { type: Boolean, default: false },
    // Cached results of the case-wide AI analyses. Each is cleared when a document it used is
    // deleted, and reported as out of date when documents are added or reprocessed.
    analysis: {
      contradictions: { type: mongoose.Schema.Types.Mixed, default: null },
      legalMapping: { type: mongoose.Schema.Types.Mixed, default: null },
      brief: { type: mongoose.Schema.Types.Mixed, default: null },
    },
  },
  { timestamps: true, minimize: false }
);

export default mongoose.model('Case', caseSchema);
