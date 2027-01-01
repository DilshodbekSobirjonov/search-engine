import type { TokenUsage } from '../models/gemini.model.ts';

interface ModelRate {
  input: number;
  output: number;
  cachedInput?: number;
}

// Standard paid text rates in USD per million tokens.
// https://ai.google.dev/gemini-api/docs/pricing (checked 2026-12-30)
const rates: Record<string, ModelRate> = {
  'gemini-3.5-flash-lite': { input: 0.30, output: 2.50, cachedInput: 0.03 },
  'gemini-decision-2': { input: 0.10, output: 0 },
  'gemini-decision-1': { input: 0.10, output: 0 },
};

function getRate(model: string, timestamp: number): ModelRate | undefined {
  const id = model.replace(/^models\//, '');
  if (id === 'gemini-3.8-flash') {
    return timestamp < Date.UTC(2027, 0, 1)
      ? { input: 0.75, output: 3.75, cachedInput: 0.075 }
      : { input: 1.50, output: 7.50, cachedInput: 0.15 };
  }
  return Object.hasOwn(rates, id) ? rates[id] : undefined;
}

export function estimateGeminiCost(model: string, usage: TokenUsage, timestamp = Date.now()): number | undefined {
  const rate = getRate(model, timestamp);
  if (!rate) return undefined;
  const cached = rate.cachedInput === undefined ? 0 : Math.min(usage.inputTokens, usage.cachedTokens ?? 0);
  const input = (usage.inputTokens - cached) * rate.input + cached * (rate.cachedInput ?? rate.input);
  const output = (usage.outputTokens + usage.thoughtTokens) * rate.output;
  return (input + output) / 1_000_000;
}
