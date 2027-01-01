import { searchConfig } from '../config/search.config.ts';
import type { ContextSlice, Entry, SearchCandidate } from '../models/document.model.ts';
import { getWords } from '../utils/words.ts';

export function expandContext(candidate: SearchCandidate, radius: number): ContextSlice[] {
  const { document, entry, chunk } = candidate;
  const source = document.source;
  const words = getWords(entry.body);
  const before = words.filter(word => word.end <= chunk.start);
  const after = words.filter(word => word.start >= chunk.end);

  // Preserve the matching chunk; distribute the remaining character budget around it.
  const extraChars = Math.max(0, searchConfig.maxContextChars - (chunk.end - chunk.start));
  const sideLimit = Math.floor(extraChars / 2);
  const start = Math.max(0, chunk.start - sideLimit, before[Math.max(0, before.length - radius)]?.start ?? chunk.start);
  const end = Math.min(entry.body.length, chunk.end + sideLimit, after[Math.min(radius, after.length) - 1]?.end ?? chunk.end);

  function slice(item: Entry, sliceStart: number, sliceEnd: number): ContextSlice {
    return {
      sourceId: source._id, title: source.title, locator: item.locator, entryId: item._id,
      start: sliceStart, end: sliceEnd, text: item.body.slice(sliceStart, sliceEnd),
    };
  }

  const left: ContextSlice[] = [];
  const right: ContextSlice[] = [];
  const ordered = [...document.entries].sort((a, b) => a.position - b.position);
  const index = ordered.findIndex(item => item._id === entry._id);
  let remainingWords = Math.max(0, radius - before.length);
  let remainingChars = Math.max(0, sideLimit - (chunk.start - start));

  // Expand across a page/entry boundary only when the current entry is exhausted.
  for (let i = index - 1; i >= 0 && remainingWords > 0 && remainingChars > 0; i--) {
    const other = ordered[i];
    const otherWords = getWords(other.body);
    if (!otherWords.length) continue;
    const offset = Math.max(otherWords[Math.max(0, otherWords.length - remainingWords)].start, other.body.length - remainingChars);
    left.unshift(slice(other, offset, other.body.length));
    remainingWords -= Math.min(remainingWords, otherWords.length);
    remainingChars -= other.body.length - offset;
  }

  remainingWords = Math.max(0, radius - after.length);
  remainingChars = Math.max(0, sideLimit - (end - chunk.end));
  for (let i = index + 1; i < ordered.length && remainingWords > 0 && remainingChars > 0; i++) {
    const other = ordered[i];
    const otherWords = getWords(other.body);
    if (!otherWords.length) continue;
    const offset = Math.min(otherWords[Math.min(remainingWords, otherWords.length) - 1].end, remainingChars);
    right.push(slice(other, 0, offset));
    remainingWords -= Math.min(remainingWords, otherWords.length);
    remainingChars -= offset;
  }

  return [...left, slice(entry, start, end), ...right];
}

export function labelContext(context: ContextSlice[]) {
  return context.map((item, index) => ({ id: `c${index + 1}`, ...item }));
}
