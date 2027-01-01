/**
 * PromptBench — Exact Inferential Statistics Library
 * Pure ES2022, zero dependencies.
 * Implements: descriptive stats, Wilson 95% CI, exact Student's t-test p-value
 * (via Lanczos log-gamma + Lentz continued fraction for regularized incomplete beta),
 * Cohen's dz effect size, seeded bootstrap CI (Mulberry32), quadratic weighted
 * Cohen's kappa for multi-rater ordinal rubrics, and Elo / Bradley-Terry ranking.
 */

export function mean(values) {
  if (!values.length) return 0;
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
}

export function variance(values, sample = true) {
  const n = values.length;
  if (n < (sample ? 2 : 1)) return 0;
  const m = mean(values);
  let sse = 0;
  for (const v of values) {
    const d = v - m;
    sse += d * d;
  }
  return sse / (sample ? n - 1 : n);
}

export function stdDev(values, sample = true) {
  return Math.sqrt(variance(values, sample));
}

export function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0];
  const clamped = Math.max(0, Math.min(100, p));
  const rank = (clamped / 100) * (sorted.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (rank - lo);
}

/** Seeded deterministic PRNG (Mulberry32) for reproducible bootstrap CIs and shuffles. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
  };
}

/** Wilson score confidence interval for a binomial pass rate proportion. */
export function wilsonCI(passes, total, z = 1.959964) {
  if (total <= 0) return { p: 0, low: 0, high: 0 };
  const p = passes / total;
  const z2 = z * z;
  const denom = 1 + z2 / total;
  const center = (p + z2 / (2 * total)) / denom;
  const margin = (z * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total)) / denom;
  return {
    p,
    low: Math.max(0, center - margin),
    high: Math.min(1, center + margin),
  };
}

/** Lanczos approximation of ln(Gamma(z)) accurate to ~1e-9. */
function logGamma(z) {
  const coeffs = [
    676.520368,
    -1259.139217,
    771.323429,
    -176.615029,
    12.507343,
    -0.1385711,
    9.9843696e-6,
    1.5056327e-7,
  ];
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  }
  const g = 7;
  let x = 1 - 1.9e-13;
  const zm1 = z - 1;
  for (let i = 0; i < coeffs.length; i += 1) {
    x += coeffs[i] / (zm1 + i + 1);
  }
  const t = zm1 + g + 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (zm1 + 0.5) * Math.log(t) - t + Math.log(x);
}

/** Modified Lentz continued fraction for the regularized incomplete beta function I_x(a, b). */
function betaContinuedFraction(x, a, b) {
  const MAX_ITER = 200;
  const EPS = 3e-10;
  const FPMIN = 1e-30;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= MAX_ITER; m += 1) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

function regularizedIncompleteBeta(x, a, b) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(
    logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x)
  );
  if (x < (a + 1) / (a + b + 2)) {
    return (bt * betaContinuedFraction(x, a, b)) / a;
  }
  return 1 - (bt * betaContinuedFraction(1 - x, b, a)) / b;
}

/** Two-sided p-value for Student's t statistic with df degrees of freedom. */
export function studentTTwoSidedP(tStat, df) {
  if (df <= 0 || !Number.isFinite(tStat)) return 1;
  const x = df / (df + tStat * tStat);
  return Math.max(0, Math.min(1, regularizedIncompleteBeta(x, df / 2, 0.5)));
}

/** Seeded non-parametric bootstrap 95% confidence interval for paired mean differences. */
export function bootstrapMeanDiffCI(diffs, iterations = 1000, alpha = 0.05, seed = 20270102) {
  const n = diffs.length;
  if (n === 0) return { mean: 0, low: 0, high: 0 };
  if (n === 1) return { mean: diffs[0], low: diffs[0], high: diffs[0] };
  const rand = mulberry32(seed);
  const means = new Array(iterations);
  for (let i = 0; i < iterations; i += 1) {
    let s = 0;
    for (let j = 0; j < n; j += 1) {
      s += diffs[Math.floor(rand() * n)];
    }
    means[i] = s / n;
  }
  means.sort((a, b) => a - b);
  const loIdx = Math.floor((alpha / 2) * (iterations - 1));
  const hiIdx = Math.ceil((1 - alpha / 2) * (iterations - 1));
  return {
    mean: mean(diffs),
    low: means[loIdx],
    high: means[hiIdx],
  };
}

/**
 * Paired two-sided t-test, Cohen's dz effect size, and bootstrap 95% CI
 * comparing candidateScores - baselineScores across identical test cases.
 */
