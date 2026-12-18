import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

export interface NodeCommand {
  command: string;
  args: string[];
}

/**
 * Resolves the real JavaScript CLI entry points of local dev tools so they can be started
 * with Node itself. On Windows, npm only creates `node_modules/.bin/<name>.cmd` and `.ps1`
 * shims, not an extensionless file, so spawning `.bin/tsx` without a shell fails with ENOENT.
 * Running Node on the package entry works on every platform without a shell.
 */
export function resolveTsxCli(projectRoot: string): string {
  const require = createRequire(join(projectRoot, 'package.json'));
  return require.resolve('tsx/cli');
}

export function resolveViteCli(projectRoot: string): string {
  const require = createRequire(join(projectRoot, 'package.json'));
  const packageRoot = dirname(require.resolve('vite/package.json'));
  return join(packageRoot, 'bin', 'vite.js');
}

export function tsxCommand(projectRoot: string, args: string[]): NodeCommand {
  return { command: process.execPath, args: [resolveTsxCli(projectRoot), ...args] };
}

export function viteCommand(projectRoot: string, port: number): NodeCommand {
  return {
    command: process.execPath,
    args: [
      resolveViteCli(projectRoot),
      '--host',
      '0.0.0.0',
      '--port',
      String(port),
      '--strictPort',
    ],
  };
}
