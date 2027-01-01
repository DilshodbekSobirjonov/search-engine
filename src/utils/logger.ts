import { AsyncLocalStorage } from 'node:async_hooks';

const requestContext = new AsyncLocalStorage<{ requestId: string; quiet: boolean }>();

export function withRequestLog<T>(requestId: string, run: () => T, quiet = false): T {
  return requestContext.run({ requestId, quiet }, run);
}

function logPrefix(scope: string): string {
  const requestId = requestContext.getStore()?.requestId;
  return `${new Date().toISOString()} [${scope}]${requestId ? ` [${requestId}]` : ''}`;
}

export function log(scope: string, message: string, details?: Record<string, unknown>): void {
  if (requestContext.getStore()?.quiet) return;
  console.log(`${logPrefix(scope)} ${message}${details ? ` ${JSON.stringify(details)}` : ''}`);
}

export function logError(scope: string, message: string, error: unknown): void {
  const detail = error instanceof Error
    ? { name: error.name, message: error.message, code: (error as NodeJS.ErrnoException).code, cause: error.cause instanceof Error ? error.cause.message : undefined }
    : { message: String(error) };
  console.error(`${logPrefix(scope)} ERROR ${message} ${JSON.stringify(detail)}`);
}

export function toMiB(bytes: number): number {
  return Number((bytes / 1024 / 1024).toFixed(1));
}
