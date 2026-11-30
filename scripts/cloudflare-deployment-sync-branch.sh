#!/usr/bin/env bash
set -euo pipefail

branch_prefix="ops/cloudflare-deployment-sync"
record="docs/deployments/cloudflare-latest.json"

case "${1:-}" in
  prepare)
    : "${GITHUB_OUTPUT:?GITHUB_OUTPUT must point to a writable file}"
    : "${GITHUB_RUN_ID:?GITHUB_RUN_ID must be set}"
    branch="${branch_prefix}-${GITHUB_RUN_ID}"
    git fetch origin "+refs/heads/main:refs/remotes/origin/main"
    git switch --create "${branch}" --track origin/main
    ;;
  persist)
    : "${GITHUB_OUTPUT:?GITHUB_OUTPUT must point to a writable file}"
    : "${GITHUB_RUN_ID:?GITHUB_RUN_ID must be set}"
    branch="${branch_prefix}-${GITHUB_RUN_ID}"
    if ! git diff --quiet -- "$record"; then
      git config user.name "github-actions[bot]"
      git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
      git add -- "$record"
      git commit -m "ops: record Cloudflare deployment status"
      git push --set-upstream origin "HEAD:refs/heads/${branch}"
      echo "updated=true" >> "$GITHUB_OUTPUT"
    else
      echo "updated=false" >> "$GITHUB_OUTPUT"
    fi
    ;;
  *)
    echo "Usage: $0 {prepare|persist}" >&2
    exit 2
    ;;
esac
