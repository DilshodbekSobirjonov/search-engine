import type { DecisionResult } from '../models/gemini.model.ts';
import { parseUsage } from '../models/gemini.model.ts';
import { AppError } from '../utils/app-error.ts';
import { log } from '../utils/logger.ts';
import { requestGeminiJson } from './gemini-http.client.ts';
import { decisionQuestions } from '../config/gemini-prompts.config.ts';

const endpoint = 'https://generativelanguage.googleapis.com/v1beta/decisions';

export class GeminiDecisionClient {
  readonly model: string;
  #apiKey: string;
  #timeoutMs: number;

  constructor(apiKey: string, model: string, timeoutMs: number) {
    this.#apiKey = apiKey;
    this.model = model;
    this.#timeoutMs = timeoutMs;
  }

  async evaluate(input: string): Promise<DecisionResult> {
    const started = Date.now();
    log('Gemini Decision', 'Request started', { model: this.model, inputChars: input.length, timeoutMs: this.#timeoutMs });
    const result = await requestGeminiJson({
      scope: 'Gemini Decision', endpoint, apiKey: this.#apiKey, timeoutMs: this.#timeoutMs,
      body: { model: this.model, input, questions: decisionQuestions },
    });
    for (const name of ['relevant', 'sufficient', 'partial'] as const) {
      const answer = result.answers?.[name];
      if (answer?.type !== 'noul' || !isProbability(answer.noul) || !isProbability(answer.confidence)) {
        throw new AppError(502, `Invalid Decision response: ${name}`);
      }
    }
    const usage = parseUsage(result.usage);
    log('Gemini Decision', 'Evaluation completed', { relevant: result.answers.relevant.noul, sufficient: result.answers.sufficient.noul, partial: result.answers.partial.noul, usage, durationMs: Date.now() - started });
    return { answers: result.answers, usage };
  }
}

function isProbability(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
}
