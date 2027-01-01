/**
 * PromptBench — Core Evaluation Domain Engine
 * Pure ES2022 state computations: weighted rubric scoring, Wilson CIs, paired
 * significance matrix, Pareto frontier hull, CI release gate verdicts, version
 * snapshot diffing, blind shuffle generator, prototype-safe JSON codec,
 * shareable #bench= hash codec, formula-safe CSV, and PR Markdown report builder.
 */

import {
  computeEloRatings,
  fingerprintString,
  formatPValue,
  mean,
  pairedSignificance,
  percentile,
  quadraticWeightedKappa,
  wilsonCI,
} from "./stats.js";
import {
  estimateCostPer1k,
  estimateTokens,
  evaluateCaseAssertions,
  getModelTier,
  lintSystemPrompt,
} from "./tokenizer.js";

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/** Strip prototype-pollution keys recursively when parsing untrusted JSON/URL hashes. */
export function sanitizeObject(value, depth = 0) {
  if (depth > 14) return null;
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((item) => sanitizeObject(item, depth + 1));
  const clean = {};
  for (const [k, v] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.has(k)) continue;
    clean[k] = sanitizeObject(v, depth + 1);
  }
  return clean;
}

export function weightedScoreFromRatings(criteria, scoreMap) {
  if (!criteria.length) return 0;
  let totalW = 0;
  let acc = 0;
  for (const c of criteria) {
    const w = Math.max(0, Number(c.weight) || 0);
    const raw = scoreMap && typeof scoreMap[c.id] === "number" ? scoreMap[c.id] : 3;
    const clamped = Math.max(1, Math.min(5, raw));
    acc += clamped * w;
    totalW += w;
  }
  return totalW > 0 ? acc / totalW : 0;
}

/** Normalized 0-100 score from 1-5 rubric scale. */
export function scoreToPct(score1to5) {
  return Math.max(0, Math.min(100, ((score1to5 - 1) / 4) * 100));
}

/** Return effective combined score for (variant, case): rater1, or average of rater1/rater2 when dual-rated. */
export function getCellScores(suite, variantId, caseId) {
  const cell = suite.evaluations?.[variantId]?.[caseId];
  const r1 = cell?.rater1 || {};
  const r2 = cell?.rater2 || null;
  const merged = {};
  for (const c of suite.criteria) {
    const v1 = typeof r1[c.id] === "number" ? r1[c.id] : 3;
    if (r2 && typeof r2[c.id] === "number") {
      merged[c.id] = (v1 + r2[c.id]) / 2;
    } else {
      merged[c.id] = v1;
    }
  }
  return merged;
}

