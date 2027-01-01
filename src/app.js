/**
 * PromptBench — Studio Controller
 * Pure event-delegated ES2022 UI, strict escaping, zero untrusted innerHTML,
 * Cmd/Ctrl+K command palette, keyboard navigation, and real-time analytics.
 */

import {
  renderConfusionMatrixSvg,
  renderForestPlotSvg,
  renderLatencyBarsSvg,
  renderParetoSvg,
  renderRadarSvg,
} from "./charts.js";
import { createInitialSuites } from "./datasets.js";
import {
  DEFAULT_GATE_POLICY,
  buildArenaPairs,
  computeSuiteAnalytics,
  createSnapshot,
  decodeShareHash,
  diffSnapshot,
  encodeShareHash,
  exportMarkdownReport,
  exportSuiteToCsv,
  sanitizeObject,
  validateSuiteSchema,
} from "./engine.js";
import { formatPValue } from "./stats.js";
import { clearWorkspaceState, loadWorkspaceState, saveWorkspaceState } from "./storage.js";
import {
  ASSERTION_TYPES,
  MODEL_TIERS,
  diffLines,
  diffWords,
  estimateCostPer1k,
  estimateTokens,
} from "./tokenizer.js";

const VIEWS = [
  { id: "workbench", label: "Workbench", key: "1" },
  { id: "analytics", label: "Analytics Lab", key: "2" },
  { id: "arena", label: "Blind Arena", key: "3" },
  { id: "calibration", label: "Calibration", key: "4" },
  { id: "linter", label: "Linter & Rules", key: "5" },
  { id: "gate", label: "Gate & Export", key: "6" },
];

function esc(val) {
  return String(val ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function defaultState() {
  const suites = createInitialSuites();
  return {
    schemaVersion: 1,
    activeSuiteId: suites[0].id,
    activeView: "workbench",
    tierId: "flagship_general",
    theme: "light",
    selectedCaseId: suites[0].testCases[0].id,
    diffLeftId: suites[0].variants[0].id,
    diffRightId: suites[0].variants[1].id,
    paretoMode: "cost",
    monthlyVolumeK: 100,
    editPromptsOpen: false,
    showWordDiff: false,
    caseSearch: "",
    caseFilter: "all",
    arenaIdx: 0,
    arenaReveal: false,
    evalPulse: false,
    lastRunAt: null,
    suites,
  };
}

let state = loadWorkspaceState(defaultState);
applyShareHashIfPresent();
let toastTimer = null;
let cmdkOpen = false;
let cmdkIdx = 0;

function applyShareHashIfPresent() {
  const decoded = decodeShareHash(globalThis.location?.hash || "");
  if (!decoded) return;
  if (decoded.tierId && MODEL_TIERS.some((t) => t.id === decoded.tierId)) state.tierId = decoded.tierId;
  if (decoded.theme === "light" || decoded.theme === "dark") state.theme = decoded.theme;
  if (Array.isArray(decoded.suites)) {
    for (const incoming of decoded.suites) {
      const target = state.suites.find((s) => s.id === incoming.id);
      if (!target) continue;
      if (incoming.gatePolicy) target.gatePolicy = { ...DEFAULT_GATE_POLICY, ...incoming.gatePolicy };
      if (incoming.variantPrompts) {
        for (const v of target.variants) {
          if (typeof incoming.variantPrompts[v.id] === "string") {
            v.systemPrompt = incoming.variantPrompts[v.id];
          }
        }
      }
      if (Array.isArray(incoming.arenaVotes)) target.arenaVotes = incoming.arenaVotes;
    }
  }
  if (decoded.activeSuiteId && state.suites.some((s) => s.id === decoded.activeSuiteId)) {
    state.activeSuiteId = decoded.activeSuiteId;
  }
}

function getSuite() {
  return state.suites.find((s) => s.id === state.activeSuiteId) || state.suites[0];
}

function persist() {
  saveWorkspaceState(state);
}

function applyTheme() {
  document.documentElement.setAttribute("data-theme", state.theme === "dark" ? "dark" : "light");
  const icon = document.getElementById("theme-icon");
  if (icon) icon.textContent = state.theme === "dark" ? "☀" : "☾";
}

function toast(msg) {
  const region = document.getElementById("toast-region");
  if (!region) return;
  region.innerHTML = `<div class="toast">${esc(msg)}</div>`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    region.innerHTML = "";
  }, 3200);
}

