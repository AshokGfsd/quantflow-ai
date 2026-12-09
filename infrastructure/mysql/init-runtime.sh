#!/bin/bash
set -euo pipefail
# Docker's MySQL entrypoint sources this only for a fresh database.
[[ "${QF_DB_RUNTIME_PASSWORD:-}" =~ ^[a-f0-9]{64}$ ]] || { echo "Invalid runtime DB password" >&2; exit 1; }
mysql --protocol=socket -uroot -p"$MYSQL_ROOT_PASSWORD" <<SQL
CREATE USER IF NOT EXISTS 'quantflow_runtime'@'%' IDENTIFIED BY '$QF_DB_RUNTIME_PASSWORD' REQUIRE SSL;
GRANT SELECT, INSERT, UPDATE, DELETE ON quantflow.* TO 'quantflow_runtime'@'%';
SQL
