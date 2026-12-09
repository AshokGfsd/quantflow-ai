#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$(realpath "$0")")/.."
command -v age >/dev/null || { echo "Install age first." >&2; exit 1; }
[[ $# -eq 2 && "$2" =~ ^age1[0-9a-z]{50,100}$ ]] || { echo "Usage: backup-ai.sh OUTPUT.age AGE_RECIPIENT" >&2; exit 1; }
output=$(realpath -m "$1")
[[ ! -e "$output" && ! -L "$output" && -d "$(dirname "$output")" ]] || exit 1
tmp=$(mktemp -d)
outtmp=''
cleanup(){ rm -rf "$tmp"; if [[ -n "$outtmp" ]]; then rm -f "$outtmp"; fi; }
trap cleanup EXIT
cp runtime/ai/config.env "$tmp/config.env"
docker compose --env-file runtime/ai/config.env -f docker-compose.ai.yml exec -T gateway python -c 'import os,sqlite3,tempfile,sys;fd,path=tempfile.mkstemp();os.close(fd);source=sqlite3.connect(os.environ["QF_AI_STATE_FILE"]);dest=sqlite3.connect(path);source.backup(dest);result=dest.execute("PRAGMA integrity_check").fetchone();dest.close();source.close();assert result==("ok",);sys.stdout.buffer.write(open(path,"rb").read());os.unlink(path)' > "$tmp/pairing.sqlite"
[[ -s "$tmp/pairing.sqlite" ]] || exit 1
outtmp=$(mktemp "$(dirname "$output")/.quantflow-ai-backup.XXXXXX")
tar -C "$tmp" -cf - config.env pairing.sqlite | age -r "$2" -o "$outtmp"
ln "$outtmp" "$output"
echo "Encrypted AI pairing/config backup written to $output. Model files are excluded."
