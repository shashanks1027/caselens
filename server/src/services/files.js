import mongoose from 'mongoose';

// Original uploaded PDFs, kept in MongoDB GridFS (collections originals.files / originals.chunks)
// so the viewer can show the real page. No separate storage service to set up.

const bucket = () => new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'originals' });

export const newFileId = () => new mongoose.Types.ObjectId();

export function saveFile(id, buffer, { filename, contentType, owner, caseId }) {
  return new Promise((resolve, reject) => {
    const upload = bucket().openUploadStreamWithId(id, filename, {
      metadata: { contentType, owner, case: caseId },
    });
    upload.once('finish', resolve).once('error', reject);
    upload.end(buffer);
  });
}

export async function fileInfo(id) {
  return bucket().find({ _id: id }).limit(1).next();
}

export const openFile = (id) => bucket().openDownloadStream(id);

// Removes stored files; missing ones are ignored (already gone)
export async function deleteFiles(ids) {
  for (const id of ids.filter(Boolean)) {
    try {
      await bucket().delete(id);
    } catch (err) {
      if (!/not found/i.test(err.message)) throw err;
    }
  }
}

// For cleanup paths where the database records are already gone: log, don't fail the request
export function deleteFilesQuietly(ids) {
  return deleteFiles(ids).catch((err) => console.error('Could not delete stored files:', err.message));
}
