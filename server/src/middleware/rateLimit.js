import { rateLimit } from 'express-rate-limit';

const skip = () => process.env.NODE_ENV === 'test';
const handler = (_req, res, _next, options) =>
  res.status(options.statusCode).json({ error: { message: options.message } });

// Login / register: slows down password guessing
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: 'Too many sign-in attempts. Try again in a few minutes.',
  skip,
  handler,
});

// Anything that calls Claude: keeps one user from running up the API bill
export const aiLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => req.userId,
  message: 'AI request limit reached for this hour. Try again later.',
  skip,
  handler,
});
