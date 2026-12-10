#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$(realpath "$0")")"
command -v docker >/dev/null || { echo "Docker Engine with Compose v2 is required. Install via official Debian/Linux instructions first." >&2; exit 1; }
docker info >/dev/null || { echo "Docker unavailable to this user." >&2; exit 1; }
docker compose version >/dev/null
command -v openssl >/dev/null || { echo "OpenSSL is required." >&2; exit 1; }
mkdir -p runtime/core runtime/ai
chmod 700 runtime runtime/core runtime/ai
core() { docker compose --env-file runtime/core/config.env -f docker-compose.core.yml "$@"; }
ai() { docker compose --env-file runtime/ai/config.env -f docker-compose.ai.yml "$@"; }
preflight(){
  local disk ram
  disk=$(df -Pk . | awk 'NR==2 {print $4}')
  ram=$(awk '/MemTotal:/ {print $2}' /proc/meminfo)
  [[ "$disk" -ge 4194304 && "$ram" -ge 2097152 ]] || { echo "Need at least 4 GiB free disk and 2 GiB RAM for installation." >&2; exit 1; }
  echo "Detected $(uname -m), $(nproc) CPUs, $((ram/1024)) MiB RAM, $((disk/1024)) MiB free disk."
}
read_origin(){
  local prompt=$1 value
  read -r -p "$prompt" value
  [[ "$value" =~ ^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?$ || "$value" == "http://127.0.0.1:4000" || -z "$value" ]] || { echo "Use a bare HTTPS origin without path." >&2; return 1; }
  printf '%s' "$value"
}
certs(){
  local dir=runtime/core/tls
  mkdir -p "$dir"
  chmod 700 "$dir"
  if [[ -f "$dir/ca.pem" && -f "$dir/server-cert.pem" && -f "$dir/server-key.pem" ]]; then return; fi
  if [[ -e "$dir/ca.pem" || -e "$dir/server-cert.pem" || -e "$dir/server-key.pem" ]]; then echo "Incomplete TLS directory; restore it before proceeding." >&2; exit 1; fi
  local temp
  temp=$(mktemp -d "$dir/.generate.XXXXXX")
  openssl req -x509 -newkey rsa:3072 -nodes -days 730 -keyout "$temp/ca.key" -out "$temp/ca.pem" -subj "/CN=QuantFlow local database CA" -addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign,cRLSign" >/dev/null 2>&1
  openssl req -newkey rsa:2048 -nodes -keyout "$temp/server-key.pem" -out "$temp/server.csr" -subj "/CN=mysql" >/dev/null 2>&1
  printf 'subjectAltName=DNS:mysql\nbasicConstraints=CA:FALSE\nextendedKeyUsage=serverAuth\nkeyUsage=digitalSignature,keyEncipherment\n' > "$temp/extensions"
  openssl x509 -req -in "$temp/server.csr" -CA "$temp/ca.pem" -CAkey "$temp/ca.key" -CAcreateserial -out "$temp/server-cert.pem" -days 365 -sha256 -extfile "$temp/extensions" >/dev/null 2>&1
  mv "$temp/ca.pem" "$temp/server-key.pem" "$temp/server-cert.pem" "$dir/"
  chmod 644 "$dir/ca.pem" "$dir/server-cert.pem"
  chmod 600 "$dir/server-key.pem"
  rm -rf "$temp"
}
install_core(){
  preflight
  if [[ ! -f runtime/core/config.env ]]; then
    local origin ai_origin password confirm hash
    origin=$(read_origin "Trading Core HTTPS origin (blank for local): ")
    origin=${origin:-http://127.0.0.1:4000}
    ai_origin=$(read_origin "AI server HTTPS origin (optional): ")
    [[ "$ai_origin" != http:* ]] || { echo "AI origin must be HTTPS." >&2; exit 1; }
    read -r -s -p "Admin password (at least 16 characters): " password; echo
    read -r -s -p "Confirm password: " confirm; echo
    [[ "$password" == "$confirm" && ${#password} -ge 16 && ${#password} -le 128 ]] || { echo "Password mismatch or invalid length." >&2; exit 1; }
    hash=$(printf '%s' "$password" | docker run --rm -i node:22-bookworm-slim node --input-type=module -e 'import {scryptSync,randomBytes} from "node:crypto";let p="";for await(const c of process.stdin)p+=c;if(Buffer.byteLength(p)>256)process.exit(1);const s=randomBytes(16);console.log(s.toString("hex")+":"+scryptSync(p,s,64,{N:32768,r:8,p:1,maxmem:67108864}).toString("hex"))')
    unset password confirm
    local tmp
    tmp=$(mktemp runtime/core/config.XXXXXX)
    {
      printf 'QF_ORIGIN=%s\nQF_AI_ORIGIN=%s\nQF_PASSWORD_HASH=%s\n' "$origin" "$ai_origin" "$hash"
      for key in QF_DB_ROOT_PASSWORD QF_DB_PASSWORD QF_DB_RUNTIME_PASSWORD QF_REDIS_PASSWORD QF_AI_ENCRYPTION_KEY QF_BROKER_ENCRYPTION_KEY; do printf '%s=%s\n' "$key" "$(openssl rand -hex 32)"; done
      printf 'QF_CORE_PORT=4000\n'
    } > "$tmp"
    mv "$tmp" runtime/core/config.env
  fi
  if ! grep -q '^QF_BROKER_ENCRYPTION_KEY=' runtime/core/config.env; then printf 'QF_BROKER_ENCRYPTION_KEY=%s\n' "$(openssl rand -hex 32)" >> runtime/core/config.env; fi
  certs
  core config --quiet
  core up -d --build --wait --wait-timeout 240
  core ps
  echo "Core listening on host loopback. Configure and verify HTTPS reverse proxy before any public exposure."
}
install_ai(){
  preflight
  if [[ ! -f runtime/ai/config.env ]]; then
    local models
    read -r -p "Allowed Ollama model tag(s), comma separated: " models
    [[ "$models" =~ ^[A-Za-z0-9][A-Za-z0-9_./:-]*(,[A-Za-z0-9][A-Za-z0-9_./:-]*)*$ ]] || { echo "Invalid model list." >&2; exit 1; }
    printf 'QF_AI_MODELS=%s\nQF_AI_PORT=8000\n' "$models" > runtime/ai/config.env
  fi
  ai config --quiet
  ai up -d --build --wait --wait-timeout 240
  ai ps
  echo "Gateway listening on host loopback. Models are not downloaded automatically."
  echo "To download an approved model: ./deploy.sh model-pull <tag>"
  echo "To issue a one-time pairing code: ./deploy.sh pair-code"
}
if [[ $# -eq 0 ]]; then
  echo "QuantFlow AI — private paper/research installer"
  echo "1. Trading Core   2. AI Intelligence   3. Diagnostics"
  read -r -p "Choose: " option
  case "$option" in 1) set -- core;; 2) set -- ai;; 3) set -- diagnostics;; *) exit 1;; esac
fi
case "$1" in
  core) install_core;;
  ai) install_ai;;
  research-enable) [[ -f runtime/ai/config.env ]] || { echo 'Install AI role first.' >&2; exit 1; }; preflight; [[ -z "$(ai --profile sentiment ps -q --status running sentiment)" ]] || { echo 'Stop sentiment worker before enabling research.' >&2; exit 1; }; ai --profile research up -d --build --wait --wait-timeout 240 research;;
  sentiment-enable)
    [[ -f runtime/ai/config.env && -f runtime/ai/finbert/model.safetensors && -f runtime/ai/finbert/config.json ]] || { echo 'Install AI role and provision trusted local FinBERT safetensors/config first.' >&2; exit 1; }
    preflight
    [[ -z "$(ai --profile research ps -q --status running research)" ]] || { echo 'Stop research worker before enabling sentiment.' >&2; exit 1; }
    [[ $(df -Pk . | awk 'NR==2 {print $4}') -ge 6291456 ]] || { echo 'Need at least 6 GiB free for optional CPU inference image.' >&2; exit 1; }
    ai --profile sentiment up -d --build --wait --wait-timeout 240 sentiment;;
  sentiment-disable) ai --profile sentiment stop sentiment;;
  research-disable) ai --profile research stop research;;
  pair-code) ai exec -T gateway python pairing.py issue;;
  revoke) ai exec -T gateway python pairing.py revoke;;
  model-pull)
    [[ $# -eq 2 && "$2" =~ ^[A-Za-z0-9][A-Za-z0-9_./:-]{0,127}$ ]] || exit 1
    allowed=$(sed -n 's/^QF_AI_MODELS=//p' runtime/ai/config.env)
    [[ ",$allowed," == *",$2,"* ]] || { echo "Model not in configured allowlist." >&2; exit 1; }
    [[ $(df -Pk . | awk 'NR==2 {print $4}') -ge 5242880 ]] || { echo "Need at least 5 GiB free disk; check model size." >&2; exit 1; }
    ai exec ollama ollama pull "$2";;
  check-update) exec bash scripts/update.sh check;;
  update-core|update-ai)
    role=${1#update-}; shift; exec bash scripts/update.sh "$role" "$@";;
  backup-research|verify-research-backup|restore-research)
    case "$1" in backup-research) action=backup;; verify-research-backup) action=verify;; restore-research) action=restore;; esac
    shift; exec bash scripts/research-recovery.sh "$action" "$@";;
  backup-ai) shift; exec bash scripts/backup-ai.sh "$@";;
  verify-ai-backup|restore-ai)
    action=verify; [[ "$1" != restore-ai ]] || action=restore-new
    shift; exec bash scripts/restore-ai.sh "$action" "$@";;
  backup-core|verify-backup|restore-core)
    case "$1" in backup-core) action=backup;; verify-backup) action=verify;; restore-core) action=restore-new;; esac
    shift; exec bash scripts/backup-core.sh "$action" "$@";;
  verify-core|verify-ai) role=${1#verify-}; shift; exec python3 scripts/verify_host.py "$role" "$@";;
  diagnostics) preflight; [[ ! -f runtime/core/config.env ]] || core ps; [[ ! -f runtime/ai/config.env ]] || ai ps;;
  logs-core) core logs --tail=100;;
  logs-ai) ai logs --tail=100;;
  restart-core) core restart core;;
  restart-ai) ai restart gateway;;
  *) echo "Usage: bash deploy.sh {core|ai|research-enable|research-disable|sentiment-enable|sentiment-disable|pair-code|revoke|model-pull TAG|backup-core|verify-backup|restore-core|backup-ai|verify-ai-backup|restore-ai|backup-research|verify-research-backup|restore-research|check-update|update-core|update-ai|verify-core|verify-ai|diagnostics|logs-core|logs-ai|restart-core|restart-ai}"; exit 1;;
esac
