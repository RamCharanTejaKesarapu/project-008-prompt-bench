# Project Scope — PromptBench

## In Scope
- 100% stateless client-side static web application (HTML5, CSS3, Vanilla ES2022 Modules, SVG).
- 4 curated, realistic production prompt evaluation suites (Customer Support Triage, SQL Analytics Copilot, Clinical Intake Summarizer, Security Code Review Auditor).
- Complete client-side statistical engine (`src/stats.js`), tokenizer/diff/linter/assertion engine (`src/tokenizer.js`), workbench state/Pareto/CI gate engine (`src/engine.js`), vector SVG chart suite (`src/charts.js`), safe localStorage persistence (`src/storage.js`), and accessible studio UI (`src/app.js`).
- Automated unit test suite runnable with `node --test` (zero external test runner dependencies).
- GitHub Actions CI + GitHub Pages automated deployment workflow.

## Out of Scope (By Design)
- Server-side database, user accounts, or multi-tenant cloud sync (all persistence is local + portable JSON / `#bench=` URL hashes).
- Direct browser-to-LLM API calls storing API keys (eliminates secret leakage; real runs are ingested via the validated JSON Run Importer).
- Paid hosting or third-party tracking scripts.
