import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Integration tests boot a real embedded PostgreSQL and run Argon2id hashing.
    testTimeout: 30_000,
    hookTimeout: 180_000,
  },
});