function downloadTextFile(filename, content, mime = "text/plain;charset=utf-8") {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function renderTopSelectors() {
  const suiteSel = document.getElementById("suite-select");
  if (suiteSel) {
    suiteSel.innerHTML = state.suites
      .map((s) => `<option value="${esc(s.id)}" ${s.id === state.activeSuiteId ? "selected" : ""}>${esc(s.name)}</option>`)
      .join("");
  }
  const tierSel = document.getElementById("tier-select");
  if (tierSel) {
    tierSel.innerHTML = MODEL_TIERS.map(
      (t) => `<option value="${esc(t.id)}" ${t.id === state.tierId ? "selected" : ""}>${esc(t.label)} ($${t.inputPer1M}/$${t.outputPer1M})</option>`
    ).join("");
  }
  const tabs = document.getElementById("nav-tabs");
  if (tabs) {
    tabs.innerHTML = VIEWS.map(
      (v) => `<button type="button" role="tab" class="tab-btn" data-action="switch-view" data-view="${v.id}" aria-selected="${v.id === state.activeView}">
        <span class="tab-idx">${v.key}</span><span>${esc(v.label)}</span>
      </button>`
    ).join("");
  }
}

function verdictPillClass(verdict) {
  if (verdict === "SHIP") return "pill-ship";
  if (verdict === "HOLD") return "pill-hold";
  return "pill-block";
}

function renderHero(suite, analytics) {
  const leader = analytics.leader;
  const cand = analytics.candidateBest;
  const sig = analytics.vsBaseline[cand?.variantId];
  const minCost = Math.min(...analytics.variantStats.map((s) => s.avgCostPer1k));
  const lowestCostVar = analytics.variantStats.find((s) => s.avgCostPer1k === minCost);
  const pulseCls = state.evalPulse ? " pulse-ok" : "";
  const runStamp = state.lastRunAt ? `Last verified ${state.lastRunAt}` : "Deterministic evaluators ready";

  return `<section class="hero-panel${pulseCls}" aria-label="Evaluation summary">
    <div>
      <div class="hero-eyebrow">
        <span>${esc(suite.domain)}</span>
        <span class="pill ${verdictPillClass(analytics.gateVerdict.verdict)}">GATE: ${esc(analytics.gateVerdict.verdict)}</span>
        <span class="pill pill-neutral">κ = ${analytics.calibration.kappa.toFixed(2)}</span>
      </div>
      <h1 class="hero-title">${esc(suite.name)}</h1>
      <p class="hero-desc">${esc(suite.description)}</p>
      <div class="hero-actions">
        <button type="button" class="btn-primary" data-action="run-eval">▶ Run All Evaluators</button>
        <button type="button" class="btn" data-action="toggle-edit-prompts">${state.editPromptsOpen ? "Close Prompt Editor" : "Edit System Prompts"}</button>
        <button type="button" class="btn" data-action="save-snapshot">Save Snapshot</button>
        <span class="panel-subtitle" style="margin:0">${esc(runStamp)}</span>
      </div>
    </div>
    <div class="kpi-grid">
      <div class="kpi-cell">
        <div class="kpi-label">Leading Variant</div>
        <div class="kpi-value" style="color:var(${leader?.colorToken || "--ink"})">${esc(leader ? `Var ${leader.shortCode}` : "—")}</div>
        <div class="kpi-sub">${esc(leader?.label || "")}</div>
      </div>
      <div class="kpi-cell">
        <div class="kpi-label">Weighted Score</div>
        <div class="kpi-value">${leader ? leader.weightedScore.toFixed(2) : "0.00"}<span style="font-size:13px;color:var(--ink-muted)"> /5</span></div>
        <div class="kpi-sub">${leader ? `${Math.round(leader.passRate * 100)}% pass (${Math.round(leader.passRateLow * 100)}–${Math.round(leader.passRateHigh * 100)}% CI)` : ""}</div>
      </div>
      <div class="kpi-cell">
        <div class="kpi-label">Δ vs Baseline (${esc(cand?.shortCode || "—")})</div>
        <div class="kpi-value" style="color:${sig?.meanDiff > 0 ? "var(--pass)" : sig?.meanDiff < 0 ? "var(--fail)" : "var(--ink)"}">${sig ? `${sig.meanDiff >= 0 ? "+" : ""}${sig.meanDiff.toFixed(2)}` : "0.00"}</div>
        <div class="kpi-sub">${sig ? `${sig.pValue < 0.001 ? "p<0.001" : `p=${formatPValue(sig.pValue)}`} · d=${sig.cohensD.toFixed(2)}` : "—"}</div>
      </div>
      <div class="kpi-cell">
        <div class="kpi-label">Lowest Cost / 1K</div>
        <div class="kpi-value">$${Number.isFinite(minCost) ? minCost.toFixed(3) : "0.000"}</div>
        <div class="kpi-sub">${esc(lowestCostVar ? `Var ${lowestCostVar.shortCode} · ${lowestCostVar.p95Latency}ms P95` : "")}</div>
      </div>
    </div>
  </section>`;
}

function renderWorkbench(suite, analytics) {
  const leftV = suite.variants.find((v) => v.id === state.diffLeftId) || suite.variants[0];
  const rightV = suite.variants.find((v) => v.id === state.diffRightId) || suite.variants[1] || suite.variants[0];
  const diff = diffLines(leftV.systemPrompt, rightV.systemPrompt);
  const leftStat = analytics.variantStats.find((s) => s.variantId === leftV.id);
  const rightStat = analytics.variantStats.find((s) => s.variantId === rightV.id);
  const tokDelta = rightStat.promptTokens - leftStat.promptTokens;

  const filteredCases = suite.testCases.filter((tc) => {
    const q = state.caseSearch.trim().toLowerCase();
    const matchesQ = !q || tc.title.toLowerCase().includes(q) || tc.category.toLowerCase().includes(q) || tc.input.toLowerCase().includes(q);
    if (!matchesQ) return false;
    if (state.caseFilter === "failing") {
      return suite.variants.some((v) => !analytics.perCaseVariant[`${v.id}::${tc.id}`]?.passed);
    }
    if (state.caseFilter === "critical") return tc.severity === "critical";
    return true;
  });

  const activeCase = filteredCases.find((c) => c.id === state.selectedCaseId) || filteredCases[0] || suite.testCases[0];
  const baseCell = analytics.perCaseVariant[`${suite.baselineId}::${activeCase?.id}`];

  const promptEditorHtml = state.editPromptsOpen
    ? `<div class="panel-body" style="border-bottom:1px solid var(--border);background:var(--bg)">
        <div class="prompt-editor-grid">
          ${suite.variants.map((v) => {
            const vs = analytics.variantStats.find((s) => s.variantId === v.id);
            return `<div>
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
                <span class="var-chip"><span class="var-dot" style="background:var(${v.colorToken})"></span>${esc(v.shortCode)} — ${esc(v.label)}</span>
                <span class="pill ${vs.lint.grade === "A" ? "pill-pass" : vs.lint.grade === "B" ? "pill-brand" : "pill-warn"}">Lint ${vs.lint.grade} · ${vs.promptTokens} tok</span>
              </div>
              <textarea class="prompt-textarea" data-action="edit-prompt" data-variant="${esc(v.id)}" aria-label="System prompt for ${esc(v.label)}">${esc(v.systemPrompt)}</textarea>
            </div>`;
          }).join("")}
        </div>
      </div>`
    : "";

  const diffHtml = `<section class="panel">
    <div class="panel-head">
      <div>
        <h2 class="panel-title">System Prompt LCS Diff Studio</h2>
        <p class="panel-subtitle">+${diff.added} added · −${diff.removed} removed · ${diff.unchanged} unchanged · Token Δ: ${tokDelta >= 0 ? "+" : ""}${tokDelta} tok</p>
      </div>
      <div class="toolbar">
        <label class="sr-only" for="diff-left">Left variant</label>
        <select id="diff-left" data-action="diff-select" data-side="left">
          ${suite.variants.map((v) => `<option value="${esc(v.id)}" ${v.id === leftV.id ? "selected" : ""}>${esc(v.shortCode)}: ${esc(v.label)}</option>`).join("")}
        </select>
        <span style="color:var(--ink-muted);font-family:var(--font-mono)">→</span>
        <label class="sr-only" for="diff-right">Right variant</label>
        <select id="diff-right" data-action="diff-select" data-side="right">
          ${suite.variants.map((v) => `<option value="${esc(v.id)}" ${v.id === rightV.id ? "selected" : ""}>${esc(v.shortCode)}: ${esc(v.label)}</option>`).join("")}
        </select>
        <span class="pill ${rightStat.lint.qualityScore >= leftStat.lint.qualityScore ? "pill-pass" : "pill-warn"}">Lint ${leftStat.lint.grade}→${rightStat.lint.grade}</span>
      </div>
    </div>
    ${promptEditorHtml}
    <div class="panel-body">
      <div class="diff-box" role="region" aria-label="System prompt line diff">
        ${diff.ops.map((op) => {
          const cls = op.type === "add" ? "diff-add" : op.type === "del" ? "diff-del" : "";
          const sig = op.type === "add" ? "+" : op.type === "del" ? "−" : " ";
          return `<div class="diff-line ${cls}"><span class="diff-ln">${op.leftLine ?? ""}</span><span class="diff-ln">${op.rightLine ?? ""}</span><span class="diff-sig">${sig}</span><span>${esc(op.text)}</span></div>`;
        }).join("")}
      </div>
    </div>
  </section>`;

  const caseListHtml = filteredCases.length
    ? `<ul class="case-list">${filteredCases.map((tc) => {
        const dots = suite.variants.map((v) => {
          const cv = analytics.perCaseVariant[`${v.id}::${tc.id}`];
          const col = cv?.criticalFailed ? "var(--fail)" : cv?.passed ? "var(--pass)" : "var(--warn)";
          return `<span class="status-dot" style="background:${col}" title="Var ${esc(v.shortCode)}: ${cv?.passed ? "Pass" : "Needs attention"}"></span>`;
        }).join("");
        return `<li>
          <button type="button" class="case-item-btn ${tc.id === activeCase?.id ? "active" : ""}" data-action="select-case" data-case="${esc(tc.id)}">
            <div class="case-row-top">
              <span class="case-title">${esc(tc.title)}</span>
              <span class="case-dots">${dots}</span>
            </div>
            <div class="case-row-top">
              <span class="panel-subtitle" style="margin:0">${esc(tc.category)}</span>
              <span class="pill ${tc.severity === "critical" ? "pill-fail" : tc.severity === "high" ? "pill-warn" : "pill-neutral"}">${esc(tc.severity)}</span>
            </div>
          </button>
        </li>`;
      }).join("")}</ul>`
    : `<div class="empty-inline" style="border:1px solid var(--border);border-radius:6px">No test cases match your filter.</div>`;

  const outputCardsHtml = activeCase
    ? `<div class="grid-3" style="grid-template-columns:repeat(auto-fit,minmax(250px,1fr))">
        ${suite.variants.map((v) => {
          const cv = analytics.perCaseVariant[`${v.id}::${activeCase.id}`];
          const r1 = suite.evaluations?.[v.id]?.[activeCase.id]?.rater1 || {};
          const renderedOutput =
            state.showWordDiff && v.id !== suite.baselineId && baseCell
              ? diffWords(baseCell.output, cv.output)
                  .map((w) => {
                    if (w.type === "add") return `<mark style="background:var(--diff-add);color:var(--diff-add-ink);padding:0 1px">${esc(w.text)}</mark>`;
                    if (w.type === "del") return `<del style="background:var(--diff-del);color:var(--diff-del-ink);padding:0 1px">${esc(w.text)}</del>`;
                    return esc(w.text);
                  })
                  .join("")
              : esc(cv.output);

          return `<article class="output-card">
            <div class="output-card-head">
              <span class="var-chip"><span class="var-dot" style="background:var(${v.colorToken})"></span>Var ${esc(v.shortCode)}</span>
              <div style="display:flex;gap:5px;align-items:center">
                <span class="pill ${cv.passed ? "pill-pass" : cv.criticalFailed ? "pill-fail" : "pill-warn"}">${cv.passed ? "PASS" : cv.criticalFailed ? "CRIT FAIL" : "REVIEW"}</span>
                <span class="pill pill-neutral">${cv.weightedScore.toFixed(2)}</span>
              </div>
            </div>
            <pre class="output-pre">${renderedOutput}</pre>
            <div class="checks-wrap">
              ${cv.checks.map((ck) => `<span class="pill ${ck.passed ? "pill-pass" : "pill-fail"}" title="${esc(ck.detail)}">${ck.passed ? "✓" : "✗"} ${esc(ck.label)}</span>`).join("")}
            </div>
            <div class="sliders-wrap">
              <div style="display:flex;justify-content:space-between;font-family:var(--font-mono);font-size:10.5px;color:var(--ink-muted);margin-bottom:2px">
                <span>${cv.inputTokens}+${cv.outputTokens} tok</span>
                <span>$${cv.costPer1k.toFixed(3)}/1k · ${cv.latencyMs}ms</span>
              </div>
              ${suite.criteria.map((c) => {
                const val = typeof r1[c.id] === "number" ? r1[c.id] : 3;
                return `<label class="slider-row">
                  <span>${esc(c.label)} <span style="color:var(--ink-muted)">(${c.weight}%)</span></span>
                  <input type="range" min="1" max="5" step="1" value="${val}" data-action="score-slider" data-variant="${esc(v.id)}" data-case="${esc(activeCase.id)}" data-criterion="${esc(c.id)}" aria-label="${esc(v.label)} ${esc(c.label)} score" />
                  <span class="slider-val">${val}</span>
                </label>`;
              }).join("")}
            </div>
          </article>`;
        }).join("")}
      </div>`
    : "";

  const matrixHtml = `<section class="panel">
    <div class="panel-head">
      <div>
        <h2 class="panel-title">Side-by-Side Output &amp; Live Rubric Matrix</h2>
        <p class="panel-subtitle">Adjust any 1–5 slider to recompute Wilson CIs, paired t-tests, Pareto hull, and CI Gate live.</p>
      </div>
      <div class="toolbar">
        <label class="sr-only" for="case-search">Filter test cases</label>
        <input id="case-search" type="text" placeholder="Filter cases… (/)" value="${esc(state.caseSearch)}" data-action="search-cases" style="width:160px" />
        <select data-action="filter-cases" aria-label="Case status filter">
          <option value="all" ${state.caseFilter === "all" ? "selected" : ""}>All Cases (${suite.testCases.length})</option>
          <option value="failing" ${state.caseFilter === "failing" ? "selected" : ""}>Has Failure</option>
          <option value="critical" ${state.caseFilter === "critical" ? "selected" : ""}>Critical Severity</option>
        </select>
        <button type="button" class="btn" data-action="toggle-word-diff">${state.showWordDiff ? "Hide Output Diff" : "Diff vs Base"}</button>
      </div>
    </div>
    <div class="panel-body">
      <div class="grid-eval">
        <div>${caseListHtml}</div>
        <div style="min-width:0">
          ${activeCase ? `<div class="input-banner">
            <div class="input-banner-label">${esc(activeCase.id.toUpperCase())} · ${esc(activeCase.category)} · User Input Prompt</div>
            <div>${esc(activeCase.input)}</div>
          </div>` : ""}
          ${outputCardsHtml}
        </div>
      </div>
    </div>
  </section>`;

  return renderHero(suite, analytics) + diffHtml + matrixHtml;
}

function renderAnalytics(suite, analytics) {
  const volM = Number(state.monthlyVolumeK) || 100;
  const leaderboardRows = analytics.ranked.map((s, idx) => {
    const sig = analytics.vsBaseline[s.variantId];
    return `<tr>
      <td><strong>#${idx + 1}</strong></td>
      <td><span class="var-chip"><span class="var-dot" style="background:var(${s.colorToken})"></span>${esc(s.shortCode)} — ${esc(s.label)}</span></td>
      <td class="num"><strong>${s.weightedScore.toFixed(2)}</strong></td>
      <td class="num">${s.isBaseline ? "—" : `${sig.meanDiff >= 0 ? "+" : ""}${sig.meanDiff.toFixed(2)}`}</td>
      <td class="num">${s.isBaseline ? "base" : formatPValue(sig.pValue)}</td>
      <td class="num">${s.isBaseline ? "—" : sig.cohensD.toFixed(2)}</td>
      <td class="num">${Math.round(s.passRate * 100)}% <span style="color:var(--ink-muted)">(${Math.round(s.passRateLow * 100)}–${Math.round(s.passRateHigh * 100)}%)</span></td>
      <td class="num">$${s.avgCostPer1k.toFixed(3)}</td>
      <td class="num">${s.p95Latency}ms</td>
      <td><span class="pill ${s.paretoCostOptimal ? "pill-pass" : "pill-neutral"}">${s.paretoCostOptimal ? "Optimal" : "Dominated"}</span></td>
    </tr>`;
  }).join("");

  const heatRows = suite.testCases.map((tc) => {
    const cells = suite.variants.map((v) => {
      const cv = analytics.perCaseVariant[`${v.id}::${tc.id}`];
      const pct = cv.scorePct;
      const bg = cv.criticalFailed
        ? "var(--fail-soft)"
        : pct >= 80
          ? "var(--pass-soft)"
          : pct >= 55
            ? "var(--warn-soft)"
            : "var(--fail-soft)";
      const fg = cv.criticalFailed
        ? "var(--fail)"
        : pct >= 80
          ? "var(--pass)"
          : pct >= 55
            ? "var(--warn)"
            : "var(--fail)";
      return `<td><button type="button" class="hm-cell" style="background:${bg};color:${fg}" data-action="jump-case" data-case="${esc(tc.id)}">${cv.weightedScore.toFixed(2)}${cv.criticalFailed ? " !" : ""}</button></td>`;
    }).join("");
    return `<tr><td><strong>${esc(tc.title)}</strong><div class="panel-subtitle" style="margin:0">${esc(tc.category)}</div></td>${cells}</tr>`;
  }).join("");

  const tierRows = analytics.variantStats.map((s) => {
    const avgIn = Math.round(s.promptTokens + 75);
    const avgOut = 65;
    return `<tr>
      <td><span class="var-chip"><span class="var-dot" style="background:var(${s.colorToken})"></span>${esc(s.shortCode)} — ${esc(s.label)}</span></td>
      ${MODEL_TIERS.map((t) => `<td class="num">$${(estimateCostPer1k(avgIn, avgOut, t.id) * volM).toFixed(0)}/mo</td>`).join("")}
    </tr>`;
  }).join("");

  return `<div class="grid-2">
    <section class="panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">Pareto Efficiency Frontier</h2>
          <p class="panel-subtitle">Identifies non-dominated variants balancing quality vs. cost or latency.</p>
        </div>
        <div class="toolbar">
          <button type="button" class="btn ${state.paretoMode === "cost" ? "btn-primary" : ""}" data-action="pareto-mode" data-mode="cost">Cost</button>
          <button type="button" class="btn ${state.paretoMode === "latency" ? "btn-primary" : ""}" data-action="pareto-mode" data-mode="latency">P95 Latency</button>
        </div>
      </div>
      <div class="panel-body">${renderParetoSvg(analytics.variantStats, state.paretoMode)}</div>
    </section>

    <section class="panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">Rubric Criterion Profile</h2>
          <p class="panel-subtitle">Mean 1–5 performance across all weighted evaluation dimensions.</p>
        </div>
      </div>
      <div class="panel-body">${renderRadarSvg(suite.criteria, analytics.variantStats)}</div>
    </section>
  </div>

  <div class="grid-2">
    <section class="panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">Paired Significance Forest Plot</h2>
          <p class="panel-subtitle">Exact Student's t-test, Cohen's d<sub>z</sub>, &amp; seeded bootstrap 95% CIs vs. baseline.</p>
        </div>
      </div>
      <div class="panel-body">${renderForestPlotSvg(analytics.variantStats, analytics.vsBaseline)}</div>
    </section>

    <section class="panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">Latency Distribution (P50 / P95)</h2>
          <p class="panel-subtitle">Scaled for active tier: ${esc(analytics.tier.label)}.</p>
        </div>
      </div>
      <div class="panel-body">${renderLatencyBarsSvg(analytics.variantStats)}</div>
    </section>
  </div>

  <section class="panel">
    <div class="panel-head"><h2 class="panel-title">Statistical Leaderboard</h2></div>
    <div class="table-wrap">
      <table>
        <thead>
          <tr><th>Rank</th><th>Variant</th><th class="num">Score</th><th class="num">Δ Base</th><th class="num">p-value</th><th class="num">Cohen d</th><th class="num">Pass (95% Wilson CI)</th><th class="num">Cost/1K</th><th class="num">P95</th><th>Pareto</th></tr>
        </thead>
        <tbody>${leaderboardRows}</tbody>
      </table>
    </div>
  </section>

  <div class="grid-2">
    <section class="panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">Test Case × Variant Heatmap</h2>
          <p class="panel-subtitle">Click any cell to jump directly to its side-by-side inspector.</p>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Test Case</th>${suite.variants.map((v) => `<th style="text-align:center">Var ${esc(v.shortCode)}</th>`).join("")}</tr></thead>
          <tbody>${heatRows}</tbody>
        </table>
      </div>
    </section>

    <section class="panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">Monthly Production Cost Forecaster</h2>
          <p class="panel-subtitle">Projected spend at <strong>${volM.toLocaleString()}K</strong> requests / month.</p>
        </div>
        <label class="toolbar" style="font-size:12px">
          <span>Volume</span>
          <input type="range" min="10" max="1000" step="10" value="${volM}" data-action="monthly-vol" aria-label="Monthly request volume in thousands" />
        </label>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Variant</th>${MODEL_TIERS.map((t) => `<th class="num">${esc(t.label.split(" ")[0])}</th>`).join("")}</tr></thead>
          <tbody>${tierRows}</tbody>
        </table>
      </div>
    </section>
  </div>`;
}

function renderArena(suite, analytics) {
  const pairs = buildArenaPairs(suite, 0);
  const currentPair = pairs[state.arenaIdx % Math.max(1, pairs.length)];
  const tc = suite.testCases.find((c) => c.id === currentPair?.caseId);
  const leftV = suite.variants.find((v) => v.id === currentPair?.leftId);
  const rightV = suite.variants.find((v) => v.id === currentPair?.rightId);
  const leftOut = suite.evaluations?.[leftV?.id]?.[tc?.id]?.output || "";
  const rightOut = suite.evaluations?.[rightV?.id]?.[tc?.id]?.output || "";

  const eloRows = analytics.eloLeaderboard.map((row, idx) => {
    const v = suite.variants.find((x) => x.id === row.variantId);
    const stat = analytics.variantStats.find((s) => s.variantId === row.variantId);
    return `<tr>
      <td>#${idx + 1}</td>
      <td><span class="var-chip"><span class="var-dot" style="background:var(${v.colorToken})"></span>${esc(v.shortCode)} — ${esc(v.label)}</span></td>
      <td class="num"><strong>${row.elo}</strong></td>
      <td class="num">${row.wins}-${row.losses}-${row.ties}</td>
      <td class="num">${Math.round(row.winRate * 100)}%</td>
      <td class="num">${stat.weightedScore.toFixed(2)}</td>
    </tr>`;
  }).join("");

  return `<section class="panel">
    <div class="panel-head">
      <div>
        <h2 class="panel-title">Blind Pairwise Arena (Elo Ranking)</h2>
        <p class="panel-subtitle">De-identified side-by-side preference voting eliminates prompt-author bias. Keys: <code>1</code> Left · <code>T</code> Tie · <code>2</code> Right.</p>
      </div>
      <div class="toolbar">
        <span class="pill pill-neutral">Round ${(state.arenaIdx % Math.max(1, pairs.length)) + 1} / ${pairs.length}</span>
        <span class="pill pill-brand">${(suite.arenaVotes || []).length} total votes</span>
        <button type="button" class="btn" data-action="arena-toggle-reveal">${state.arenaReveal ? "Hide Identities" : "Reveal Identities"}</button>
      </div>
    </div>
    <div class="panel-body">
      ${tc ? `<div class="input-banner">
        <div class="input-banner-label">${esc(tc.category)} · Blind Prompt Input</div>
        <div>${esc(tc.input)}</div>
      </div>` : ""}
      <div class="arena-grid">
        <div class="arena-card">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <strong>Response X</strong>
            ${state.arenaReveal && leftV ? `<span class="pill pill-neutral">Var ${esc(leftV.shortCode)}: ${esc(leftV.label)}</span>` : `<span class="pill pill-neutral">Identity Hidden</span>`}
          </div>
          <pre class="output-pre" style="border:1px solid var(--border);border-radius:6px">${esc(leftOut)}</pre>
        </div>
        <div class="arena-card">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <strong>Response Y</strong>
            ${state.arenaReveal && rightV ? `<span class="pill pill-neutral">Var ${esc(rightV.shortCode)}: ${esc(rightV.label)}</span>` : `<span class="pill pill-neutral">Identity Hidden</span>`}
          </div>
          <pre class="output-pre" style="border:1px solid var(--border);border-radius:6px">${esc(rightOut)}</pre>
        </div>
      </div>
      <div class="arena-actions">
        <button type="button" class="btn-primary" data-action="arena-vote" data-choice="left">← Response X is better (1)</button>
        <button type="button" class="btn" data-action="arena-vote" data-choice="tie">Tie (T)</button>
        <button type="button" class="btn-primary" data-action="arena-vote" data-choice="right">Response Y is better (2) →</button>
        <button type="button" class="btn-ghost" data-action="arena-skip">Skip</button>
      </div>
    </div>
  </section>

  <section class="panel">
    <div class="panel-head">
      <h2 class="panel-title">Live Elo Standings vs. Rubric Score</h2>
      <p class="panel-subtitle">Checks whether blind human preference agrees with structured rubric scoring.</p>
    </div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Rank</th><th>Variant</th><th class="num">Elo</th><th class="num">W-L-T</th><th class="num">Win Rate</th><th class="num">Rubric Avg</th></tr></thead>
        <tbody>${eloRows}</tbody>
      </table>
    </div>
  </section>`;
}

function renderCalibration(suite, analytics) {
  const cal = analytics.calibration;
  const band = cal.kappa >= 0.8 ? ["Strong", "pill-pass"] : cal.kappa >= 0.6 ? ["Moderate", "pill-warn"] : ["Needs Calibration", "pill-fail"];
  const queueHtml = analytics.disagreements.length
    ? analytics.disagreements.map((d) => `<div class="finding-item">
        <div>
          <strong>Var ${esc(d.variantLabel)} · ${esc(d.caseTitle)} · ${esc(d.criterionLabel)}</strong>
          <div class="finding-hint">Rater 1 = <strong>${d.rater1}</strong> vs. Rater 2 = <strong>${d.rater2}</strong> (Δ = ${d.delta})</div>
        </div>
        <div class="toolbar">
          <button type="button" class="btn-ghost-sm" data-action="adjudicate" data-variant="${esc(d.variantId)}" data-case="${esc(d.caseId)}" data-criterion="${esc(d.criterionId)}" data-val="${d.rater1}">Keep R1 (${d.rater1})</button>
          <button type="button" class="btn-ghost-sm" data-action="adjudicate" data-variant="${esc(d.variantId)}" data-case="${esc(d.caseId)}" data-criterion="${esc(d.criterionId)}" data-val="${Math.round((d.rater1 + d.rater2) / 2)}">Mid (${Math.round((d.rater1 + d.rater2) / 2)})</button>
          <button type="button" class="btn-ghost-sm" data-action="adjudicate" data-variant="${esc(d.variantId)}" data-case="${esc(d.caseId)}" data-criterion="${esc(d.criterionId)}" data-val="${d.rater2}">Keep R2 (${d.rater2})</button>
        </div>
      </div>`).join("")
    : `<div class="empty-inline">All paired rubric cells are within ±1 point across raters. Calibration healthy.</div>`;

  return `<div class="grid-2">
    <section class="panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">Inter-Rater Agreement (Quadratic Weighted κ)</h2>
          <p class="panel-subtitle">Ordinal 1–5 agreement across ${cal.n} dual-rated rubric cells.</p>
        </div>
        <span class="pill ${band[1]}">${band[0]}</span>
      </div>
      <div class="panel-body">
        <div class="kpi-grid" style="margin-bottom:14px">
          <div class="kpi-cell"><div class="kpi-label">Weighted Cohen κ</div><div class="kpi-value">${cal.kappa.toFixed(3)}</div><div class="kpi-sub">Target ≥ 0.75</div></div>
          <div class="kpi-cell"><div class="kpi-label">Exact Match</div><div class="kpi-value">${Math.round(cal.exactAgreement * 100)}%</div><div class="kpi-sub">Within ±1: ${Math.round(cal.withinOne * 100)}%</div></div>
        </div>
        ${renderConfusionMatrixSvg(cal.matrix)}
      </div>
    </section>

    <section class="panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">Adjudication Queue (|R1 − R2| ≥ 2)</h2>
          <p class="panel-subtitle">Resolve divergent labels in one click to raise κ and tighten rubric guidance.</p>
        </div>
        <span class="pill ${analytics.disagreements.length ? "pill-warn" : "pill-pass"}">${analytics.disagreements.length} open</span>
      </div>
      <div class="panel-body">${queueHtml}</div>
    </section>
  </div>`;
}

function renderLinter(suite, analytics) {
  const lintCards = suite.variants.map((v) => {
    const s = analytics.variantStats.find((x) => x.variantId === v.id);
    const l = s.lint;
    return `<section class="panel">
      <div class="panel-head">
        <span class="var-chip"><span class="var-dot" style="background:var(${v.colorToken})"></span>Var ${esc(v.shortCode)} — ${esc(v.label)}</span>
        <span class="pill ${l.grade === "A" ? "pill-pass" : l.grade === "B" ? "pill-brand" : "pill-warn"}">Grade ${l.grade} · ${l.qualityScore}/100</span>
      </div>
      <div class="panel-body">
        <div class="panel-subtitle" style="margin-bottom:8px">${l.tokens} est. tokens · ${l.chars} chars · ${l.lines} line(s)</div>
        <textarea class="prompt-textarea" data-action="edit-prompt" data-variant="${esc(v.id)}" aria-label="Edit system prompt for linter ${esc(v.label)}">${esc(v.systemPrompt)}</textarea>
        ${l.findings.length
          ? l.findings.map((f) => `<div class="finding-item">
              <div>
                <strong>${esc(f.id)}${f.line ? ` (line ${f.line})` : ""}</strong>: ${esc(f.message)}
                <div class="finding-hint">${esc(f.hint)}</div>
              </div>
              <span class="pill ${f.severity === "high" ? "pill-fail" : f.severity === "medium" ? "pill-warn" : "pill-neutral"}">${esc(f.severity)}</span>
            </div>`).join("")
          : `<div class="finding-item" style="border-color:var(--pass)"><div><strong>Clean!</strong> Zero static lint findings across all 10 rules.</div><span class="pill pill-pass">PASS</span></div>`}
      </div>
    </section>`;
  }).join("");

  const assertionsHtml = (suite.assertions || []).map((a) => {
    const total = suite.variants.length * suite.testCases.length;
    let passed = 0;
    for (const v of suite.variants) {
      for (const tc of suite.testCases) {
        const res = analytics.perCaseVariant[`${v.id}::${tc.id}`]?.checks.find((c) => c.id === a.id);
        if (res?.passed) passed += 1;
      }
    }
    return `<tr>
      <td><strong>${esc(a.label)}</strong></td>
      <td><code>${esc(a.type)}</code></td>
      <td><code>${esc(a.value || "—")}</code></td>
      <td>${a.critical ? `<span class="pill pill-fail">Blocking</span>` : `<span class="pill pill-neutral">Advisory</span>`}</td>
      <td class="num">${passed}/${total}</td>
      <td class="num"><button type="button" class="btn-danger-sm" data-action="delete-assertion" data-id="${esc(a.id)}">Remove</button></td>
    </tr>`;
  }).join("");

  return `<div class="grid-3">${lintCards}</div>
  <section class="panel">
    <div class="panel-head">
      <div>
        <h2 class="panel-title">Global Deterministic Assertions</h2>
        <p class="panel-subtitle">Runs instantaneously across every (variant, test case) cell with zero external calls.</p>
      </div>
    </div>
    <div class="panel-body">
      <form id="assertion-form" class="form-grid" style="margin-bottom:14px">
        <label class="field">Label<input type="text" name="label" required placeholder="e.g., No raw apology loop" /></label>
        <label class="field">Type
          <select name="type">
            ${ASSERTION_TYPES.map((t) => `<option value="${esc(t.id)}">${esc(t.label)}</option>`).join("")}
          </select>
        </label>
        <label class="field">Value / Pattern<input type="text" name="value" placeholder="e.g., 80 or term1,term2" /></label>
        <label class="field" style="flex-direction:row;align-items:center;gap:6px;padding-bottom:8px">
          <input type="checkbox" name="critical" /> Blocking critical gate
        </label>
        <button type="submit" class="btn-primary">+ Add Assertion</button>
      </form>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Assertion</th><th>Type</th><th>Value</th><th>Severity</th><th class="num">Cell Pass</th><th class="num">Action</th></tr></thead>
          <tbody>${assertionsHtml || `<tr><td colspan="6" class="empty-inline">No global assertions yet.</td></tr>`}</tbody>
        </table>
      </div>
    </div>
  </section>`;
}

function renderGateAndExport(suite, analytics) {
  const g = analytics.gateVerdict;
  const pol = g.policy;
  const latestSnap = suite.snapshots?.[suite.snapshots.length - 1] || null;
  const snapDiff = diffSnapshot(latestSnap, analytics, suite);
  const mdPreview = exportMarkdownReport(suite, analytics);

  return `<div class="grid-2">
    <section class="panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">CI Release Gate Policy</h2>
          <p class="panel-subtitle">${esc(g.summary)}</p>
        </div>
        <span class="pill ${verdictPillClass(g.verdict)}" style="font-size:12px;padding:4px 10px">${esc(g.verdict)}</span>
      </div>
      <div class="panel-body">
        <div class="form-grid" style="margin-bottom:14px">
          <label class="field">Min Weighted Score (${pol.minWeightedScore.toFixed(2)})
            <input type="range" min="2" max="5" step="0.1" value="${pol.minWeightedScore}" data-action="gate-policy" data-field="minWeightedScore" />
          </label>
          <label class="field">Min Pass Rate (${Math.round(pol.minPassRate * 100)}%)
            <input type="range" min="0.2" max="1" step="0.05" value="${pol.minPassRate}" data-action="gate-policy" data-field="minPassRate" />
          </label>
          <label class="field">Max Cost/1K ($${pol.maxCostPer1k.toFixed(2)})
            <input type="range" min="0.1" max="10" step="0.1" value="${pol.maxCostPer1k}" data-action="gate-policy" data-field="maxCostPer1k" />
          </label>
          <label class="field">Min Δ vs Base (+${pol.minDeltaVsBaseline.toFixed(2)})
            <input type="range" min="0" max="1.5" step="0.05" value="${pol.minDeltaVsBaseline}" data-action="gate-policy" data-field="minDeltaVsBaseline" />
          </label>
        </div>
        <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;margin-bottom:12px">
          <input type="checkbox" ${pol.requireStatSig ? "checked" : ""} data-action="gate-toggle-sig" />
          Require paired t-test statistical significance (p &lt; 0.05) to SHIP
        </label>
        <div style="border:1px solid var(--border);border-radius:6px;overflow:hidden">
          ${g.checks.map((ck) => `<div class="gate-row">
            <div>
              <strong>${esc(ck.label)}</strong>
              <div class="panel-subtitle" style="margin:0">Actual: <code>${esc(ck.actual)}</code> · Target: <code>${esc(ck.threshold)}</code></div>
            </div>
            <span class="pill ${ck.passed ? "pill-pass" : ck.blocking ? "pill-fail" : "pill-warn"}">${ck.passed ? "PASS" : ck.blocking ? "BLOCK" : "HOLD"}</span>
          </div>`).join("")}
        </div>
      </div>
    </section>

    <section class="panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">Immutable Snapshots &amp; Regression Diff</h2>
          <p class="panel-subtitle">Freeze baselines before editing prompts to expose regressions per case.</p>
        </div>
        <button type="button" class="btn-primary" data-action="save-snapshot">+ Save Snapshot</button>
      </div>
      <div class="panel-body">
        ${latestSnap
          ? `<div style="margin-bottom:10px;font-size:12.5px">Comparing live workspace against <strong>${esc(latestSnap.label)}</strong> (<code>${esc(latestSnap.hash)}</code>, ${esc(latestSnap.verdict)})</div>
            <div class="table-wrap" style="border:1px solid var(--border);border-radius:6px;margin-bottom:12px">
              <table>
                <thead><tr><th>Variant</th><th class="num">Prev</th><th class="num">Curr</th><th class="num">Δ Score</th></tr></thead>
                <tbody>
                  ${snapDiff.variants.map((vr) => `<tr>
                    <td>${esc(vr.label)}</td>
                    <td class="num">${vr.prevScore === null ? "—" : vr.prevScore.toFixed(3)}</td>
                    <td class="num">${vr.currScore.toFixed(3)}</td>
                    <td class="num" style="color:${vr.delta > 0 ? "var(--pass)" : vr.delta < 0 ? "var(--fail)" : "var(--ink-muted)"}">${vr.delta === null ? "—" : `${vr.delta >= 0 ? "+" : ""}${vr.delta.toFixed(3)}`}</td>
                  </tr>`).join("")}
                </tbody>
              </table>
            </div>
            <div class="panel-subtitle">Case Regressions (≤ −0.20): <strong>${snapDiff.regressions.length}</strong> · Improvements (≥ +0.20): <strong>${snapDiff.improvements.length}</strong></div>
            ${snapDiff.regressions.slice(0, 4).map((r) => `<div class="finding-item"><div><strong>Var ${esc(r.variantCode)} · ${esc(r.caseTitle)}</strong>: ${r.prev.toFixed(2)} → ${r.curr.toFixed(2)}</div><span class="pill pill-fail">${r.delta.toFixed(2)}</span></div>`).join("")}`
          : `<div class="empty-inline">No snapshot saved yet. Click <strong>Save Snapshot</strong>, edit a prompt or rubric slider, and return here to see exact case-level regression diffs.</div>`}
      </div>
    </section>
  </div>

  <div class="grid-2">
    <section class="panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">Export Artifacts &amp; PR Report</h2>
          <p class="panel-subtitle">CSV outputs neutralize spreadsheet formula injection (=, +, -, @).</p>
        </div>
        <div class="toolbar">
          <button type="button" class="btn" data-action="export-md">Markdown</button>
          <button type="button" class="btn" data-action="export-csv">Safe CSV</button>
          <button type="button" class="btn" data-action="export-json">JSON Suite</button>
          <button type="button" class="btn" data-action="export-ci">CI Policy</button>
        </div>
      </div>
      <div class="panel-body">
        <pre class="code-preview">${esc(mdPreview)}</pre>
      </div>
    </section>

    <section class="panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">Validated JSON Suite Importer</h2>
          <p class="panel-subtitle">Ingest live CLI/API eval suites safely (prototype-pollution keys stripped; zero API keys).</p>
        </div>
      </div>
      <div class="panel-body">
        <textarea id="import-json-input" class="prompt-textarea" style="min-height:175px" placeholder='Paste exported PromptBench JSON suite here…'></textarea>
        <div class="toolbar" style="margin-top:10px">
          <button type="button" class="btn-primary" data-action="import-suite">Validate &amp; Import Suite</button>
          <button type="button" class="btn" data-action="copy-share">Copy #bench= Share URL</button>
        </div>
      </div>
    </section>
  </div>`;
}

function renderAll() {
  applyTheme();
  renderTopSelectors();
  const root = document.getElementById("view-root");
  if (!root) return;
  const suite = getSuite();
  const analytics = computeSuiteAnalytics(suite, state.tierId);
  let html = "";
  switch (state.activeView) {
    case "analytics":
      html = renderAnalytics(suite, analytics);
      break;
    case "arena":
      html = renderArena(suite, analytics);
      break;
    case "calibration":
      html = renderCalibration(suite, analytics);
      break;
    case "linter":
      html = renderLinter(suite, analytics);
      break;
    case "gate":
      html = renderGateAndExport(suite, analytics);
      break;
    default:
      html = renderWorkbench(suite, analytics);
  }
  root.innerHTML = html;
}

/* Command Palette */
function getCmdkCommands() {
  const suite = getSuite();
  const items = [];
  for (const v of VIEWS) {
    items.push({ label: `Go to ${v.label}`, group: `Key ${v.key}`, run: () => switchView(v.id) });
  }
  for (const s of state.suites) {
    items.push({ label: `Switch suite: ${s.name}`, group: "Suite", run: () => selectSuite(s.id) });
  }
  for (const tc of suite.testCases) {
    items.push({
      label: `Inspect case: ${tc.title}`,
      group: tc.category,
      run: () => {
        state.selectedCaseId = tc.id;
        switchView("workbench");
      },
    });
  }
  items.push({ label: "Run All Deterministic Evaluators", group: "Action", run: () => triggerEvalRun() });
  items.push({ label: "Save Immutable Snapshot", group: "Action", run: () => saveSnapshot() });
  items.push({ label: "Toggle Light / Dark Theme", group: "Theme", run: () => toggleTheme() });
  items.push({ label: "Copy Shareable #bench= Link", group: "Share", run: () => copyShareLink() });
  return items;
}

function renderCmdkList() {
  const input = document.getElementById("cmdk-input");
  const list = document.getElementById("cmdk-list");
  if (!input || !list) return;
  const q = input.value.trim().toLowerCase();
  const matches = getCmdkCommands().filter((c) => !q || c.label.toLowerCase().includes(q) || c.group.toLowerCase().includes(q));
  cmdkIdx = Math.min(cmdkIdx, Math.max(0, matches.length - 1));
  list.innerHTML = matches.length
    ? matches.map((c, idx) => `<li><button type="button" class="cmdk-item ${idx === cmdkIdx ? "active" : ""}" data-cmdk-idx="${idx}"><span>${esc(c.label)}</span><span class="cmdk-group">${esc(c.group)}</span></button></li>`).join("")
    : `<li class="empty-inline">No matching commands.</li>`;
  list._matches = matches;
}

function openCmdk() {
  const bd = document.getElementById("cmdk-backdrop");
  const input = document.getElementById("cmdk-input");
  if (!bd || !input) return;
  cmdkOpen = true;
  cmdkIdx = 0;
  bd.hidden = false;
  input.value = "";
  renderCmdkList();
  input.focus();
}

function closeCmdk() {
  const bd = document.getElementById("cmdk-backdrop");
  if (bd) bd.hidden = true;
  cmdkOpen = false;
}

/* State Actions */
function switchView(viewId) {
  state.activeView = viewId;
  persist();
  renderAll();
}

function selectSuite(suiteId) {
  state.activeSuiteId = suiteId;
  const suite = getSuite();
  state.selectedCaseId = suite.testCases[0]?.id || "";
  state.diffLeftId = suite.variants[0]?.id || "";
  state.diffRightId = suite.variants[1]?.id || suite.variants[0]?.id || "";
  state.arenaIdx = 0;
  state.arenaReveal = false;
  persist();
  renderAll();
}

function toggleTheme() {
  state.theme = state.theme === "dark" ? "light" : "dark";
  persist();
  renderAll();
}

function triggerEvalRun() {
  const suite = getSuite();
  const analytics = computeSuiteAnalytics(suite, state.tierId);
  state.lastRunAt = new Date().toTimeString().slice(0, 8);
  state.evalPulse = true;
  persist();
  renderAll();
  toast(`Evaluated ${suite.variants.length * suite.testCases.length} cells · Leader: Var ${analytics.leader.shortCode} (${analytics.leader.weightedScore.toFixed(2)}) · Gate: ${analytics.gateVerdict.verdict}`);
  setTimeout(() => {
    state.evalPulse = false;
  }, 500);
}

function saveSnapshot() {
  const suite = getSuite();
  const analytics = computeSuiteAnalytics(suite, state.tierId);
  if (!Array.isArray(suite.snapshots)) suite.snapshots = [];
  const snap = createSnapshot(suite, analytics, `v${suite.snapshots.length + 1}.0`);
  suite.snapshots.push(snap);
  persist();
  renderAll();
  toast(`Saved snapshot ${snap.label} (#${snap.hash}) — verdict ${snap.verdict}`);
}

function castArenaVote(choice) {
  const suite = getSuite();
  const pairs = buildArenaPairs(suite, 0);
  const pair = pairs[state.arenaIdx % Math.max(1, pairs.length)];
  if (!pair) return;
  const winner = choice === "left" ? pair.leftId : choice === "right" ? pair.rightId : "tie";
  if (!Array.isArray(suite.arenaVotes)) suite.arenaVotes = [];
  suite.arenaVotes.push({ aId: pair.leftId, bId: pair.rightId, winner });
  state.arenaIdx += 1;
  state.arenaReveal = false;
  persist();
  renderAll();
  toast(`Vote recorded (${choice === "tie" ? "tie" : choice === "left" ? "Response X" : "Response Y"}). Elo standings updated.`);
}

async function copyShareLink() {
  const encoded = encodeShareHash(state);
  if (!encoded.ok) {
    toast(encoded.error);
    return;
  }
  const fullUrl = `${globalThis.location.origin}${globalThis.location.pathname}${encoded.hash}`;
  globalThis.history?.replaceState(null, "", encoded.hash);
  try {
    await navigator.clipboard?.writeText(fullUrl);
    toast("Shareable #bench= link copied to clipboard.");
  } catch {
    toast("Updated URL hash with shareable #bench= link.");
  }
}

/* Global Event Delegation */
document.addEventListener("click", (ev) => {
  const cmdItem = ev.target.closest("[data-cmdk-idx]");
  if (cmdItem) {
    const list = document.getElementById("cmdk-list");
    const cmd = list?._matches?.[Number(cmdItem.dataset.cmdkIdx)];
    closeCmdk();
    if (cmd) cmd.run();
    return;
  }
  if (ev.target.id === "cmdk-backdrop") {
    closeCmdk();
    return;
  }
  const btn = ev.target.closest("[data-action]");
  if (!btn) return;
  const act = btn.dataset.action;
  const suite = getSuite();

  switch (act) {
    case "switch-view": switchView(btn.dataset.view); break;
    case "run-eval": triggerEvalRun(); break;
    case "toggle-edit-prompts": state.editPromptsOpen = !state.editPromptsOpen; renderAll(); break;
    case "save-snapshot": saveSnapshot(); break;
    case "select-case": state.selectedCaseId = btn.dataset.case; renderAll(); break;
    case "jump-case": state.selectedCaseId = btn.dataset.case; switchView("workbench"); break;
    case "toggle-word-diff": state.showWordDiff = !state.showWordDiff; renderAll(); break;
    case "pareto-mode": state.paretoMode = btn.dataset.mode; persist(); renderAll(); break;
    case "arena-toggle-reveal": state.arenaReveal = !state.arenaReveal; renderAll(); break;
    case "arena-vote": castArenaVote(btn.dataset.choice); break;
    case "arena-skip": state.arenaIdx += 1; state.arenaReveal = false; renderAll(); break;
    case "copy-share": copyShareLink(); break;
    case "adjudicate": {
      const cell = suite.evaluations?.[btn.dataset.variant]?.[btn.dataset.case];
      const val = Number(btn.dataset.val);
      if (cell && Number.isFinite(val)) {
        cell.rater1[btn.dataset.criterion] = val;
        if (cell.rater2) cell.rater2[btn.dataset.criterion] = val;
        persist();
        renderAll();
        toast(`Adjudicated ${btn.dataset.criterion} → ${val}/5`);
      }
      break;
    }
    case "delete-assertion": {
      suite.assertions = (suite.assertions || []).filter((a) => a.id !== btn.dataset.id);
      persist();
      renderAll();
      toast("Assertion removed.");
      break;
    }
    case "export-md": {
      const analytics = computeSuiteAnalytics(suite, state.tierId);
      downloadTextFile(`${suite.id}-report.md`, exportMarkdownReport(suite, analytics), "text/markdown;charset=utf-8");
      toast("Exported Markdown PR report.");
      break;
    }
    case "export-csv": {
      const analytics = computeSuiteAnalytics(suite, state.tierId);
      downloadTextFile(`${suite.id}-matrix.csv`, exportSuiteToCsv(suite, analytics), "text/csv;charset=utf-8");
      toast("Exported formula-safe CSV matrix.");
      break;
    }
    case "export-json": {
      downloadTextFile(`${suite.id}.json`, JSON.stringify(suite, null, 2), "application/json;charset=utf-8");
      toast("Exported validated JSON suite.");
      break;
    }
    case "export-ci": {
      const analytics = computeSuiteAnalytics(suite, state.tierId);
      downloadTextFile(`${suite.id}-ci-gate.json`, JSON.stringify({ suiteId: suite.id, policy: analytics.gateVerdict.policy, lastVerdict: analytics.gateVerdict.verdict }, null, 2), "application/json;charset=utf-8");
      toast("Exported CI gate policy JSON.");
      break;
    }
    case "import-suite": {
      const ta = document.getElementById("import-json-input");
      try {
        const raw = sanitizeObject(JSON.parse(ta?.value || ""));
        const checked = validateSuiteSchema(raw);
        if (!checked.ok) {
          toast(`Import rejected: ${checked.error}`);
          return;
        }
        const existingIdx = state.suites.findIndex((s) => s.id === checked.suite.id);
        if (existingIdx >= 0) state.suites[existingIdx] = checked.suite;
        else state.suites.push(checked.suite);
        selectSuite(checked.suite.id);
        toast(`Imported suite "${checked.suite.name}".`);
      } catch (err) {
        toast(`Invalid JSON: ${err.message}`);
      }
      break;
    }
    default: break;
  }
});

document.addEventListener("change", (ev) => {
  const el = ev.target;
  if (el.id === "suite-select") {
    selectSuite(el.value);
    return;
  }
  if (el.id === "tier-select") {
    state.tierId = el.value;
    persist();
    renderAll();
    return;
  }
  const act = el.dataset.action;
  const suite = getSuite();
  if (act === "diff-select") {
    if (el.dataset.side === "left") state.diffLeftId = el.value;
    else state.diffRightId = el.value;
    renderAll();
  } else if (act === "filter-cases") {
    state.caseFilter = el.value;
    renderAll();
  } else if (act === "gate-toggle-sig") {
    suite.gatePolicy = { ...DEFAULT_GATE_POLICY, ...(suite.gatePolicy || {}), requireStatSig: el.checked };
    persist();
    renderAll();
  } else if (act === "score-slider") {
    const cell = suite.evaluations?.[el.dataset.variant]?.[el.dataset.case];
    if (!cell) return;
    if (!cell.rater1) cell.rater1 = {};
    const v = Number(el.value);
    cell.rater1[el.dataset.criterion] = v;
    if (cell.rater2) cell.rater2[el.dataset.criterion] = v;
    persist();
    renderAll();
  } else if (act === "monthly-vol") {
    state.monthlyVolumeK = Number(el.value) || 100;
    renderAll();
  } else if (act === "gate-policy") {
    suite.gatePolicy = { ...DEFAULT_GATE_POLICY, ...(suite.gatePolicy || {}), [el.dataset.field]: Number(el.value) };
    persist();
    renderAll();
  }
});

document.addEventListener("input", (ev) => {
  const el = ev.target;
  if (el.id === "cmdk-input") {
    cmdkIdx = 0;
    renderCmdkList();
    return;
  }
  const act = el.dataset.action;
  const suite = getSuite();
  if (act === "score-slider") {
    const labelVal = el.parentElement?.querySelector(".slider-val");
    if (labelVal) labelVal.textContent = el.value;
  } else if (act === "edit-prompt") {
    const variant = suite.variants.find((x) => x.id === el.dataset.variant);
    if (!variant) return;
    const pos = el.selectionStart;
    variant.systemPrompt = el.value;
    persist();
    renderAll();
    const restored = document.querySelector(`[data-action="edit-prompt"][data-variant="${variant.id}"]`);
    if (restored) {
      restored.focus();
      try { restored.setSelectionRange(pos, pos); } catch { /* ignore */ }
    }
  } else if (act === "search-cases") {
    state.caseSearch = el.value;
    renderAll();
    const inp = document.getElementById("case-search");
    if (inp) {
      inp.focus();
      try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch { /* ignore */ }
    }
  }
});

document.addEventListener("submit", (ev) => {
  if (ev.target.id !== "assertion-form") return;
  ev.preventDefault();
  const fd = new FormData(ev.target);
  const label = String(fd.get("label") || "").trim();
  const type = String(fd.get("type") || "contains_all");
  const value = String(fd.get("value") || "").trim();
  const critical = Boolean(fd.get("critical"));
  if (!label) return;
  const suite = getSuite();
  if (!Array.isArray(suite.assertions)) suite.assertions = [];
  suite.assertions.push({ id: `a-${Date.now().toString(36)}`, label, type, value, critical });
  persist();
  renderAll();
  toast(`Added assertion "${label}".`);
});

document.getElementById("btn-theme")?.addEventListener("click", toggleTheme);
document.getElementById("btn-cmdk")?.addEventListener("click", openCmdk);
document.getElementById("btn-cmdk-close")?.addEventListener("click", closeCmdk);
document.getElementById("btn-share")?.addEventListener("click", copyShareLink);
document.getElementById("btn-reset-demo")?.addEventListener("click", () => {
  clearWorkspaceState();
  state = defaultState();
  renderAll();
  toast("Workspace reset to default suites.");
});

document.addEventListener("keydown", (ev) => {
  const tag = (ev.target?.tagName || "").toLowerCase();
  const typing = tag === "input" || tag === "textarea" || tag === "select";

  if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === "k") {
    ev.preventDefault();
    if (cmdkOpen) closeCmdk();
    else openCmdk();
    return;
  }
  if (cmdkOpen) {
    const list = document.getElementById("cmdk-list");
    const len = list?._matches?.length || 0;
    if (ev.key === "Escape") closeCmdk();
    else if (ev.key === "ArrowDown" && len) { ev.preventDefault(); cmdkIdx = (cmdkIdx + 1) % len; renderCmdkList(); }
    else if (ev.key === "ArrowUp" && len) { ev.preventDefault(); cmdkIdx = (cmdkIdx - 1 + len) % len; renderCmdkList(); }
    else if (ev.key === "Enter" && len) {
      ev.preventDefault();
      const cmd = list._matches[cmdkIdx];
      closeCmdk();
      if (cmd) cmd.run();
    }
    return;
  }
  if (typing) return;

  if (ev.key === "/") {
    const s = document.getElementById("case-search");
    if (s) { ev.preventDefault(); s.focus(); }
  } else if (ev.key.toLowerCase() === "t" && state.activeView !== "arena") {
    toggleTheme();
  } else if (["1", "2", "3", "4", "5", "6"].includes(ev.key) && state.activeView !== "arena") {
    const view = VIEWS[Number(ev.key) - 1];
    if (view) switchView(view.id);
  } else if (state.activeView === "arena") {
    if (ev.key === "1") castArenaVote("left");
    else if (ev.key === "2") castArenaVote("right");
    else if (ev.key.toLowerCase() === "t") castArenaVote("tie");
  }
});

// Expose read-only diagnostics on window for automated QA checks without polluting globals
renderAll();
