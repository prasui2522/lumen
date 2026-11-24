# A13 — Default button/link colours (new projects only)

Scope: `src-tauri/src/defaults.rs` NodeType::Button and NodeType::Link defaults. New projects only; saved projects are not migrated (PM ruling).

## Problem (current values)
| Pair | Ratio | AA (4.5:1) |
|---|---|---|
| Button `#ffffff` on `#0ea5e9` | 2.77:1 | FAIL |
| Link `#0284c7` on `#ffffff` | 4.10:1 | FAIL |
| Link `#0284c7` on `#f8fafc` | 3.91:1 | FAIL |

## Recommended (Option A — same sky hue, one or two steps darker)
| Token | Hex | Against | Ratio |
|---|---|---|---|
| Button bg | `#0369a1` (sky-700) | text `#ffffff` | 5.93:1 |
| Button text | `#ffffff` | — | — |
| Button hover bg | `#075985` (sky-800) | text `#ffffff` | 7.56:1 |
| Button active bg | `#0c4a6e` (sky-900) | text `#ffffff` | 9.46:1 |
| Focus ring (button/link) | `#0369a1`, 2px, 2px offset | page `#ffffff` | 5.93:1 (non-text ≥3:1 ✓) |
| Link | `#0369a1` | `#ffffff` / `#f8fafc` / `#e2e8f0` | 5.93 / 5.67 / 4.81:1 |
| Link hover | `#075985` + underline | `#ffffff` | 7.56:1 |

Hover/active are recommendations only if defaults gain B7.1 state styles; the base pair is what must change.

## Dark canvas (only if export dark tokens, S5 `dark_mode: "auto"`, define button/link colours)
| Token | Hex | Against | Ratio |
|---|---|---|---|
| Button bg | `#38bdf8` (sky-400) | text `#0f172a` | 8.33:1 |
| Button hover bg | `#7dd3fc` (sky-300) | text `#0f172a` | 10.71:1 |
| Link | `#38bdf8` | page `#0f172a` | 8.33:1 |
Do NOT reuse `#0369a1` on dark: 3.01:1 on `#0f172a` (fails).

## Option B (keeps the exact brand sky)
Button bg `#0ea5e9` with text `#0f172a` → 6.44:1. Passes, keeps the bright look, but dark text on a primary button reads less like a CTA; links still need Option A's `#0369a1`. Recommend A.

## Note (1.4.1 Use of Color)
`#0369a1` vs body text `#334155` is ≈1.2:1, so a link inside running text is distinguished by colour alone. Recommend `text-decoration: underline` on the Link default (or at least on hover + focus). Low; PM to rule.

Ratios computed with the WCAG 2.x relative-luminance formula.
