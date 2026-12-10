#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$(realpath "$0")")/.."
[[ $# -eq 3 && "$3" == '--confirm-maintenance' && "$2" =~ ^age1[0-9a-z]{50,100}$ ]] || { echo 'Usage: rotate-db-tls BACKUP.age AGE_RECIPIENT --confirm-maintenance' >&2; exit 1; }
for cmd in age openssl flock curl python3; do command -v "$cmd" >/dev/null || { echo "Missing $cmd" >&2; exit 1; }; done
[[ -f runtime/core/config.env && -d runtime/core/tls && ! -L runtime/core/tls ]] || { echo 'Core not installed.' >&2; exit 1; }
exec 9>runtime/update.lock
flock -n 9 || { echo 'Update or rotation already running.' >&2; exit 1; }
output=$(realpath -m "$1")
[[ ! -e "$output" && ! -L "$output" && -d "$(dirname "$output")" ]] || exit 1
for f in ca.pem server-cert.pem server-key.pem; do [[ -f "runtime/core/tls/$f" && ! -L "runtime/core/tls/$f" ]] || exit 1; done
core(){ docker compose --env-file runtime/core/config.env -f docker-compose.core.yml "$@"; }
[[ -n "$(core ps -q --status running mysql)" && -n "$(core ps -q --status running core)" ]] || { echo 'Require running MySQL and Core.' >&2; exit 1; }
port=$(sed -n 's/^QF_CORE_PORT=//p' runtime/core/config.env);port=${port:-4000}
[[ "$port" =~ ^[0-9]{1,5}$ ]] || exit 1
stage=$(mktemp -d runtime/core/.tls-rotation.XXXXXX)
journal=runtime/core/tls-rotation-journal
started=0
success=0
cleanup(){
  if [[ "$success" == 1 || "$started" == 0 ]]; then rm -rf "$stage"; return; fi
  core stop core >/dev/null 2>&1 || true
  printf 'state=FAILED_CORE_STOPPED\n' >> "$journal"
  echo "Rotation failed; Core stopped. Existing database volume retained. Inspect $journal and the private staging directory $stage. Do not delete volumes." >&2
}
trap cleanup EXIT
mkdir -m 700 "$stage/new"
bash scripts/generate-db-tls.sh "$stage/new"
oldfinger=$(openssl x509 -in runtime/core/tls/server-cert.pem -noout -fingerprint -sha256)
newfinger=$(openssl x509 -in "$stage/new/server-cert.pem" -noout -fingerprint -sha256)
[[ "$oldfinger" != "$newfinger" ]]
printf 'state=PREPARED\nbackup=%s\nold=%s\nnew=%s\n' "$output" "$oldfinger" "$newfinger" > "$journal"
started=1
core stop core
bash scripts/backup-core.sh backup "$output" "$2"
[[ -s "$output" ]]
printf 'state=BACKUP_CREATED\n' >> "$journal"
core stop mysql
mv runtime/core/tls "$stage/old"
mv "$stage/new" runtime/core/tls
printf 'state=CERTIFICATES_REPLACED\n' >> "$journal"
# Refresh existing named TLS volume through the existing root-only init service.
core run --rm --no-deps -T tls-init
core up -d --no-deps --force-recreate --wait --wait-timeout 180 mysql
# Recreate Core so its CA bind mount cannot retain an old inode.
core up -d --no-deps --force-recreate --wait --wait-timeout 180 core
curl --fail --silent --show-error --max-time 10 "http://127.0.0.1:$port/api/ready" | python3 -c 'import sys,json; assert json.load(sys.stdin)=={"ready":True,"mode":"PAPER","liveExecution":False}'
bash deploy.sh verify-core
printf 'state=VERIFIED\n' >> "$journal"
success=1
echo 'Database TLS rotation verified. Existing data and encrypted pre-rotation backup retained. Recheck paper state and explicitly rearm automation.'
