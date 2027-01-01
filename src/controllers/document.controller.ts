import type { Request, Response } from 'express';
import { searchConfig } from '../config/search.config.ts';
import type { DocumentFormat } from '../models/document.model.ts';
import { indexDocument } from '../services/index.service.ts';
import { deleteDocument, listDocuments } from '../storage/document.store.ts';
import { saveUpload, removeUpload, type UploadedFile } from '../storage/upload.store.ts';
import { AppError } from '../utils/app-error.ts';
import { log, logError, toMiB } from '../utils/logger.ts';

let indexing = false;

function getFilename(request: Request): string {
  const header = request.headers['x-document-name'];
  if (typeof header !== 'string') throw new AppError(400, 'X-Document-Name is required');
  let title: string;
  try { title = decodeURIComponent(header); } catch { throw new AppError(400, 'Invalid document name'); }
  title = title.replace(/[\x00-\x1f\x7f]/g, '').trim();
  if (!title || title.length > 200) throw new AppError(400, 'Document name must contain 1 to 200 characters');
  return title;
}

export async function uploadDocument(request: Request, response: Response) {
  if (indexing) throw new AppError(409, 'A document is already being indexed');
  const title = getFilename(request);
  const extension = title.split('.').pop()?.toLowerCase();
  if (!['pdf', 'txt', 'md'].includes(extension || '')) throw new AppError(415, 'Supported formats: PDF, TXT, MD');
  if (request.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/octet-stream') {
    throw new AppError(415, 'Upload the file as application/octet-stream');
  }
  const expectedBytes = request.headers['content-length'] === undefined ? undefined : Number(request.headers['content-length']);
  const maxBytes = extension === 'pdf' ? searchConfig.maxUploadBytes : searchConfig.maxTextUploadBytes;
  if (expectedBytes !== undefined && (!Number.isSafeInteger(expectedBytes) || expectedBytes < 0)) throw new AppError(400, 'Invalid content length');
  if (expectedBytes !== undefined && expectedBytes > maxBytes) {
    response.set('Connection', 'close');
    throw new AppError(413, `File exceeds the ${toMiB(maxBytes)} MiB upload limit`);
  }

  indexing = true;
  let upload: UploadedFile | undefined;
  const started = Date.now();
  try {
    log('Upload', 'Started', { format: extension, sizeMiB: expectedBytes !== undefined ? toMiB(expectedBytes) : undefined });
    // Stream the file directly to disk instead of buffering it in memory.
    upload = await saveUpload(request, maxBytes, expectedBytes);
    const summary = await indexDocument(title, extension as DocumentFormat, upload);
    log('Upload', 'Completed', { chunks: summary.chunkCount, durationMs: Date.now() - started });
    response.status(201).json(summary);
  } catch (error) {
    logError('Upload', 'Indexing failed', error);
    throw error;
  } finally {
    if (upload) await removeUpload(upload.filePath);
    indexing = false;
  }
}

export async function getDocuments(_request: Request, response: Response) {
  response.json(await listDocuments());
}

export async function removeDocument(request: Request<{ id: string }>, response: Response) {
  await deleteDocument(request.params.id);
  response.status(204).end();
}
