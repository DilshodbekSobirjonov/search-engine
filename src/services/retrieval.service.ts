import { getEmbeddingConfig, searchConfig } from '../config/search.config.ts';
import { embedTexts } from '../libs/embedding.client.ts';
import type { IndexedDocument, SearchCandidate } from '../models/document.model.ts';
import { readDocument } from '../storage/document.store.ts';
import { AppError } from '../utils/app-error.ts';
import { getTerms, longestMatchingPhrase } from '../utils/words.ts';
import { log } from '../utils/logger.ts';

const retrievalWeights = {
  semantic: { semantic: 1, lexical: 0, phrase: 0 },
  lexical: { semantic: 0, lexical: 1, phrase: 0 },
  hybrid: { semantic: 1, lexical: 0.7, phrase: 0 },
  full: { semantic: 1, lexical: 0.7, phrase: 1 },
} as const;

export type RetrievalMode = keyof typeof retrievalWeights;

interface RetrievalQuery {
  correctedQuestion: string;
  semanticQuery: string;
  subQueries: string[];
  keywords: string[];
  originalQuestion: string;
}

function cosine(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) throw new AppError(409, 'Embedding dimensions changed. Reindex the document.');
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  return normA && normB ? dot / Math.sqrt(normA * normB) : 0;
}

function overlaps(a: SearchCandidate, b: SearchCandidate): boolean {
  if (a.chunk.entry_id !== b.chunk.entry_id) return false;
  return Math.max(a.chunk.start, b.chunk.start) < Math.min(a.chunk.end, b.chunk.end);
}

export async function loadSources(sourceIds: string[]): Promise<IndexedDocument[]> {
  const started = Date.now();
  log('Search', 'Loading selected indexes', { count: sourceIds.length });
  const documents: IndexedDocument[] = [];
  for (const id of [...new Set(sourceIds)]) {
    const document = await readDocument(id);
    if (document.embeddingModel !== getEmbeddingConfig().model) {
      throw new AppError(409, 'Embedding model changed. Reindex the document before searching.');
    }
    documents.push(document);
    log('Search', 'Index loaded', { id, chunks: document.chunks.length, entries: document.entries.length });
  }
  log('Search', 'Indexes ready', { durationMs: Date.now() - started });
  return documents;
}

