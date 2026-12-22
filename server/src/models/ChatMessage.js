import mongoose from 'mongoose';

const citationSchema = new mongoose.Schema(
  {
    n: { type: Number, required: true },
    documentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Document' },
    filename: String,
    page: Number,
    excerpt: String,
  },
  { _id: false }
);

const chatMessageSchema = new mongoose.Schema(
  {
    case: { type: mongoose.Schema.Types.ObjectId, ref: 'Case', required: true, index: true },
    role: { type: String, enum: ['user', 'assistant'], required: true },
    content: { type: String, required: true },
    citations: { type: [citationSchema], default: [] },
  },
  { timestamps: true }
);

export default mongoose.model('ChatMessage', chatMessageSchema);
