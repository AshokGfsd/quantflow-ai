#!/usr/bin/env bash
set -euo pipefail
umask 077
# Generate a new private CA and server leaf. CA signing key is not retained.
[[ $# -eq 1 && -d "$1" && ! -L "$1" && -z "$(ls -A "$1")" ]] || { echo 'Require an empty private certificate directory.' >&2; exit 1; }
dir=$(realpath "$1")
chmod 700 "$dir"
temp=$(mktemp -d "$dir/.generate.XXXXXX")
trap 'rm -rf "$temp"' EXIT
openssl req -x509 -newkey rsa:3072 -nodes -days 730 -keyout "$temp/ca.key" -out "$temp/ca.pem" -subj '/CN=QuantFlow local database CA' -addext 'basicConstraints=critical,CA:TRUE' -addext 'keyUsage=critical,keyCertSign,cRLSign' >/dev/null 2>&1
openssl req -newkey rsa:2048 -nodes -keyout "$temp/server-key.pem" -out "$temp/server.csr" -subj '/CN=mysql' >/dev/null 2>&1
printf 'subjectAltName=DNS:mysql\nbasicConstraints=CA:FALSE\nextendedKeyUsage=serverAuth\nkeyUsage=digitalSignature,keyEncipherment\n' > "$temp/extensions"
openssl x509 -req -in "$temp/server.csr" -CA "$temp/ca.pem" -CAkey "$temp/ca.key" -CAcreateserial -out "$temp/server-cert.pem" -days 365 -sha256 -extfile "$temp/extensions" >/dev/null 2>&1
openssl verify -purpose sslserver -verify_hostname mysql -CAfile "$temp/ca.pem" "$temp/server-cert.pem" >/dev/null
openssl x509 -in "$temp/server-cert.pem" -checkend 2592000 -noout >/dev/null
cmp -s <(openssl x509 -in "$temp/server-cert.pem" -pubkey -noout) <(openssl pkey -in "$temp/server-key.pem" -pubout)
install -m 644 "$temp/ca.pem" "$temp/server-cert.pem" "$dir/"
install -m 600 "$temp/server-key.pem" "$dir/"
