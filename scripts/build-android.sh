#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")/.."

sdk=${ANDROID_SDK_ROOT:-${ANDROID_HOME:-}}
if [ -z "$sdk" ]; then
  printf '%s\n' "Set ANDROID_SDK_ROOT to the Android SDK directory." >&2
  exit 1
fi

platform="$sdk/platforms/android-35/android.jar"
tools="$sdk/build-tools/35.0.0"
if [ ! -f "$platform" ] || [ ! -x "$tools/aapt2" ]; then
  printf '%s\n' 'Install Android SDK Platform 35 and Build Tools 35.0.0.' >&2
  exit 1
fi

./scripts/build.sh

output="$PWD/android-build"
mkdir -p "$output"
work=$(mktemp -d "$output/.work-XXXXXX")
trap 'rm -rf "$work"' EXIT HUP INT TERM
mkdir -p "$work/java" "$work/dex" "$work/generated" "$work/res/drawable-nodpi"
cp -R android/res/values "$work/res/"
cp web/icons/default-192.png "$work/res/drawable-nodpi/app_icon.png"

"$tools/aapt2" compile --dir "$work/res" -o "$work/resources.zip"
"$tools/aapt2" link -I "$platform" --manifest android/AndroidManifest.xml \
  --java "$work/generated" -A dist -o "$work/unsigned.apk" "$work/resources.zip"

javac --release 8 -encoding UTF-8 -cp "$platform" -d "$work/java" \
  android/src/dezhcode/linktogame/*.java "$work/generated/dezhcode/linktogame/R.java"
jar cf "$work/classes.jar" -C "$work/java" .
"$tools/d8" --lib "$platform" --min-api 26 --output "$work/dex" "$work/classes.jar"
zip -q -j -0 "$work/unsigned.apk" "$work/dex/classes.dex"

key=${LINKTOGAME_DEBUG_KEYSTORE:-"$HOME/.android/linktogame-debug.keystore"}
if [ ! -f "$key" ]; then
  mkdir -p "$(dirname "$key")"
  keytool -genkeypair -keystore "$key" -storepass android -keypass android \
    -alias androiddebugkey -dname 'CN=Android Debug,O=Android,C=US' \
    -keyalg RSA -keysize 2048 -validity 10000
fi

"$tools/zipalign" -f 4 "$work/unsigned.apk" "$work/aligned.apk"
"$tools/apksigner" sign --ks "$key" --ks-key-alias androiddebugkey --ks-pass pass:android \
  --out "$output/LinkToGame-0.2.0.apk" "$work/aligned.apk"
"$tools/apksigner" verify "$output/LinkToGame-0.2.0.apk"
printf '%s\n' "$output/LinkToGame-0.2.0.apk"
