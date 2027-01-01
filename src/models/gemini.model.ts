import type { ContextSlice } from './document.model.ts';

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  thoughtTokens: number;
  totalTokens: number;
  cachedTokens?: number;
}

export interface DecisionAnswer {
  type: 'noul';
  noul: number;
  confidence: number;
}

export interface DecisionResult {
  answers: { relevant: DecisionAnswer; sufficient: DecisionAnswer; partial: DecisionAnswer };
  usage?: TokenUsage;
}

export interface CandidateTrace {
  rank: number;
  title: string;
  locator: string;
  start: number;
  end: number;
  semanticScore: number;
  lexicalScore: number;
  phraseWords: number;
  rankScore: number;
  matchedQuery?: string;
  text: string;
}

export interface ContextTrace {
  candidate: CandidateTrace;
  radius: number;
  words: number;
  chars: number;
  slices: ContextSlice[];
}

export interface StageTrace {
  query?: { correctedQuestion: string; semanticQuery: string; subQueries: string[]; keywords: string[]; answerLanguage: string; fallback: boolean };
  retrieval?: { indexedChunks: number; candidates: CandidateTrace[] };
  context?: ContextTrace;
  decision?: DecisionResult['answers'];
  thresholds?: { relevant: number; sufficient: number; partial: number };
  action?: { type: 'expand' | 'next' | 'answer' | 'partial' | 'stop'; message: string };
  acceptedRound?: number;
}

export interface StageEvent {
  stage: 'normalization' | 'retrieval' | 'decision' | 'generation';
  state: 'running' | 'completed' | 'failed';
  label: string;
  model?: string;
  round?: number;
  usage?: TokenUsage;
  estimatedCostUsd?: number;
  detail?: string;
  trace?: StageTrace;
  durationMs?: number;
  timeoutMs?: number;
  requestId?: string;
}

export type ReportStage = (event: StageEvent) => void;

export function parseUsage(value: unknown): TokenUsage | undefined {
  const usage = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
  const isCount = (item: unknown): item is number => typeof item === 'number' && Number.isFinite(item) && item >= 0;
  if (!isCount(usage.total_input_tokens) || !isCount(usage.total_output_tokens)) return undefined;
  const thoughtTokens = isCount(usage.total_thought_tokens) ? usage.total_thought_tokens : 0;
  return {
    inputTokens: usage.total_input_tokens,
    outputTokens: usage.total_output_tokens,
    thoughtTokens,
    cachedTokens: isCount(usage.total_cached_tokens) ? usage.total_cached_tokens : undefined,
    totalTokens: isCount(usage.total_tokens) ? usage.total_tokens : usage.total_input_tokens + usage.total_output_tokens + thoughtTokens,
  };
}
