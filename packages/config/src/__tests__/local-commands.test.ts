import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveTsxCli, resolveViteCli, tsxCommand, viteCommand } from '../local-commands.js';

/**
 * Simulates a Windows-style node_modules tree: npm creates only `.cmd`/`.ps1` shims in
 * `.bin`, never the extensionless files that exist on Linux/macOS. Commands must still
 * resolve to the real package entry points and run with Node itself.
 */
function createWindowsStyleProject(): string {
  const root = mkdtempSync(join(tmpdir(), 'kismet-win-cli-'));
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'fake', type: 'module' }));
  mkdirSync(join(root, 'node_modules', '.bin'), { recursive: true });
  writeFileSync(join(root, 'node_modules', '.bin', 'tsx.cmd'), '@echo off\r\n');
  writeFileSync(join(root, 'node_modules', '.bin', 'tsx.ps1'), '#\r\n');
  writeFileSync(join(root, 'node_modules', '.bin', 'vite.cmd'), '@echo off\r\n');

  const tsxRoot = join(root, 'node_modules', 'tsx');
  mkdirSync(join(tsxRoot, 'dist'), { recursive: true });
  writeFileSync(
    join(tsxRoot, 'package.json'),
    JSON.stringify({
      name: 'tsx',
      version: '4.0.0',
      bin: { tsx: 'dist/cli.mjs' },
      exports: { './cli': './dist/cli.mjs', './package.json': './package.json' },
    }),
  );
  writeFileSync(join(tsxRoot, 'dist', 'cli.mjs'), '// tsx cli\n');

  const viteRoot = join(root, 'node_modules', 'vite');
  mkdirSync(join(viteRoot, 'bin'), { recursive: true });
  writeFileSync(
    join(viteRoot, 'package.json'),
    JSON.stringify({
      name: 'vite',
      version: '7.0.0',
      bin: { vite: 'bin/vite.js' },
      exports: { '.': './dist/node/index.js', './package.json': './package.json' },
    }),
  );
  writeFileSync(join(viteRoot, 'bin', 'vite.js'), '// vite cli\n');
  mkdirSync(join(viteRoot, 'dist', 'node'), { recursive: true });
  writeFileSync(join(viteRoot, 'dist', 'node', 'index.js'), 'export {};\n');
  return root;
}

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('local command resolution', () => {
  it('resolves tsx and vite entries without an extensionless .bin file', () => {
    const root = createWindowsStyleProject();
    roots.push(root);

    expect(resolveTsxCli(root)).toBe(join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs'));
    expect(resolveViteCli(root)).toBe(join(root, 'node_modules', 'vite', 'bin', 'vite.js'));

    expect(tsxCommand(root, ['src/server.ts'])).toEqual({
      command: process.execPath,
      args: [join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs'), 'src/server.ts'],
    });
    expect(viteCommand(root, 3000)).toEqual({
      command: process.execPath,
      args: [
        join(root, 'node_modules', 'vite', 'bin', 'vite.js'),
        '--host',
        '0.0.0.0',
        '--port',
        '3000',
        '--strictPort',
      ],
    });
    expect(JSON.stringify(tsxCommand(root, []))).not.toContain('.bin');
    expect(JSON.stringify(viteCommand(root, 3000))).not.toContain('.bin');
  });
});