/** Evaluate full matrix statistics for a suite under the selected model tier. */
export function computeSuiteAnalytics(suite, tierId = "flagship_general") {
  const tier = getModelTier(tierId);
  const variants = suite.variants || [];
  const cases = suite.testCases || [];
  const criteria = suite.criteria || [];
  const globalAssertions = suite.assertions || [];
  const baselineId = suite.baselineId || variants[0]?.id;

  const variantStats = [];
  const perCaseVariant = {};
  const variantCaseScores = {};
  const lintByVariant = {};

  for (const v of variants) {
    const promptTokens = estimateTokens(v.systemPrompt);
    lintByVariant[v.id] = lintSystemPrompt(v.systemPrompt);
    const caseScores = [];
    const latencies = [];
    const costs = [];
    let passCount = 0;
    let totalAssertions = 0;
    let passedAssertions = 0;
    let criticalFailures = 0;
    const critBuckets = {};
    for (const c of criteria) critBuckets[c.id] = [];

    for (const tc of cases) {
      const cell = suite.evaluations?.[v.id]?.[tc.id] || {
        output: "",
        latencyMs: 900,
        rater1: {},
        rater2: null,
      };
      const effScores = getCellScores(suite, v.id, tc.id);
      const wScore = weightedScoreFromRatings(criteria, effScores);
      const checks = evaluateCaseAssertions(globalAssertions, tc, cell.output);
      const failedChecks = checks.filter((ck) => !ck.passed);
      const critFailed = failedChecks.filter((ck) => ck.critical);
      const casePass = failedChecks.length === 0 && wScore >= 3.2;
      if (casePass) passCount += 1;
      totalAssertions += checks.length;
      passedAssertions += checks.length - failedChecks.length;
      criticalFailures += critFailed.length;

      const inputTokens = promptTokens + estimateTokens(tc.input);
      const outputTokens = estimateTokens(cell.output);
      const costPer1k = estimateCostPer1k(inputTokens, outputTokens, tier.id);
      const scaledLatency = Math.round((Number(cell.latencyMs) || 850) * tier.latencyFactor);

      caseScores.push(wScore);
      latencies.push(scaledLatency);
      costs.push(costPer1k);
      for (const c of criteria) {
        critBuckets[c.id].push(effScores[c.id]);
      }

      perCaseVariant[`${v.id}::${tc.id}`] = {
        variantId: v.id,
        caseId: tc.id,
        weightedScore: wScore,
        scorePct: scoreToPct(wScore),
        passed: casePass,
        checks,
        criticalFailed: critFailed.length,
        inputTokens,
        outputTokens,
        costPer1k,
        latencyMs: scaledLatency,
        output: cell.output || "",
      };
    }

    variantCaseScores[v.id] = caseScores;
    const wilson = wilsonCI(passCount, cases.length);
    const critMeans = {};
    for (const c of criteria) {
      critMeans[c.id] = mean(critBuckets[c.id]);
    }
    const avgScore = mean(caseScores);
    const avgCostPer1k = mean(costs);
    const p50Latency = percentile(latencies, 50);
    const p95Latency = percentile(latencies, 95);

    variantStats.push({
      variantId: v.id,
      label: v.label,
      shortCode: v.shortCode,
      colorToken: v.colorToken,
      isBaseline: v.id === baselineId,
      promptTokens,
      lint: lintByVariant[v.id],
      weightedScore: avgScore,
      scorePct: scoreToPct(avgScore),
      passCount,
      caseCount: cases.length,
      passRate: wilson.p,
      passRateLow: wilson.low,
      passRateHigh: wilson.high,
      totalAssertions,
      passedAssertions,
      assertionRate: totalAssertions ? passedAssertions / totalAssertions : 1,
      criticalFailures,
      avgCostPer1k,
      p50Latency,
      p95Latency,
      criterionMeans: critMeans,
      caseScores,
      paretoCostOptimal: false,
      paretoLatencyOptimal: false,
    });
  }

  // Compute Pareto frontier: Score (higher better) vs Cost (lower better) and Score vs P95 Latency
  for (const a of variantStats) {
    const dominatedCost = variantStats.some(
      (b) =>
        b.variantId !== a.variantId &&
        b.weightedScore >= a.weightedScore &&
        b.avgCostPer1k <= a.avgCostPer1k &&
        (b.weightedScore > a.weightedScore || b.avgCostPer1k < a.avgCostPer1k)
    );
    const dominatedLat = variantStats.some(
      (b) =>
        b.variantId !== a.variantId &&
        b.weightedScore >= a.weightedScore &&
        b.p95Latency <= a.p95Latency &&
        (b.weightedScore > a.weightedScore || b.p95Latency < a.p95Latency)
    );
    a.paretoCostOptimal = !dominatedCost;
    a.paretoLatencyOptimal = !dominatedLat;
  }

  // Pairwise significance vs baseline and full matrix
  const baseScores = variantCaseScores[baselineId] || [];
  const vsBaseline = {};
  const pairwiseMatrix = {};
  for (const v of variants) {
    vsBaseline[v.id] =
      v.id === baselineId
        ? { n: baseScores.length, meanDiff: 0, sdDiff: 0, tStat: 0, df: Math.max(0, baseScores.length - 1), pValue: 1, cohensD: 0, ciLow: 0, ciHigh: 0, significant: false, direction: "baseline" }
        : pairedSignificance(variantCaseScores[v.id], baseScores, 20270102 + v.shortCode.charCodeAt(0));
    pairwiseMatrix[v.id] = {};
    for (const u of variants) {
      pairwiseMatrix[v.id][u.id] = pairedSignificance(
        variantCaseScores[v.id],
        variantCaseScores[u.id],
        20270102 + v.shortCode.charCodeAt(0) * 31 + u.shortCode.charCodeAt(0)
      );
    }
  }

  // Elo ratings from blind pairwise Arena votes
  const eloLeaderboard = computeEloRatings(
    variants.map((v) => v.id),
    suite.arenaVotes || []
  );

  // Inter-rater calibration (quadratic weighted Cohen's kappa)
  const r1All = [];
  const r2All = [];
  const disagreements = [];
  for (const v of variants) {
    for (const tc of cases) {
      const cell = suite.evaluations?.[v.id]?.[tc.id];
      if (!cell?.rater1 || !cell?.rater2) continue;
      for (const c of criteria) {
        if (typeof cell.rater1[c.id] === "number" && typeof cell.rater2[c.id] === "number") {
          r1All.push(cell.rater1[c.id]);
          r2All.push(cell.rater2[c.id]);
          const delta = Math.abs(cell.rater1[c.id] - cell.rater2[c.id]);
          if (delta >= 2) {
            disagreements.push({
              variantId: v.id,
              variantLabel: v.shortCode,
              caseId: tc.id,
              caseTitle: tc.title,
              criterionId: c.id,
              criterionLabel: c.label,
              rater1: cell.rater1[c.id],
              rater2: cell.rater2[c.id],
              delta,
            });
          }
        }
      }
    }
  }
  const calibration = quadraticWeightedKappa(r1All, r2All, 1, 5);
  disagreements.sort((a, b) => b.delta - a.delta);

  // Ranked winner (quality primary, critical failures penalty, cost tie-break)
  const ranked = [...variantStats].sort((a, b) => {
    if (a.criticalFailures !== b.criticalFailures) return a.criticalFailures - b.criticalFailures;
    if (Math.abs(b.weightedScore - a.weightedScore) > 0.005) return b.weightedScore - a.weightedScore;
    return a.avgCostPer1k - b.avgCostPer1k;
  });

  const leader = ranked[0] || null;
  const candidateBest = ranked.find((x) => !x.isBaseline) || leader;
  const gateVerdict = evaluateReleaseGate(suite.gatePolicy, candidateBest, vsBaseline[candidateBest?.variantId]);

  return {
    tier,
    baselineId,
    variantStats,
    ranked,
    leader,
    candidateBest,
    perCaseVariant,
    vsBaseline,
    pairwiseMatrix,
    eloLeaderboard,
    calibration,
    disagreements,
    gateVerdict,
  };
}

