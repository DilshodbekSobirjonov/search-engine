import { mkdir, readdir, readFile, writeFile, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { documentsDirectory } from '../config/paths.ts';
import type { DocumentSummary, IndexedDocument } from '../models/document.model.ts';
import { AppError } from '../utils/app-error.ts';
import { countDocumentTokens } from '../libs/tokenizer.client.ts';

const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const legacyTokenCounts = new Map<string, number>();

function filePath(id: string): string {
  if (!idPattern.test(id)) throw new AppError(400, 'Invalid document ID');
  return path.join(documentsDirectory, `${id}.json`);
}

export async function summarizeDocument(document: IndexedDocument): Promise<DocumentSummary> {
  let tokenCount = document.tokenCount ?? legacyTokenCounts.get(document.source._id);
  if (tokenCount === undefined) {
    tokenCount = await countDocumentTokens(document.entries, document.embeddingModel);
    if (tokenCount !== undefined) legacyTokenCounts.set(document.source._id, tokenCount);
  }
  return {
    id: document.source._id,
    title: document.source.title,
    format: document.source.format,
    entryCount: document.entries.length,
    chunkCount: document.chunks.length,
    tokenCount,
    tokenCountModel: tokenCount === undefined ? undefined : document.embeddingModel,
    createdAt: document.createdAt,
  };
}

export async function saveDocument(document: IndexedDocument): Promise<DocumentSummary> {
  const summary = await summarizeDocument(document);
  document.tokenCount = summary.tokenCount;
  await mkdir(documentsDirectory, { recursive: true });
  const destination = filePath(document.source._id);
  const temporary = `${destination}.${randomUUID()}.tmp`;

  try {
    await writeFile(temporary, JSON.stringify(document), { encoding: 'utf8', flag: 'wx' });
    await rename(temporary, destination);
  } catch (error) {
    await unlink(temporary).catch(() => {});
    throw error;
  }
  return summary;
}

export async function readDocument(id: string): Promise<IndexedDocument> {
  const location = filePath(id);
  let content: string;
  try {
    content = await readFile(location, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new AppError(404, 'Document not found');
    throw error;
  }
  const document = JSON.parse(content) as IndexedDocument;
  if (document.version !== 1 || document.source?._id !== id || !Array.isArray(document.entries) || !Array.isArray(document.chunks)) {
    throw new AppError(500, 'Invalid local document index');
  }
  // Convert legacy generated labels on read without modifying stored text or offsets.
  for (const entry of document.entries) {
    entry.locator = entry.locator.replace(/^Страница (\d+)$/, 'Page $1').replace(/^Раздел (\d+)$/, 'Section $1');
  }
  return document;
}

export async function listDocuments(): Promise<DocumentSummary[]> {
  await mkdir(documentsDirectory, { recursive: true });
  const files = await readdir(documentsDirectory);
  const summaries: DocumentSummary[] = [];
  // Read one document at a time instead of loading every vector into memory at once.
  for (const file of files) {
    if (!file.endsWith('.json') || !idPattern.test(file.slice(0, -5))) continue;
    summaries.push(await summarizeDocument(await readDocument(file.slice(0, -5))));
  }
  return summaries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function deleteDocument(id: string): Promise<void> {
  try {
    await unlink(filePath(id));
    legacyTokenCounts.delete(id);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new AppError(404, 'Document not found');
    throw error;
  }
}
