#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$(realpath "$0")")/.."
command -v age >/dev/null && command -v flock >/dev/null || { echo 'Install age and flock.' >&2; exit 1; }
[[ -f runtime/ai/config.env && $# -ge 1 ]] || exit 1
exec 9>runtime/ai/research-recovery.lock
flock -n 9 || { echo 'Research recovery already running.' >&2; exit 1; }
ai(){ docker compose --env-file runtime/ai/config.env -f docker-compose.ai.yml --profile research "$@"; }
[[ -z "$(ai ps -q --status running research)" ]] || { echo 'Stop research worker before offline recovery.' >&2; exit 1; }
action=$1;shift
case "$action" in
 backup)
  [[ $# -eq 2 && "$2" =~ ^age1[0-9a-z]{50,100}$ ]] || exit 1
  output=$(realpath -m "$1")
  [[ ! -e "$output" && ! -L "$output" && -d "$(dirname "$output")" ]] || exit 1
  [[ -n "$(docker volume ls -q --filter label=com.docker.compose.project=quantflow-ai --filter label=com.docker.compose.volume=research_state)" ]] || { echo 'Research volume missing.' >&2; exit 1; }
  tmp=$(mktemp "$(dirname "$output")/.qf-research.XXXXXX")
  trap 'rm -f "$tmp"' EXIT
  ai run --rm --no-deps -T research python recovery.py export | age -r "$2" -o "$tmp"
  ln "$tmp" "$output"
  echo 'Encrypted research backup created. Model approval excluded.';;
 verify|restore)
  if [[ "$action" == restore ]]; then
   [[ $# -eq 3 && "$3" == '--confirm-empty-research-volume' ]] || exit 1
  else [[ $# -eq 2 ]] || exit 1
  fi
  [[ -f "$1" && -f "$2" && $(stat -c %s "$1") -le 1075838976 ]] || exit 1
  # Finish authenticated decryption before passing any plaintext to the recovery process.
  stage=$(mktemp -d)
  trap 'rm -rf "$stage"' EXIT
  age --decrypt -i "$2" -o "$stage/payload.tar" "$1"
  ai run --rm --no-deps -T research python recovery.py "$action" < "$stage/payload.tar"
  echo "Research $action completed; no model approved or worker started.";;
 *) echo 'Use backup, verify, restore.' >&2;exit 1;;
esac
