import { expandContext } from '../../src/services/context.service.ts';
import { getTerms } from '../../src/utils/words.ts';
import type { SearchCandidate } from '../../src/models/document.model.ts';

export interface Evidence {
  locator: string;
  article?: number;
  phrase: string;
}

export interface BenchmarkCase {
  id: string;
  category: string;
  question: string;
  expectedAnswer: string;
  evidence: Evidence[];
}

function normalizedWords(text: string): string {
  return ` ${getTerms(text).join(' ')} `;
}

export function containsEvidence(text: string, phrase: string): boolean {
  return normalizedWords(text).includes(normalizedWords(phrase));
}

export function evaluateCandidates(candidates: SearchCandidate[], evidence: Evidence[], radius: number, durationMs: number) {
  const results = candidates.map((candidate, index) => {
    const context = expandContext(candidate, radius);
    const matchingEvidence = evidence.flatMap((item, evidenceIndex) =>
      context.some(slice => slice.locator === item.locator && containsEvidence(slice.text, item.phrase)) ? [evidenceIndex] : []);

    return {
      rank: index + 1,
      locator: candidate.entry.locator,
      contextLocators: [...new Set(context.map(slice => slice.locator))],
      start: candidate.chunk.start,
      end: candidate.chunk.end,
      semanticScore: candidate.semanticScore,
      lexicalScore: candidate.lexicalScore,
      phraseWords: candidate.phraseWords,
      rankScore: candidate.rankScore,
      matchingEvidence,
    };
  });
  const matched = new Set(results.flatMap(result => result.matchingEvidence));
  const firstHit = results.find(result => result.matchingEvidence.length > 0)?.rank;
  return {
    hitAt1: firstHit === 1,
    hitAt3: firstHit !== undefined,
    recallAt3: matched.size / evidence.length,
    completeAt3: matched.size === evidence.length,
    completeInOneContext: results.some(result => result.matchingEvidence.length === evidence.length),
    reciprocalRankAt3: firstHit ? 1 / firstHit : 0,
    pageHitAt3: results.some(result => result.contextLocators.some(locator => evidence.some(item => item.locator === locator))),
    durationMs,
    candidates: results,
  };
}

export type CaseMetrics = ReturnType<typeof evaluateCandidates>;

export function summarize(results: CaseMetrics[]) {
  const mean = (values: number[]) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
  const times = results.map(result => result.durationMs).sort((a, b) => a - b);
  const percent = (values: boolean[]) => mean(values.map(Number)) * 100;
  return {
    cases: results.length,
    hitAt1: percent(results.map(result => result.hitAt1)),
    hitAt3: percent(results.map(result => result.hitAt3)),
    recallAt3: mean(results.map(result => result.recallAt3)) * 100,
    completeAt3: percent(results.map(result => result.completeAt3)),
    completeInOneContext: percent(results.map(result => result.completeInOneContext)),
    mrrAt3: mean(results.map(result => result.reciprocalRankAt3)),
    pageHitAt3: percent(results.map(result => result.pageHitAt3)),
    meanMs: mean(times),
    p95Ms: times[Math.max(0, Math.ceil(times.length * 0.95) - 1)] ?? 0,
  };
}
