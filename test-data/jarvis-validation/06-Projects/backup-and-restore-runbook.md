---
id: VAL-032
title: Backup and Restore Runbook
category: Projects
tags: operations,backup,runbook
created: 2026-01-19
slug: backup-and-restore-runbook
links: 2
status: validated
---

# Backup and Restore Runbook

How to take, verify and restore a database backup without losing a day.

## Take
```bash
# consistent snapshot, no partial pages
sqlite3 data/app.sqlite "VACUUM INTO 'data/backups/app-$(date +%F).sqlite';"
```

## Verify
```bash
sqlite3 data/backups/app-2026-01-19.sqlite "PRAGMA integrity_check;"
```
Never trust a backup you have not opened. Twice in this project a "successful" copy was 0 bytes
because the disk was full.

## Restore
1. Stop the service.
2. Copy the current database to `pre-rollback-<timestamp>.sqlite`.
3. Copy the backup into place.
4. Start the service and check row counts and the newest timestamp.

## Cadence
Daily automatic, weekly off-machine, before every schema migration.

Related: [[Vendor Risk Register]], [[SQLite WAL Mode Tradeoffs]].
