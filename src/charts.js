/**
 * PromptBench — Custom Crisp Vector SVG Visualization Suite
 * Zero external charting dependencies, theme-aware CSS variables, accessible titles/desc.
 */

function esc(val) {
  return String(val ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** 1. Pareto Frontier Scatterplot (Weighted Score vs Cost/1K or P95 Latency). */
export function renderParetoSvg(variantStats, mode = "cost") {
  const W = 560;
  const H = 300;
  const pad = { top: 28, right: 32, bottom: 48, left: 56 };
  const iw = W - pad.left - pad.right;
  const ih = H - pad.top - pad.bottom;

  const xVals = variantStats.map((s) => (mode === "cost" ? s.avgCostPer1k : s.p95Latency));
  const minX = Math.max(0, Math.min(...xVals) * 0.72);
  const maxX = Math.max(minX + (mode === "cost" ? 0.2 : 100), Math.max(...xVals) * 1.18);
  const minY = 1.0;
  const maxY = 5.0;

  const sx = (x) => pad.left + ((x - minX) / (maxX - minX || 1)) * iw;
  const sy = (y) => pad.top + ih - ((y - minY) / (maxY - minY)) * ih;

  const gridY = [1, 2, 3, 4, 5].map((y) => {
    const py = sy(y);
    return `<line x1="${pad.left}" y1="${py}" x2="${W - pad.right}" y2="${py}" stroke="var(--border)" stroke-dasharray="3 3" />
      <text x="${pad.left - 10}" y="${py + 4}" text-anchor="end" fill="var(--ink-muted)" font-size="11" font-family="var(--font-mono)">${y.toFixed(1)}</text>`;
  }).join("");

  const xTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => {
    const val = minX + (maxX - minX) * t;
    const px = sx(val);
    const label = mode === "cost" ? `$${val.toFixed(2)}` : `${Math.round(val)}ms`;
    return `<line x1="${px}" y1="${pad.top}" x2="${px}" y2="${pad.top + ih}" stroke="var(--border)" stroke-opacity="0.5" />
      <text x="${px}" y="${H - 22}" text-anchor="middle" fill="var(--ink-muted)" font-size="10.5" font-family="var(--font-mono)">${label}</text>`;
  }).join("");

  const optimalKey = mode === "cost" ? "paretoCostOptimal" : "paretoLatencyOptimal";
  const hullPts = variantStats
    .filter((s) => s[optimalKey])
    .sort((a, b) => (mode === "cost" ? a.avgCostPer1k - b.avgCostPer1k : a.p95Latency - b.p95Latency));

  const hullPath =
    hullPts.length >= 2
      ? `<polyline fill="none" stroke="var(--brand)" stroke-width="2" stroke-dasharray="6 4" opacity="0.85" points="${hullPts
          .map((s) => `${sx(mode === "cost" ? s.avgCostPer1k : s.p95Latency).toFixed(1)},${sy(s.weightedScore).toFixed(1)}`)
          .join(" ")}" />`
      : "";

  const nodes = variantStats.map((s) => {
    const x = sx(mode === "cost" ? s.avgCostPer1k : s.p95Latency);
    const y = sy(s.weightedScore);
    const opt = s[optimalKey];
    const labelX = x > W - 130 ? x - 14 : x + 14;
    const anchor = x > W - 130 ? "end" : "start";
    return `<g>
      <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${opt ? 13 : 9}" fill="var(${s.colorToken})" fill-opacity="${opt ? 0.16 : 0.08}" />
      <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${opt ? 7 : 5.5}" fill="var(${s.colorToken})" stroke="var(--surface)" stroke-width="2" />
      <text x="${labelX.toFixed(1)}" y="${(y - 6).toFixed(1)}" text-anchor="${anchor}" fill="var(--ink)" font-size="11.5" font-weight="650" font-family="var(--font-sans)">${esc(s.shortCode)} · ${s.weightedScore.toFixed(2)}</text>
      <text x="${labelX.toFixed(1)}" y="${(y + 9).toFixed(1)}" text-anchor="${anchor}" fill="var(--ink-muted)" font-size="10" font-family="var(--font-mono)">${opt ? "Pareto optimal" : "Dominated"}</text>
    </g>`;
  }).join("");

  const xLabel = mode === "cost" ? "Mean Cost per 1,000 Requests (USD, lower is better) →" : "P95 Latency (ms, lower is better) →";
  return `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Pareto frontier scatterplot comparing weighted score against ${mode}">
    <title>Pareto Frontier: Quality vs ${mode === "cost" ? "Cost per 1K" : "P95 Latency"}</title>
    <rect x="${pad.left}" y="${pad.top}" width="${iw}" height="${ih}" fill="var(--surface-2)" fill-opacity="0.35" rx="4" />
    ${gridY}${xTicks}
    <text x="${pad.left + iw / 2}" y="${H - 4}" text-anchor="middle" fill="var(--ink-2)" font-size="11" font-family="var(--font-sans)">${xLabel}</text>
    <text transform="translate(15 ${pad.top + ih / 2}) rotate(-90)" text-anchor="middle" fill="var(--ink-2)" font-size="11" font-family="var(--font-sans)">Weighted Rubric Score (1–5)</text>
    <text x="${pad.left + 8}" y="${pad.top + 14}" fill="var(--brand)" font-size="10" font-weight="600" font-family="var(--font-mono)">↖ IDEAL ZONE</text>
    ${hullPath}${nodes}
  </svg>`;
}

/** 2. Multi-Axis Criterion Radar Chart (two-line wrapped labels, zero mid-word clipping). */
export function renderRadarSvg(criteria, variantStats) {
  const W = 500;
  const H = 316;
  const cx = W / 2;
  const cy = H / 2 + 8;
  const R = 92;
  const n = criteria.length;
  if (n < 3) return `<div class="empty-inline">Add at least 3 criteria to render the radar profile.</div>`;

  const angleFor = (i) => -Math.PI / 2 + (i * 2 * Math.PI) / n;
  const point = (r, i) => [cx + r * Math.cos(angleFor(i)), cy + r * Math.sin(angleFor(i))];

  const wrapLabel = (text) => {
    const clean = String(text || "").trim();
    if (clean.length <= 16) return [clean];
    const words = clean.split(/\s+/);
    let line1 = "";
    let line2 = "";
    for (const w of words) {
      if ((line1 + " " + w).trim().length <= 16 || !line1) line1 = (line1 + " " + w).trim();
      else line2 = (line2 + " " + w).trim();
    }
    return line2 ? [line1, line2] : [line1];
  };

  const rings = [1, 2, 3, 4, 5].map((lvl) => {
    const r = (lvl / 5) * R;
    const pts = criteria.map((_, i) => point(r, i).map((v) => v.toFixed(1)).join(",")).join(" ");
    return `<polygon points="${pts}" fill="none" stroke="var(--border)" stroke-width="1" />`;
  }).join("");

  const axes = criteria.map((c, i) => {
    const [ex, ey] = point(R, i);
    const [lx, ly] = point(R + 24, i);
    const anchor = Math.abs(lx - cx) < 12 ? "middle" : lx > cx ? "start" : "end";
    const lines = wrapLabel(c.label);
    const startY = lines.length === 2 ? ly - 3 : ly + 4;
    const tspans = lines
      .map((ln, idx) => `<tspan x="${lx.toFixed(1)}" dy="${idx === 0 ? 0 : 13}">${esc(ln)}</tspan>`)
      .join("");
    return `<line x1="${cx}" y1="${cy}" x2="${ex.toFixed(1)}" y2="${ey.toFixed(1)}" stroke="var(--border)" />
      <text x="${lx.toFixed(1)}" y="${startY.toFixed(1)}" text-anchor="${anchor}" fill="var(--ink-2)" font-size="11" font-family="var(--font-sans)">${tspans}</text>`;
  }).join("");

  const polys = variantStats.map((s) => {
    const pts = criteria.map((c, i) => {
      const score = s.criterionMeans[c.id] || 0;
      const r = (Math.max(0, Math.min(5, score)) / 5) * R;
      return point(r, i).map((v) => v.toFixed(1)).join(",");
    }).join(" ");
    const dots = criteria.map((c, i) => {
      const score = s.criterionMeans[c.id] || 0;
      const [px, py] = point((Math.max(0, Math.min(5, score)) / 5) * R, i);
      return `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="3.2" fill="var(${s.colorToken})" stroke="var(--surface)" stroke-width="1.2" />`;
    }).join("");
    return `<g>
      <polygon points="${pts}" fill="var(${s.colorToken})" fill-opacity="0.14" stroke="var(${s.colorToken})" stroke-width="2" />
      ${dots}
    </g>`;
  }).join("");

  return `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Multi-axis rubric criterion radar chart">
    <title>Criterion Profile Comparison</title>
    ${rings}${axes}${polys}
  </svg>`;
}

/** 3. Paired Delta Forest Plot (Bootstrap 95% CIs vs Baseline). */
export function renderForestPlotSvg(variantStats, vsBaseline) {
  const candidates = variantStats.filter((s) => !s.isBaseline);
  const W = 540;
  const rowH = 56;
  const pad = { top: 28, right: 120, bottom: 38, left: 108 };
  const H = Math.max(150, pad.top + pad.bottom + candidates.length * rowH);
  const iw = W - pad.left - pad.right;

  let minV = -0.5;
  let maxV = 0.5;
  for (const c of candidates) {
    const sig = vsBaseline[c.variantId];
    if (!sig) continue;
    minV = Math.min(minV, sig.ciLow - 0.15);
    maxV = Math.max(maxV, sig.ciHigh + 0.15);
  }
  const absMax = Math.max(1.0, Math.abs(minV), Math.abs(maxV));
  minV = -absMax;
  maxV = absMax;
  const sx = (v) => pad.left + ((v - minV) / (maxV - minV)) * iw;
  const xZero = sx(0);

  const ticks = [-absMax, -absMax / 2, 0, absMax / 2, absMax].map((t) => {
    const px = sx(t);
    return `<line x1="${px}" y1="${pad.top}" x2="${px}" y2="${H - pad.bottom}" stroke="${t === 0 ? "var(--ink-2)" : "var(--border)"}" stroke-width="${t === 0 ? 1.5 : 1}" stroke-dasharray="${t === 0 ? "none" : "3 3"}" />
      <text x="${px}" y="${H - 18}" text-anchor="middle" fill="var(--ink-muted)" font-size="10.5" font-family="var(--font-mono)">${t >= 0 ? "+" : ""}${t.toFixed(1)}</text>`;
  }).join("");

  const rows = candidates.map((c, idx) => {
    const sig = vsBaseline[c.variantId];
    const cy = pad.top + idx * rowH + rowH / 2;
    const xLo = sx(sig.ciLow);
    const xHi = sx(sig.ciHigh);
    const xM = sx(sig.meanDiff);
    const statusCol = sig.significant ? (sig.meanDiff > 0 ? "var(--pass)" : "var(--fail)") : "var(--ink-muted)";
    return `<g>
      <text x="${pad.left - 12}" y="${cy + 4}" text-anchor="end" fill="var(--ink)" font-size="12" font-weight="600" font-family="var(--font-sans)">${esc(c.shortCode)} vs Base</text>
      <line x1="${xLo.toFixed(1)}" y1="${cy}" x2="${xHi.toFixed(1)}" y2="${cy}" stroke="${statusCol}" stroke-width="2.5" stroke-linecap="round" />
      <line x1="${xLo.toFixed(1)}" y1="${cy - 6}" x2="${xLo.toFixed(1)}" y2="${cy + 6}" stroke="${statusCol}" stroke-width="2" />
      <line x1="${xHi.toFixed(1)}" y1="${cy - 6}" x2="${xHi.toFixed(1)}" y2="${cy + 6}" stroke="${statusCol}" stroke-width="2" />
      <rect x="${(xM - 5).toFixed(1)}" y="${cy - 5}" width="10" height="10" rx="2" fill="var(${c.colorToken})" stroke="var(--surface)" stroke-width="1.5" />
      <text x="${W - pad.right + 12}" y="${cy - 2}" fill="var(--ink)" font-size="11" font-family="var(--font-mono)">${sig.meanDiff >= 0 ? "+" : ""}${sig.meanDiff.toFixed(2)} (d=${sig.cohensD.toFixed(2)})</text>
      <text x="${W - pad.right + 12}" y="${cy + 12}" fill="${statusCol}" font-size="10" font-family="var(--font-mono)">${sig.pValue < 0.001 ? "p<0.001" : `p=${sig.pValue.toFixed(3)}`} ${sig.significant ? "★ sig" : "n.s."}</text>
    </g>`;
  }).join("");

  return `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Paired difference forest plot with 95 percent bootstrap confidence intervals">
    <title>Paired Score Delta vs Baseline (95% Bootstrap CI)</title>
    <text x="${xZero}" y="16" text-anchor="middle" fill="var(--ink-muted)" font-size="10" font-family="var(--font-mono)">NO DIFF (0.0)</text>
    ${ticks}${rows}
    <text x="${pad.left + iw / 2}" y="${H - 3}" text-anchor="middle" fill="var(--ink-muted)" font-size="10.5" font-family="var(--font-sans)">Mean Paired Rubric Delta (Candidate − Baseline)</text>
  </svg>`;
}

/** 4. Latency P50 / P95 Horizontal Comparison Bars. */
export function renderLatencyBarsSvg(variantStats) {
  const maxLat = Math.max(400, ...variantStats.map((s) => s.p95Latency)) * 1.15;
  const W = 440;
  const rowH = 54;
  const pad = { top: 20, right: 72, bottom: 26, left: 68 };
  const H = pad.top + pad.bottom + variantStats.length * rowH;
  const iw = W - pad.left - pad.right;

  const bars = variantStats.map((s, idx) => {
    const y = pad.top + idx * rowH + 8;
    const w95 = (s.p95Latency / maxLat) * iw;
    const w50 = (s.p50Latency / maxLat) * iw;
    return `<g>
      <text x="${pad.left - 10}" y="${y + 18}" text-anchor="end" fill="var(--ink)" font-size="12" font-weight="650" font-family="var(--font-sans)">Var ${esc(s.shortCode)}</text>
      <rect x="${pad.left}" y="${y}" width="${iw}" height="24" rx="4" fill="var(--surface-2)" />
      <rect x="${pad.left}" y="${y}" width="${w95.toFixed(1)}" height="24" rx="4" fill="var(${s.colorToken})" fill-opacity="0.28" />
      <rect x="${pad.left}" y="${y + 4}" width="${w50.toFixed(1)}" height="16" rx="3" fill="var(${s.colorToken})" />
      <text x="${pad.left + w95 + 8}" y="${y + 16}" fill="var(--ink-2)" font-size="10.5" font-family="var(--font-mono)">${s.p50Latency}/${s.p95Latency}ms</text>
    </g>`;
  }).join("");

  return `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Latency P50 and P95 comparison bars">
    <title>Latency Distribution (P50 solid / P95 translucent)</title>
    ${bars}
    <text x="${pad.left}" y="${H - 6}" fill="var(--ink-muted)" font-size="10.5" font-family="var(--font-mono)">Solid bar = P50 · Tinted bar = P95 (scaled by model tier)</text>
  </svg>`;
}

/** 5. 5×5 Rater Agreement Confusion Matrix. */
export function renderConfusionMatrixSvg(matrix) {
  const W = 320;
  const H = 300;
  const pad = { top: 44, left: 48, right: 16, bottom: 20 };
  const cell = 44;
  let maxVal = 1;
  for (const row of matrix) for (const v of row) maxVal = Math.max(maxVal, v);

  let body = "";
  for (let i = 0; i < 5; i += 1) {
    body += `<text x="${pad.left + i * cell + cell / 2}" y="${pad.top - 10}" text-anchor="middle" fill="var(--ink-muted)" font-size="11" font-family="var(--font-mono)">R2:${i + 1}</text>`;
    body += `<text x="${pad.left - 10}" y="${pad.top + i * cell + cell / 2 + 4}" text-anchor="end" fill="var(--ink-muted)" font-size="11" font-family="var(--font-mono)">R1:${i + 1}</text>`;
    for (let j = 0; j < 5; j += 1) {
      const val = matrix[i]?.[j] || 0;
      const intensity = val / maxVal;
      const diag = i === j;
      const dist = Math.abs(i - j);
      const fill =
        val === 0
          ? "var(--surface-2)"
          : diag
            ? `color-mix(in srgb, var(--pass) ${Math.round(22 + intensity * 64)}%, var(--surface))`
            : dist >= 2
              ? `color-mix(in srgb, var(--fail) ${Math.round(25 + intensity * 55)}%, var(--surface))`
              : `color-mix(in srgb, var(--warn) ${Math.round(20 + intensity * 45)}%, var(--surface))`;
      const x = pad.left + j * cell;
      const y = pad.top + i * cell;
      body += `<rect x="${x + 2}" y="${y + 2}" width="${cell - 4}" height="${cell - 4}" rx="4" fill="${fill}" stroke="var(--border)" />
        <text x="${x + cell / 2}" y="${y + cell / 2 + 4}" text-anchor="middle" fill="${intensity > 0.55 && diag ? "var(--surface)" : "var(--ink)"}" font-size="12" font-weight="${val ? 700 : 400}" font-family="var(--font-mono)">${val}</text>`;
    }
  }

  return `<svg class="chart-svg chart-svg-square" viewBox="0 0 ${W} ${H}" role="img" aria-label="Inter-rater 5 by 5 confusion matrix">
    <title>Rater 1 vs Rater 2 Confusion Matrix (1–5 scale)</title>
    <text x="${pad.left + 2.5 * cell}" y="16" text-anchor="middle" fill="var(--ink-2)" font-size="11" font-weight="600" font-family="var(--font-sans)">Diagonal = Exact · Red = ≥2pt Disagreement</text>
    ${body}
  </svg>`;
}
