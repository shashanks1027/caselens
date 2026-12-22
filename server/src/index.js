import mongoose from 'mongoose';
import { config } from './config.js';
import { createApp } from './app.js';
import { resumePending, whenIdle } from './services/jobs.js';

async function main() {
  await mongoose.connect(config.MONGODB_URI);
  console.log('Connected to MongoDB');

  const server = createApp().listen(config.PORT, () => {
    console.log(`CaseLens API listening on http://localhost:${config.PORT}`);
  });

  const resumed = await resumePending();
  if (resumed) console.log(`Re-queued ${resumed} document(s) left mid-processing`);

  const shutdown = async (signal) => {
    console.log(`${signal} received, shutting down`);
    server.close();
    // Give in-flight extractions a chance to finish; anything unfinished resumes on next boot
    await Promise.race([whenIdle(), new Promise((r) => setTimeout(r, 10_000))]);
    await mongoose.disconnect();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Failed to start:', err);
  process.exit(1);
});
