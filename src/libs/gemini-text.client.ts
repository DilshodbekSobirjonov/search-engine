import { parseUsage, type TokenUsage } from '../models/gemini.model.ts';
import { log, logError } from '../utils/logger.ts';
import { requestGeminiJson } from './gemini-http.client.ts';

const endpoint = 'https://generativelanguage.googleapis.com/v1beta/interactions';

interface GenerateOptions {
  model: string;
  instruction: string;
  input: string;
  schema: Record<string, unknown>;
  maxOutputTokens: number;
  thinkingLevel: 'minimal' | 'low';
  timeoutMs: number;
}

export class GeminiTextClient {
  #apiKey: string;

  constructor(apiKey: string) {
    this.#apiKey = apiKey;
  }

  async generateJson(options: GenerateOptions): Promise<{ data: unknown; usage?: TokenUsage }> {
    const started = Date.now();
    log('Gemini Text', 'Request started', { model: options.model, inputChars: options.input.length, maxOutputTokens: options.maxOutputTokens, thinkingLevel: options.thinkingLevel, timeoutMs: options.timeoutMs });
    const result = await requestGeminiJson({
      scope: 'Gemini Text', endpoint, apiKey: this.#apiKey, timeoutMs: options.timeoutMs,
      headers: { 'Api-Revision': '2026-05-20' },
      body: {
        model: options.model,
        input: options.input,
        system_instruction: options.instruction,
        store: false,
        response_format: { type: 'text', mime_type: 'application/json', schema: options.schema },
        generation_config: { max_output_tokens: options.maxOutputTokens, thinking_level: options.thinkingLevel },
      },
    });
    const steps = Array.isArray(result.steps) ? result.steps : [];
    const output = steps.filter((step: { type?: string }) => step.type === 'model_output')
      .flatMap((step: { content?: { type: string; text?: string }[] }) => step.content || [])
      .filter((part: { type: string; text?: string }) => part.type === 'text' && typeof part.text === 'string')
      .map((part: { text: string }) => part.text).join('');
    const usage = parseUsage(result.usage);
    try {
      const data: unknown = JSON.parse(output);
      log('Gemini Text', 'Structured response received', { model: options.model, usage, durationMs: Date.now() - started });
      return { data, usage };
    } catch (error) {
      // Keep actual token usage even when the generated JSON is invalid.
      logError('Gemini Text', 'Invalid JSON response', error instanceof SyntaxError ? new Error('Model output is not valid JSON') : error);
      log('Gemini Text', 'Usage reported for invalid response', { model: options.model, usage });
      return { data: null, usage };
    }
  }
}
