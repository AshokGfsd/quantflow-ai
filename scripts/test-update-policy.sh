#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$(realpath "$0")")/update-policy.sh"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
git init -q -b main
git config user.email ci@example.test
git config user.name CI
printf 'a\n' > fixture
git add fixture
git commit -qm first
first=$(git rev-parse HEAD)
printf 'b\n' > fixture
git commit -qam second
second=$(git rev-parse HEAD)
qf_update_policy "$first" "$second" "$second"
if qf_update_policy "$second" "$first" "$second"; then exit 1; fi
git switch -qc unrelated "$first"
printf 'c\n' > fixture
git commit -qam unrelated
unrelated=$(git rev-parse HEAD)
if qf_update_policy "$first" "$unrelated" "$second"; then exit 1; fi
git switch -q main
printf 'dirty\n' > fixture
if qf_update_policy "$first" "$second" "$second"; then exit 1; fi
echo "Update policy tests passed."