export const DEFAULT_GATE_POLICY = {
  minWeightedScore: 3.9,
  minPassRate: 0.75,
  maxCostPer1k: 2.0,
  maxCriticalFailures: 0,
  minDeltaVsBaseline: 0.15,
  requireStatSig: false,
};

/** Evaluate SHIP / HOLD / BLOCK CI release gate verdict for candidate variant. */
export function evaluateReleaseGate(policyInput, candidate, sigVsBaseline) {
  const policy = { ...DEFAULT_GATE_POLICY, ...(policyInput || {}) };
  if (!candidate) {
    return { verdict: "BLOCK", checks: [], summary: "No candidate variant available." };
  }
  const checks = [
    {
      id: "critical_assertions",
      label: "Zero critical safety/contract failures",
      actual: `${candidate.criticalFailures} failed`,
      threshold: `<= ${policy.maxCriticalFailures}`,
      passed: candidate.criticalFailures <= policy.maxCriticalFailures,
      blocking: true,
    },
    {
      id: "min_score",
      label: "Mean weighted rubric score",
      actual: `${candidate.weightedScore.toFixed(2)} / 5.00`,
      threshold: `>= ${policy.minWeightedScore.toFixed(2)}`,
      passed: candidate.weightedScore >= policy.minWeightedScore,
      blocking: true,
    },
    {
      id: "min_pass_rate",
      label: "Case pass rate (Wilson lower check visible)",
      actual: `${Math.round(candidate.passRate * 100)}%`,
      threshold: `>= ${Math.round(policy.minPassRate * 100)}%`,
      passed: candidate.passRate >= policy.minPassRate,
      blocking: false,
    },
    {
      id: "max_cost",
      label: "Mean cost per 1,000 requests",
      actual: `$${candidate.avgCostPer1k.toFixed(3)}`,
      threshold: `<= $${policy.maxCostPer1k.toFixed(2)}`,
      passed: candidate.avgCostPer1k <= policy.maxCostPer1k,
      blocking: false,
    },
    {
      id: "min_delta",
      label: "Score delta vs. baseline",
      actual: `${(sigVsBaseline?.meanDiff || 0) >= 0 ? "+" : ""}${(sigVsBaseline?.meanDiff || 0).toFixed(2)}`,
      threshold: `>= +${policy.minDeltaVsBaseline.toFixed(2)}`,
      passed: candidate.isBaseline ? true : (sigVsBaseline?.meanDiff || 0) >= policy.minDeltaVsBaseline,
      blocking: false,
    },
    {
      id: "stat_sig",
      label: "Statistical significance (paired t-test)",
      actual: `p = ${formatPValue(sigVsBaseline?.pValue ?? 1)}`,
      threshold: policy.requireStatSig ? "p < 0.05 required" : "Advisory (optional)",
      passed: candidate.isBaseline || !policy.requireStatSig ? true : Boolean(sigVsBaseline?.significant && sigVsBaseline.meanDiff > 0),
      blocking: Boolean(policy.requireStatSig),
    },
  ];

  const anyBlockingFail = checks.some((c) => !c.passed && c.blocking);
  const anyFail = checks.some((c) => !c.passed);
  const verdict = anyBlockingFail ? "BLOCK" : anyFail ? "HOLD" : "SHIP";
  return {
    verdict,
    policy,
    candidateId: candidate.variantId,
    candidateLabel: candidate.label,
    checks,
    summary:
      verdict === "SHIP"
        ? `${candidate.label} passed all ${checks.length}/${checks.length} release checks.`
        : verdict === "HOLD"
          ? `${candidate.label} cleared blocking gates but missed ${checks.filter((c) => !c.passed).length} advisory check(s).`
          : `${candidate.label} blocked by ${checks.filter((c) => !c.passed && c.blocking).length} critical gate failure(s).`,
  };
}

