#!/bin/sh
# Creates the release signing key for the public Android app (sharing
# plan S7). Run it once, yourself, in a terminal: keytool asks for the
# password, so it is never written anywhere or seen by anyone else.
#
#   sh scripts/android/create-key.sh
#
# The key is kept OUTSIDE the project (never in Git). Keep a second copy
# in a safe place (USB stick, password manager) with its password:
# without this key, the app can never be updated for anyone.
set -eu

KEY_FILE="${PDA_RELEASE_KEY_FILE:-$HOME/pda-release-key/pda-release.p12}"

if [ -e "$KEY_FILE" ]; then
  echo "A key already exists at $KEY_FILE. It is NOT replaced (replacing it would block every update)."
  exit 1
fi

mkdir -p "$(dirname "$KEY_FILE")"
chmod 700 "$(dirname "$KEY_FILE")"

echo "Creating the release key at $KEY_FILE."
echo "keytool will ask for a password (at least 6 characters; use a long one) twice."
echo "Write the password down in your password manager: it cannot be recovered."
# The certificate is public (anyone can read it from the APK): it carries
# the app's name only, no personal name.
keytool -genkeypair -storetype PKCS12 -keystore "$KEY_FILE" -alias pda-release \
  -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=Personal Data Analyst"
chmod 600 "$KEY_FILE"

echo
echo "Done: $KEY_FILE"
echo "Now copy this file to a second safe place (for example a USB stick), with its password in your password manager."
