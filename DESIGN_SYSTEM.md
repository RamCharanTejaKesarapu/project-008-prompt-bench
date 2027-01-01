# Design System — PromptBench

- **Project**: Project 008 / 365 — PromptBench (`AI Applications`)
- **Visual Grammar**: `product_framed_interactive_saas`
- **Palette Tone**: `chromatic` (Daylight Chromatic Studio + Full Dark Instrument Parity)
- **Abstract Inspiration Principles** (zero cloning, zero copied assets):
  - `REF-024`: Interactive prompt/eval command entry directly in the hero reduces time-to-value to zero.
  - `REF-039`: Genuine side-by-side light/dark theme parity demonstrates design-system rigor and calibration craft.

## 1. Visual Identity & Aesthetic Direction
PromptBench looks like a **precision daylight AI evaluation instrument** — blending editorial typography, hairline lab grids, and deliberate semantic chroma (never neon-purple gradients, never generic card walls).

- **Calibration Hairline**: A crisp 3px horizontal top spectrum rail (`Cobalt #1D4ED8 → Cyan #0E7490 → Emerald #047857 → Amber #B45309`) identifies the product as a multi-variant chromatic comparison bench.
- **Zero-Elevation Hairline Hierarchy**: Surfaces step through tonal layers (`--bg` → `--surface` → `--surface-2`) separated by sharp 1px `--border` hairlines rather than muddy drop shadows.

## 2. Semantic Color Tokens & Verified Contrast

### Light Studio (`data-theme="light"`, default)
| Token | Hex | Role | Contrast vs `--surface` |
| --- | --- | --- | --- |
| `--bg` | `#F5F5F1` | Warm porcelain studio canvas | — |
| `--surface` | `#FFFFFF` | Primary instrument sheets | — |
| `--surface-2` | `#ECECE6` | Recessed controls / diff gutters | — |
| `--border` | `#D7D8D1` | Structural hairlines | — |
| `--border-strong` | `#B7B9AE` | Active rules / inputs | — |
| `--ink` | `#101318` | Primary typography | 18.6:1 |
| `--ink-2` | `#3A414D` | Secondary copy | 10.1:1 |
| `--ink-muted` | `#59616E` | Labels / metadata | 6.2:1 |
| `--brand` | `#0F766E` | Primary calibration teal | 5.4:1 |
| `--brand-ink` | `#FFFFFF` | Text on `--brand` | 5.4:1 |
| `--var-a` | `#1D4ED8` | Variant A — Cobalt | 6.7:1 |
| `--var-b` | `#047857` | Variant B — Emerald | 5.5:1 |
| `--var-c` | `#B45309` | Variant C — Amber | 5.0:1 |
| `--var-d` | `#BE123C` | Variant D — Rose | 6.3:1 |
| `--pass` | `#047857` | Pass / Ship / Positive delta | 5.5:1 |
| `--warn` | `#B45309` | Hold / Caution / Medium lint | 5.0:1 |
| `--fail` | `#BE123C` | Fail / Block / Regression | 6.3:1 |

### Dark Instrument (`data-theme="dark"`)
| Token | Hex | Role | Contrast vs `--surface` |
| --- | --- | --- | --- |
| `--bg` | `#0C0F14` | Obsidian studio canvas | — |
| `--surface` | `#131820` | Primary instrument sheets | — |
| `--surface-2` | `#1A212C` | Recessed controls / gutters | — |
| `--border` | `#27303F` | Structural hairlines | — |
| `--ink` | `#F1F4F8` | Primary typography | 16.3:1 |
| `--ink-2` | `#C3CCD9` | Secondary copy | 10.8:1 |
| `--ink-muted` | `#8E9AAB` | Labels / metadata | 5.9:1 |
| `--brand` | `#2DD4BF` | Calibration teal | 10.2:1 |
| `--var-a` | `#60A5FA` | Variant A — Cobalt | 6.9:1 |
| `--var-b` | `#34D399` | Variant B — Emerald | 9.5:1 |
| `--var-c` | `#FBBF24` | Variant C — Amber | 11.1:1 |
| `--var-d` | `#FB7185` | Variant D — Rose | 6.5:1 |

## 3. Typography Pairing (Zero External Trackers / Zero CDN Failures)
- **Display & UI Sans**: `"SF Pro Display", "Segoe UI", ui-sans-serif, system-ui, -apple-system, sans-serif` (tight `-0.025em` tracking on headings, `tabular-nums` on every metric, p-value, score, and cost cell).
- **Instrument Mono**: `"SF Mono", "JetBrains Mono", "Cascadia Code", ui-monospace, Menlo, Consolas, monospace` (used for IDs, prompt editors, diffs, CI gates, assertions, and JSON/CSV exports).

## 4. Layout Grid, Spacing & Breakpoints
- Base unit: `4px` (`4, 8, 12, 16, 20, 24, 32, 48`).
- Max content container: `1380px` centered with responsive inline padding (`20px` desktop, `16px` tablet, `12px` mobile).
- Breakpoints:
  - Desktop (`>= 1024px`): Multi-column side-by-side prompt diff & response evaluation workbench.
  - Tablet (`768px–1023px`): 2-column matrix grids, stacked diff editor when narrow.
  - Mobile (`<= 767px`): Single-column stacked workspace, scrollable tab strip & horizontal-scroll data tables inside bounded wrappers (zero document horizontal overflow at `375x812`).
- Border radii: Crisp architectural radii (`4px` badges/inputs, `8px` panels, `10px` modals, `999px` status pills).

## 5. Motion & Interaction States
- Lightweight CSS transitions only (`140ms–200ms cubic-bezier(0.2, 0, 0, 1)`).
- Full `prefers-reduced-motion: reduce` support disabling non-essential animations.
- Every interactive control defines `default`, `hover`, `focus-visible` (`2px solid var(--brand)` with `2px` offset), `active`, and `disabled` states.
- Complete state coverage: loading indicator during evaluation re-runs, empty state for search/filters, inline validation errors for JSON/assertion inputs, success toasts (`aria-live="polite"`), and explicit zero-egress security indicators.
