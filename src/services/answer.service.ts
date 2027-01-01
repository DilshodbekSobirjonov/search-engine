import { getGeminiConfig } from '../config/gemini.config.ts';
import { estimateGeminiCost } from '../config/gemini-pricing.config.ts';
import { answerInstruction, queryInstruction } from '../config/gemini-prompts.config.ts';
import { searchConfig } from '../config/search.config.ts';
import { GeminiDecisionClient } from '../libs/gemini-decision.client.ts';
import { GeminiTextClient } from '../libs/gemini-text.client.ts';
import type { ContextSlice, SearchCandidate } from '../models/document.model.ts';
import type { CandidateTrace, ContextTrace, DecisionResult, ReportStage, StageEvent, StageTrace } from '../models/gemini.model.ts';
import { AppError } from '../utils/app-error.ts';
import { log, logError } from '../utils/logger.ts';
import { getWords } from '../utils/words.ts';
import { expandContext, labelContext } from './context.service.ts';
import { loadSources, retrieveQuestionCandidates } from './retrieval.service.ts';

interface NormalizedQuestion {
  correctedQuestion: string;
  semanticQuery: string;
  subQueries: string[];
  keywords: string[];
  answerLanguage: string;
}

interface QuestionContext {
  question: string;
  correctedQuestion?: string;
}

interface CheckedContext {
  context: ContextSlice[];
  evaluation: DecisionResult;
  round: number;
  candidateRank: number;
}

export interface AskOptions {
  question: string;
  sourceIds: string[];
  quality: 'standard' | 'high';
}

const querySchema = {
  type: 'object',
  properties: {
    correctedQuestion: { type: 'string' },
    semanticQuery: { type: 'string' },
    subQueries: { type: 'array', items: { type: 'string' } },
    keywords: { type: 'array', items: { type: 'string' } },
    answerLanguage: { type: 'string' },
  },
  required: ['correctedQuestion', 'semanticQuery', 'subQueries', 'keywords', 'answerLanguage'],
};

const answerSchema = {
  type: 'object',
  properties: {
    answer: { type: 'string' },
    citations: { type: 'array', items: { type: 'string' } },
  },
  required: ['answer', 'citations'],
};

function describeCandidate(candidate: SearchCandidate, rank: number): CandidateTrace {
  return {
    rank, title: candidate.document.source.title, locator: candidate.entry.locator,
    start: candidate.chunk.start, end: candidate.chunk.end,
    semanticScore: candidate.semanticScore, lexicalScore: candidate.lexicalScore, phraseWords: candidate.phraseWords, rankScore: candidate.rankScore,
    matchedQuery: candidate.matchedQuery,
    text: candidate.entry.body.slice(candidate.chunk.start, candidate.chunk.end),
  };
}

function describeContext(context: ContextSlice[], candidate: SearchCandidate, rank: number, radius: number): ContextTrace {
  return {
    candidate: describeCandidate(candidate, rank), radius,
    words: context.reduce((sum, item) => sum + getWords(item.text).length, 0),
    chars: context.reduce((sum, item) => sum + item.text.length, 0),
    slices: context,
  };
}

const thresholds = {
  relevant: searchConfig.relevantThreshold,
  sufficient: searchConfig.sufficientThreshold,
  partial: searchConfig.partialThreshold,
};

function parseAnswerLanguage(value: unknown): string {
  if (typeof value !== 'string' || value.length > 35) return 'und';
  try {
    return new Intl.Locale(value.trim()).baseName;
  } catch {
    return 'und';
  }
}

function boundedText(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  return text && text.length <= maxLength ? text : undefined;
}

function finalAction(best?: CheckedContext): NonNullable<StageTrace['action']> {
  if (best && best.evaluation.answers.sufficient.noul >= thresholds.sufficient) {
    return { type: 'answer', message: `Enough evidence. Generating an answer from round ${best.round}.` };
  }
  if (best && best.evaluation.answers.partial.noul > thresholds.partial) {
    return { type: 'partial', message: `No complete answer. Using the verified evidence from round ${best.round}.` };
  }
  return { type: 'stop', message: `Search finished: no relevant context supported even a partial answer (P > ${thresholds.partial}).` };
}

