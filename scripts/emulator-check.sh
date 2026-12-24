#!/usr/bin/env bash
# install the real APK on an emulator, open it, and fail if it crashes or shows an error
set -u
PKG=org.neondrift.racer
mkdir -p emulator
adb install NeonDrift.apk || exit 1
adb logcat -c
adb shell am start -W -n "$PKG/.MainActivity" || exit 1
sleep 30
adb exec-out screencap -p > emulator/launch.png
adb logcat -d > emulator/logcat.txt
if ! adb shell pidof "$PKG" > /dev/null; then
  echo "FAIL: the app is no longer running"
  grep -E -A30 "FATAL EXCEPTION|Fatal signal" emulator/logcat.txt | head -80
  exit 1
fi
if grep -E "Neon Drift error|FATAL EXCEPTION|Fatal signal.*neondrift" emulator/logcat.txt; then
  echo "FAIL: the app reported an error"
  exit 1
fi
echo "OK: the app opened and stayed open"
