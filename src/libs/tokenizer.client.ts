import path from 'node:path';
import { access } from 'node:fs/promises';
import type { PreTrainedTokenizer } from '@huggingface/transformers';
import { modelCacheDirectory } from '../config/paths.ts';
import type { Entry } from '../models/document.model.ts';
import { log, logError } from '../utils/logger.ts';

const tokenizers = new Map<string, Promise<PreTrainedTokenizer>>();

async function loadTokenizer(model: string): Promise<PreTrainedTokenizer> {
  const directory = path.resolve(modelCacheDirectory, model);
  const relative = path.relative(modelCacheDirectory, directory);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('Invalid tokenizer path');
  // Check cached files before loading. Never download anything for document statistics.
  await access(path.join(directory, 'tokenizer.json'));
  await access(path.join(directory, 'tokenizer_config.json'));
  const { AutoTokenizer } = await import('@huggingface/transformers');
  return AutoTokenizer.from_pretrained(directory, { local_files_only: true });
}

export async function countDocumentTokens(entries: Entry[], model: string): Promise<number | undefined> {
  try {
    let pending = tokenizers.get(model);
    if (!pending) {
      pending = loadTokenizer(model).catch(error => {
        tokenizers.delete(model);
        throw error;
      });
      tokenizers.set(model, pending);
    }
    const tokenizer = await pending;
    const count = entries.reduce((sum, entry) => sum + tokenizer.encode(entry.body, { add_special_tokens: false }).length, 0);
    log('Tokenizer', 'Document tokens counted locally', { model, entries: entries.length, tokens: count });
    return count;
  } catch (error) {
    // Statistics must not prevent an otherwise valid document from being used.
    logError('Tokenizer', 'Document token count unavailable', error);
    return undefined;
  }
}
