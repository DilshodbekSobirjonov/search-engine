const segmenter = new Intl.Segmenter(undefined, { granularity: 'word' });

export interface WordSpan {
  start: number;
  end: number;
  text: string;
}

export function getWords(text: string): WordSpan[] {
  const words: WordSpan[] = [];
  for (const item of segmenter.segment(text)) {
    if (!item.isWordLike) continue;
    words.push({ start: item.index, end: item.index + item.segment.length, text: item.segment });
  }
  return words;
}

export function getTerms(text: string): string[] {
  // Match different apostrophe spellings (including omitted apostrophes) without changing source offsets.
  const normalized = text.normalize('NFKC').toLowerCase()
    .replace(/(?<=\p{L})['’‘ʻʼ`´](?=\p{L})/gu, '')
    .replace(/[ʻʼ]/gu, "'");
  return getWords(normalized).map(word => word.text);
}

export function longestMatchingPhrase(terms: string[], query: string[]): number {
  const lengths = new Uint16Array(query.length + 1);
  let longest = 0;

  for (const term of terms) {
    for (let i = query.length; i > 0; i--) {
      lengths[i] = term === query[i - 1] ? lengths[i - 1] + 1 : 0;
      longest = Math.max(longest, lengths[i]);
    }
  }
  return longest;
}
