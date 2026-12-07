---
id: VAL-034
title: Tech Debt Register
category: Projects
tags: technical-debt,planning,maintenance
created: 2026-02-02
slug: tech-debt-register
links: 1
status: validated
---

# Tech Debt Register

Debt that is being tracked deliberately, with the reason it is still here.

| Item | Interest paid | Fix cost | Decision |
|---|---|---|---|
| Manual provider config | 20 min per new environment | 2 days | fix next quarter |
| Single-file HTML exporter | no theming, no pagination | 1 day | accept for now |
| Duplicated validation | two divergent error messages | 4 hours | fix this sprint |
| Untyped MCP tool output | occasional cast in caller | 1 day | accept |
| No metrics on queue depth | blind during incidents | 3 days | fix before scaling |

## Rule
An entry may stay only if the "interest paid" column is written down. Debt without a cost estimate
is not debt management, it is forgetting.

See [[Release Checklist 2026]].
