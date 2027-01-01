import { mkdir } from 'node:fs/promises';
import { modelCacheDirectory } from '../config/paths.ts';
import { getEmbeddingConfig } from '../config/search.config.ts';
import { AppError } from '../utils/app-error.ts';
import { log, logError } from '../utils/logger.ts';

type EmbeddingKind = 'query' | 'passage';
type Extractor = (texts: string[], options: { pooling: 'mean'; normalize: boolean }) => Promise<{ tolist(): unknown }>;

let extractorPromise: Promise<Extractor> | undefined;

async function createExtractor(allowDownload: boolean): Promise<Extractor> {
  const config = getEmbeddingConfig();
  const started = Date.now();
  log('Embedding', 'Loading local model', { model: config.model, device: 'cpu', dtype: 'q8', allowDownload });
  if (config.provider !== 'local') throw new AppError(400, 'Only local embeddings are configured');

  let transformers: typeof import('@huggingface/transformers');
  try {
    transformers = await import('@huggingface/transformers');
  } catch (error) {
    logError('Embedding', 'Transformers.js import failed', error);
    throw new AppError(503, 'Transformers.js is unavailable. Install project dependencies first.');
  }

  await mkdir(modelCacheDirectory, { recursive: true });
  transformers.env.cacheDir = modelCacheDirectory;
  transformers.env.allowRemoteModels = allowDownload;
  transformers.env.allowLocalModels = true;

  try {
    const extractor = await transformers.pipeline('feature-extraction', config.model, {
      dtype: 'q8',
      device: 'cpu',
      local_files_only: !allowDownload,
    });
    log('Embedding', 'Model ready', { model: config.model, durationMs: Date.now() - started });
    return extractor as unknown as Extractor;
  } catch (error) {
    logError('Embedding', 'Model loading failed', error);
    throw new AppError(503, allowDownload
      ? 'Could not prepare the local embedding model. Check network access and the model ID.'
      : 'Local embedding model is not ready. Run npm run model:prepare first.');
  }
}

export async function prepareEmbeddingModel(): Promise<void> {
  await createExtractor(true);
}

async function getExtractor(): Promise<Extractor> {
  if (!extractorPromise) {
    extractorPromise = createExtractor(false).catch(error => {
      extractorPromise = undefined;
      throw error;
    });
  }
  return extractorPromise;
}

export async function embedTexts(texts: string[], kind: EmbeddingKind): Promise<number[][]> {
  if (texts.length === 0) return [];
  const model = getEmbeddingConfig().model;
  const extractor = await getExtractor();
  // E5 models use a retrieval-specific prefix for queries and passages.
  const inputs = model.toLowerCase().includes('e5') ? texts.map(text => `${kind}: ${text}`) : texts;
  const started = Date.now();
  log('Embedding', 'Running inference', { kind, count: inputs.length });
  const output = await extractor(inputs, { pooling: 'mean', normalize: true }).catch(error => {
    logError('Embedding', 'Inference failed', error);
    throw error;
  });
  const vectors = output.tolist();

  if (!Array.isArray(vectors) || vectors.length !== texts.length || !vectors.every(vector =>
    Array.isArray(vector) && vector.length > 0 && vector.every(value => typeof value === 'number' && Number.isFinite(value)))) {
    throw new AppError(502, 'Invalid local embedding output');
  }
  log('Embedding', 'Inference completed', { kind, count: texts.length, durationMs: Date.now() - started });
  return vectors as number[][];
}
