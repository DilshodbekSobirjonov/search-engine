# Code standards

- TypeScript: strict type checking, ESM, explicit `.ts` imports, and native execution with Node.js 24.
- Classes and types use `PascalCase`; functions, objects, and variables use `camelCase`; environment variables use `UPPER_SNAKE_CASE`.
- ER model fields retain their agreed names (`source_id`, `entry_id`). Other fields and HTTP responses use camelCase.
- Routes register endpoints, controllers validate HTTP input, services implement business logic, libs isolate external APIs, and storage manages persistence.
- Keep settings and limits in `src/config/`. Do not duplicate them in business logic.
- Comments explain why a decision was made instead of repeating the code. Avoid classes, inheritance, or factories unless they simplify a real problem.
- Write comments, documentation, and interface labels in English.
- API keys belong on the server only. Never commit `.env` or expose secrets in browser code, logs, or default configuration.
- Before committing: run `npm run check`, `npm run typecheck`, and manually verify the changed functionality. Tests are added separately after manual evaluation.
- Commits contain only relevant changes, without operational instructions or temporary data.
