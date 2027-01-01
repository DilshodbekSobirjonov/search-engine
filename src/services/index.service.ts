import { randomUUID } from 'node:crypto';
import { getEmbeddingConfig, searchConfig } from '../config/search.config.ts';
import { embedTexts } from '../libs/embedding.client.ts';
import type { DocumentFormat, DocumentSummary, Entry, IndexedDocument } from '../models/document.model.ts';
import { saveDocument } from '../storage/document.store.ts';
import type { UploadedFile } from '../storage/upload.store.ts';
import { AppError } from '../utils/app-error.ts';
import { log, toMiB } from '../utils/logger.ts';
import { splitEntry } from './chunk.service.ts';
import { convertDocument } from './conversion.service.ts';

export async function indexDocument(title: string, format: DocumentFormat, file: UploadedFile): Promise<DocumentSummary> {
  const started = Date.now();
  log('Index', 'Reading document', { format, sizeMiB: toMiB(file.size) });
  const converted = await convertDocument(file, format);
  log('Index', 'Text extracted', { entries: converted.length, durationMs: Date.now() - started });
  const source = { _id: randomUUID(), title, format };
  const entries: Entry[] = converted.map((entry, position) => ({
    _id: randomUUID(), source_id: source._id, position,
    ...entry, allow_direct: false,
  }));

  const chunks = entries.flatMap(splitEntry);
  if (chunks.length === 0) throw new AppError(422, 'Document contains no indexable text');
  if (chunks.length > searchConfig.maxChunks) throw new AppError(413, 'Document exceeds the chunk limit');
  log('Index', 'Chunks prepared; generating local embeddings', { chunks: chunks.length, batchSize: searchConfig.embeddingBatchSize });

  const entryById = new Map(entries.map(entry => [entry._id, entry]));
  for (let offset = 0; offset < chunks.length; offset += searchConfig.embeddingBatchSize) {
    const batch = chunks.slice(offset, offset + searchConfig.embeddingBatchSize);
    const texts = batch.map(chunk => entryById.get(chunk.entry_id)!.body.slice(chunk.start, chunk.end));
    const batchStarted = Date.now();
    const embeddings = await embedTexts(texts, 'passage');
    batch.forEach((chunk, index) => { chunk.embedding = embeddings[index]; });
    log('Index', 'Embedding batch completed', { embedded: offset + batch.length, total: chunks.length, batchMs: Date.now() - batchStarted, percent: Math.round((offset + batch.length) / chunks.length * 100) });
  }

  const document: IndexedDocument = {
    version: 1, source, entries, chunks,
    embeddingModel: getEmbeddingConfig().model,
    createdAt: new Date().toISOString(),
  };
  // No partially indexed document becomes visible to search.
  const summary = await saveDocument(document);
  log('Index', 'Index saved', { chunks: summary.chunkCount, durationMs: Date.now() - started, rssMiB: toMiB(process.memoryUsage().rss) });
  return summary;
}
