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

# Best-effort Telegram alert for a failed update. Core is stopped at that point, so the
# script sends it itself, using the role's own config file. The token never appears in argv.
qf_notify_update_failure(){
  local role=$1 target=$2 config=$3 token chat
  [[ -f "$config" ]] || return 0
  token=$(sed -n 's/^QF_TELEGRAM_TOKEN=//p' "$config" | tail -n 1)
  chat=$(sed -n 's/^QF_TELEGRAM_CHAT_ID=//p' "$config" | tail -n 1)
  [[ "$token" =~ ^[0-9]{5,20}:[A-Za-z0-9_-]{20,100}$ && "$chat" =~ ^-?[1-9][0-9]{0,19}$ ]] || return 0
  [[ "$role" =~ ^(core|ai)$ && "$target" =~ ^[a-f0-9]{40}$ ]] || return 0
  local text="QuantFlow: ${role} update to ${target:0:12} failed; the service is stopped. Review runtime/update-journal on the server."
  printf 'url = "https://api.telegram.org/bot%s/sendMessage"\n' "$token" | curl --silent --show-error --max-time 10 --proto '=https' --max-redirs 0 -K - \
    -H 'Content-Type: application/json' \
    --data "{\"chat_id\":\"${chat}\",\"text\":\"${text}\",\"protect_content\":true}" >/dev/null || true
}
