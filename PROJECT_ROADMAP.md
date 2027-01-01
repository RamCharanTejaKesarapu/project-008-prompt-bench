# Project Roadmap — PromptBench

## v1.0 (Day 008 Release — Shipped)
- Pure ES module architecture (`stats.js`, `tokenizer.js`, `engine.js`, `datasets.js`, `charts.js`, `storage.js`, `app.js`).
- 4 realistic AI evaluation suites with multi-rater fixtures and adversarial injection tests.
- Real inferential statistics (Wilson CI, exact paired t-test, Cohen's `d_z`, bootstrap CI, weighted Cohen's `κ`, Elo).
- Full custom SVG visualization suite, Blind Arena, 10-rule Prompt Linter, Assertion Builder, Snapshot regression diffs, CI Gate, `#bench=` share links, and validated import/export.
- Light/dark chromatic theme parity, zero external dependencies, strict CSP, and unit test suite.

## Future Enhancements (Post-v1.0)
- Optional Web Worker offloading for very large (>5,000 test case) imported eval JSONL logs.
- Optional CLI adapter script to pipe CI evaluation JSON directly into `#bench=` snapshots.
- Custom model pricing presets editor for enterprise negotiated token rates.
