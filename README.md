# PromptBench — Precision System-Prompt Evaluation Workbench

> Project **008 / 365** · **AI Applications** · Chromatic Studio Instrument (`product_framed_interactive_saas`)

PromptBench is a zero-backend, commercial-grade **side-by-side system-prompt evaluation, rubric scoring, statistical inference, and CI release-gate workbench** for AI product builders and QA analysts.

## Architecture Overview

Pure ES2022 modular hexagonal design — zero build step, zero runtime dependencies, zero external trackers, strict CSP (`connect-src 'self'`):

```
index.html              Semantic accessible studio shell + strict CSP meta policy
styles.css              Chromatic light/dark design system tokens & responsive layout
src/
  stats.js              Exact inferential statistics (Wilson CI, Student t-test, Cohen's d,
                        seeded bootstrap CI, quadratic weighted Cohen's kappa, Bradley-Terry/Elo)
  tokenizer.js          Heuristic tokenizer, pricing engine, LCS word/line diff,
                        10-rule static prompt linter, deterministic assertion evaluator
  engine.js             Immutable domain engine (matrix stats, Pareto frontier, CI release gate,
                        snapshot diffing, #bench= URL codec, formula-safe CSV/Markdown/JSON export)
  datasets.js           4 production eval suites (Support Triage, SQL Copilot, Clinical Intake,
                        Security Code Review) with adversarial test cases & dual-rater fixtures
  charts.js             Custom crisp vector SVG charts (Pareto scatter, Rubric radar,
                        Paired delta forest plot, Heatmap, Latency bars, Confusion matrix)
  storage.js            Versioned localStorage wrapper with schema validation & quota safety
  app.js                Event-delegated controller, Cmd/Ctrl+K palette, keyboard shortcuts
tests/
  promptbench.test.mjs  Comprehensive Node.js unit test suite
```

## Key Capabilities
- **Hero Quick-Eval Bar**: Switch suites, run all deterministic evaluators in one click, and view live winner & CI Gate verdict.
- **System Prompt LCS Diff + 10-Rule Linter**: Word/line diffing, token delta, cost delta, injection-risk & schema warnings.
- **Output Evaluation Matrix**: Side-by-side responses, live assertion diagnostics, and interactive 1–5 weighted rubric sliders.
- **Statistical Inference Lab**: Wilson 95% pass-rate CIs, exact paired two-sided Student's t-tests, Cohen's `d_z`, seeded bootstrap 95% CIs, Pareto frontier hull, and monthly cost projection calculator.
- **Blind Pairwise Arena**: De-identified randomized A/B voting (`1` / `2` / `T` keys) updating live Elo scores.
- **Rater Calibration Studio**: Quadratic weighted Cohen's `κ`, exact agreement %, confusion matrix, and adjudication queue.
- **CI Release Gate & Version Snapshots**: Configurable SHIP / HOLD / BLOCK policy, case-level regression diffing, `#bench=` share links, Markdown PR reports, formula-safe CSV, validated JSON suite & run imports.
- **Light & Dark Theme Parity**: Full semantic chromatic token parity honoring `prefers-color-scheme`.

## Local Development & Verification

```bash
# Run unit tests (Node.js >= 20)
node --test tests/*.test.mjs

# Serve locally
python3 -m http.server 8080
# Open http://localhost:8080
```

## Security & Privacy
- 100% local execution; no telemetry, no analytics, no external CDN fonts/scripts, no stored API keys.
- Strict Content Security Policy blocks unexpected script/connect egress.
- All dynamic markup escaped safely; JSON imports sanitize prototype-pollution keys; CSV exports neutralize spreadsheet formulas.

## License
MIT License — Project 365 Studio.
