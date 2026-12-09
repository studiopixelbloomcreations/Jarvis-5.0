# GOD MODE — Backup and Rollback

Recovery point: `JARVIS_PRE_GOD_MODE_BACKUP`

| Field | Value |
|---|---|
| Backup path | `C:\Users\thenu\JARVIS_PRE_GOD_MODE_BACKUP` |
| Original HEAD | `dead5f40d9d300e96d44c253129534dd671fdd12` (`master`) |
| Remote | `https://github.com/studiopixelbloomcreations/Jarvis-5.0` |
| Created | 2026-12-10T00:15:51+05:30 |
| Pre-upgrade tests | 25 files / 193 tests passing (`npm test`) |
| Pre-upgrade typecheck | clean (`npm run typecheck`) |

## Contents

| File | What it holds |
|---|---|
| `repo-history.bundle` | Complete Git history of every ref (verified: *"The bundle records a complete history"*). |
| `working-tree.tar.gz` | The exact working tree at backup time: all source, `docs/`, `assets/`, `tests/`, `scripts/`, package/lock files, `tsconfig*`, `vite.config.ts`, **including the uncommitted changes** present at backup time. Excludes `node_modules/`, `dist/`, `.git/`, `data/`, `.env*`. |
| `app-data.tar.gz` | Application-owned local data: `jarvis.sqlite` (+ `-shm`/`-wal` for a consistent snapshot), `workspace/`, `launcher/state.json`, baseline logs. **Excludes** `token.txt`, `vault.json`, `vault.key` (credential material), `logs/`, and `launcher/artifacts/` (regenerable builds). |
| `MANIFEST.txt` | SHA-256 of each archive plus commit metadata. |

A byte-identical copy of this document lives in the backup folder.

## What was deliberately excluded

- `data/token.txt` — live GitHub token material.
- `data/vault.json`, `data/vault.key` — credential vault and its key.
- `.env` / `.env.local` — never committed and not copied.
- `node_modules/`, `dist/`, `data/logs/` — regenerable or non-essential.

No secret was ever committed to Git history (verified with `git log --all --name-only`); the bundle is therefore safe to keep as history evidence.

## Integrity status (verified at creation)

```
git bundle verify  -> "The bundle records a complete history." / "is okay"
tar -tzf working-tree.tar.gz -> 318 entries, exit 0
tar -tzf app-data.tar.gz     -> valid, no token/vault entries
```

## Restore procedure — full return to the original state

Run from a fresh directory (do not restore over the live repo while JARVIS is running).

```powershell
$b = 'C:\Users\thenu\JARVIS_PRE_GOD_MODE_BACKUP'
$restore = 'C:\Users\thenu\Jarvis-restored'

# 1. Recreate the repository from the bundle (all history, all refs).
mkdir $restore
git clone -b master "$b\repo-history.bundle" $restore
cd $restore
git remote set-url origin https://github.com/studiopixelbloomcreations/Jarvis-5.0
git log --oneline -1          # expect: dead5f4 fix(sync): Windows credential-manager push with retry

# 2. Overlay the exact working tree (restores the uncommitted WIP as it was).
tar -xzf "$b\working-tree.tar.gz" -C $restore

# 3. Recreate application data (DB + workspace).
mkdir "$restore\data"
tar -xzf "$b\app-data.tar.gz" -C "$restore\data"

# 4. Re-provision credentials locally (NOT in the backup).
#    - Recreate data/vault.key + data/vault.json via the app's Settings panel, or
#    - copy your own ./data/token.txt if you use that launcher path.
#    Never commit these files; .gitignore already excludes data/.

# 5. Install dependencies and verify.
npm ci
npm test                      # expect 25 files / 193 tests passing
npm run typecheck
```

### Partial rollback (keep the upgraded repo, undo a bad batch)

```powershell
# Inspect the upgrade commits, then revert the specific bad batch:
git log --oneline dead5f4..HEAD
git revert <bad-commit>          # preferred: preserves history
```

### Nuclear rollback (discard all upgrade commits locally)

```powershell
git reset --hard dead5f40d9d300e96d44c253129534dd671fdd12
# working tree from the archive if you need the WIP overlay back:
tar -xzf 'C:\Users\thenu\JARVIS_PRE_GOD_MODE_BACKUP\working-tree.tar.gz' -C .
```

The backup is read-only evidence. Nothing in the upgrade process writes to it.

## Related recovery point

The parallel Phase 4 line recorded its own recovery point on a Linux host
(`/home/user/backups/JARVIS_PRE_GOD_MODE_BACKUP`, commit `103f9ad`) — see
`docs/GOD_MODE_BACKUP_AND_ROLLBACK.md`. That path is not present on this machine; this document is
the authoritative rollback for the merged build, and both points remain valid for their histories.
