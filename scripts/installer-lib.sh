# Installer helpers for deploy.sh: system detection, connectivity and port checks, Docker
# installation, installation reports, uninstall, rollback and a read-only deploy key.
# Nothing here opens firewall ports or removes data without an explicit confirmation.

qf_os(){ (. /etc/os-release 2>/dev/null && printf '%s %s' "${ID:-unknown}" "${VERSION_ID:-}") || printf 'unknown'; }

qf_system_summary(){
  local ram disk
  ram=$(awk '/MemTotal:/ {print $2}' /proc/meminfo 2>/dev/null || echo 0)
  disk=$(df -Pk . | awk 'NR==2 {print $4}')
  printf 'OS: %s\nArchitecture: %s\nCPUs: %s\nMemory: %s MiB\nFree disk here: %s MiB\n' "$(qf_os)" "$(uname -m)" "$(nproc)" "$((ram/1024))" "$((disk/1024))"
}

# Privileges: Docker without sudo, or root/sudo for installing it.
qf_privileges(){
  if docker info >/dev/null 2>&1; then echo "Privileges: this user can run Docker."; return 0; fi
  if [[ $(id -u) -eq 0 ]] || sudo -n true 2>/dev/null; then echo "Privileges: root or passwordless sudo available."; return 0; fi
  echo "Privileges: Docker is not usable by this user and sudo needs a password." >&2; return 1
}

# Internet: Docker Hub (images) and GitHub (source). Any HTTP answer counts as reachable.
qf_check_internet(){
  local url code failed=0
  for url in https://registry-1.docker.io/v2/ https://github.com/; do
    code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$url" || true)
    if [[ "$code" =~ ^[1-5][0-9][0-9]$ ]]; then echo "Reachable: $url"; else echo "Not reachable: $url" >&2; failed=1; fi
  done
  return "$failed"
}

# A port is a conflict when something other than this installation already listens on it.
qf_port_in_use(){ ss -ltnH "sport = :$1" 2>/dev/null | grep -q .; }
qf_check_ports(){
  local role=$1 port conflicts=0
  for port in "${@:2}"; do
    [[ "$port" =~ ^[0-9]{1,5}$ ]] || continue
    if qf_port_in_use "$port"; then
      if docker ps --filter "label=com.docker.compose.project=quantflow-$role" --format '{{.Ports}}' 2>/dev/null | grep -q "127.0.0.1:$port->"; then
        echo "Port $port: used by this QuantFlow $role installation."
      else echo "Port $port is already in use by another program. Stop it or change QF_$(echo "$role" | tr '[:lower:]' '[:upper:]')_PORT." >&2; conflicts=1; fi
    else echo "Port $port: free."; fi
  done
  return "$conflicts"
}

# Docker Engine and the Compose plugin from Docker's official repository (Debian and Ubuntu only).
qf_install_docker(){
  local id codename arch sudo_cmd=''
  [[ $(id -u) -eq 0 ]] || sudo_cmd=sudo
  id=$(. /etc/os-release && echo "${ID:-}"); codename=$(. /etc/os-release && echo "${VERSION_CODENAME:-}")
  [[ "$id" == debian || "$id" == ubuntu ]] && [[ -n "$codename" ]] || { echo "Automatic Docker installation supports Debian and Ubuntu. Install Docker Engine with the Compose plugin from https://docs.docker.com/engine/install/ and run the installer again." >&2; return 1; }
  arch=$(dpkg --print-architecture)
  $sudo_cmd apt-get update -qq
  $sudo_cmd apt-get install -y -qq ca-certificates curl
  $sudo_cmd install -m 0755 -d /etc/apt/keyrings
  $sudo_cmd curl -fsSL "https://download.docker.com/linux/$id/gpg" -o /etc/apt/keyrings/docker.asc
  $sudo_cmd chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$arch signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/$id $codename stable" | $sudo_cmd tee /etc/apt/sources.list.d/docker.list >/dev/null
  $sudo_cmd apt-get update -qq
  $sudo_cmd apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  $sudo_cmd systemctl enable --now docker >/dev/null 2>&1 || true
  if [[ -n "$sudo_cmd" ]]; then echo "Docker installed. Add yourself to the docker group (sudo usermod -aG docker \"$USER\"), sign in again, then rerun the installer."; fi
}

# Docker is required by every role; offer to install it when it is missing.
qf_require_docker(){
  if ! command -v docker >/dev/null; then
    if [[ "${QF_INSTALL_DOCKER:-}" == yes ]]; then qf_install_docker || exit 1
    elif [[ -t 0 ]]; then
      local answer; read -r -p "Docker is not installed. Install Docker Engine and Compose from Docker's official repository now? [y/N] " answer
      [[ "$answer" =~ ^[Yy]$ ]] && { qf_install_docker || exit 1; } || { echo "Docker Engine with Compose v2 is required." >&2; exit 1; }
    else echo "Docker Engine with Compose v2 is required. Rerun with --install-docker to install it from Docker's official repository." >&2; exit 1; fi
  fi
  docker info >/dev/null 2>&1 || { echo "Docker unavailable to this user." >&2; exit 1; }
  docker compose version >/dev/null 2>&1 || { echo "Docker Compose v2 plugin is required." >&2; exit 1; }
}