async function normalize(client: GeminiTextClient, model: string, question: string, timeoutMs: number, report: ReportStage): Promise<NormalizedQuestion> {
  const stage = { stage: 'normalization', label: 'Query normalization', model, timeoutMs } as const;
  const fallback = { correctedQuestion: question, semanticQuery: question, subQueries: [], keywords: [], answerLanguage: 'und' };
  report({ ...stage, state: 'running' });

  try {
    const result = await client.generateJson({
      model,
      instruction: queryInstruction,
      input: question, schema: querySchema, maxOutputTokens: 400, thinkingLevel: 'minimal', timeoutMs,
    });
    const data = result.data as Record<string, unknown> | null;
    const correctedQuestion = boundedText(data?.correctedQuestion, searchConfig.maxQuestionChars);
    const semanticQuery = boundedText(data?.semanticQuery, searchConfig.maxQuestionChars);
    const keywords = data?.keywords;
    if (!correctedQuestion || !semanticQuery || !Array.isArray(keywords) || keywords.length > 8 ||
      !keywords.every((item: unknown): item is string => boundedText(item, 100) !== undefined) ||
      typeof data?.answerLanguage !== 'string') {
      report({ ...stage, state: 'failed', usage: result.usage, detail: 'Invalid normalization: using the original question.',
        trace: { query: { ...fallback, fallback: true } } });
      return fallback;
    }
    const rawSubQueries = data.subQueries;
    const subQueries = Array.isArray(rawSubQueries) && rawSubQueries.length <= searchConfig.maxSubqueries &&
      rawSubQueries.every((item: unknown): item is string => boundedText(item, searchConfig.maxQuestionChars) !== undefined)
      ? [...new Set(rawSubQueries.map(item => item.trim()))] : [];
    const normalized: NormalizedQuestion = {
      correctedQuestion,
      semanticQuery,
      subQueries: subQueries.length >= 2 ? subQueries : [],
      keywords: [...new Set(keywords.map(item => item.trim()))],
      answerLanguage: parseAnswerLanguage(data.answerLanguage),
    };
    report({ ...stage, state: 'completed', usage: result.usage,
      detail: `Query refined · ${normalized.keywords.length} keywords${normalized.subQueries.length ? ` · ${normalized.subQueries.length} local subqueries` : ''}`,
      trace: { query: { ...normalized, fallback: false } } });
    return normalized;
  } catch (error) {
    // Rewriting is an optimization, not a prerequisite for retrieval.
    logError('RAG', 'Normalization failed; falling back to original query', error);
    const reason = error instanceof AppError ? error.message : 'Could not normalize the query';
    report({ ...stage, state: 'failed', detail: `${reason}. Using the original question.`, trace: { query: { ...fallback, fallback: true } } });
    return fallback;
  }
}

async function checkCandidates(client: GeminiDecisionClient, questionContext: QuestionContext, candidates: SearchCandidate[], timeoutMs: number, report: ReportStage): Promise<CheckedContext | undefined> {
  let candidateIndex = 0;
  let expansionIndex = 0;
  let best: CheckedContext | undefined;

  for (let round = 1; round <= searchConfig.contextWordsPerRound.length && candidateIndex < candidates.length; round++) {
    const radius = searchConfig.contextWordsPerRound[expansionIndex];
    const candidate = candidates[candidateIndex];
    const context = expandContext(candidate, radius);
    const contextTrace = describeContext(context, candidate, candidateIndex + 1, radius);
    const stage = { stage: 'decision', label: `Decision · Round ${round}/${searchConfig.contextWordsPerRound.length}`, model: client.model, round, timeoutMs } as const;
    const detail = `Candidate #${candidateIndex + 1} · ${candidate.entry.locator} · ±${radius} words · ${contextTrace.words} words total`;
    report({ ...stage, state: 'running', detail, trace: { context: contextTrace, thresholds } });
    const evidence = context.map(({ title, locator, text }) => ({ title, locator, text }));
    let evaluation: DecisionResult;
    try {
      evaluation = await client.evaluate(JSON.stringify({ ...questionContext, evidence }));
    } catch (error) {
      report({ ...stage, state: 'failed', detail: error instanceof AppError ? error.message : 'Could not evaluate the context.' });
      throw error;
    }
    const { relevant, sufficient, partial } = evaluation.answers;
    const isRelevant = relevant.noul >= thresholds.relevant;
    const isFull = isRelevant && sufficient.noul >= thresholds.sufficient;
    const checked = { context, evaluation, round, candidateRank: candidateIndex + 1 };
    if (isFull || (isRelevant && (!best || partial.noul > best.evaluation.answers.partial.noul ||
      (partial.noul === best.evaluation.answers.partial.noul && sufficient.noul > best.evaluation.answers.sufficient.noul)))) best = checked;

    const canContinue = round < searchConfig.contextWordsPerRound.length;
    const canSwitch = candidateIndex + 1 < candidates.length;
    // A topical match without a direct answer should not consume every remaining round
    // while there are still other candidates to check.
    const hasPartialAnswer = partial.noul > thresholds.partial;
    const canExpand = isRelevant && expansionIndex + 1 < searchConfig.contextWordsPerRound.length && (hasPartialAnswer || !canSwitch);
    let action: NonNullable<StageTrace['action']>;
    if (isFull || !canContinue || (!canExpand && !canSwitch)) {
      action = finalAction(best);
    } else if (canExpand) {
      expansionIndex += 1;
      action = { type: 'expand', message: `Expanding candidate #${candidateIndex + 1} to ±${searchConfig.contextWordsPerRound[expansionIndex]} words: more evidence is needed for a complete answer.` };
    } else {
      candidateIndex += 1;
      expansionIndex = 0;
      const reason = !isRelevant ? 'the current fragment is not relevant' : !hasPartialAnswer ? 'the fragment is relevant but provides no direct answer' : 'the context limit has been reached';
      action = { type: 'next', message: `Moving to candidate #${candidateIndex + 1}: ${reason}.` };
    }
    report({ ...stage, state: 'completed', usage: evaluation.usage, detail,
      trace: { decision: evaluation.answers, thresholds, action, acceptedRound: ['answer', 'partial'].includes(action.type) ? best?.round : undefined } });
    if (action.type !== 'expand' && action.type !== 'next') return best;
  }
  return best;
}

