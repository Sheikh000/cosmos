#!/usr/bin/env bash
# Run from the project root with the local Android development cache. No downloads or APK.
set -euo pipefail
node tests/financial.test.mjs
gradle=${GRADLE_USER_HOME:-$HOME/.gradle}
cache=$gradle/caches/modules-2/files-2.1
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
libs=("$gradle"/wrapper/dists/gradle-9.3.1-bin/*/gradle-9.3.1/lib)
lib=${libs[0]}
expo=(node_modules/expo-modules-core/android/build/intermediates/compile_library_classes_jar/*/*/classes.jar)
cp="${ANDROID_HOME:?Set ANDROID_HOME}/platforms/android-36/android.jar:${expo[0]}"
for jar in "$lib"/kotlin-stdlib-*.jar "$cache"/androidx.room/{room-common-jvm,room-migration-jvm}/2.8.4/*/*.jar; do
  [[ -f "$jar" ]] || { echo "Missing cached dependency $jar" >&2; exit 1; }
  cp="$cp:$jar"
done
for aar in "$cache"/{androidx.room/room-runtime-android/2.8.4,androidx.sqlite/sqlite-android/2.6.2,androidx.activity/activity/1.12.4}/*/*.aar; do
  jar="$tmp/$(basename "$aar").jar"
  unzip -p "$aar" classes.jar > "$jar"
  cp="$cp:$jar"
done
src=modules/upi-capture/android/src/main/java/expo/modules/upicapture
java -cp "$lib/*" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -no-stdlib -no-reflect -classpath "$cp" -d "$tmp/tests.jar" \
  "$src"/{LedgerBackup,Ledger,LedgerDatabase,DirectLedger,MonthlyBook,Groups,ContactLinks,CsvImport,CsvLedger,CsvMerge,EntryDetails,PeopleBalances,UpiParser}.kt \
  tests/SharedExpenseSmoke.kt tests/FinancialSmoke.kt
for suite in SharedExpenseSmoke FinancialSmoke; do
  java -cp "$tmp/tests.jar:$cp" "expo.modules.upicapture.${suite}Kt"
done
