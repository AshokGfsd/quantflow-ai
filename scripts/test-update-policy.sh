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
# Failure alert: sends one fixed message through curl's config on stdin, never the token in argv.
mkdir -p "$tmp/bin"
cat > "$tmp/bin/curl" <<'CURL'
#!/usr/bin/env bash
printf '%s\n' "$*" > "$QF_TEST_ARGS"
cat > "$QF_TEST_STDIN"
CURL
chmod +x "$tmp/bin/curl"
export QF_TEST_ARGS="$tmp/args" QF_TEST_STDIN="$tmp/stdin"
printf 'QF_TELEGRAM_TOKEN=123456:abcdefghijklmnopqrstuvwxyz\nQF_TELEGRAM_CHAT_ID=12345678\n' > "$tmp/config.env"
PATH="$tmp/bin:$PATH" qf_notify_update_failure core "$second" "$tmp/config.env"
grep -q 'bot123456:abcdefghijklmnopqrstuvwxyz/sendMessage' "$tmp/stdin"
if grep -q 'abcdefghijklmnopqrstuvwxyz' "$tmp/args"; then echo "Token leaked into curl arguments" >&2; exit 1; fi
grep -q 'core update to' "$tmp/args"
rm -f "$tmp/args" "$tmp/stdin"
printf 'QF_TELEGRAM_TOKEN=bad\n' > "$tmp/config.env"
PATH="$tmp/bin:$PATH" qf_notify_update_failure core "$second" "$tmp/config.env"
[[ ! -e "$tmp/args" ]] || { echo "Invalid Telegram config must not send" >&2; exit 1; }
echo "Update policy tests passed."
