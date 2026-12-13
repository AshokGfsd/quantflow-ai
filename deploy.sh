#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$(realpath "$0")")"
# Recorded in the images so the Cluster page can show which commit each server runs.
QF_BUILD_COMMIT=$(git rev-parse HEAD 2>/dev/null || echo unknown)
export QF_BUILD_COMMIT
source scripts/installer-lib.sh
# Options for unattended installs; they may appear anywhere after the command.
QF_ORIGIN_ARG='' QF_AI_ORIGIN_ARG='' QF_PASSWORD_FILE='' QF_MODELS_ARG='' QF_ASSUME_YES=no
args=()
while [[ $# -gt 0 ]]; do
  case "$1" in
    --origin) QF_ORIGIN_ARG=${2:?}; shift 2;;
    --ai-origin) QF_AI_ORIGIN_ARG=${2:?}; shift 2;;
    --password-file) QF_PASSWORD_FILE=${2:?}; shift 2;;
    --models) QF_MODELS_ARG=${2:?}; shift 2;;
    --install-docker) QF_INSTALL_DOCKER=yes; shift;;
    --yes|--non-interactive) QF_ASSUME_YES=yes; shift;;
    *) args+=("$1"); shift;;
  esac
done
set -- "${args[@]+"${args[@]}"}"
export QF_INSTALL_DOCKER
case "${1:-}" in install-docker|setup-deploy-key|help|--help|-h) ;; *) qf_require_docker;; esac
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
  echo "Detected $(qf_os), $(uname -m), $(nproc) CPUs, $((ram/1024)) MiB RAM, $((disk/1024)) MiB free disk."
  qf_privileges || exit 1
  qf_check_internet || echo "Warning: without internet access, images must already be present to build or start." >&2
}
read_origin(){
  local prompt=$1 value=${2:-}
  [[ -n "$value" || "$QF_ASSUME_YES" == yes ]] || read -r -p "$prompt" value
  [[ "$value" =~ ^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?$ || "$value" == "http://127.0.0.1:4000" || -z "$value" ]] || { echo "Use a bare HTTPS origin without path." >&2; return 1; }
  printf '%s' "$value"
}
certs(){
  local dir=runtime/core/tls
  mkdir -p "$dir"
  chmod 700 "$dir"
  if [[ -f "$dir/ca.pem" && -f "$dir/server-cert.pem" && -f "$dir/server-key.pem" ]]; then return; fi
  if [[ -e "$dir/ca.pem" || -e "$dir/server-cert.pem" || -e "$dir/server-key.pem" ]]; then echo "Incomplete TLS directory; restore it before proceeding." >&2; exit 1; fi
  bash scripts/generate-db-tls.sh "$dir"
}
install_core(){
  preflight
  if [[ ! -f runtime/core/config.env ]]; then
    local origin ai_origin password confirm hash
    origin=$(read_origin "Trading Core HTTPS origin (blank for local): " "$QF_ORIGIN_ARG")
    origin=${origin:-http://127.0.0.1:4000}
    ai_origin=$(read_origin "AI server HTTPS origin (optional): " "$QF_AI_ORIGIN_ARG")
    [[ "$ai_origin" != http:* ]] || { echo "AI origin must be HTTPS." >&2; exit 1; }
    if [[ -n "$QF_PASSWORD_FILE" ]]; then
      # Unattended: the password comes from a private file (mode 600), never from the command line.
      [[ -f "$QF_PASSWORD_FILE" && $(stat -c %a "$QF_PASSWORD_FILE") =~ ^[46]00$ ]] || { echo "Password file must exist with mode 600." >&2; exit 1; }
      password=$(head -n1 "$QF_PASSWORD_FILE"); confirm=$password
    else
      [[ "$QF_ASSUME_YES" != yes ]] || { echo "Unattended Core install needs --password-file." >&2; exit 1; }
      read -r -s -p "Admin password (at least 16 characters): " password; echo
      read -r -s -p "Confirm password: " confirm; echo
    fi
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
  qf_check_ports core "$(sed -n 's/^QF_CORE_PORT=//p' runtime/core/config.env)" || exit 1
  core up -d --build --wait --wait-timeout 240
  core ps
  echo "Core listening on host loopback. Configure and verify HTTPS reverse proxy before any public exposure."
  qf_report core "http://127.0.0.1:$(sed -n 's/^QF_CORE_PORT=//p' runtime/core/config.env) (publish it through your HTTPS proxy as $(sed -n 's/^QF_ORIGIN=//p' runtime/core/config.env))" "Sign in, create the virtual account, then connect Upstox in Connections and pair the AI server in AI Workspace."
}
install_ai(){
  preflight
  if [[ ! -f runtime/ai/config.env ]]; then
    local models
    models=$QF_MODELS_ARG
    [[ -n "$models" || "$QF_ASSUME_YES" == yes ]] || read -r -p "Allowed Ollama model tag(s), comma separated: " models
    [[ "$models" =~ ^[A-Za-z0-9][A-Za-z0-9_./:-]*(,[A-Za-z0-9][A-Za-z0-9_./:-]*)*$ ]] || { echo "Invalid model list." >&2; exit 1; }
    printf 'QF_AI_MODELS=%s\nQF_AI_PORT=8000\n' "$models" > runtime/ai/config.env
  fi
  ai config --quiet
  qf_check_ports ai "$(sed -n 's/^QF_AI_PORT=//p' runtime/ai/config.env)" || exit 1
  ai up -d --build --wait --wait-timeout 240
  ai ps
  qf_report ai "http://127.0.0.1:$(sed -n 's/^QF_AI_PORT=//p' runtime/ai/config.env) (publish the gateway through your HTTPS proxy)" "Pull an approved model (./deploy.sh model-pull TAG), then issue a pairing code (./deploy.sh pair-code) and enter it in AI Workspace on the Trading Core."
  echo "Gateway listening on host loopback. Models are not downloaded automatically."
  echo "To download an approved model: ./deploy.sh model-pull <tag>"
  echo "To issue a one-time pairing code: ./deploy.sh pair-code"
}
installed_role(){ if [[ -f runtime/core/config.env ]]; then echo core; elif [[ -f runtime/ai/config.env ]]; then echo ai; else echo none; fi; }
menu(){
  local role option
  role=$(installed_role)
  cat <<'MENU'
========================================
         QUANTFLOW AI INSTALLER
========================================

1. Install Trading Core Server
2. Install AI Intelligence Server
3. Update Existing Installation
4. Run System Diagnostics
5. Restart Services
6. Generate Server Pairing Code
7. Backup Application
8. Restore Application
9. View Service Logs
10. Uninstall Application

MENU
  read -r -p "Select an option: " option
  case "$option" in
    1) set -- core;;
    2) set -- ai;;
    3) bash scripts/update.sh check
       echo "Approve an exact, CI-tested commit, then run: bash deploy.sh update-$role TARGET_SHA BACKUP.age AGE_RECIPIENT --approve-tested-release"; exit 0;;
    4) set -- diagnostics;;
    5) [[ "$role" != none ]] || { echo "Nothing installed." >&2; exit 1; }; set -- "restart-$role";;
    6) set -- pair-code;;
    7) [[ "$role" != none ]] || { echo "Nothing installed." >&2; exit 1; }
       local out rcp; read -r -p "Backup file to create (.age): " out; read -r -p "age recipient (age1...): " rcp
       if [[ "$role" == core ]]; then set -- backup-core "$out" "$rcp"; else set -- backup-ai "$out" "$rcp"; fi;;
    8) local file ident; read -r -p "Backup file (.age): " file; read -r -p "age identity file: " ident
       read -r -p "Role to restore (core/ai): " role
       if [[ "$role" == core ]]; then set -- restore-core "$file" "$ident" --confirm-new-instance; else set -- restore-ai "$file" "$ident" --confirm-new-instance; fi;;
    9) [[ "$role" != none ]] || { echo "Nothing installed." >&2; exit 1; }; set -- "logs-$role";;
    10) local data; read -r -p "Also delete databases and configuration? [y/N] " data
       if [[ "$data" =~ ^[Yy]$ ]]; then set -- uninstall --delete-data; else set -- uninstall; fi;;
    *) echo "Choose 1 to 10." >&2; exit 1;;
  esac
  exec bash deploy.sh "$@"
}
[[ $# -gt 0 ]] || menu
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
  rotate-db-tls) shift; exec bash scripts/rotate-db-tls.sh "$@";;
  verify-core|verify-ai) role=${1#verify-}; shift; exec python3 scripts/verify_host.py "$role" "$@";;
  diagnostics) qf_system_summary; qf_privileges || true; qf_check_internet || true
    [[ ! -f runtime/core/config.env ]] || { core ps; curl -fsS --max-time 5 "http://127.0.0.1:$(sed -n 's/^QF_CORE_PORT=//p' runtime/core/config.env)/api/health" >/dev/null && echo "Core health: ready" || echo "Core health: not answering"; }
    [[ ! -f runtime/ai/config.env ]] || { ai ps; curl -fsS --max-time 5 "http://127.0.0.1:$(sed -n 's/^QF_AI_PORT=//p' runtime/ai/config.env)/health" >/dev/null && echo "AI gateway health: ready" || echo "AI gateway health: not answering"; };;
  logs-core) core logs --tail=100;;
  logs-ai) ai logs --tail=100;;
  restart-core) core restart core;;
  restart-ai) ai restart gateway;;
  install-docker) qf_install_docker;;
  ports) [[ ! -f runtime/core/config.env ]] || qf_check_ports core "$(sed -n 's/^QF_CORE_PORT=//p' runtime/core/config.env)"; [[ ! -f runtime/ai/config.env ]] || qf_check_ports ai "$(sed -n 's/^QF_AI_PORT=//p' runtime/ai/config.env)";;
  report) role=$(installed_role); [[ "$role" != none ]] || { echo "Nothing installed." >&2; exit 1; }; cat "runtime/$role/install-report.txt";;
  uninstall) shift; qf_uninstall "$@";;
  rollback) shift; qf_rollback "$@";;
  setup-deploy-key) qf_deploy_key;;
  *) echo "Usage: bash deploy.sh [core|ai|update-core|update-ai|check-update|rollback ROLE ...|diagnostics|ports|report|restart-core|restart-ai|logs-core|logs-ai|pair-code|revoke|model-pull TAG|backup-core|verify-backup|restore-core|backup-ai|verify-ai-backup|restore-ai|backup-research|verify-research-backup|restore-research|research-enable|research-disable|sentiment-enable|sentiment-disable|rotate-db-tls|verify-core|verify-ai|install-docker|setup-deploy-key|uninstall [--delete-data]] [--origin URL] [--ai-origin URL] [--password-file FILE] [--models LIST] [--install-docker] [--yes]. Run without arguments for the menu." >&2; exit 1;;
esac
