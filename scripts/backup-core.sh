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
core(){ docker compose --env-file runtime/core/config.env -f docker-compose.core.yml "$@"; }
files=(config.env ca.pem server-cert.pem server-key.pem database.sql)
validate_archive(){
  local archive=$1 identity=$2
  [[ -f "$archive" && -f "$identity" ]] || { echo "Missing backup or identity." >&2; exit 1; }
  age --decrypt -i "$identity" -o "$tmp/backup.tar" "$archive"
  printf '%s\n' "${files[@]}" | sort > "$tmp/expected"
  tar -tf "$tmp/backup.tar" | sort > "$tmp/actual"
  cmp -s "$tmp/expected" "$tmp/actual" || { echo "Unexpected archive entries." >&2; exit 1; }
  for file in "${files[@]}"; do tar -xOf "$tmp/backup.tar" "$file" > "$tmp/$file"; [[ -s "$tmp/$file" ]] || exit 1; done
  # Restore accepts only the exact simple installer-generated dotenv keys.
  python3 - "$tmp/config.env" <<'PY'
import re, sys
keys={"QF_ORIGIN","QF_AI_ORIGIN","QF_PASSWORD_HASH","QF_DB_ROOT_PASSWORD","QF_DB_PASSWORD","QF_DB_RUNTIME_PASSWORD","QF_REDIS_PASSWORD","QF_AI_ENCRYPTION_KEY","QF_BROKER_ENCRYPTION_KEY","QF_CORE_PORT"}
seen={}
for line in open(sys.argv[1],encoding="utf8"):
    k,sep,v=line.rstrip("\n").partition("=")
    if not sep or k not in keys|{"QF_TELEGRAM_TOKEN","QF_TELEGRAM_CHAT_ID","QF_TOTP_SECRET"} or k in seen: raise SystemExit("Invalid backup configuration")
    seen[k]=v
if not keys.issubset(seen): raise SystemExit("Missing backup configuration")
for k,v in seen.items():
    if k in ("QF_ORIGIN","QF_AI_ORIGIN"):
        if not (re.fullmatch(r"https://[A-Za-z0-9.-]+(?::[0-9]{1,5})?",v) or k=="QF_ORIGIN" and v=="http://127.0.0.1:4000" or k=="QF_AI_ORIGIN" and not v): raise SystemExit("Invalid origin")
    elif k=="QF_TOTP_SECRET":
        if not re.fullmatch(r"[A-Z2-7]{32}",v): raise SystemExit("Invalid TOTP secret")
    elif k=="QF_TELEGRAM_TOKEN":
        if not re.fullmatch(r"[0-9]{5,20}:[A-Za-z0-9_-]{20,100}",v): raise SystemExit("Invalid Telegram token")
    elif k=="QF_TELEGRAM_CHAT_ID":
        if not re.fullmatch(r"-?[1-9][0-9]{0,19}",v): raise SystemExit("Invalid Telegram destination")
    elif k=="QF_PASSWORD_HASH":
        if not re.fullmatch(r"[a-f0-9]{32}:[a-f0-9]{128}",v): raise SystemExit("Invalid hash")
    elif k=="QF_CORE_PORT":
        if not v.isdigit() or not 1<=int(v)<=65535: raise SystemExit("Invalid port")
    elif not re.fullmatch(r"[a-f0-9]{64}",v): raise SystemExit("Invalid key")
PY
  openssl verify -CAfile "$tmp/ca.pem" "$tmp/server-cert.pem" >/dev/null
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
  [[ -s "$tmp/database.sql" ]] || exit 1
  outtmp=$(mktemp "$(dirname "$output")/.quantflow-backup.XXXXXX")
  tar -C "$tmp" -cf - "${files[@]}" | age -r "$2" -o "$outtmp"
  ln "$outtmp" "$output"
  echo "Encrypted backup written to $output";;
 verify)
  [[ $# -eq 2 ]] || exit 1
  validate_archive "$1" "$2"
  echo "Archive and configuration validated; no database restore attempted.";;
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
