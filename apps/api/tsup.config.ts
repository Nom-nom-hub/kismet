import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/server.ts', 'src/migrate-cli.ts', 'src/cleanup-cli.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node22',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  // Workspace packages ship TypeScript source, so bundle them. Third-party deps stay external
  // (pg and drizzle-orm are CommonJS and must not be inlined into the ESM bundle).
  noExternal: [/^@kismet\//],
  external: ['pg', 'pg-native', 'drizzle-orm', '@node-rs/argon2'],
});
