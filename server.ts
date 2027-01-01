import { loadEnv } from './src/config/env.ts';
import { getServerConfig } from './src/config/server.config.ts';
import { createApp } from './src/app.ts';
import { getEmbeddingConfig, searchConfig } from './src/config/search.config.ts';
import { log, toMiB } from './src/utils/logger.ts';

loadEnv();
const app = createApp();
const { host, port } = getServerConfig();
const server = app.listen(port, host);

let shuttingDown = false;

function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Semantic Search stopping (${signal})`);
  server.close((error?: Error) => {
    if (error) {
      console.error('Server shutdown failed:', error);
      process.exitCode = 1;
    }
  });
}

process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));
process.once('exit', code => console.log(`Semantic Search stopped (exit code ${code})`));

server.once('listening', () => {
  console.log(`Semantic Search: http://${host}:${port} (PID ${process.pid})`);
  log('Server', 'Configuration', { node: process.version, pid: process.pid, maxPdfMiB: toMiB(searchConfig.maxUploadBytes), maxTextMiB: toMiB(searchConfig.maxTextUploadBytes), embeddingModel: getEmbeddingConfig().model });
});

server.once('error', (error: Error) => {
  console.error(`Server startup failed: ${error.message}`);
  process.exitCode = 1;
});
