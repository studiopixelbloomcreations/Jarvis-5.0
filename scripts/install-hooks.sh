#!/usr/bin/env bash
# Installs the auto-sync hook into the current clone.
set -euo pipefail
cd "$(dirname "$0")/.."
git rev-parse --git-dir >/dev/null
cp scripts/git-hooks/post-commit "$(git rev-parse --git-dir)/hooks/post-commit"
chmod +x "$(git rev-parse --git-dir)/hooks/post-commit"
echo "installed post-commit auto-sync hook"
