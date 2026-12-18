import { startStack, type LocalStack } from './stack';

declare global {
  var __KISMET_E2E__: LocalStack | undefined;
}

export default async function globalSetup(): Promise<void> {
  globalThis.__KISMET_E2E__ = await startStack();
}
