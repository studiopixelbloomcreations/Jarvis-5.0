---
id: VAL-031
title: Graph Layout Tuning
category: Projects
tags: project,visualisation,performance
created: 2026-01-12
slug: graph-layout-tuning
links: 1
status: validated
---

# Graph Layout Tuning

Force-directed parameters that produced a readable graph for 55–5000 nodes.

```text
repulsion     40 -> 90     (more spread at high node counts)
link length   45 -> 65
damping       0.85
iterations    120 warm-up, then run continuously
```

## What actually improved readability
1. Pruning edges below confidence 0.6 (title-mention edges are noisy).
2. Sorting node insertion by degree so hubs settle first.
3. Freezing settled nodes to stop the "breathing" effect.

## What did not help
- Tuning for aesthetics before fixing the data: duplicate near-title notes produced fake clusters.
- Animating layouts on every filter change; instant re-layout is calmer.

Related: [[JARVIS Knowledge Galaxy Design]].
