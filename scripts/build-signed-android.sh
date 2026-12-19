#!/usr/bin/env bash
# CI only. Run from android/. Never copy signing inputs to GITHUB_ENV, logs, the repository, or artifacts.
set +x
set -euo pipefail

fail() { printf '%s\n' "$1" >&2; exit 1; }
for name in ANDROID_KEYSTORE_BASE64 ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_ALIAS ANDROID_KEY_PASSWORD; do
  [[ -n "${!name:-}" ]] || fail "Missing release signing secret: $name"
done
if [[ ! "$ANDROID_KEYSTORE_BASE64" =~ ^[A-Za-z0-9+/]+={0,2}$ ]] || (( ${#ANDROID_KEYSTORE_BASE64} % 4 != 0 )); then
  fail 'ANDROID_KEYSTORE_BASE64 must be Base64 on a single line without whitespace.'
fi

umask 077
signing_dir=$(mktemp -d "${RUNNER_TEMP:?Missing runner temporary directory}/zolfpl-signing.XXXXXXXX")
trap 'rm -rf -- "$signing_dir"' EXIT
trap 'exit 1' HUP INT TERM
export ANDROID_KEYSTORE_PATH="$signing_dir/release.keystore"
if ! printf '%s' "$ANDROID_KEYSTORE_BASE64" | base64 --decode > "$ANDROID_KEYSTORE_PATH" 2>/dev/null || [[ ! -s "$ANDROID_KEYSTORE_PATH" ]]; then
  fail 'Unable to decode ANDROID_KEYSTORE_BASE64.'
fi
unset ANDROID_KEYSTORE_BASE64

# Gradle errors can include keystore details. Do not emit or retain signing build output in CI.
if ! ./gradlew --no-daemon --no-scan --no-configuration-cache --no-build-cache :app:assembleRelease >/dev/null 2>&1; then
  fail 'Release build or signing failed. Check the keystore and signing configuration locally; signing output was suppressed.'
fi
