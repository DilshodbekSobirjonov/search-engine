import type { Request, Response } from 'express';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { getEmbeddingConfig, searchConfig } from '../config/search.config.ts';
import { modelFile, viewerDirectory, viewsDirectory } from '../config/paths.ts';

export function showHome(_request: Request, response: Response) {
  response.render('index', {
    embeddingModel: getEmbeddingConfig().model,
    maxUploadBytes: searchConfig.maxUploadBytes,
    maxTextUploadBytes: searchConfig.maxTextUploadBytes,
  });
}

// Fixed asset paths; never use a user-supplied filename to read server files.
export const viewAssets = [
  { url: '/assets/app.js', file: path.join(viewsDirectory, 'app.js'), type: 'text/javascript' },
  { url: '/assets/styles.css', file: path.join(viewsDirectory, 'styles.css'), type: 'text/css' },
  { url: '/er/', file: path.join(viewerDirectory, 'index.html'), type: 'text/html' },
  { url: '/er/styles.css', file: path.join(viewerDirectory, 'styles.css'), type: 'text/css' },
  { url: '/er/diagram.js', file: path.join(viewerDirectory, 'diagram.js'), type: 'text/javascript' },
  { url: '/src/models/schema.js', file: modelFile, type: 'text/javascript' },
];

export async function serveAsset(response: Response, file: string, type: string) {
  response.type(`${type}; charset=utf-8`).send(await readFile(file));
}
