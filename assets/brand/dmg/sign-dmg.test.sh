#!/usr/bin/env bash
# Signs a small DMG with a throwaway certificate, so sign-dmg.sh is tested without the release secrets.
# usage: sign-dmg.test.sh [path/to/sign-dmg.sh]
set -euo pipefail

script="${1:-$(dirname "$0")/sign-dmg.sh}"
script="$(cd "$(dirname "$script")" && pwd)/$(basename "$script")"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cd "$work"

cat > certificate.cnf <<'EOF'
[req]
prompt = no
distinguished_name = name
x509_extensions = signing
[name]
CN = Bizzi Signing Test
[signing]
basicConstraints = critical, CA:FALSE
keyUsage = critical, digitalSignature
extendedKeyUsage = critical, codeSigning
EOF
# The system's LibreSSL: `security import` cannot read the .p12 files OpenSSL 3 writes by default.
/usr/bin/openssl req -x509 -newkey rsa:2048 -nodes -days 2 -config certificate.cnf \
  -keyout key.pem -out certificate.pem 2>/dev/null
/usr/bin/openssl pkcs12 -export -inkey key.pem -in certificate.pem -out certificate.p12 -passout pass:test
mkdir contents
echo test > contents/file.txt
hdiutil create -quiet -srcfolder contents -format UDZO test.dmg

before="$(security list-keychains -d user)"
APPLE_CERTIFICATE="$(base64 < certificate.p12)" APPLE_CERTIFICATE_PASSWORD=test \
  APPLE_SIGNING_IDENTITY="Bizzi Signing Test" bash "$script" "$work/test.dmg"

codesign --verify --strict test.dmg
codesign -d --extract-certificates=signer test.dmg 2>/dev/null
/usr/bin/openssl x509 -in certificate.pem -outform DER -out certificate.der
if ! cmp -s signer0 certificate.der; then
  echo "FAIL: the DMG is not signed with the test certificate" >&2
  exit 1
fi
if [ "$(security list-keychains -d user)" != "$before" ]; then
  echo "FAIL: the keychain search list was not restored" >&2
  exit 1
fi
echo "ok: signed with the test certificate, search list restored"
