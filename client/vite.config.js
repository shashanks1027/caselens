import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // The API runs on :4000 in development; same-origin /api calls avoid CORS
    proxy: { '/api': 'http://localhost:4000' },
  },
});