/** Save an immutable versioned snapshot of current suite analytics. */
export function createSnapshot(suite, analytics, label = "") {
  const payload = JSON.stringify({
    suiteId: suite.id,
    variants: suite.variants.map((v) => ({ id: v.id, p: v.systemPrompt })),
    scores: analytics.variantStats.map((s) => [s.variantId, Number(s.weightedScore.toFixed(3))]),
  });
  const hash = fingerprintString(payload);
  return {
    id: `SNAP-${hash}`,
    label: label.trim() || `Snapshot ${new Date().toISOString().slice(11, 19)} UTC`,
    createdAt: new Date().toISOString(),
    hash,
    tierId: analytics.tier.id,
    verdict: analytics.gateVerdict.verdict,
    variantScores: Object.fromEntries(
      analytics.variantStats.map((s) => [
        s.variantId,
        {
          label: s.label,
          shortCode: s.shortCode,
          weightedScore: Number(s.weightedScore.toFixed(3)),
          passRate: Number(s.passRate.toFixed(4)),
          avgCostPer1k: Number(s.avgCostPer1k.toFixed(4)),
          promptTokens: s.promptTokens,
        },
      ])
    ),
    caseScores: Object.fromEntries(
      Object.entries(analytics.perCaseVariant).map(([k, v]) => [k, Number(v.weightedScore.toFixed(3))])
    ),
  };
}

/** Diff current analytics against an older immutable snapshot to expose regressions. */
export function diffSnapshot(snapshot, analytics, suite) {
  if (!snapshot) return { variants: [], regressions: [], improvements: [] };
  const variants = analytics.variantStats.map((curr) => {
    const prev = snapshot.variantScores?.[curr.variantId];
    return {
      variantId: curr.variantId,
      label: curr.label,
      prevScore: prev ? prev.weightedScore : null,
      currScore: Number(curr.weightedScore.toFixed(3)),
      delta: prev ? Number((curr.weightedScore - prev.weightedScore).toFixed(3)) : null,
      costDelta: prev ? Number((curr.avgCostPer1k - prev.avgCostPer1k).toFixed(4)) : null,
    };
  });
  const regressions = [];
  const improvements = [];
  for (const v of suite.variants) {
    for (const tc of suite.testCases) {
      const key = `${v.id}::${tc.id}`;
      const prev = snapshot.caseScores?.[key];
      const curr = analytics.perCaseVariant[key]?.weightedScore;
      if (typeof prev === "number" && typeof curr === "number") {
        const d = Number((curr - prev).toFixed(2));
        if (d <= -0.2) regressions.push({ variantCode: v.shortCode, caseTitle: tc.title, prev, curr, delta: d });
        if (d >= 0.2) improvements.push({ variantCode: v.shortCode, caseTitle: tc.title, prev, curr, delta: d });
      }
    }
  }
  regressions.sort((a, b) => a.delta - b.delta);
  improvements.sort((a, b) => b.delta - a.delta);
  return { variants, regressions, improvements };
}

