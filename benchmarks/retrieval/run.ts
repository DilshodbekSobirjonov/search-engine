import path from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { loadEnv } from '../../src/config/env.ts';
import { projectRoot } from '../../src/config/paths.ts';
import { searchConfig } from '../../src/config/search.config.ts';
import { listDocuments } from '../../src/storage/document.store.ts';
import { loadSources, retrieveCandidates, type RetrievalMode } from '../../src/services/retrieval.service.ts';
import { withRequestLog } from '../../src/utils/logger.ts';
import { containsEvidence, evaluateCandidates, summarize, type BenchmarkCase, type CaseMetrics } from './metrics.ts';

interface Dataset {
  name: string;
  sourceTitle: string;
  reviewStatus: 'draft' | 'reviewed';
  cases: BenchmarkCase[];
}

const modes: RetrievalMode[] = ['semantic', 'lexical', 'hybrid', 'full'];
const radius = searchConfig.contextWordsPerRound[0];

async function readDataset(file: string): Promise<Dataset> {
  const dataset = JSON.parse(await readFile(file, 'utf8')) as Dataset;
  if (!dataset.name || !dataset.sourceTitle || !['draft', 'reviewed'].includes(dataset.reviewStatus) || !Array.isArray(dataset.cases) || !dataset.cases.length) {
    throw new Error('Invalid benchmark dataset');
  }
  const ids = new Set<string>();
  for (const item of dataset.cases) {
    if (!item.id || ids.has(item.id) || !item.category || !item.question?.trim() || item.question.length > searchConfig.maxQuestionChars || !item.expectedAnswer ||
      !Array.isArray(item.evidence) || !item.evidence.length || item.evidence.some(evidence => !evidence.locator?.trim() || !evidence.phrase?.trim())) {
      throw new Error(`Invalid or duplicate benchmark case: ${item.id}`);
    }
    ids.add(item.id);
  }
  return dataset;
}

async function findSource(dataset: Dataset, sourceId?: string) {
  if (sourceId) return sourceId;
  const matches = (await listDocuments()).filter(document => document.title === dataset.sourceTitle);
  if (matches.length !== 1) throw new Error(`Expected one indexed document named "${dataset.sourceTitle}"; found ${matches.length}. Pass its ID as the second argument.`);
  return matches[0].id;
}

async function main() {
  loadEnv();
  const datasetPath = path.resolve(process.argv[2] || path.join(projectRoot, 'benchmarks', 'datasets', 'constitution.json'));
  const dataset = await readDataset(datasetPath);
  const sourceId = await findSource(dataset, process.argv[3]);
  const documents = await loadSources([sourceId]);
  const document = documents[0];
  // Refuse to measure a mismatched source or missing gold evidence.
  for (const item of dataset.cases) {
    for (const evidence of item.evidence) {
      if (!document.entries.some(entry => entry.locator === evidence.locator && containsEvidence(entry.body, evidence.phrase))) {
        throw new Error(`Missing evidence in ${item.id}: ${evidence.locator}, article ${evidence.article ?? 'unknown'}`);
      }
    }
  }

  console.log(`\n${dataset.name} | ${dataset.cases.length} cases | ${dataset.reviewStatus} labels`);
  console.log(`Source: ${document.source.title} | ${document.chunks.length} chunks | context ±${radius} words`);
  console.log('Running locally; no Gemini calls. Warming up each mode.');
  const quiet = process.env.BENCHMARK_VERBOSE !== '1';
  const warmupStarted = performance.now();
  for (const mode of modes) {
    await withRequestLog(`warmup/${mode}`, () => retrieveCandidates(documents, dataset.cases[0].question, undefined, [], undefined, mode), quiet);
  }
  const warmupMs = performance.now() - warmupStarted;

  const cases: Array<BenchmarkCase & { modes: Partial<Record<RetrievalMode, CaseMetrics>> }> = [];
  for (const [index, item] of dataset.cases.entries()) {
    const result: typeof cases[number] = { ...item, modes: {} };
    // Rotate mode order to reduce the effect of warm CPU/cache conditions.
    for (let i = 0; i < modes.length; i++) {
      const mode = modes[(index + i) % modes.length];
      const start = performance.now();
      const candidates = await withRequestLog(`${item.id}/${mode}`, () => retrieveCandidates(documents, item.question, undefined, [], undefined, mode), quiet);
      result.modes[mode] = evaluateCandidates(candidates, item.evidence, radius, performance.now() - start);
    }
    cases.push(result);
    console.log(`[${index + 1}/${dataset.cases.length}] ${item.id}: ${modes.map(mode => `${mode}=${result.modes[mode]!.hitAt3 ? 'hit' : 'miss'}`).join(' | ')}`);
  }

  const summary = modes.map(mode => ({ mode, ...summarize(cases.map(item => item.modes[mode]!)) }));
  const categories = [...new Set(cases.map(item => item.category))];
  const byCategory = categories.flatMap(category => modes.map(mode => ({ category, mode,
    ...summarize(cases.filter(item => item.category === category).map(item => item.modes[mode]!)),
  })));
  const report = {
    dataset: dataset.name, reviewStatus: dataset.reviewStatus, source: document.source.title,
    sourceId: document.source._id, embeddingModel: document.embeddingModel, chunks: document.chunks.length,
    topK: searchConfig.topK, contextRadius: radius, warmupMs, timestamp: new Date().toISOString(),
    normalization: 'disabled', apiCalls: 0, summary, byCategory, cases,
  };
  const directory = path.join(projectRoot, 'benchmarks', 'results');
  await mkdir(directory, { recursive: true });
  const file = path.join(directory, `retrieval-${report.timestamp.replace(/[:.]/g, '-')}.json`);
  await writeFile(file, JSON.stringify(report, null, 2), { encoding: 'utf8', flag: 'wx' });
  console.table(summary.map(row => ({
    mode: row.mode, 'Hit@1': `${row.hitAt1.toFixed(1)}%`, 'Hit@3': `${row.hitAt3.toFixed(1)}%`,
    'Recall@3': `${row.recallAt3.toFixed(1)}%`, 'Complete@3': `${row.completeAt3.toFixed(1)}%`,
    'One context': `${row.completeInOneContext.toFixed(1)}%`, 'MRR@3': row.mrrAt3.toFixed(3),
    'Mean ms': row.meanMs.toFixed(1), 'P95 ms': row.p95Ms.toFixed(1),
  })));
  console.log('Full mode by question category:');
  console.table(byCategory.filter(row => row.mode === 'full').map(row => ({
    category: row.category, cases: row.cases, 'Hit@3': `${row.hitAt3.toFixed(1)}%`,
    'Complete@3': `${row.completeAt3.toFixed(1)}%`, 'MRR@3': row.mrrAt3.toFixed(3),
  })));
  console.log(`Report saved to: ${file}`);
  console.log('Draft labels must be reviewed before treating these results as a validated benchmark.');
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
