import { loadEnv } from '../src/config/env.ts';
import { getEmbeddingConfig } from '../src/config/search.config.ts';
import { prepareEmbeddingModel } from '../src/libs/embedding.client.ts';

loadEnv();
console.log(`Preparing local model: ${getEmbeddingConfig().model}`);
await prepareEmbeddingModel();
console.log('Local model ready.');
