#!/usr/bin/env bash
# Shared policy; caller provides trusted fetched main ref.
qf_update_policy(){
  local current=$1 target=$2 tip=$3
  [[ "$target" =~ ^[a-f0-9]{40}$ ]] || { echo "Specify an exact tested 40-character commit SHA." >&2; return 1; }
  [[ "$(git rev-parse --verify "$target^{commit}")" == "$target" ]] || return 1
  git merge-base --is-ancestor "$current" "$target" || { echo "Refusing non-fast-forward or downgrade." >&2; return 1; }
  git merge-base --is-ancestor "$target" "$tip" || { echo "Target is not on fetched main history." >&2; return 1; }
  [[ -z "$(git status --porcelain --untracked-files=normal)" ]] || { echo "Refusing dirty source tree." >&2; return 1; }
}
