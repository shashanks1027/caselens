import mongoose from 'mongoose';
import multer from 'multer';

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

// Wraps an async route handler so rejected promises reach the error middleware
export const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function notFound(req, _res, next) {
  next(new HttpError(404, `No route for ${req.method} ${req.originalUrl}`));
}

const MULTER_MESSAGES = {
  LIMIT_FILE_SIZE: 'File is too large (max 15 MB per file)',
  LIMIT_FILE_COUNT: 'Too many files (max 10 per upload)',
  LIMIT_UNEXPECTED_FILE: 'Unexpected file field (use the form field name "files")',
};

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  let status = err.status || err.statusCode || 500;
  let message = err.message || 'Something went wrong';

  if (err instanceof mongoose.Error.CastError) {
    // e.g. /api/cases/not-an-id
    status = 404;
    message = 'Not found';
  } else if (err instanceof multer.MulterError) {
    status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    message = MULTER_MESSAGES[err.code] || err.message;
  } else if (err.type === 'entity.parse.failed') {
    status = 400;
    message = 'Malformed JSON body';
  } else if (err.code === 11000) {
    status = 409;
    message = 'That record already exists';
  }

  if (status >= 500) {
    console.error(`[${req.method} ${req.originalUrl}]`, err);
    // Don't leak internals in production
    if (process.env.NODE_ENV === 'production' && !(err instanceof HttpError)) message = 'Something went wrong';
  }

  res.status(status).json({ error: { message, ...(err.details ? { details: err.details } : {}) } });
}
