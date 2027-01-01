# Retrieval benchmark

Run the same production retrieval pipeline with four ranking configurations, without Gemini or any paid API calls.

```sh
npm run model:prepare
npm run benchmark:retrieval
```

The default dataset expects the indexed `30.04.2023.pdf`. To use another dataset or explicitly select an index when titles are duplicated:

```sh
npm run benchmark:retrieval -- benchmarks/datasets/constitution.json <document-id>
```

## Modes

| Mode | Semantic | Lexical | Phrase |
| --- | --- | --- | --- |
| `semantic` | Yes | No | No |
| `lexical` | No | Yes | No |
| `hybrid` | Yes | Yes | No |
| `full` | Yes | Yes | Yes |

The `full` mode is the normal production ranking. All modes use the same raw question, the same document index, and the same candidate selection rules. Query normalization, Decision, and answer generation are deliberately disabled. This measures retrieval in isolation, not end-to-end answer accuracy. The lexical-only mode does not run embedding inference.

## Dataset

Every case contains an ID, category, question, expected answer for human review, and one or more reference evidence phrases with their source page. The runner verifies every evidence phrase exists in the supplied index before scoring. Labels in the pilot dataset are drafts based on the uploaded document; review the wording, evidence completeness, and possible alternative evidence before setting `reviewStatus` to `reviewed`.

Use the original document text as reference evidence, not a generated answer. Include exact spans that support the factual answer. For questions about multiple facts, include each required evidence phrase separately. The reference answer is not used to rank, normalize, or score candidates. Questions with no answer belong to a later Decision/end-to-end benchmark, since retrieval alone always attempts to find candidates.

## Metrics

Each ranked candidate is expanded using the same first-round context radius as production. An evidence phrase matches only if its normalized words appear consecutively on the correct source page within that context. This deliberately stricter metric prevents a hit on the right page from counting when the actual answer is outside the context.

- **Hit@1 / Hit@3:** at least one reference evidence phrase is found in the first context or first three contexts respectively.
- **Recall@3:** mean fraction of required evidence phrases found across the first three contexts.
- **Complete@3:** all required evidence phrases are present somewhere among the first three contexts.
- **One context:** all required evidence fits in a single candidate's initial context. The current answer pipeline cannot combine independent candidates automatically.
- **MRR@3:** mean reciprocal rank of the first matching context; zero for misses.
- **Page Hit@3:** any reference page appears within at least one returned context. This is diagnostic, not proof that the answer was found.
- **Mean / P95 latency:** retrieval-only latency, including local query embeddings when enabled, after warm-up. Index loading, reference matching, and report writing are excluded. Warm-up is measured separately.

Reports are generated in `benchmarks/results/`, including individual candidate ranks, evidence matches, per-category metrics, and latency. These local reports are ignored by Git until selected for review. No reference answer is generated or judged by AI during the benchmark.

The terminal displays one progress line per case, plus summary tables. Set `BENCHMARK_VERBOSE=1` in the environment to see individual retrieval and embedding logs.

## Next benchmarks

Once the retrieval labels and baseline are reviewed, add Decision evaluation on hand-labelled contexts, end-to-end answer assessment, and scale/performance measurements. Keep a separate holdout dataset before tuning ranking weights so that improvements generalize beyond these pilot cases.
