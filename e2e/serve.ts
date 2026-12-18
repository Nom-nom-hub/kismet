import { rmSync } from 'node:fs';
import { formatDatabaseError } from '@kismet/database';
import { startStack, stopStack } from './stack.js';

/**
 * `npm run stack:local` — boots the self-contained local stack (embedded PostgreSQL,
 * seeded, API on :4000, web on :3000) and keeps it running until Ctrl+C.
 */
async function main(): Promise<void> {
  const stack = await startStack();
  console.info('[stack] API:  http://localhost:4000');
  console.info('[stack] Web:   http://localhost:3000');
  console.info('[stack] Admin: http://localhost:3001/admin/');
  console.info('[stack] Demo login: mira@kismet.local / kismet-demo-password');
  console.info('[stack] Staff login (non-production): moderator@kismet.local / admin@kismet.local');
  console.info(
    '[stack] Email transport: console (messages go to /api/v1/dev/inbox and the API log)',
  );
  let closed = false;
  const shutdown = async (signal: string) => {
    if (closed) return;
    closed = true;
    console.info(`[stack] ${signal}: shutting down`);
    await stopStack(stack);
    rmSync(stack.uploadDir, { recursive: true, force: true });
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((error: unknown) => {
  console.error(`[stack] Failed to start:\n${formatDatabaseError(error)}`);
  // Do not call process.exit() here: embedded-postgres registers async exit hooks, and a
  // synchronous exit prints a noisy termination notice instead of closing cleanly.
  process.exitCode = 1;
});