/** Deterministic shuffled Blind Arena pair queue so reviewers avoid position bias. */
export function buildArenaPairs(suite, roundIndex = 0) {
  const variants = suite.variants || [];
  const cases = suite.testCases || [];
  if (variants.length < 2 || !cases.length) return [];
  const pairs = [];
  for (let ci = 0; ci < cases.length; ci += 1) {
    for (let i = 0; i < variants.length; i += 1) {
      for (let j = i + 1; j < variants.length; j += 1) {
        const flip = (ci + i + j + roundIndex) % 2 === 1;
        pairs.push({
          caseId: cases[ci].id,
          leftId: flip ? variants[j].id : variants[i].id,
          rightId: flip ? variants[i].id : variants[j].id,
        });
      }
    }
  }
  // Simple deterministic interleave
  return pairs.sort((a, b) => fingerprintString(a.caseId + a.leftId + roundIndex).localeCompare(fingerprintString(b.caseId + b.leftId + roundIndex)));
}

/** Neutralize CSV spreadsheet formula injection (=, +, -, @, tab, CR). */
export function escapeCsvCell(raw) {
  let s = String(raw ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\n\r]/.test(s)) return `"${s.replaceAll('"', '""')}"`;
  return s;
}

export function exportSuiteToCsv(suite, analytics) {
  const headers = [
    "suite_id",
    "case_id",
    "case_title",
    "category",
    "severity",
    "variant_code",
    "variant_label",
    "weighted_score_1_5",
    "passed_all_gates",
    "assertions_passed",
    "assertions_total",
    "critical_failures",
    "input_tokens",
    "output_tokens",
    "cost_per_1k_usd",
    "latency_ms",
  ];
  const rows = [headers.join(",")];
  for (const tc of suite.testCases) {
    for (const v of suite.variants) {
      const cell = analytics.perCaseVariant[`${v.id}::${tc.id}`];
      const passedA = cell.checks.filter((c) => c.passed).length;
      rows.push(
        [
          suite.id,
          tc.id,
          tc.title,
          tc.category,
          tc.severity,
          v.shortCode,
          v.label,
          cell.weightedScore.toFixed(3),
          cell.passed ? "true" : "false",
          passedA,
          cell.checks.length,
          cell.criticalFailed,
          cell.inputTokens,
          cell.outputTokens,
          cell.costPer1k.toFixed(4),
          cell.latencyMs,
        ]
          .map(escapeCsvCell)
          .join(",")
      );
    }
  }
  return rows.join("\n") + "\n";
}

