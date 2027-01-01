import { expandContext } from './context.service.ts';
import { loadSources, retrieveCandidates } from './retrieval.service.ts';

export async function searchDocuments(question: string, sourceIds: string[]) {
  const documents = await loadSources(sourceIds);
  const candidates = await retrieveCandidates(documents, question);
  return candidates.map(candidate => ({
    sourceId: candidate.document.source._id,
    title: candidate.document.source.title,
    semanticScore: candidate.semanticScore,
    lexicalScore: candidate.lexicalScore,
    phraseWords: candidate.phraseWords,
    context: expandContext(candidate, 50),
  }));
}
