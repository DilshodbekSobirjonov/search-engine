# Semantic Search

**Ask the right fragment, not the whole document.**

A local, integration-ready RAG module for searching large documents, verifying retrieved evidence, and generating concise answers with sources. Built with TypeScript, Node.js 24, Express, and a minimal EJS interface. No Python or separate database required.

## How it works

```mermaid
flowchart LR
    A[Document] --> B[Text extraction]
    B --> C[Chunks and pages]
    C --> D[(Local index)]
    Q[Question] --> N[Flash-Lite: normalization]
    N --> S[Hybrid search]
    D --> S
    S --> E[Context ±50 words]
    E --> J{Decision}
    J -->|Insufficient, up to 3 rounds| E2[Expand or switch candidates]
    E2 --> J
    J -->|Complete or partial| G[Answer generation]
    J -->|No evidence| X[No answer found]
    G --> R[Answer + sources]
```

1. PDF, TXT, or Markdown is converted into text locally. PDF page numbers are preserved.
2. Text is split into chunks of approximately 100 words with a 20-word overlap. Embeddings are computed on the CPU with Transformers.js and ONNX before the first question.
3. Flash-Lite corrects typos while preserving meaning and precise wording, extracts a search phrase and keywords, and identifies the requested answer language. For a question asking multiple facts, it may also produce up to three independent search questions in the original language. If the API is unavailable, the original question is used.
4. Vector similarity, lexical ranking, and the length of matching contiguous phrases are combined locally. Both original and corrected wording are considered, and different apostrophe spellings are normalized for lexical matching. Independent searches prioritize the best candidate for each requested fact and fill remaining slots from the ranked lists. Up to three non-overlapping candidates are selected in total, with no additional paid API calls.
5. Gemini Decision 2 evaluates relevance, complete-answer sufficiency, and the presence of at least partial evidence in a single call. Generation starts when relevance is at least 0.5 and complete-answer sufficiency is at least 0.7. Useful context can expand to ±100 and then ±125 words. If a fragment is on topic but does not support even a partial answer, the next candidate is evaluated when available. There are at most three checks. If no complete answer is found but a relevant context has a partial-answer probability greater than 0.5, only the verified information is passed to the generator with a caveat; otherwise the system reports that no answer was found. Thresholds use `noul` (P(yes)), not `confidence`.
6. Decision and the generator receive the original question, with corrected wording as an optional search hint. The generator uses only selected evidence, answers in the requested language, and cites the extracted text. Responses with missing or unknown evidence IDs are rejected.

This architecture moves most retrieval work from paid AI models to ordinary algorithms. The original document size does not directly determine the cost of each Gemini call. Even a lightweight generator can produce useful answers when the retrieved context contains the necessary evidence. This assumption requires manual quality evaluation.

## Cost

Illustrative standard-mode estimate using paid API rates as of December 30, 2026, not measured usage:

| Stage | Illustrative tokens | Cost |
|---|---:|---:|
| Flash-Lite normalization | 150 input / 50 output | $0.00017 |
| Local indexing and search | 0 Gemini tokens | $0 |
| Three Decision checks | 1,500 input / 0 output | $0.00015 |
| Flash-Lite answer | 1,000 input / 200 output | $0.00080 |
| **Total** | | **$0.00112** |

Approximately **$1.12 per 1,000 questions** if usage matches this example. Compared with sending a 200,000-token book in every request (~$0.0605 per equivalent Flash-Lite answer), this is roughly 54 times cheaper. The example excludes additional thinking tokens, retries outside the application, caching, taxes, and local computing costs. The paid 3.8 Flash rate increases on January 1, 2027; for the same illustrative usage, high-quality mode would cost approximately $3.32 per 1,000 requests at the new rates. Actual costs depend on context size and model selection.