export async function retrieveCandidates(documents: IndexedDocument[], question: string, semanticQuery = question, keywords: string[] = [], originalQuestion = question, mode: RetrievalMode = 'full'): Promise<SearchCandidate[]> {
  const started = Date.now();
  const weights = retrievalWeights[mode];
  // Use corrected text for embeddings; retain original wording for exact phrase matches.
  const queryTexts = [...new Set([question, semanticQuery])];
  const phraseQueries = weights.phrase ? [...new Set([originalQuestion, ...queryTexts].map(text => getTerms(text).join(' ')))]
    .map(text => text.split(' ')).filter(terms => terms.length >= searchConfig.minPhraseWords) : [];
  log('Search', 'Embedding query and keyword preparation', { mode, queryVariants: queryTexts.length, keywords: keywords.length });
  const vectors = weights.semantic ? await embedTexts(queryTexts, 'query') : [];
  const queryTerms = new Set(weights.lexical ? getTerms([question, semanticQuery, ...keywords].join(' ')) : []);
  log('Search', 'Scoring vectors and keywords', { documents: documents.length, queryTerms: queryTerms.size, chunks: documents.reduce((sum, doc) => sum + doc.chunks.length, 0) });
  const candidates: SearchCandidate[] = [];
  const matchesByCandidate = new Map<SearchCandidate, Map<string, number>>();
  const documentFrequency = new Map<string, number>();

  for (const document of documents) {
    const entryById = new Map(document.entries.map(entry => [entry._id, entry]));
    for (const chunk of document.chunks) {
      const entry = entryById.get(chunk.entry_id);
      if (!entry) continue;
      const semanticScore = vectors.length ? Math.max(...vectors.map(vector => cosine(vector, chunk.embedding))) : 0;
      const terms = weights.lexical || weights.phrase ? getTerms(entry.body.slice(chunk.start, chunk.end)) : [];
      const phraseWords = Math.max(0, ...phraseQueries.map(query => longestMatchingPhrase(terms, query)));
      const candidate = { document, entry, chunk, semanticScore, phraseWords, lexicalScore: 0, rankScore: 0 };
      const matches = new Map<string, number>();
      for (const term of terms) if (queryTerms.has(term)) matches.set(term, (matches.get(term) || 0) + 1);
      for (const term of matches.keys()) documentFrequency.set(term, (documentFrequency.get(term) || 0) + 1);
      matchesByCandidate.set(candidate, matches);
      candidates.push(candidate);
    }
  }

  // A compact lexical score with inverse document frequency and capped term frequency.
  for (const candidate of candidates) {
    for (const [term, count] of matchesByCandidate.get(candidate) || []) {
      const frequency = documentFrequency.get(term) || 0;
      candidate.lexicalScore += Math.log(1 + (candidates.length - frequency + 0.5) / (frequency + 0.5)) * count / (1 + count);
    }
  }

  // Reciprocal rank fusion avoids mixing incompatible cosine and lexical score scales.
  if (weights.semantic) [...candidates].sort((a, b) => b.semanticScore - a.semanticScore)
    .forEach((candidate, index) => { candidate.rankScore += weights.semantic / (60 + index + 1); });
  if (weights.lexical) candidates.filter(candidate => candidate.lexicalScore > 0).sort((a, b) => b.lexicalScore - a.lexicalScore)
    .forEach((candidate, index) => { candidate.rankScore += weights.lexical / (60 + index + 1); });
  // Longer verbatim matches are stronger evidence than a generic semantic match.
  if (weights.phrase) candidates.filter(candidate => candidate.phraseWords >= searchConfig.minPhraseWords).sort((a, b) => b.phraseWords - a.phraseWords).forEach((candidate, index) => {
    const weight = Math.min((candidate.phraseWords - searchConfig.minPhraseWords + 1) / 5, 1);
    candidate.rankScore += weights.phrase * weight / (60 + index + 1);
  });

  const selected: SearchCandidate[] = [];
  for (const candidate of [...candidates].sort((a, b) => b.rankScore - a.rankScore)) {
    if (candidate.rankScore <= 0) break;
    if (selected.some(other => overlaps(candidate, other))) continue;
    selected.push(candidate);
    if (selected.length === searchConfig.topK) break;
  }
  log('Search', 'Ranking completed', { mode, evaluated: candidates.length, selected: selected.length, durationMs: Date.now() - started });
  return selected;
}

export async function retrieveQuestionCandidates(documents: IndexedDocument[], query: RetrievalQuery): Promise<SearchCandidate[]> {
  const fullRanking = await retrieveCandidates(documents, query.correctedQuestion, query.semanticQuery, query.keywords, query.originalQuestion);
  if (query.subQueries.length < 2) return fullRanking;

  // Search each requested fact independently using the same local multilingual index.
  // Only the final topK candidates are eligible for the shared Decision round budget.
  const rankings: SearchCandidate[][] = [];
  for (const subQuery of query.subQueries.slice(0, searchConfig.maxSubqueries)) {
    const ranking = await retrieveCandidates(documents, subQuery);
    rankings.push(ranking.map(candidate => ({ ...candidate, matchedQuery: subQuery })));
  }
  rankings.push(fullRanking.map(candidate => ({ ...candidate, matchedQuery: query.correctedQuestion })));

  const selected: SearchCandidate[] = [];
  for (let rank = 0; rank < searchConfig.topK; rank++) {
    for (const ranking of rankings) {
      const candidate = ranking[rank];
      if (!candidate || selected.some(other => overlaps(candidate, other))) continue;
      selected.push(candidate);
      if (selected.length === searchConfig.topK) break;
    }
    if (selected.length === searchConfig.topK) break;
  }
  log('Search', 'Combined independent query rankings', { subQueries: query.subQueries.length, selected: selected.length });
  return selected;
}
