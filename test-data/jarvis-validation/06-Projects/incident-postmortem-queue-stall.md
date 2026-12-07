---
id: VAL-035
title: Incident Postmortem: Queue Stall
category: Projects
tags: incident,postmortem,reliability
created: 2026-02-09
slug: incident-postmortem-queue-stall
links: 2
status: validated
---

# Incident Postmortem: Queue Stall

## Summary
On 2026-02-08 between 14:12 and 14:41 the task queue stopped draining. 23 tasks were delayed;
none were lost.

## Timeline
- 14:12 — first task exceeded its timeout without being cancelled.
- 14:18 — queue depth alert (manual observation, no automatic alert existed).
- 14:29 — root cause identified: a worker awaiting a promise that never settled.
- 14:41 — workers restarted with a timeout wrapper; queue drained in 90 seconds.

## Root cause
An external call had no timeout. The worker held its slot forever, so the pool of 3 was exhausted
by 3 calls.

## Actions
- [x] Timeout on every outbound call
- [x] Queue depth metric + alert
- [ ] Cancellation test in the integration suite
- [ ] Per-step watchdog (owner: platform)

Related: [[Rate Limit Handling Playbook]], [[Tech Debt Register]].
