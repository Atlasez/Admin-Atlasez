#!/usr/bin/env bash
set -euo pipefail

branch_prefix="ops/cloudflare-deployment-sync"
record="docs/deployments/cloudflare-latest.json"

configure_git_identity() {
  git config --local user.name "github-actions[bot]"
  git config --local user.email "41898282+github-actions[bot]@users.noreply.github.com"
}

case "${1:-}" in
  prepare)
    : "${GITHUB_OUTPUT:?GITHUB_OUTPUT must point to a writable file}"
    : "${GITHUB_RUN_ID:?GITHUB_RUN_ID must be set}"
    branch="${SYNC_BRANCH:-${branch_prefix}-${GITHUB_RUN_ID}}"
    case "$branch" in
      "${branch_prefix}-"*) ;;
      *) echo "Refusing non-audit branch: ${branch}" >&2; exit 1 ;;
    esac
    configure_git_identity
    git fetch origin "+refs/heads/main:refs/remotes/origin/main"
    if git ls-remote --exit-code --heads origin "refs/heads/${branch}" >/dev/null; then
      git fetch origin "+refs/heads/${branch}:refs/remotes/origin/${branch}"
      git switch --create "${branch}" --track "origin/${branch}"

      unexpected_files="$(git diff --name-only origin/main...HEAD | grep -Fvx "$record" || true)"
      if [[ -n "$unexpected_files" ]]; then
        echo "Refusing to update an audit PR containing non-audit changes:" >&2
        echo "$unexpected_files" >&2
        exit 1
      fi

      if ! git merge --no-edit origin/main; then
        unmerged_files="$(git diff --name-only --diff-filter=U)"
        if [[ "$unmerged_files" != "$record" ]]; then
          git merge --abort
          echo "Refusing to resolve a non-audit merge conflict." >&2
          exit 1
        fi
        git checkout origin/main -- "$record"
        git add -- "$record"
        GIT_EDITOR=true git merge --continue
      fi

      unexpected_files="$(git diff --name-only origin/main...HEAD | grep -Fvx "$record" || true)"
      if [[ -n "$unexpected_files" ]]; then
        echo "The refreshed audit PR contains non-audit changes:" >&2
        echo "$unexpected_files" >&2
        exit 1
      fi
      echo "branch=${branch}" >> "$GITHUB_OUTPUT"
      echo "existing_branch=true" >> "$GITHUB_OUTPUT"
    else
      git switch --create "${branch}" --track origin/main
      echo "branch=${branch}" >> "$GITHUB_OUTPUT"
      echo "existing_branch=false" >> "$GITHUB_OUTPUT"
    fi
    ;;
  persist)
    : "${GITHUB_OUTPUT:?GITHUB_OUTPUT must point to a writable file}"
    : "${GITHUB_RUN_ID:?GITHUB_RUN_ID must be set}"
    branch="${SYNC_BRANCH:-${branch_prefix}-${GITHUB_RUN_ID}}"
    if ! git diff --quiet -- "$record"; then
      configure_git_identity
      git add -- "$record"
      git commit -m "ops: record Cloudflare deployment status"
    fi

    unexpected_files="$(git diff --name-only origin/main...HEAD | grep -Fvx "$record" || true)"
    if [[ -n "$unexpected_files" ]]; then
      echo "Refusing to push an audit branch containing non-audit changes:" >&2
      echo "$unexpected_files" >&2
      exit 1
    fi

    if git diff --quiet origin/main HEAD -- "$record"; then
      echo "matches_main=true" >> "$GITHUB_OUTPUT"
      echo "updated=false" >> "$GITHUB_OUTPUT"
      exit 0
    fi
    echo "matches_main=false" >> "$GITHUB_OUTPUT"

    if git show-ref --verify --quiet "refs/remotes/origin/${branch}"; then
      remote_sha="$(git rev-parse "refs/remotes/origin/${branch}")"
      if [[ "$(git rev-parse HEAD)" == "$remote_sha" ]]; then
        echo "updated=false" >> "$GITHUB_OUTPUT"
        exit 0
      fi
    elif [[ "$(git rev-parse HEAD)" == "$(git rev-parse origin/main)" ]]; then
      echo "updated=false" >> "$GITHUB_OUTPUT"
      exit 0
    fi

    git push --set-upstream origin "HEAD:refs/heads/${branch}"
    echo "updated=true" >> "$GITHUB_OUTPUT"
    ;;
  *)
    echo "Usage: $0 {prepare|persist}" >&2
    exit 2
    ;;
esac
