---
id: VAL-009
title: SQLite WAL Mode Tradeoffs
category: Technology
tags: sqlite,database,performance
created: 2026-01-20
slug: sqlite-wal-mode-tradeoffs
links: 1
status: validated
---

# SQLite WAL Mode Tradeoffs

Write-ahead logging is the default choice for a local application database. It is not free.

## Gains
- Readers do not block writers and writers do not block readers.
- Fewer fsyncs per commit in most workloads.
- Crash recovery is faster than rollback-journal mode.

## Costs
- `-wal` and `-shm` files must travel with the database when copying it.
- Long-lived read transactions can prevent checkpointing and grow the WAL without bound.
- Network filesystems (SMB/NFS) are unsafe — WAL relies on shared memory.

## Operational rules
```sql
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;   -- good durability/throughput balance
PRAGMA wal_autocheckpoint = 1000;
```
Always checkpoint before a backup: `PRAGMA wal_checkpoint(TRUNCATE);` or use `VACUUM INTO`.

Related: [[Backup and Restore Runbook]].
