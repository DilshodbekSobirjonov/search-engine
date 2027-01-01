export const searchConfig = {
  maxUploadBytes: 1024 * 1024 * 1024,
  maxTextUploadBytes: 12 * 1024 * 1024,
  maxDocumentChars: 3_000_000,
  maxChunks: 6_000,
  maxDocumentsPerSearch: 10,
  maxQuestionChars: 1_000,
  maxEntryChars: 16_000,
  chunkWords: 100,
  chunkOverlapWords: 20,
  chunkMaxChars: 1_600,
  embeddingBatchSize: 24,
  topK: 3,
  maxSubqueries: 3,
  minPhraseWords: 4,
  maxContextChars: 5_000,
  contextWordsPerRound: [50, 100, 125] as const,
  relevantThreshold: 0.5,
  sufficientThreshold: 0.7,
  partialThreshold: 0.5,
} as const;

export function getEmbeddingConfig(env = process.env) {
  return {
    model: env.EMBEDDING_MODEL?.trim() || 'Xenova/multilingual-e5-small',
    provider: env.EMBEDDING_PROVIDER?.trim() || 'local',
  };
}
