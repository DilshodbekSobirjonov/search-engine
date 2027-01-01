# Dependencies

| Package | Purpose |
|---|---|
| `express` | HTTP server, routing, and middleware |
| `ejs` | Minimal server-rendered HTML interface |
| `pdfjs-dist` | Local PDF text extraction |
| `@huggingface/transformers` | Local embedding model with ONNX |
| `typescript`, `@types/node`, `@types/ejs`, `@types/express` | Type checking |

Versions are pinned in `package.json`. Keep `package-lock.json` so subsequent installations can use `npm ci`.

The Gemini clients use the built-in Node.js `fetch` without a separate SDK. Storage uses the standard `node:fs/promises` module. There is no Python, MongoDB, or frontend framework. Download the local model separately with `npm run model:prepare`; regular search requires the cached model.
