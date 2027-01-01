export function getGeminiConfig(env = process.env) {
  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new Error('GEMINI_API_KEY is missing. Add it to .env.');

  return {
    apiKey,
    queryModel: env.GEMINI_QUERY_MODEL?.trim() || 'gemini-3.5-flash-lite',
    decisionModel: env.GEMINI_DECISION_MODEL?.trim() || 'gemini-decision-2',
    answerModel: env.GEMINI_ANSWER_MODEL?.trim() || 'gemini-3.5-flash-lite',
    qualityModel: env.GEMINI_QUALITY_MODEL?.trim() || 'gemini-3.8-flash',
    queryTimeoutMs: readTimeout(env, 'GEMINI_QUERY_TIMEOUT_MS', 10_000),
    decisionTimeoutMs: readTimeout(env, 'GEMINI_DECISION_TIMEOUT_MS', 15_000),
    answerTimeoutMs: readTimeout(env, 'GEMINI_ANSWER_TIMEOUT_MS', 60_000),
  };
}

function readTimeout(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const timeout = Number(env[name] || fallback);
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 60_000) {
    throw new Error(`${name} must be an integer from 1 to 60000`);
  }
  return timeout;
}
