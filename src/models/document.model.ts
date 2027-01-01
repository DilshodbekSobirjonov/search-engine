export type DocumentFormat = 'pdf' | 'txt' | 'md';

export interface Source {
  _id: string;
  title: string;
  format: DocumentFormat;
}

export interface Entry {
  _id: string;
  source_id: string;
  position: number;
  heading?: string;
  body: string;
  locator: string;
  allow_direct: boolean;
}

export interface Chunk {
  _id: string;
  entry_id: string;
  // UTF-16 offsets in Entry.body, with an exclusive end (String.slice).
  start: number;
  end: number;
  embedding: number[];
}

export interface IndexedDocument {
  version: 1;
  source: Source;
  entries: Entry[];
  chunks: Chunk[];
  embeddingModel: string;
  tokenCount?: number;
  createdAt: string;
}

export interface DocumentSummary {
  id: string;
  title: string;
  format: DocumentFormat;
  entryCount: number;
  chunkCount: number;
  tokenCount?: number;
  tokenCountModel?: string;
  createdAt: string;
}

export interface ContextSlice {
  sourceId: string;
  title: string;
  locator: string;
  entryId: string;
  start: number;
  end: number;
  text: string;
}

export interface SearchCandidate {
  document: IndexedDocument;
  entry: Entry;
  chunk: Chunk;
  semanticScore: number;
  lexicalScore: number;
  phraseWords: number;
  rankScore: number;
  matchedQuery?: string;
}