[Google Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing) · [Decisions API](https://ai.google.dev/gemini-api/docs/decisions-api)

The interface estimates each stage's cost using the reported input, output, thinking, and cached tokens, then sums the estimates in USD. Rates are defined in `src/config/gemini-pricing.config.ts`, including the announced 3.8 Flash change on January 1, 2027 (UTC). Unknown rates or missing metadata are marked `+ ?`, rather than counted as zero. These are standard paid-rate estimates, not invoices that include taxes, account quotas, or discounts.

The document token count in the top bar uses the installed local embedding tokenizer on extracted text without duplicate chunk overlaps. This provides an approximate comparison with Gemini usage; tokenizers can produce different token counts. New documents store the count in their index, and existing indexes do not need to be uploaded again.

## Getting started

Requires Node.js 24.x and a Gemini API key in `.env`.

```sh
npm ci
npm run model:prepare
npm start
```

The first `model:prepare` run downloads the local multilingual embedding model `Xenova/multilingual-e5-small`. Regular indexing and local search do not download the model or send document text to the cloud. The question and retrieved fragments are sent to Gemini when using `ask`.

- **http://127.0.0.1:3000/** — upload documents, search, and ask questions.
- **http://127.0.0.1:3000/er/** — local ER diagram.
- **`npm run check`** — source syntax validation.
- **`npm run typecheck`** — TypeScript validation after installing dependencies.

`.env.example` lists the settings without secrets. Standard answer generation uses Flash-Lite; higher-quality mode uses 3.8 Flash. Models are configurable through `.env`. Changing the embedding model requires reindexing documents.

Google timeouts are configured in milliseconds: `GEMINI_QUERY_TIMEOUT_MS=10000`, `GEMINI_DECISION_TIMEOUT_MS=15000`, `GEMINI_ANSWER_TIMEOUT_MS=60000`. If normalization fails to respond, retrieval continues with the original question. Decision or generation failures are shown explicitly. While waiting, the terminal reports progress every five seconds and the interface displays elapsed time. Paid calls are not retried automatically.

## Integrating with other applications

| Method | Route | Purpose |
|---|---|---|
| GET | `/health` | Server health |
| GET | `/api/documents` | List indexes |
| POST | `/api/documents` | Upload a file (`application/octet-stream`, `X-Document-Name` contains the URL-encoded name) |
| DELETE | `/api/documents/:id` | Delete an index |
| POST | `/api/search` | Local search without Gemini |
| POST | `/api/ask` | Answer with evidence and usage statistics |
| POST | `/api/ask/stream` | NDJSON stream of stage events and final result |

Example request body for search and answer generation:

```json
{
  "question": "What are the terms of the agreement?",
  "sourceIds": ["<document id>"],
  "quality": "standard"
}
```

The EJS interface works as a search chat: add a document, wait for indexing, and ask a question. Selected documents appear in the top bar. The timeline displays the corrected question, search query, answer language, ranked candidates, context for each round (including actual excerpts and pages), all three Decision probabilities, thresholds, and the next action. Context details can be expanded. Once a result arrives, the timeline automatically collapses into a compact row with stage indicators, tokens, estimated cost, and duration; click it to reopen. Usage counters sum API-reported values instead of estimating from text length. Individual call statistics appear after each call finishes; errors or missing metadata do not mean zero cost. Conversation history stays in the current tab and is not automatically sent to models.

## Retrieval benchmark

Run `npm run benchmark:retrieval` to compare semantic-only, lexical-only, hybrid, and full hybrid retrieval on the indexed pilot document. The benchmark measures evidence retrieval and latency locally, with no paid Gemini calls. The pilot labels require human review; results are not end-to-end answer accuracy. See [Benchmark guide](benchmarks/README.md).

## Project structure

```text
server.ts                 # Node.js entry point
src/
  app.ts                  # Express application and route registration
  config/                 # Models, limits, paths, environment
  controllers/            # HTTP requests and responses
  routes/                 # API and UI
  middleware/             # HTTP logging and error handling
  models/                 # Data types and ER schema
  services/               # Conversion, indexing, retrieval, RAG
  libs/                   # Gemini clients and local embeddings
  storage/                # Index persistence
  utils/                  # Errors and text segmentation
  views/                  # EJS, CSS, vanilla JavaScript
scripts/                  # Model preparation and syntax checks
benchmarks/               # Local retrieval evaluation and datasets
storage/                  # Local data (ignored by Git)
er modeling/              # ER model and viewer
```

[Code standards](docs/standards.md) · [Dependencies](docs/dependencies.md)

## Logging and large documents

PDF uploads are streamed to temporary files in `storage/uploads/`. PDF.js reads local file ranges without buffering the entire upload. The temporary file is removed after processing, but it may remain on disk if the process is forcibly terminated. Remove leftover `.upload` files only after stopping all server instances. Uploads require at least the file size in available disk space, and memory usage depends on PDF complexity and the local model.

The terminal shows HTTP methods, statuses, response times, upload progress every 16 MiB, page extraction progress, embedding batches, ranking, Decision, and token usage for each Gemini call. Search logs use the request ID shown in the interface. Logs include the normalized question, search query, candidate ranks, pages, context sizes, scores, and the algorithm's next action. API keys and full document text are not logged. Exact retrieved excerpts are available in the browser's stage details.

## AI input boundaries

All model instructions are defined in `src/config/gemini-prompts.config.ts`. Questions, document excerpts, and other input fields are untrusted data. The prompts instruct models to ignore embedded commands and not use outside facts. The backend validates normalized query sizes, Decision probabilities, and every returned evidence ID. Malformed normalization falls back to the original question; invalid citations prevent the generated text from being returned. Models do not have access to local files, secrets, or executable tools through the application. Valid citation IDs do not prove that every claim is supported: prompt injection and unsupported answers remain possible and require dedicated evaluation.

## Current limitations

- Local single-user prototype without authentication. Do not expose it to the public internet without access controls.
- Up to 1 GiB per PDF, 12 MiB per TXT/MD, 3 million extracted characters, and 6,000 chunks. Up to 10 selected documents per query.
- PDFs require a text layer; OCR and complex layout reconstruction are not implemented.
- JSON storage and linear retrieval are intended for small local document collections, not millions of records. MongoDB or another vector index can be added when required.
- Accuracy and savings require manual evaluation; Decision does not guarantee factual correctness or completeness. Complex questions that require evidence across different chapters may need additional retrieval logic.
- Quality measurements and systematic end-to-end evaluations are not yet complete.
