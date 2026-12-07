---
id: VAL-029
title: Vendor Risk Register
category: Business
tags: risk,vendors,operations
created: 2026-02-07
slug: vendor-risk-register
links: 1
status: validated
---

# Vendor Risk Register

Third parties whose failure would interrupt delivery within a week.

| Vendor | Function | Exposure | Mitigation |
|---|---|---|---|
| Cloud host | compute | hours | snapshot + IaC rebuild |
| Payment provider | revenue | days | documented manual invoicing |
| Email relay | notifications | days | secondary provider, tested quarterly |
| AI API | assistant features | immediate | degraded mode, cached responses |
| Domain registrar | everything | hours | registrar lock, 2 admin contacts |

## Review cadence
Quarterly, with one vendor deliberately failed in the staging environment each quarter.

## Rule
Any dependency without a tested fallback is treated as critical regardless of spend.

Related: [[Backup and Restore Runbook]].
