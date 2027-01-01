# Requirements — PromptBench (Project 008 / 365)

## Problem Statement
Teams comparing system prompts lack a lightweight side-by-side rubric scoring workbench.

## Target Users
AI product builders, prompt engineers, eval leads, and QA analysts shipping production LLM workflows.

## Functional Requirements
1. **Multi-Variant Evaluation Matrix**: Compare 2–4 system prompt variants side-by-side across test cases, weighted rubric criteria, and deterministic automated assertions.
2. **Real Statistical Rigor**: Compute Wilson score 95% confidence intervals for pass rates, exact paired two-sided Student's t-tests, Cohen's `d_z` effect sizes, seeded bootstrap 95% CIs, weighted Cohen's kappa (`κ`) inter-rater agreement, and Bradley–Terry / Elo blind preference rankings.
3. **System Prompt Diff & Static Linter**: Word/line LCS diff comparing any two system prompts plus a 10-rule deterministic prompt quality & injection-resistance linter.
4. **Pareto Frontier & Cost Projections**: Interactive SVG scatterplot identifying Pareto-optimal variants across weighted score vs. token cost (and P95 latency), plus monthly scale projections across model tiers.
5. **Blind Pairwise Arena**: Randomized, de-identified response comparison with keyboard voting (`1`/`2`/`T`) and live Elo recalculation.
6. **Assertion Builder & JSON Run Importer**: Add/edit deterministic output checks (`json_valid`, `json_keys`, `regex_match`, `regex_absent`, `max_words`, `contains_all`, `contains_none`, `no_pii_leak`) and import real LLM output runs from JSON/JSONL without exposing API keys.
7. **CI Release Gate & Version Snapshots**: Configurable SHIP / HOLD / BLOCK gate policy, immutable version snapshot diffing, shareable `#bench=` links, and exports (Markdown PR report, formula-safe CSV, validated JSON suite, CI gate policy JSON).
8. **Light & Dark Theme Parity**: Full semantic token parity with `prefers-color-scheme` detection and persistent override.

## Non-Functional Requirements
- **Zero Backend / Zero Trackers**: 100% client-side ES modules, instant offline load, strict CSP (`connect-src 'self'`).
- **Accessibility**: Semantic landmarks, keyboard navigation, `Cmd/Ctrl + K` command palette, `prefers-reduced-motion`, ≥4.5:1 contrast.
- **Security**: Zero `innerHTML` untrusted interpolation, prototype-pollution-safe JSON parsing, CSV formula neutralization, zero secrets/PII.
- **Testability**: Pure statistical, diff, linter, assertion, and scoring modules covered by `node --test`.
