#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$(realpath "$0")")/.."
command -v age >/dev/null && command -v python3 >/dev/null || { echo 'Install age and Python 3.' >&2; exit 1; }
[[ $# -ge 1 ]] || exit 1
action=$1; shift
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
case "$action" in
 verify)
  [[ $# -eq 2 ]] || exit 1
  [[ -f "$1" && -f "$2" ]] || exit 1
  [[ $(stat -c %s "$1") -le 17039360 ]] || exit 1
  age --decrypt -i "$2" -o "$stage/backup.tar" "$1"
  mkdir -m 700 "$stage/payload"
  python3 services/ai-intelligence/recovery.py "$stage/backup.tar" "$stage/payload"
  echo 'AI configuration and pairing SQLite backup verified.';;
 restore-new)
  [[ $# -eq 3 && "$3" == '--confirm-new-instance' ]] || { echo 'Usage: restore-ai BACKUP.age IDENTITY --confirm-new-instance' >&2; exit 1; }
  [[ ! -e runtime/ai/config.env && ! -L runtime/ai/config.env ]] || { echo 'Existing AI configuration refused.' >&2; exit 1; }
  [[ -z "$(docker volume ls -q --filter label=com.docker.compose.project=quantflow-ai)" && -z "$(docker ps -aq --filter label=com.docker.compose.project=quantflow-ai)" ]] || { echo 'Existing AI containers or volumes refused.' >&2; exit 1; }
  [[ -f "$1" && -f "$2" && $(stat -c %s "$1") -le 17039360 ]] || exit 1
  age --decrypt -i "$2" -o "$stage/backup.tar" "$1"
  mkdir -m 700 "$stage/payload"
  python3 services/ai-intelligence/recovery.py "$stage/backup.tar" "$stage/payload" --reset-pairing
  mkdir -p runtime/ai
  chmod 700 runtime runtime/ai
  (set -o noclobber; cat "$stage/payload/config.env" > runtime/ai/config.env)
  ai(){ docker compose --env-file runtime/ai/config.env -f docker-compose.ai.yml "$@"; }
  ai build gateway
  ai up -d --wait --wait-timeout 180 ollama
  # Initialize the fresh named volume as the gateway user, never publish it.
  ai run --rm --no-deps -T gateway python -c 'import os,sys; p=os.environ["QF_AI_STATE_FILE"]; fd=os.open(p,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600); f=os.fdopen(fd,"wb"); f.write(sys.stdin.buffer.read()); f.close()' < "$stage/payload/pairing.sqlite"
  ai up -d --wait --wait-timeout 240 gateway
  echo 'AI configuration restored. Pairing revoked for safety: issue a new code, re-pair Core, then provision model weights separately.';;
 *) echo 'Supported operations: verify, restore-new' >&2; exit 1;;
esac
