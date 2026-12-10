#!/usr/bin/env bash
set -euo pipefail
umask 077
mkdir -p runtime/core
chmod 700 runtime runtime/core
# Disposable CI runner only.
[[ "${CI:-}" == true ]] || exit 1
hash=$(node --input-type=module -e 'import {scryptSync} from "node:crypto";const salt=Buffer.alloc(16,42);console.log(salt.toString("hex")+":"+scryptSync("quantflow-browser-ci-password",salt,64,{N:32768,r:8,p:1,maxmem:67108864}).toString("hex"))')
{
 printf 'QF_ORIGIN=http://127.0.0.1:4000\nQF_AI_ORIGIN=\nQF_PASSWORD_HASH=%s\n' "$hash"
 for key in QF_DB_ROOT_PASSWORD QF_DB_PASSWORD QF_DB_RUNTIME_PASSWORD QF_REDIS_PASSWORD QF_AI_ENCRYPTION_KEY QF_BROKER_ENCRYPTION_KEY; do printf '%s=%s\n' "$key" "$(openssl rand -hex 32)"; done
 printf 'QF_CORE_PORT=4000\n'
} > runtime/core/config.env
bash deploy.sh core
curl --fail --silent http://127.0.0.1:4000/api/health

python3 scripts/verify_host.py core