# Installation report: no secrets, written next to the role's configuration.
qf_report(){
  local role=$1 url=$2 next=$3 file tmp
  file="runtime/$role/install-report.txt"
  tmp=$(mktemp "runtime/$role/report.XXXXXX")
  {
    echo "QuantFlow AI installation report"
    echo "Role: $role"
    echo "Date (UTC): $(date -u +%Y-%m-%dT%H:%M:%SZ)"
    echo "Commit: ${QF_BUILD_COMMIT:-unknown}"
    qf_system_summary
    echo "Docker: $(docker version --format '{{.Server.Version}}' 2>/dev/null || echo unknown)"
    echo "Compose: $(docker compose version --short 2>/dev/null || echo unknown)"
    echo "Containers:"
    docker compose --env-file "runtime/$role/config.env" -f "docker-compose.$role.yml" ps --format '  {{.Service}}: {{.State}} {{.Health}}' 2>/dev/null || echo "  unknown"
    echo "Local address: $url"
    echo "Next step: $next"
    echo "Secrets are in runtime/$role/config.env (not in this report). Keep a backup of it."
  } > "$tmp"
  chmod 600 "$tmp"; mv "$tmp" "$file"
  echo "Installation report: $file"; cat "$file"
}

# Uninstall: containers and images go; data volumes and runtime/ stay unless deletion is typed out.
qf_uninstall(){
  local delete=no role confirm
  [[ "${1:-}" == --delete-data ]] && delete=yes
  for role in core ai; do
    [[ -f "runtime/$role/config.env" ]] || continue
    if [[ "$delete" == yes ]]; then
      echo "This permanently deletes the $role databases, volumes and runtime/$role (configuration and secrets). Take a backup first."
      read -r -p "Type DELETE-QUANTFLOW-$role to continue: " confirm
      [[ "$confirm" == "DELETE-QUANTFLOW-$role" ]] || { echo "Not confirmed; $role left in place." >&2; continue; }
      docker compose --env-file "runtime/$role/config.env" -f "docker-compose.$role.yml" down -v --rmi local
      rm -rf "runtime/$role"
      echo "Removed $role with its data."
    else
      docker compose --env-file "runtime/$role/config.env" -f "docker-compose.$role.yml" down --rmi local
      echo "Stopped and removed the $role containers. Data volumes and runtime/$role are kept; run the installer again to start them, or uninstall with --delete-data to remove them."
    fi
  done
}

# Count of database migrations a commit expects (Core only).
qf_migrations_at(){ git show "$1:packages/paper-store/migrate.mjs" 2>/dev/null | grep -o "'[0-9]\{3\}_[A-Za-z0-9_]*\.sql'" | wc -l; }

# Rollback after an update, from runtime/update-journal. When the database already has newer
# migrations, the pre-update encrypted backup is restored into a fresh instance; the current
# configuration is kept aside and a safety backup of the current state is taken first.
qf_rollback(){
  local role=$1 journal=runtime/update-journal previous backup jrole
  [[ -f "$journal" ]] || { echo "No update journal; nothing to roll back." >&2; return 1; }
  jrole=$(sed -n 's/^role=//p' "$journal" | head -1); previous=$(sed -n 's/^previous=//p' "$journal" | head -1); backup=$(sed -n 's/^backup=//p' "$journal" | head -1)
  [[ "$jrole" == "$role" && "$previous" =~ ^[0-9a-f]{40}$ ]] || { echo "The last update was not for $role." >&2; return 1; }
  if [[ "$role" == ai ]]; then
    [[ "${2:-}" == --confirm-rollback ]] || { echo "Usage: deploy.sh rollback ai --confirm-rollback" >&2; return 1; }
    git switch --detach "$previous"; bash deploy.sh ai
    printf 'state=ROLLED_BACK\n' >> "$journal"; echo "AI server rolled back to $previous."; return 0
  fi
  local identity=${2:-} safety=${3:-} recipient=${4:-}
  [[ $# -eq 5 && "$5" == --confirm-rollback && -f "$identity" && "$recipient" =~ ^age1[0-9a-z]{50,100}$ ]] || { echo "Usage: deploy.sh rollback core IDENTITY SAFETY_BACKUP.age AGE_RECIPIENT --confirm-rollback" >&2; return 1; }
  local after before
  after=$(qf_migrations_at HEAD); before=$(qf_migrations_at "$previous")
  bash scripts/backup-core.sh backup "$safety" "$recipient"
  if [[ "$after" -eq "$before" ]]; then
    git switch --detach "$previous"; bash deploy.sh core
  else
    [[ -f "$backup" ]] || { echo "The pre-update backup $backup is missing; restore manually." >&2; return 1; }
    local aside="runtime/core.before-rollback-$(date -u +%Y%m%dT%H%M%SZ)"
    docker compose --env-file runtime/core/config.env -f docker-compose.core.yml down -v
    mv runtime/core "$aside"
    git switch --detach "$previous"
    bash scripts/backup-core.sh restore-new "$backup" "$identity" --confirm-new-instance
    echo "The configuration from before the rollback is kept in $aside."
  fi
  printf 'state=ROLLED_BACK\n' >> "$journal"
  echo "Trading Core rolled back to $previous. Safety backup of the state before rollback: $safety"
}

# A read-only deploy key for this private repository, used only by this checkout.
qf_deploy_key(){
  local key="$HOME/.ssh/quantflow_deploy_ed25519"
  mkdir -p "$HOME/.ssh"; chmod 700 "$HOME/.ssh"
  [[ -f "$key" ]] || ssh-keygen -q -t ed25519 -N '' -C "quantflow-deploy@$(hostname)" -f "$key"
  git remote set-url origin git@github.com:AshokGfsd/quantflow-ai.git
  git config core.sshCommand "ssh -i $key -o IdentitiesOnly=yes"
  echo "Add this public key to the repository: GitHub → Settings → Deploy keys → Add deploy key (leave write access off):"
  cat "$key.pub"
  echo "Then test with: git fetch origin main"
}