export async function askQuestion(options: AskOptions, onStage?: ReportStage, requestId?: string) {
  const stages: StageEvent[] = [];
  const stageTimes = new Map<string, number>();
  const cost = { estimatedUsd: 0, complete: true };
  const report: ReportStage = event => {
    const key = `${event.stage}:${event.round ?? 0}`;
    if (event.state === 'running') stageTimes.set(key, Date.now());
    const durationMs = event.state !== 'running' ? Date.now() - (stageTimes.get(key) ?? Date.now()) : undefined;
    const { trace } = event;
    const usage = event.usage;
    const estimatedCostUsd = event.state === 'running' ? undefined : event.stage === 'retrieval' ? 0 :
      event.model && usage ? estimateGeminiCost(event.model, usage, stageTimes.get(key)) : undefined;
    if (event.state !== 'running') {
      if (estimatedCostUsd === undefined) cost.complete = false;
      else cost.estimatedUsd += estimatedCostUsd;
    }
    const tokenLine = usage ? ` | ${usage.totalTokens} tokens (input ${usage.inputTokens}, output ${usage.outputTokens}, thinking ${usage.thoughtTokens})` : event.state === 'running' ? '' : ' | token usage unknown';
    const priceLine = event.state === 'running' ? '' : estimatedCostUsd === undefined ? ' | cost unknown' : ` | ~$${estimatedCostUsd.toFixed(6)}`;
    log('RAG', `${event.state.toUpperCase()} | ${event.label}${event.model ? ` | ${event.model}` : ''}${durationMs !== undefined ? ` | ${durationMs} ms` : ''}${tokenLine}${priceLine}`);
    if (event.detail) log('RAG', `  ${event.detail}`);
    if (trace?.query) log('RAG', '  Normalized query', trace.query);
    for (const candidate of trace?.retrieval?.candidates ?? []) {
      log('RAG', `  #${candidate.rank} ${candidate.title} · ${candidate.locator} | cosine ${candidate.semanticScore.toFixed(3)} | lexical ${candidate.lexicalScore.toFixed(3)} | phrase ${candidate.phraseWords} words | RRF ${candidate.rankScore.toFixed(4)}`,
        { start: candidate.start, end: candidate.end, matchedQuery: candidate.matchedQuery });
    }
    if (trace?.context) log('RAG', `  Context: ${trace.context.words} words, ${trace.context.chars} characters`,
      { pages: trace.context.slices.map(({ locator, start, end }) => ({ locator, start, end })) });
    if (trace?.decision) {
      const { relevant, sufficient, partial } = trace.decision;
      log('RAG', `  P(yes) | relevance ${relevant.noul.toFixed(2)} | complete answer ${sufficient.noul.toFixed(2)} | at least partial ${partial.noul.toFixed(2)}`);
    }
    if (trace?.action) log('RAG', `  -> ${trace.action.message}`);
    const reported = { ...event, durationMs, requestId, estimatedCostUsd };
    stages.push(reported);
    onStage?.(reported);
  };
  const startedAt = Date.now();
  log('RAG', 'Question received', { documents: options.sourceIds.length, questionChars: options.question.length, quality: options.quality });
  // Validate documents before spending any API tokens.
  const documents = await loadSources(options.sourceIds);
  const config = getGeminiConfig();
  const textClient = new GeminiTextClient(config.apiKey);
  const decisionClient = new GeminiDecisionClient(config.apiKey, config.decisionModel, config.decisionTimeoutMs);
  const normalized = await normalize(textClient, config.queryModel, options.question, config.queryTimeoutMs, report);
  const questionContext: QuestionContext = {
    question: options.question,
    correctedQuestion: normalized.correctedQuestion === options.question ? undefined : normalized.correctedQuestion,
  };

  report({ stage: 'retrieval', state: 'running', label: 'Local hybrid search' });
  let candidates: SearchCandidate[];
  try {
    candidates = await retrieveQuestionCandidates(documents, { ...normalized, originalQuestion: options.question });
  } catch (error) {
    report({ stage: 'retrieval', state: 'failed', label: 'Local hybrid search', detail: error instanceof AppError ? error.message : 'Could not retrieve candidates.' });
    throw error;
  }
  const indexedChunks = documents.reduce((sum, document) => sum + document.chunks.length, 0);
  report({ stage: 'retrieval', state: 'completed', label: 'Local hybrid search',
    usage: { inputTokens: 0, outputTokens: 0, thoughtTokens: 0, totalTokens: 0 }, detail: `${candidates.length} candidates from ${indexedChunks} chunks · no API calls`,
    trace: { retrieval: { indexedChunks, candidates: candidates.map((candidate, index) => describeCandidate(candidate, index + 1)) } } });

  const best = await checkCandidates(decisionClient, questionContext, candidates, config.decisionTimeoutMs, report);
  const probability = best?.evaluation.answers.sufficient.noul ?? 0;
  const partialProbability = best?.evaluation.answers.partial.noul ?? 0;
  const full = probability >= searchConfig.sufficientThreshold;
  const partial = !full && partialProbability > searchConfig.partialThreshold;
  log('RAG', 'Decision outcome', { probability, partialProbability, full, partial, acceptedRound: full || partial ? best?.round : undefined });

  if (!best || (!full && !partial)) {
    log('RAG', 'Finished without sufficient evidence', { durationMs: Date.now() - startedAt });
    log('RAG', 'Query cost estimate', cost);
    return { status: 'insufficient', answer: 'The selected sources do not contain enough verified information to answer accurately.',
      citations: [], probability, partialProbability, stages, cost, durationMs: Date.now() - startedAt };
  }

  const model = options.quality === 'high' ? config.qualityModel : config.answerModel;
  const context = labelContext(best.context);
  log('RAG', 'Generating answer from accepted evidence', { model, slices: context.length, contextChars: context.reduce((sum, item) => sum + item.text.length, 0) });
  const generationStage = { stage: 'generation', label: 'Answer generation', model, timeoutMs: config.answerTimeoutMs } as const;
  report({ ...generationStage, state: 'running', detail: `${partial ? 'Partial answer' : 'Complete answer'} · candidate #${best.candidateRank}, round ${best.round} · ${context.length} fragments · language: ${normalized.answerLanguage === 'und' ? 'from original question' : normalized.answerLanguage}`, trace: { acceptedRound: best.round } });

  const generated = await textClient.generateJson({
    model,
    instruction: answerInstruction,
    input: JSON.stringify({ ...questionContext, answerLanguage: normalized.answerLanguage, status: partial ? 'partial' : 'sufficient',
      evidence: context.map(({ id, title, locator, text }) => ({ id, title, locator, text })) }),
    schema: answerSchema, maxOutputTokens: 1_000,
    thinkingLevel: model.includes('flash-lite') ? 'minimal' : 'low', timeoutMs: config.answerTimeoutMs,
  }).catch(error => {
    report({ ...generationStage, state: 'failed', detail: error instanceof AppError ? error.message : 'Could not generate an answer.' });
    throw error;
  });
  const answer = generated.data as { answer?: unknown; citations?: unknown } | null;
  if (typeof answer?.answer !== 'string' || !answer.answer.trim() || !Array.isArray(answer.citations)) {
    report({ ...generationStage, state: 'failed', usage: generated.usage, detail: 'Invalid answer JSON.' });
    throw new AppError(502, 'Invalid structured answer');
  }
  const allowedIds = new Set(context.map(item => item.id));
  if (!answer.citations.length || !answer.citations.every((id: unknown) => typeof id === 'string' && allowedIds.has(id))) {
    report({ ...generationStage, state: 'failed', usage: generated.usage, detail: 'Missing or invalid evidence citations.' });
    log('RAG', 'Generated response has missing or invalid citations', { durationMs: Date.now() - startedAt });
    log('RAG', 'Query cost estimate', cost);
    return { status: 'insufficient', answer: 'Could not verify the sources cited in the generated answer.',
      citations: [], probability, partialProbability, stages, cost, durationMs: Date.now() - startedAt };
  }
  const citationIds = new Set(answer.citations);
  const citations = context.filter(item => citationIds.has(item.id));
  report({ ...generationStage, state: 'completed', usage: generated.usage });
  log('RAG', 'Answer completed', { status: full ? 'answered' : 'partial', citations: citations.length, durationMs: Date.now() - startedAt });
  log('RAG', 'Query cost estimate', cost);
  return { status: full ? 'answered' : 'partial', answer: answer.answer, citations, probability, partialProbability, stages, cost, durationMs: Date.now() - startedAt };
}
