#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$(realpath "$0")")/.."
source scripts/update-policy.sh
command -v flock >/dev/null && command -v curl >/dev/null || { echo "flock and curl required." >&2; exit 1; }
mkdir -p runtime
chmod 700 runtime
exec 9>runtime/update.lock
flock -n 9 || { echo "Another update process is active." >&2; exit 1; }
remote=$(git remote get-url origin)
case "$remote" in
 https://github.com/AshokGfsd/quantflow-ai.git|https://github.com/AshokGfsd/quantflow-ai|git@github.com:AshokGfsd/quantflow-ai.git|ssh://git@github.com/AshokGfsd/quantflow-ai.git) ;;
 *) echo "Unexpected repository origin." >&2; exit 1;;
esac
git fetch --no-tags origin main
current=$(git rev-parse HEAD)
tip=$(git rev-parse FETCH_HEAD)
if [[ $# -eq 1 && "$1" == check ]]; then
  printf 'Installed commit: %s\nFetched main: %s\n' "$current" "$tip"
  if [[ "$current" == "$tip" ]]; then echo "No newer main commit."; else echo "Review CI and approve an exact release SHA before updating."; fi
  exit 0
fi
[[ $# -eq 5 && "$5" == "--approve-tested-release" ]] || { echo "Usage: update.sh ROLE TARGET_SHA OUTPUT.age AGE_RECIPIENT --approve-tested-release" >&2; exit 1; }
role=$1 target=$2 output=$(realpath -m "$3") recipient=$4
[[ "$role" == core || "$role" == ai ]] || exit 1
[[ "$recipient" =~ ^age1[0-9a-z]{50,100}$ ]] || exit 1
[[ ! -e "$output" && ! -L "$output" && -d "$(dirname "$output")" ]] || { echo "Backup output exists or directory missing." >&2; exit 1; }
[[ -f "runtime/$role/config.env" ]] || { echo "Role is not installed." >&2; exit 1; }
qf_update_policy "$current" "$target" "$tip"
[[ "$current" != "$target" ]] || { echo "Already at requested commit."; exit 0; }
command -v age >/dev/null || { echo "Install age first." >&2; exit 1; }
# Only one role per repository installation; do not change shared source under another live role.
if [[ "$role" == core && -f runtime/ai/config.env || "$role" == ai && -f runtime/core/config.env ]]; then
  echo "Both roles configured in one checkout; update separately on their intended servers." >&2; exit 1
fi
compose(){ docker compose --env-file "runtime/$role/config.env" -f "docker-compose.$role.yml" "$@"; }
service=core
[[ "$role" != ai ]] || service=gateway
journal=runtime/update-journal
printf 'role=%s\nprevious=%s\ntarget=%s\nbackup=%s\nstate=PREPARING\n' "$role" "$current" "$target" "$output" > "$journal"
failed(){
  trap - ERR
  compose stop "$service" >/dev/null 2>&1 || true
  printf 'state=FAILED_STOPPED\n' >> "$journal"
  qf_notify_update_failure "$role" "$target" "runtime/$role/config.env"
  echo "Update failed. Service stopped; database and volumes retained. Review $journal and use the encrypted backup for a fresh recovery if migration changed." >&2
  exit 1
}
trap failed ERR
if [[ "$role" == core ]]; then
  compose stop core
  bash scripts/backup-core.sh backup "$output" "$recipient"
else
  # Online SQLite snapshot before gateway stop. No automatic model changes.
  bash scripts/backup-ai.sh "$output" "$recipient"
  compose stop gateway
fi
[[ -s "$output" ]]
printf 'state=BACKUP_CREATED\n' >> "$journal"
git switch --detach "$target"
printf 'state=SOURCE_UPDATED\n' >> "$journal"
# Use the new role-specific installer. No destructive down -v or blind schema rollback.
bash deploy.sh "$role"
port=$(sed -n "s/^QF_$(echo "$role" | tr '[:lower:]' '[:upper:]')_PORT=//p" "runtime/$role/config.env")
if [[ "$role" == core ]]; then
  port=${port:-4000};path=/api/health
else
  port=${port:-8000};path=/health
fi
[[ "$port" =~ ^[0-9]{1,5}$ ]]
curl --fail --silent --show-error --max-time 10 "http://127.0.0.1:$port$path" >/dev/null
printf 'state=HEALTH_CHECK_PASSED\n' >> "$journal"
trap - ERR
echo "Updated $role to $target. Backup: $output. Review service health, credentials and paper state; automatic strategies require explicit rearm."
