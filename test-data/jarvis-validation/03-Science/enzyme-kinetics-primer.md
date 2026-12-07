---
id: VAL-016
title: Enzyme Kinetics Primer
category: Science
tags: biochemistry,enzymes,kinetics
created: 2026-01-22
slug: enzyme-kinetics-primer
links: 1
status: validated
---

# Enzyme Kinetics Primer

The Michaelis–Menten model in one page.

For a single substrate:
```text
v = Vmax * [S] / (Km + [S])
```
- **Km** — substrate concentration at half Vmax; a proxy for binding affinity (lower = tighter).
- **Vmax** — rate at saturation; proportional to enzyme concentration.
- **kcat/Km** — catalytic efficiency; the number to compare across enzymes.

## Inhibitors
| Type | Effect on Km | Effect on Vmax |
|---|---|---|
| Competitive | increases | unchanged |
| Non-competitive | unchanged | decreases |
| Uncompetitive | decreases | decreases |

## Caveat
The model assumes steady state and a single substrate. Real pathways are neither, so use it as
a lens, not a law.

Related: [[Photosynthesis: The Light Reactions]].
