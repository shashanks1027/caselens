import mongoose from 'mongoose';

// A person's verdict on one item of an analysis (a contradiction, a legal element, a brief point)
const reviewSchema = new mongoose.Schema(
  {
    case: { type: mongoose.Schema.Types.ObjectId, ref: 'Case', required: true },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    kind: { type: String, enum: ['contradictions', 'legal', 'brief'], required: true },
    // The item's id inside the analysis (see services/reviews.js)
    itemId: { type: String, required: true },
    status: { type: String, enum: ['verified', 'disputed', 'dismissed', null], default: null },
    note: { type: String, default: '', maxlength: 2000 },
    // A copy of what was reviewed: used to find the item again when the analysis is re-run, and to
    // show the review if it no longer matches anything
    section: { type: String, default: '' },
    label: { type: String, default: '' },
    quotes: { type: [String], default: [] },
  },
  { timestamps: true }
);

reviewSchema.index({ case: 1, kind: 1, itemId: 1 }, { unique: true });

export default mongoose.model('Review', reviewSchema);