export function exportMarkdownReport(suite, analytics) {
  const g = analytics.gateVerdict;
  const lines = [
    `# PromptBench Eval Report — ${suite.name}`,
    "",
    `- **Verdict**: \`${g.verdict}\` — ${g.summary}`,
    `- **Model Pricing Tier**: ${analytics.tier.label} (\$${analytics.tier.inputPer1M}/\$${analytics.tier.outputPer1M} per 1M in/out tokens)`,
    `- **Test Cases**: ${suite.testCases.length} | **Criteria**: ${suite.criteria.length} | **Assertions**: ${(suite.assertions || []).length} global`,
    `- **Inter-Rater Agreement**: Quadratic weighted κ = \`${analytics.calibration.kappa.toFixed(3)}\` (${Math.round(analytics.calibration.exactAgreement * 100)}% exact, n=${analytics.calibration.n})`,
    "",
    "## Variant Leaderboard",
    "",
    "| Rank | Variant | Score (1–5) | Δ vs Base | p-value | Pass Rate (95% Wilson CI) | Cost / 1K | P95 Latency | Pareto |",
    "| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |",
  ];
  analytics.ranked.forEach((s, idx) => {
    const sig = analytics.vsBaseline[s.variantId];
    const delta = s.isBaseline ? "baseline" : `${sig.meanDiff >= 0 ? "+" : ""}${sig.meanDiff.toFixed(2)}`;
    const pTxt = s.isBaseline ? "—" : formatPValue(sig.pValue);
    const ci = `${Math.round(s.passRate * 100)}% (${Math.round(s.passRateLow * 100)}–${Math.round(s.passRateHigh * 100)}%)`;
    lines.push(
      `| #${idx + 1} | ${s.shortCode} — ${s.label} | ${s.weightedScore.toFixed(2)} | ${delta} | ${pTxt} | ${ci} | \$${s.avgCostPer1k.toFixed(3)} | ${s.p95Latency} ms | ${s.paretoCostOptimal ? "Optimal" : "Dominated"} |`
    );
  });
  lines.push("", "## Release Gate Checks", "");
  for (const ck of g.checks) {
    lines.push(`- [${ck.passed ? "x" : " "}] **${ck.label}**: ${ck.actual} (target ${ck.threshold})`);
  }
  lines.push("", "## Prompt Linter Summary", "");
  for (const s of analytics.variantStats) {
    lines.push(
      `- **${s.shortCode} (${s.label})**: Grade \`${s.lint.grade}\` (${s.lint.qualityScore}/100, ${s.promptTokens} tokens, high=${s.lint.counts.high}, med=${s.lint.counts.medium})`
    );
  }
  lines.push("", "---", "_Generated locally with PromptBench (zero-backend eval workbench)._");
  return lines.join("\n") + "\n";
}

/** Validate an imported suite object strictly before accepting into workspace state. */
export function validateSuiteSchema(raw) {
  const obj = sanitizeObject(raw);
  if (!obj || typeof obj !== "object") return { ok: false, error: "Payload must be a JSON object." };
  if (typeof obj.id !== "string" || typeof obj.name !== "string") {
    return { ok: false, error: "Suite requires string 'id' and 'name' fields." };
  }
  if (!Array.isArray(obj.variants) || obj.variants.length < 2 || obj.variants.length > 4) {
    return { ok: false, error: "Suite must include 2 to 4 variants." };
  }
  if (!Array.isArray(obj.criteria) || obj.criteria.length < 1) {
    return { ok: false, error: "Suite must include at least 1 rubric criterion." };
  }
  if (!Array.isArray(obj.testCases) || obj.testCases.length < 1) {
    return { ok: false, error: "Suite must include at least 1 test case." };
  }
  for (const v of obj.variants) {
    if (typeof v?.id !== "string" || typeof v?.label !== "string" || typeof v?.systemPrompt !== "string") {
      return { ok: false, error: "Each variant requires string id, label, and systemPrompt." };
    }
  }
  return { ok: true, suite: obj };
}

/** Compact Base64URL codec for shareable #bench= links (safe UTF-8). */
export function encodeShareHash(state) {
  const compact = {
    v: 1,
    activeSuiteId: state.activeSuiteId,
    tierId: state.tierId,
    theme: state.theme,
    suites: state.suites.map((s) => ({
      id: s.id,
      name: s.name,
      gatePolicy: s.gatePolicy,
      variantPrompts: Object.fromEntries(s.variants.map((vr) => [vr.id, vr.systemPrompt])),
      arenaVotes: (s.arenaVotes || []).slice(-40),
    })),
  };
  const json = JSON.stringify(compact);
  if (json.length > 32000) return { ok: false, error: "State exceeds safe URL hash limit (32 KB). Use JSON export instead." };
  const bytes = new TextEncoder().encode(json);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  const b64 = btoa(bin).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  return { ok: true, hash: `#bench=${b64}` };
}

export function decodeShareHash(hashStr) {
  const raw = String(hashStr || "");
  if (!raw.startsWith("#bench=")) return null;
  try {
    const b64 = raw.slice(7).replaceAll("-", "+").replaceAll("_", "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const bin = atob(padded);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    const parsed = sanitizeObject(JSON.parse(new TextDecoder().decode(bytes)));
    if (!parsed || parsed.v !== 1) return null;
    return parsed;
  } catch {
    return null;
  }
}
