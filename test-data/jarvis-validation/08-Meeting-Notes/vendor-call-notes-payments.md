---
id: VAL-045
title: Vendor Call Notes: Payments
category: Meeting Notes
tags: meeting,vendor,payments
created: 2026-02-20
slug: vendor-call-notes-payments
links: 1
status: validated
---

# Vendor Call Notes: Payments

**With:** payment provider account manager. **Duration:** 30 minutes.

## Facts confirmed
- Settlement is T+2 for our region, not T+1 as the pricing page suggests.
- Refunds are free; chargebacks cost a flat fee regardless of outcome.
- Test mode supports webhook replay, which the docs do not mention.

## Questions not answered
- Behaviour during a partial outage of their EU region (promised in writing).
- Whether the sandbox rate limit matches production (unclear).

## Follow-ups
- [ ] Get the outage statement in writing (owner: finance)
- [ ] Add a webhook replay exercise to the quarterly drill
- [ ] Update [[Vendor Risk Register]] with the T+2 settlement fact

## Decision
No migration. The switching cost exceeds the settlement delay for our volume.
