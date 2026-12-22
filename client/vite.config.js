import { cpSync, createReadStream, existsSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// pdf.js loads fonts, character maps and image decoders (for scanned pages) at runtime.
// Serve them at /pdfjs/ in development and copy them into the build.
const pdfjsRoot = path.dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
const PDFJS_DIRS = ['cmaps', 'standard_fonts', 'wasm', 'iccs'];
const TYPES = { '.wasm': 'application/wasm', '.ttf': 'font/ttf', '.js': 'text/javascript' };

function pdfjsAssets() {
  let outDir;
  return {
    name: 'pdfjs-assets',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use('/pdfjs', (req, res, next) => {
        const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '');
        const file = path.resolve(pdfjsRoot, rel);
        const allowed = PDFJS_DIRS.some((d) => file.startsWith(path.join(pdfjsRoot, d) + path.sep));
        if (!allowed || !existsSync(file) || !statSync(file).isFile()) return next();
        res.setHeader('Content-Type', TYPES[path.extname(file)] || 'application/octet-stream');
        createReadStream(file).pipe(res);
      });
    },
    writeBundle() {
      for (const d of PDFJS_DIRS) cpSync(path.join(pdfjsRoot, d), path.join(outDir, 'pdfjs', d), { recursive: true });
    },
  };
}

export default defineConfig({
  plugins: [react(), pdfjsAssets()],
  server: {
    port: 5173,
    // The API runs on :4000 in development; same-origin /api calls avoid CORS
    proxy: { '/api': 'http://localhost:4000' },
  },
});
