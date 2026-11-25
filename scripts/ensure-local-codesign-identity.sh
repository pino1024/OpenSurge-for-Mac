#!/usr/bin/env bash
# Create or reuse a login-keychain code-signing identity so Screen Recording
# TCC can follow the certificate instead of a one-off ad-hoc cdhash.
set -euo pipefail

NAME="${OPENSURGE_LOCAL_CODESIGN_NAME:-OpenSurge Local Codesign}"
if /usr/bin/security find-identity -v -p codesigning 2>/dev/null | /usr/bin/grep -Fq "\"$NAME\""; then
  printf '%s\n' "$NAME"
  exit 0
fi

STAGING="$(mktemp -d "${TMPDIR:-/tmp}/opensurge-codesign.XXXXXX")"
trap 'rm -rf "$STAGING"' EXIT
KEY="$STAGING/key.pem"
CERT="$STAGING/cert.pem"
P12="$STAGING/cert.p12"
PASS="$(/usr/bin/openssl rand -hex 16)"
/usr/bin/openssl req -new -x509 -days 3650 -nodes -newkey rsa:2048 \
  -subj "/CN=$NAME/O=OpenSurge" \
  -addext "extendedKeyUsage=codeSigning" \
  -addext "keyUsage=digitalSignature" \
  -keyout "$KEY" -out "$CERT" >/dev/null 2>&1
/usr/bin/openssl pkcs12 -export -inkey "$KEY" -in "$CERT" -out "$P12" \
  -passout "pass:$PASS" -name "$NAME"
KEYCHAIN="$(/usr/bin/security default-keychain -d user | /usr/bin/tr -d '" ')"
[[ -n "$KEYCHAIN" ]] || KEYCHAIN="$HOME/Library/Keychains/login.keychain-db"
/usr/bin/security import "$P12" -k "$KEYCHAIN" -P "$PASS" -A -T /usr/bin/codesign -T /usr/bin/security >/dev/null
/usr/bin/security add-trusted-cert -d -r trustRoot -p codeSign "$CERT"
/usr/bin/security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "" "$KEYCHAIN" >/dev/null 2>&1 || true
if ! /usr/bin/security find-identity -v -p codesigning 2>/dev/null | /usr/bin/grep -Fq "\"$NAME\""; then
  echo "failed to install local code-signing identity '$NAME'" >&2
  exit 1
fi
printf '%s\n' "$NAME"
