import { Router } from 'express';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import User from '../models/User.js';
import { validate } from '../middleware/validate.js';
import { requireAuth, signToken } from '../middleware/auth.js';
import { authLimiter } from '../middleware/rateLimit.js';
import { ah, HttpError } from '../middleware/error.js';

const router = Router();

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
  password: z.string().min(1, 'Password is required'),
});

// Compared against when the email doesn't exist, so a login takes the same time either way
// and response timing doesn't reveal which emails are registered.
const DUMMY_HASH = bcrypt.hashSync('caselens-timing-equaliser', 12);

router.post(
  '/register',
  authLimiter,
  validate(registerSchema),
  ah(async (req, res) => {
    const { name, email, password } = req.body;
    if (await User.exists({ email })) throw new HttpError(409, 'Email is already registered');
    const passwordHash = await bcrypt.hash(password, 12);
    let user;
    try {
      user = await User.create({ name, email, passwordHash });
    } catch (err) {
      // Two sign-ups with the same email at the same moment
      if (err.code === 11000) throw new HttpError(409, 'Email is already registered');
      throw err;
    }
    res.status(201).json({ token: signToken(user._id), user });
  })
);

router.post(
  '/login',
  authLimiter,
  validate(loginSchema),
  ah(async (req, res) => {
    const user = await User.findOne({ email: req.body.email });
    const ok = await bcrypt.compare(req.body.password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok) throw new HttpError(401, 'Invalid email or password');
    res.json({ token: signToken(user._id), user });
  })
);

router.get(
  '/me',
  requireAuth,
  ah(async (req, res) => {
    const user = await User.findById(req.userId);
    if (!user) throw new HttpError(404, 'User not found');
    res.json({ user });
  })
);

export default router;
