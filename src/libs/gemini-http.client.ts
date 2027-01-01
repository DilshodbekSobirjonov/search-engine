import { AppError } from '../utils/app-error.ts';
import { log, logError } from '../utils/logger.ts';

interface GeminiRequest {
  scope: string;
  endpoint: string;
  apiKey: string;
  timeoutMs: number;
  body: Record<string, unknown>;
  headers?: Record<string, string>;
}

export async function requestGeminiJson(options: GeminiRequest) {
  const { scope, endpoint, apiKey, timeoutMs, body, headers } = options;
  const started = Date.now();
  const signal = AbortSignal.timeout(timeoutMs);
  const waiting = setInterval(() => {
    log(scope, `Waiting for Google: ${Math.floor((Date.now() - started) / 1000)} s / ${timeoutMs / 1000} s`);
  }, 5_000);
  waiting.unref();

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey, ...headers },
      body: JSON.stringify(body), signal, redirect: 'error',
    });
    log(scope, 'HTTP response', { status: response.status, durationMs: Date.now() - started });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new AppError(502, `${scope}: Google returned HTTP ${response.status}`);
    }
    return await response.json();
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (signal.aborted) {
      logError(scope, 'Google request timed out', error);
      throw new AppError(504, `${scope}: Google did not respond within ${timeoutMs / 1000} s`);
    }
    logError(scope, 'Google request failed', error);
    throw new AppError(502, error instanceof SyntaxError ? `${scope}: invalid JSON from Google` : `${scope}: Google connection error`);
  } finally {
    clearInterval(waiting);
  }
}
