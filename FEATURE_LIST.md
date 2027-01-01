# Feature List — PromptBench

- [x] **Hero Quick-Eval Bar** (`REF-024`): Switch suites, filter cases, view CI Gate verdict, and trigger one-click live evaluation re-run.
- [x] **Side-by-Side System Prompt LCS Diff Studio**: Line and word-level diffing between any two prompt variants with token delta & cost impact.
- [x] **10-Rule Static Prompt Linter**: Flags missing schema, ambiguous hedging, unbounded outputs, missing refusal/fallback, template variables, injection risks, contradictions, role gaps, verbosity bloat, and duplicate lines.
- [x] **Output Evaluation Matrix & Live Rubric Scoring**: Inspect every test case side-by-side with deterministic assertion chips and 1–5 weighted rubric sliders that recompute all statistics live.
- [x] **Statistical Inference Lab**: Wilson 95% pass-rate CIs, exact paired two-sided Student's t-test p-values, Cohen's `d_z`, seeded bootstrap 95% delta CIs, and monthly cost projection calculator.
- [x] **Custom Vector SVG Charts**: Score × Cost / Latency Pareto frontier hull, multi-axis Rubric Radar, Paired Delta Forest Plot, Test-Case × Variant Heatmap, Latency P50/P95 stacked bars, and Rater Confusion Matrix.
- [x] **Blind Pairwise Arena**: De-identified randomized A/B voting with keyboard shortcuts (`1`/`2`/`T`) and live Bradley–Terry / Elo ranking + reveal mode.
- [x] **Rater Calibration Studio**: Dual-annotator quadratic weighted Cohen's kappa (`κ`), exact agreement %, disagreement heatmap, and ≥2-point adjudication queue.
- [x] **Interactive Assertion Builder**: Create and execute `json_valid`, `json_keys`, `regex_match`, `regex_absent`, `max_words`, `contains_all`, `contains_none`, `min_citations`, and `no_pii_leak` checks live.
- [x] **CI Release Gate & Immutable Snapshots**: Configurable SHIP / HOLD / BLOCK policy, snapshot SHA-like fingerprint history, case-by-case regression diffing, and copyable CI threshold JSON.
- [x] **Live Run JSON Importer & Full Export Suite**: Import external model responses safely; export Markdown PR report, formula-safe CSV, validated JSON suite, CI config JSON, `#bench=` shareable URL hash, and print stylesheet.
- [x] **Light / Dark Theme Parity** (`REF-039`) + **Cmd/Ctrl+K Command Palette** + **Undo/Redo Toast & Keyboard Navigation**.
