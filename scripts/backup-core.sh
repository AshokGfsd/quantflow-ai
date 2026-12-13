#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$(realpath "$0")")/.."
command -v age >/dev/null || { echo "Install age encryption tool first." >&2; exit 1; }
[[ $# -ge 1 ]] || exit 1
command=$1; shift
tmp=$(mktemp -d)
outtmp=''
cleanup(){ rm -rf "$tmp"; if [[ -n "$outtmp" ]]; then rm -f "$outtmp"; fi; }
trap cleanup EXIT
# Records a backup or verification in the dashboard's backup history. Only a sanitised file name,
# the size and the SHA-256 leave this script; a failure here never fails the backup itself.
record(){
  local action=$1 file=$2 name size sum
  name=$(basename "$file"); name=$(printf '%s' "$name" | tr -c 'A-Za-z0-9._-' '_' | cut -c1-200)
  size=$(stat -c %s "$file"); sum=$(sha256sum "$file" | cut -d' ' -f1)
  [[ "$size" =~ ^[0-9]+$ && "$sum" =~ ^[0-9a-f]{64}$ ]] || return 0
  core exec -T -e QF_ACTION="$action" -e QF_NAME="$name" -e QF_SIZE="$size" -e QF_SUM="$sum" mysql sh -ec 'export MYSQL_PWD="$MYSQL_ROOT_PASSWORD"; exec mysql --protocol=socket -uroot quantflow -e "INSERT INTO backup_records (kind,action,file_name,size_bytes,sha256) VALUES (\"CORE\",\"$QF_ACTION\",\"$QF_NAME\",$QF_SIZE,\"$QF_SUM\")"' >/dev/null 2>&1 \
    && echo "Recorded in the dashboard backup history." || echo "Note: could not record this in the dashboard backup history."
}
core(){ docker compose --env-file runtime/core/config.env -f docker-compose.core.yml "$@"; }
files=(config.env ca.pem server-cert.pem server-key.pem database.sql)
validate_archive(){
  local archive=$1 identity=$2
  [[ -f "$archive" && -f "$identity" ]] || { echo "Missing backup or identity." >&2; exit 1; }
  [[ $(stat -c %s "$archive") -le 1075838976 ]] || { echo 'Backup exceeds size limit.' >&2; exit 1; }
  age --decrypt -i "$identity" -o "$tmp/backup.tar" "$archive"
  mkdir -m 700 "$tmp/payload"
  python3 scripts/core_backup.py "$tmp/backup.tar" "$tmp/payload"
  for file in "${files[@]}"; do mv "$tmp/payload/$file" "$tmp/$file"; done
  openssl verify -purpose sslserver -verify_hostname mysql -CAfile "$tmp/ca.pem" "$tmp/server-cert.pem" >/dev/null
  cmp -s <(openssl x509 -in "$tmp/server-cert.pem" -pubkey -noout) <(openssl pkey -in "$tmp/server-key.pem" -pubout) || { echo "TLS key mismatch." >&2; exit 1; }
}
case "$command" in
 backup)
  [[ $# -eq 2 && "$2" =~ ^age1[0-9a-z]{50,100}$ ]] || { echo "Usage: backup-core.sh backup OUTPUT.age AGE_RECIPIENT" >&2; exit 1; }
  output=$(realpath -m "$1")
  [[ ! -e "$output" && ! -L "$output" && -d "$(dirname "$output")" ]] || { echo "Output already exists or parent missing." >&2; exit 1; }
  cp runtime/core/config.env "$tmp/config.env"
  for file in ca.pem server-cert.pem server-key.pem; do cp "runtime/core/tls/$file" "$tmp/$file"; done
  core exec -T mysql sh -ec 'export MYSQL_PWD="$MYSQL_ROOT_PASSWORD"; exec mysqldump --protocol=socket -uroot --single-transaction --quick --no-tablespaces --set-gtid-purged=OFF --skip-add-drop-table quantflow' > "$tmp/database.sql"
  [[ -s "$tmp/database.sql" && $(stat -c %s "$tmp/database.sql") -le 1073741824 ]] || { echo "Database dump empty or exceeds 1 GiB backup limit." >&2; exit 1; }
  python3 -c 'import sys;from scripts.core_backup import validate_config;from pathlib import Path;validate_config(Path(sys.argv[1]).read_bytes())' "$tmp/config.env"
  outtmp=$(mktemp "$(dirname "$output")/.quantflow-backup.XXXXXX")
  tar -C "$tmp" -cf - "${files[@]}" | age -r "$2" -o "$outtmp"
  ln "$outtmp" "$output"
  echo "Encrypted backup written to $output"
  record BACKUP "$output";;
 verify)
  [[ $# -eq 2 ]] || exit 1
  validate_archive "$1" "$2"
  echo "Archive and configuration validated; no database restore attempted."
  if core ps --status running -q mysql 2>/dev/null | grep -q .; then record VERIFY "$1"; fi;;
 restore-new)
  [[ $# -eq 3 && "$3" == "--confirm-new-instance" ]] || { echo "Usage: backup-core.sh restore-new BACKUP.age IDENTITY --confirm-new-instance" >&2; exit 1; }
  [[ ! -e runtime/core/config.env && ! -e runtime/core/tls ]] || { echo "Restore requires a fresh instance; existing configuration refused." >&2; exit 1; }
  [[ -z "$(docker volume ls -q --filter label=com.docker.compose.project=quantflow-core)" && -z "$(docker ps -aq --filter label=com.docker.compose.project=quantflow-core)" ]] || { echo "Existing database volumes or containers refused." >&2; exit 1; }
  validate_archive "$1" "$2"
  mkdir -p runtime/core/tls
  chmod 700 runtime/core runtime/core/tls
  install -m 600 "$tmp/config.env" runtime/core/config.env
  install -m 644 "$tmp/ca.pem" runtime/core/tls/ca.pem
  install -m 644 "$tmp/server-cert.pem" runtime/core/tls/server-cert.pem
  install -m 600 "$tmp/server-key.pem" runtime/core/tls/server-key.pem
  core up -d --wait --wait-timeout 180 mysql
  core exec -T mysql sh -ec 'export MYSQL_PWD="$MYSQL_ROOT_PASSWORD"; exec mysql --protocol=socket -uroot quantflow' < "$tmp/database.sql"
  core up -d --build --wait --wait-timeout 240
  echo "Fresh-instance restore completed. Sessions are not restored; verify balances, strategies and broker authorization before use.";;
 *) echo "Supported operations: backup, verify, restore-new" >&2; exit 1;;
esac
