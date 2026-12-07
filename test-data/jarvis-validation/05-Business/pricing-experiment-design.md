---
id: VAL-025
title: Pricing Experiment Design
category: Business
tags: pricing,experiment,revenue
created: 2026-01-10
slug: pricing-experiment-design
links: 2
status: validated
---

# Pricing Experiment Design

Testing three price points without wrecking the sales pipeline.

## Design
| Cell | Price | Offer | Sample |
|---|---|---|---|
| A | baseline | same | 1/3 of traffic |
| B | +8% | same | 1/3 of traffic |
| C | +8% | annual prepay discount | 1/3 of traffic |

## Guardrails
- No mid-cycle price changes for existing customers.
- Minimum two weeks per cell to cover weekly seasonality.
- Decide the success metric *before* launch: gross margin per visitor, not conversion alone.

## Expected signal
An 8% increase usually costs 2–5% of conversions; margin per visitor still rises. If conversion
drops more than 8%, the offer is the problem, not the price.

Related: [[Customer Discovery Interview Log]], [[Retention Cohort Analysis]].
