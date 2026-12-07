---
id: VAL-033
title: Release Checklist 2026
category: Projects
tags: release,checklist,process
created: 2026-01-26
slug: release-checklist-2026
links: 2
status: validated
---

# Release Checklist 2026

Every release, no exceptions, in this order.

- [ ] All tests green on a clean checkout
- [ ] Typecheck and lint clean
- [ ] Database migration rehearsed on a copy of production data
- [ ] Backup taken and verified
- [ ] Release notes written for a non-technical reader
- [ ] Rollback plan written (copy of the previous binary + backup path)
- [ ] Feature flags off for anything unfinished
- [ ] Post-release check: health endpoint, one real task, one search
- [ ] Incident channel monitored for 30 minutes

## Notes
The two items that have actually caught regressions: the migration rehearsal and the post-release
real task. The rest are hygiene.

Related: [[Backup and Restore Runbook]], [[Tech Debt Register]].
