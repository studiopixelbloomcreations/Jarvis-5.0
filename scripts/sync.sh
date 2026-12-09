#!/usr/bin/env bash
# Mirrors the local workspace to the GitHub repository.
#
# Usage:
#   bash scripts/sync.sh                 # commit any pending change, then push
#   bash scripts/sync.sh "message"       # explicit commit message
#   bash scripts/sync.sh --from-hook     # quiet mode used by .git/hooks/post-commit
#
# Authentication (first match wins):
#   1. GITHUB_TOKEN in the environment  -> HTTPS push, token never written to disk
#   2. ~/.ssh/jarvis_deploy (deploy key) -> SSH push
#   3. system Git Credential Manager     -> stored credential, no prompt (Windows)
#   4. existing credential helper        -> whatever git already has
#
# Exit codes: 0 synced or already current · 2 nothing committed but push blocked
#             · 3 no authentication available · 4 push rejected
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

REPO_URL_DEFAULT="https://github.com/studiopixelbloomcreations/Jarvis-5.0.git"
REPO_SLUG="studiopixelbloomcreations/Jarvis-5.0"
BRANCH="${JARVIS_SYNC_BRANCH:-master}"
QUIET=0  # kept for callers; every line is logged either way
MSG=""
for arg in "$@"; do
  case "$arg" in
    --from-hook) QUIET=1 ;;
    *) MSG="$arg" ;;
  esac
done
say() { printf '%s\n' "$*"; }

git rev-parse --git-dir >/dev/null 2>&1 || { echo "not a git repository"; exit 1; }

# --- identity and remote (re-applied every run: .git/config is not persisted in the workspace snapshot)
git config user.name  >/dev/null || git config user.name "J.A.R.V.I.S. Build Agent"
git config user.email >/dev/null || git config user.email "agent@jarvis.local"
KEY="$HOME/.ssh/jarvis_deploy"
if [ -n "${GITHUB_TOKEN:-}" ]; then
  PUSH_URL="https://x-access-token:${GITHUB_TOKEN}@github.com/${REPO_SLUG}.git"
elif [ -f "$KEY" ]; then
  PUSH_URL="git@github.com:${REPO_SLUG}.git"
  export GIT_SSH_COMMAND="ssh -i $KEY -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -o BatchMode=yes"
elif [ -n "${GCM:-}" ]; then
  : # already resolved below
else
  # Windows: the bundled git's default helper (helper-selector) is not a real command, so any
  # credential prompt becomes a silent hang. Prefer the installed Git Credential Manager,
  # which holds the stored github.com credential; never an interactive prompt.
  for candidate in "/c/Program Files/Git/ucrt64/bin/git-credential-manager.exe" "/c/Program Files/Git/mingw64/bin/git-credential-manager.exe"; do
    if [ -x "$candidate" ]; then GCM="$candidate"; break; fi
  done
  PUSH_URL="${REPO_URL_DEFAULT}"
fi
if git remote get-url origin >/dev/null 2>&1; then
  git remote set-url origin "${REPO_URL_DEFAULT}"
else
  git remote add origin "${REPO_URL_DEFAULT}"
fi

# --- commit anything pending
if [ -n "$(git status --porcelain)" ]; then
  git add -A || exit 1
  STAMP="$(date -u +'%Y-%m-%d %H:%M:%SZ')"
  git commit -q -m "${MSG:-chore(sync): workspace snapshot ${STAMP}}" || {
    say "commit failed"; exit 4; }
  say "committed: $(git log -1 --pretty=%s)"
else
  say "working tree clean"
fi

HEAD_SHA="$(git rev-parse HEAD)"
REMOTE_SHA="$(git ls-remote origin "refs/heads/${BRANCH}" 2>/dev/null | cut -f1)"
if [ -n "$REMOTE_SHA" ] && [ "$REMOTE_SHA" = "$HEAD_SHA" ]; then
  say "already up to date on ${BRANCH} (${HEAD_SHA:0:7})"
  exit 0
fi

say "pushing ${HEAD_SHA:0:7} to ${BRANCH} ..."
if [ -n "${GCM:-}" ] && [ "$PUSH_URL" = "$REPO_URL_DEFAULT" ]; then
  # Ask the credential manager for the stored github.com credential and push with it
  # directly: the token stays in memory, never on disk and never in .git/config.
  # Without a username hint GCM prompts to disambiguate between stored accounts and
  # hangs this script forever, so every query names a candidate explicitly.
  TOKEN=""
  for user in "x-access-token" "studiopixelbloomcreations"; do
    if [ -z "$TOKEN" ]; then
      TOKEN="$(printf 'protocol=https\nhost=github.com\nusername=%s\n' "$user" | "$GCM" --no-ui get 2>/dev/null | grep '^password=' | cut -d= -f2-)"
    fi
  done
  if [ -n "$TOKEN" ]; then
    PUSH_URL="https://x-access-token:${TOKEN}@github.com/${REPO_SLUG}.git"
  fi
  unset TOKEN
fi
PUSHED=""
for attempt in 1 2 3; do
  if OUT="$(GIT_TERMINAL_PROMPT=0 git push "$PUSH_URL" "HEAD:refs/heads/${BRANCH}" 2>&1)"; then
    PUSHED=1
    break
  fi
  # Transient transport failures ("unexpected disconnect while reading sideband packet")
  # do occur on this network: retry before giving up.
  say "push attempt ${attempt} failed: $(printf '%s' "$OUT" | tail -1)"
  sleep 4
done
if [ -n "$PUSHED" ]; then
  say "pushed to https://github.com/${REPO_SLUG}/tree/${BRANCH}"
  exit 0
fi

case "$OUT" in
  *"could not read Username"*|*"Authentication failed"*|*"Permission denied (publickey)"*|*"terminal prompts disabled"*)
    say "authentication required — see docs/GITHUB_SYNC.md"
    say "  option A: export GITHUB_TOKEN=<fine-grained PAT with Contents: read+write>"
    say "  option B: add ~/.ssh/jarvis_deploy.pub as a deploy key with write access"
    exit 3 ;;
  *)
    say "push rejected:"; printf '%s\n' "$OUT" | tail -5; exit 4 ;;
esac
