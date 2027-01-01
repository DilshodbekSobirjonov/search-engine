import type { Request, Response } from 'express';
import { searchConfig } from '../config/search.config.ts';
import { askQuestion, type AskOptions } from '../services/answer.service.ts';
import { searchDocuments } from '../services/search.service.ts';
import { AppError } from '../utils/app-error.ts';
import { logError } from '../utils/logger.ts';

function parseRequest(body: unknown): AskOptions {
  if (!body || typeof body !== 'object') throw new AppError(400, 'JSON request body required');
  const input = body as Record<string, unknown>;
  if (typeof input.question !== 'string' || !input.question.trim() || input.question.length > searchConfig.maxQuestionChars) {
    throw new AppError(400, `Question must contain 1 to ${searchConfig.maxQuestionChars} characters`);
  }
  if (!Array.isArray(input.sourceIds) || input.sourceIds.length < 1 || input.sourceIds.length > searchConfig.maxDocumentsPerSearch || !input.sourceIds.every(id => typeof id === 'string')) {
    throw new AppError(400, `Select 1 to ${searchConfig.maxDocumentsPerSearch} documents`);
  }
  if (input.quality !== undefined && input.quality !== 'standard' && input.quality !== 'high') {
    throw new AppError(400, 'quality must be standard or high');
  }
  return { question: input.question.trim(), sourceIds: input.sourceIds, quality: input.quality === 'high' ? 'high' : 'standard' };
}

export async function search(request: Request, response: Response) {
  const options = parseRequest(request.body);
  response.json({ candidates: await searchDocuments(options.question, options.sourceIds) });
}

export async function ask(request: Request, response: Response) {
  response.json(await askQuestion(parseRequest(request.body), undefined, response.locals.requestId));
}

export async function askStream(request: Request, response: Response) {
  const options = parseRequest(request.body);
  response.status(200).set({ 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' });
  response.flushHeaders();

  function send(event: unknown) {
    if (response.destroyed || response.writableEnded) throw new AppError(499, 'Client disconnected');
    response.write(`${JSON.stringify(event)}\n`);
  }

  try {
    const result = await askQuestion(options, event => send({ type: 'stage', ...event }), response.locals.requestId);
    send({ type: 'result', result });
  } catch (error) {
    logError('RAG', 'Streaming request failed', error);
    if (!response.destroyed && !response.writableEnded) {
      send({ type: 'error', message: error instanceof AppError ? error.message : 'Request failed' });
    }
  } finally {
    if (!response.destroyed && !response.writableEnded) response.end();
  }
}
