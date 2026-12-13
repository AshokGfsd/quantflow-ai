#!/usr/bin/env bash
# Kills the main process of the Core container and then of the database container with SIGKILL on a disposable CI deployment, and checks that
# Docker's restart policy brings them back, readiness recovers, the owner's session survives (it lives in Redis) and
# the paper ledger is exactly as it was. Run after deploy.sh core, with the CI owner password.
set -euo pipefail
[[ "${CI:-}" == true ]] || { echo 'Disposable CI runner only.' >&2; exit 1; }
compose() { docker compose --env-file runtime/core/config.env -f docker-compose.core.yml "$@"; }
base=http://127.0.0.1:4000
jar=$(mktemp)
api() { curl -fsS -b "$jar" "$base$1"; }
account() { api /api/paper/account | python3 -c 'import sys,json; x=json.load(sys.stdin); print(x["cash"], x["halted"], len(x["positions"]))'; }
wait_ready() {
  for _ in $(seq 1 90); do
    if [[ $(curl -s -o /dev/null -w '%{http_code}' "$base/api/ready" || true) == 200 ]]; then return 0; fi
    sleep 2
  done
  echo "Core did not become ready after $1" >&2; compose ps >&2; compose logs --tail 40 core >&2 || true; exit 1
}
curl -fsS -c "$jar" -H "Origin: $base" -H 'Content-Type: application/json' -d '{"password":"quantflow-browser-ci-password"}' "$base/api/login" >/dev/null
wait_ready 'start'
before=$(account)
echo "ledger before: $before"

for service in core mysql; do
  id=$(compose ps -q "$service")
  started=$(docker inspect -f '{{.State.StartedAt}}' "$id")
  # Kill the process itself, as the kernel's OOM killer would. `docker kill` counts as a manual stop for the restart policy.
  sudo kill -9 "$(docker inspect -f '{{.State.Pid}}' "$id")"
  # It must come back by itself: a new start time proves the restart policy did it.
  for _ in $(seq 1 60); do
    now=$(docker inspect -f '{{.State.StartedAt}}' "$id" 2>/dev/null || echo "$started")
    [[ "$now" != "$started" ]] && break
    sleep 1
  done
  [[ "$now" != "$started" ]] || { echo "$service was not restarted by Docker" >&2; exit 1; }
  wait_ready "killing $service"
  after=$(account)
  [[ "$after" == "$before" ]] || { echo "ledger changed after killing $service: $before -> $after" >&2; exit 1; }
  curl -fsS http://127.0.0.1:4000/api/health | python3 -c 'import sys,json; x=json.load(sys.stdin); assert x["liveExecution"] is False and x["mode"]=="PAPER"'
  echo "$service: killed, restarted by Docker, ready again, ledger unchanged, session still valid"
done
