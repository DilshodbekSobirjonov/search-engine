import { existsSync } from 'node:fs';
import path from 'node:path';
import { projectRoot } from './paths.ts';

export function loadEnv(): void {
  const envFile = path.join(projectRoot, '.env');
  if (existsSync(envFile)) process.loadEnvFile(envFile);
}
