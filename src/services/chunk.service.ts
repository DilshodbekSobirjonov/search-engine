import { randomUUID } from 'node:crypto';
import { searchConfig } from '../config/search.config.ts';
import type { Chunk, Entry } from '../models/document.model.ts';
import { getWords } from '../utils/words.ts';

export function splitEntry(entry: Entry): Chunk[] {
  const words = getWords(entry.body);
  const chunks: Chunk[] = [];
  if (words.length === 0) return chunks;

  let first = 0;
  while (first < words.length) {
    const start = first === 0 ? 0 : words[first].start;
    let last = Math.min(first + searchConfig.chunkWords, words.length);
    // Bound unusually long tokens as well as normal word windows.
    while (last > first + 1 && words[last - 1].end - start > searchConfig.chunkMaxChars) last--;
    const nextBoundary = words[last]?.start ?? entry.body.length;
    const end = Math.min(nextBoundary, start + searchConfig.chunkMaxChars);

    if (end > start) {
      chunks.push({ _id: randomUUID(), entry_id: entry._id, start, end, embedding: [] });
    }
    if (last === words.length) break;
    const overlap = Math.min(searchConfig.chunkOverlapWords, Math.floor((last - first) / 4));
    first = Math.max(first + 1, last - overlap);
  }
  return chunks;
}
