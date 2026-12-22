import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { HttpError } from './error.js';

export function signToken(userId) {
  return jwt.sign({ sub: String(userId) }, config.JWT_SECRET, { expiresIn: config.JWT_EXPIRES_IN });
}

// Requires "Authorization: Bearer <token>" and sets req.userId
export function requireAuth(req, _res, next) {
  const header = req.get('authorization') || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) return next(new HttpError(401, 'Sign in to continue'));
  try {
    const payload = jwt.verify(token, config.JWT_SECRET);
    req.userId = payload.sub;
    next();
  } catch {
    next(new HttpError(401, 'Your session has expired. Sign in again.'));
  }
}