export function pairedSignificance(candidateScores, baselineScores, seed = 20270102) {
  const n = Math.min(candidateScores.length, baselineScores.length);
  if (n < 2) {
    const diff = n === 1 ? candidateScores[0] - baselineScores[0] : 0;
    return {
      n,
      meanDiff: diff,
      sdDiff: 0,
      tStat: 0,
      df: Math.max(0, n - 1),
      pValue: 1,
      cohensD: 0,
      ciLow: diff,
      ciHigh: diff,
      significant: false,
      direction: "inconclusive",
    };
  }
  const diffs = [];
  for (let i = 0; i < n; i += 1) {
    diffs.push(candidateScores[i] - baselineScores[i]);
  }
  const mDiff = mean(diffs);
  const sd = stdDev(diffs, true);
  let tStat = 0;
  let pValue = 1;
  let cohensD = 0;
  if (sd === 0) {
    if (mDiff === 0) {
      tStat = 0;
      pValue = 1;
      cohensD = 0;
    } else {
      tStat = mDiff > 0 ? 99 : -99;
      pValue = 0.0001;
      cohensD = mDiff > 0 ? 4 : -4;
    }
  } else {
    tStat = mDiff / (sd / Math.sqrt(n));
    pValue = studentTTwoSidedP(tStat, n - 1);
    cohensD = mDiff / sd;
  }
  const boot = bootstrapMeanDiffCI(diffs, 800, 0.05, seed);
  const significant = pValue < 0.05;
  const direction = !significant
    ? "inconclusive"
    : mDiff > 0
      ? "win"
      : mDiff < 0
        ? "loss"
        : "tie";
  return {
    n,
    meanDiff: mDiff,
    sdDiff: sd,
    tStat,
    df: n - 1,
    pValue,
    cohensD,
    ciLow: boot.low,
    ciHigh: boot.high,
    significant,
    direction,
  };
}

/**
 * Quadratic weighted Cohen's kappa (κ_w) for ordinal 1..K rubric ratings
 * between two human annotators / raters.
 */
export function quadraticWeightedKappa(r1, r2, minScore = 1, maxScore = 5) {
  const n = Math.min(r1.length, r2.length);
  const k = maxScore - minScore + 1;
  if (n === 0 || k < 2) {
    return { kappa: 0, exactAgreement: 0, withinOne: 0, n: 0, matrix: [] };
  }
  const matrix = Array.from({ length: k }, () => Array(k).fill(0));
  const rowSum = Array(k).fill(0);
  const colSum = Array(k).fill(0);
  let exact = 0;
  let withinOne = 0;

  for (let i = 0; i < n; i += 1) {
    const a = Math.max(minScore, Math.min(maxScore, Math.round(r1[i]))) - minScore;
    const b = Math.max(minScore, Math.min(maxScore, Math.round(r2[i]))) - minScore;
    matrix[a][b] += 1;
    rowSum[a] += 1;
    colSum[b] += 1;
    if (a === b) exact += 1;
    if (Math.abs(a - b) <= 1) withinOne += 1;
  }

  let obsWeighted = 0;
  let expWeighted = 0;
  const denomW = (k - 1) * (k - 1);
  for (let i = 0; i < k; i += 1) {
    for (let j = 0; j < k; j += 1) {
      const w = ((i - j) * (i - j)) / denomW;
      obsWeighted += w * (matrix[i][j] / n);
      expWeighted += w * ((rowSum[i] / n) * (colSum[j] / n));
    }
  }
  const kappa = expWeighted === 0 ? 1 : 1 - obsWeighted / expWeighted;
  return {
    kappa: Number.isFinite(kappa) ? Math.max(-1, Math.min(1, kappa)) : 0,
    exactAgreement: exact / n,
    withinOne: withinOne / n,
    n,
    matrix,
  };
}

/** Deterministic Elo rating calculation from blind pairwise Arena votes. */
export function computeEloRatings(variantIds, votes, kFactor = 28, baseRating = 1500) {
  const ratings = {};
  const wins = {};
  const losses = {};
  const ties = {};
  for (const id of variantIds) {
    ratings[id] = baseRating;
    wins[id] = 0;
    losses[id] = 0;
    ties[id] = 0;
  }
  for (const vote of votes) {
    const { aId, bId, winner } = vote;
    if (!(aId in ratings) || !(bId in ratings) || aId === bId) continue;
    const expA = 1 / (1 + 10 ** ((ratings[bId] - ratings[aId]) / 400));
    const expB = 1 - expA;
    let scoreA = 0.5;
    let scoreB = 0.5;
    if (winner === aId) {
      scoreA = 1;
      scoreB = 0;
      wins[aId] += 1;
      losses[bId] += 1;
    } else if (winner === bId) {
      scoreA = 0;
      scoreB = 1;
      wins[bId] += 1;
      losses[aId] += 1;
    } else {
      ties[aId] += 1;
      ties[bId] += 1;
    }
    ratings[aId] += kFactor * (scoreA - expA);
    ratings[bId] += kFactor * (scoreB - expB);
  }
  return variantIds
    .map((id) => {
      const total = wins[id] + losses[id] + ties[id];
      return {
        variantId: id,
        elo: Math.round(ratings[id]),
        wins: wins[id],
        losses: losses[id],
        ties: ties[id],
        matches: total,
        winRate: total ? (wins[id] + 0.5 * ties[id]) / total : 0.5,
      };
    })
    .sort((x, y) => y.elo - x.elo);
}

/** Format p-value cleanly for engineering tables. */
export function formatPValue(p) {
  if (!Number.isFinite(p)) return "—";
  if (p < 0.001) return "<0.001";
  return p.toFixed(3);
}

/** FNV-1a 64-bit-inspired hex fingerprint for deterministic snapshot versioning. */
export function fingerprintString(input) {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x9e3779b1);
    h2 = Math.imul(h2 ^ ch, 0x5f356495);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 0x85ebca6b) ^ Math.imul(h2 ^ (h2 >>> 13), 0xc2b2ae35);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 0x85ebca6b) ^ Math.imul(h1 ^ (h1 >>> 13), 0xc2b2ae35);
  return ((h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0")).slice(0, 10);
}
