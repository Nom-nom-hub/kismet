import { rmSync } from 'node:fs';
import { stopStack } from './stack';

export default async function globalTeardown(): Promise<void> {
  const state = globalThis.__KISMET_E2E__;
  if (!state) return;
  await stopStack(state);
  try {
    rmSync(state.uploadDir, { recursive: true, force: true });
  } catch {
    // Temp directory cleanup is best effort.
  }
}
