#!/bin/sh
# Builds the signed public Android app (sharing plan S7). Run it yourself
# in a terminal; it asks for the key's password, which is passed to the
# build only for this run and never saved.
#
#   sh scripts/android/release.sh
#
# Steps: public web build (no built-in server, checked) → copied into the
# Android project → signed release APK → signature and contents checked
# → release/personal-data-analyst-<version>.apk and its SHA-256.
set -eu

KEY_FILE="${PDA_RELEASE_KEY_FILE:-$HOME/pda-release-key/pda-release.p12}"
JAVA_HOME="${JAVA_HOME:-$HOME/.jdks/jdk-21.0.13+9}"
ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
BUILD_TOOLS="$ANDROID_HOME/build-tools/35.0.0"
export JAVA_HOME ANDROID_HOME

if [ ! -f "$KEY_FILE" ]; then
  echo "No release key at $KEY_FILE. Create it first: sh scripts/android/create-key.sh"
  exit 1
fi

printf 'Password of the release key: '
# Typing stays hidden; shown again even if the script is stopped.
trap 'stty echo 2>/dev/null || true' EXIT INT TERM
stty -echo 2>/dev/null || true
read -r PDA_RELEASE_KEY_PASSWORD
stty echo 2>/dev/null || true
echo

# Check the password before the long build.
if ! PDA_RELEASE_KEY_PASSWORD_CHECK="$PDA_RELEASE_KEY_PASSWORD" keytool -list -storetype PKCS12 -keystore "$KEY_FILE" -alias pda-release -storepass:env PDA_RELEASE_KEY_PASSWORD_CHECK >/dev/null 2>&1; then
  echo "Wrong password (or the key has no alias pda-release). Nothing was built."
  exit 1
fi

echo "1/4 Public web build"
npm run build:public

echo "2/4 Copying it into the Android project"
PDA_WEB_DIR=dist-public npx cap sync android

echo "3/4 Signed release build"
(cd android && PDA_RELEASE_KEY_FILE="$KEY_FILE" PDA_RELEASE_KEY_PASSWORD="$PDA_RELEASE_KEY_PASSWORD" ./gradlew --quiet assembleRelease)
unset PDA_RELEASE_KEY_PASSWORD

echo "4/4 Checks"
APK=android/app/build/outputs/apk/release/app-release.apk
node src/server/checkReleaseApk.node.ts "$APK" "$BUILD_TOOLS"

VERSION=$(sed -n 's/.*versionName "\(.*\)"/\1/p' android/app/build.gradle)
mkdir -p release
OUT="release/personal-data-analyst-$VERSION.apk"
cp "$APK" "$OUT"
(cd release && sha256sum "personal-data-analyst-$VERSION.apk" > "personal-data-analyst-$VERSION.apk.sha256")
echo
echo "Ready: $OUT"
cat "release/personal-data-analyst-$VERSION.apk.sha256"
