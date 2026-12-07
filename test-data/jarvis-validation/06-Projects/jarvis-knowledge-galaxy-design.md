---
id: VAL-030
title: JARVIS Knowledge Galaxy Design
category: Projects
tags: project,design,graph,visualisation
created: 2026-01-05
slug: jarvis-knowledge-galaxy-design
links: 2
status: validated
---

# JARVIS Knowledge Galaxy Design

Design notes for the 3D knowledge view.

## Requirements
- Nodes are real indexed notes; ids are `sha1(realpath)` so identity is stable.
- Edges come from wikilinks and title mentions, never invented.
- Filters by category; hubs show the largest clusters; path tracing between two nodes.
- Low-power mode for weak GPUs: fewer labels, capped pixel ratio, no animation when hidden.

## Rendering decisions
| Decision | Alternative | Why |
|---|---|---|
| Instanced points | individual meshes | 5k nodes at 60 fps |
| Additive lines | tube geometry | cheap glow |
| Label cap 18 | all labels | text layout is the bottleneck |

## Data honesty rules
1. Totals are reported separately from the render cap.
2. Selecting a node flies to its source file.
3. A node with no edges is shown as isolated, not hidden.

Linked: [[Graph Layout Tuning]], [[Model Routing Policy]].
