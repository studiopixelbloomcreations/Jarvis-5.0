# GOD MODE — backup and rollback

> This runbook records the recovery point taken on the Phase-4 Linux execution host
> (`/home/user/backups/...`). That path does not exist on the Windows machine that produced the
> merged build. The authoritative recovery point for this machine is
> `C:\Users\thenu\JARVIS_PRE_GOD_MODE_BACKUP`, documented in the repository-root
> `GOD_MODE_BACKUP_AND_ROLLBACK.md`. Both points are valid for their own histories.

**Recovery point:** `JARVIS_PRE_GOD_MODE_BACKUP`
**Location:** `/home/user/backups/JARVIS_PRE_GOD_MODE_BACKUP/` (outside the working tree, so no upgrade step can overwrite it)
**Taken at commit:** `103f9adbb822e206c6327094e7eee1c3dce02e02` — *"Phase 4: the orb becomes a real control with a state machine"*
**Branch:** `master`

## What is inside

| File | Contents | Verified |
|---|---|---|
| `jarvis-source-103f9ad.tar.gz` | Whole working tree (489 files): source, config, assets, docs, tests, scripts, design references. Excludes `node_modules`, `dist`, `.git`, secrets. | `sha256sum -c` OK, `tar -tzf` lists 489 entries, `package.json` readable from the archive |
| `jarvis-history-103f9ad.bundle` | Complete Git history, all refs (`git bundle verify`: "The bundle records a complete history") | `git bundle verify` OK |
| `jarvis-pre-god-mode.sqlite` | Consistent snapshot of the live database, taken with SQLite's own backup API (not a file copy, so WAL state is included): 40 tables, 135 tasks, 125 notes, 31 incidents, 17 artifacts, 34 task transitions | `PRAGMA integrity_check` = `ok` |
| `SHA256SUMS` | Checksums for all three artefacts | `sha256sum -c` = all OK |
| `MANIFEST.txt` | Commit, branch, commit count, tracked file count, and the exact exclusion list | — |

**Deliberately excluded, with reason:** `data/vault.key`, `data/vault.json`, `data/token.txt` (credentials and the owner token — a backup must not become a credential leak), `data/logs`, `data/backups`, `node_modules`, `dist`. The database snapshot contains no plaintext secrets: provider keys live encrypted in the vault, which is excluded.

## Restore the entire original state

```bash
# 1. Keep the current (upgraded) tree, do not delete it — restore into a fresh directory.
mkdir -p ~/restore && cd ~/restore
tar -xzf /home/user/backups/JARVIS_PRE_GOD_MODE_BACKUP/jarvis-source-103f9ad.tar.gz
cd jarvis

# 2. Rebuild the repository with its full history.
git init -q . && git symbolic-ref HEAD refs/heads/master
git fetch /home/user/backups/JARVIS_PRE_GOD_MODE_BACKUP/jarvis-history-103f9ad.bundle 'refs/*:refs/*'
git reset --hard 103f9ad   # working tree now matches the archived tree exactly
git log --oneline -3       # should show 103f9ad at the top

# 3. Restore the database (stop the app first, or point JARVIS_DATA_DIR elsewhere).
cp /home/user/backups/JARVIS_PRE_GOD_MODE_BACKUP/jarvis-pre-god-mode.sqlite ./data/jarvis.sqlite
rm -f ./data/jarvis.sqlite-wal ./data/jarvis.sqlite-shm

# 4. Credentials are not in the backup by design: re-enter the Gemini and NVIDIA keys
#    through Settings → Providers (they are written to the vault, encrypted).
npm ci && npm run build && node scripts/jarvis.mjs
```

## Roll back only the code, keeping current data

```bash
cd /path/to/jarvis
git fetch /home/user/backups/JARVIS_PRE_GOD_MODE_BACKUP/jarvis-history-103f9ad.bundle 'refs/*:refs/backup/*'
git checkout -B master 103f9ad     # moves master back to the recovery point
npm ci && npm run build            # rebuild from the old source
```

The database is not touched by this path, so knowledge, tasks and memories survive. If the older schema is missing newer tables, the app simply does not read them; migrations are additive and keyed by `schema_migrations.id`, so they will not be re-run destructively.

## Verify the backup is still intact

```bash
cd /home/user/backups/JARVIS_PRE_GOD_MODE_BACKUP
sha256sum -c SHA256SUMS
git bundle verify jarvis-history-103f9ad.bundle
python3 -c "import sqlite3;print(sqlite3.connect('jarvis-pre-god-mode.sqlite').execute('PRAGMA integrity_check').fetchone())"
```

All three are re-checked by `npm run verify:backup` (added with this document), which exits non-zero if any check fails.

## Rules that keep this recovery point valid

1. Nothing in the upgrade writes to `/home/user/backups/`. It is outside the repository.
2. The bundle and archive are never regenerated over the top — a new backup gets a new name.
3. The token and vault are never added to a backup.
