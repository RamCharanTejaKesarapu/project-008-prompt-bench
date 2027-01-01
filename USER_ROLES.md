# User Roles — PromptBench

Because PromptBench is a zero-backend local-first studio instrument, all roles operate cleanly inside the browser workspace with zero auth barriers and exportable handoff artifacts:

1. **AI Product Builder / Prompt Engineer**
   - Authors and iterates system prompt variants, inspects LCS diffs and static linter warnings, compares cost/latency Pareto tradeoffs, and exports winning prompts.
2. **QA Analyst / Eval Reviewer**
   - Scores outputs across weighted rubric criteria, runs deterministic assertion rules, resolves blind pairwise evaluations in the Arena, and flags regressions.
3. **Calibration Lead / Tech Lead**
   - Reviews multi-rater Cohen's kappa (`κ`) agreement, adjudicates divergent scores (`|r1 - r2| >= 2`), configures CI Release Gate thresholds, and approves SHIP / HOLD / BLOCK decisions using snapshot diffs and Markdown PR reports.
