# Keeping GitHub in sync

Target repository: <https://github.com/studiopixelbloomcreations/Jarvis-5.0> (branch `master`).

Every change made in this workspace is committed and pushed, so the repository mirrors the
working tree. Two mechanisms do that:

1. **`scripts/sync.sh`** — the single entry point. It re-applies the git identity and remote
   (the workspace snapshot does not preserve `.git/config`), stages everything, commits when
   the tree is dirty, and pushes only if the local HEAD differs from the remote branch.
2. **`.git/hooks/post-commit`** — runs `scripts/sync.sh --from-hook` in the background after
   every commit, so a commit can never be left un-pushed. Disable with `JARVIS_SYNC_DISABLE=1`.

```bash
npm run sync                 # commit pending work + push
npm run sync -- "message"    # same, with an explicit commit message
git log --oneline -5         # what has been synced
```

## Authentication

Pick one — the script tries them in this order.

### A. Fine-grained personal access token (works immediately, not stored on disk)

Create a token at <https://github.com/settings/personal-access-tokens/new>:
*Repository access:* only `studiopixelbloomcreations/Jarvis-5.0`.
*Permissions:* **Contents → Read and write** (Metadata → Read is added automatically).

```bash
export GITHUB_TOKEN=github_pat_...
npm run sync
```

The token is used as `https://x-access-token:$GITHUB_TOKEN@…` for the push only. It is never
written into `.git/config`, any file, a log or a commit — and because the workspace snapshot
excludes `.git/config` and `.git-credentials`, it is not persisted either.

### B. SSH deploy key (survives across sessions without re-entering a secret)

A key pair already exists at `~/.ssh/jarvis_deploy` / `~/.ssh/jarvis_deploy.pub`.
Add the **public** key as a deploy key with write access:
Repository → *Settings* → *Deploy keys* → *Add deploy key* → tick **Allow write access**.

`scripts/sync.sh` picks it up automatically (`GIT_SSH_COMMAND` is scoped to that key).

### C. Push from your own machine

If you prefer not to grant the sandbox write access, clone the repository elsewhere and copy the
working tree, or fetch the local commits with a bundle:

```bash
git bundle create jarvis.bundle --all      # then: git clone jarvis.bundle jarvis-sync
```

## Exit codes

| Code | Meaning | Action |
|---|---|---|
| 0 | synced, or already current | none |
| 3 | no usable credentials | set `GITHUB_TOKEN` or add the deploy key |
| 4 | commit or push rejected | read the message; nothing is lost locally |

## What is *not* committed

`.gitignore` keeps runtime state out of the repository: `node_modules/`, `dist/`, `data/`
(SQLite, token file, vault key, backups, workspace corpus), `*.log`, `.env*`, `coverage/`.

That means the repository contains **source, tests and documentation only** — no credential, no
database, no build artefact, no owner token. A clone becomes runnable with
`npm ci && npm run build && npm start`, and gets its own token and demo corpus on first boot.
