import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { config } from './config.js';
import { requireAuth } from './middleware/auth.js';
import { errorHandler, notFound } from './middleware/error.js';
import authRoutes from './routes/auth.js';
import caseRoutes from './routes/cases.js';
import documentRoutes from './routes/documents.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // behind Render/Heroku-style proxies, so rate limits see the real IP

  app.use(
    helmet({
      contentSecurityPolicy: {
        // pdf.js decodes some scanned-page image formats with WebAssembly. This allows compiling
        // WebAssembly only; JavaScript eval stays blocked.
        directives: { 'script-src': ["'self'", "'wasm-unsafe-eval'"] },
      },
    })
  );
  app.use(cors({ origin: config.CLIENT_ORIGIN.split(',').map((s) => s.trim()) }));
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/api/auth', authRoutes);
  app.use('/api/cases', requireAuth, caseRoutes);
  app.use('/api', requireAuth, documentRoutes);
  app.use('/api', notFound);

  // In production the server also serves the built React app
  const clientDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
  if (config.NODE_ENV === 'production' && fs.existsSync(clientDist)) {
    app.use(express.static(clientDist, { maxAge: '1h', index: false }));
    app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(clientDist, 'index.html')));
  }

  app.use(errorHandler);
  return app;
}
