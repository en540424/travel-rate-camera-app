#!/usr/bin/env bash
# PC の配信が要らない DEV旅レートを、シミュレーターで実際に開いて確かめる（Mac だけ。呼ぶのは .github/workflows/apple-companion-compile.yml の standalone）。
# 1. 開いて 25 秒動き続ける  2. DB が版 8 で、表紙の欄が在る（守りの鍵が Release でも合う）
# 3. 旅行・表紙・記録・写真のファイルを入れ、アプリを消さずに上から入れ直して開く  4. 全部が残り、旅行に色が付く（新しい欄へ書けている）
# 見ていない物：PC につながる版（開発用クライアント）からの入れ替え・署名・iPhone の実機
set -euo pipefail
APP="$1"
BID=com.estep.travelratecamera.dev
DEV=$(xcrun simctl list devices available -j | node -e "
  const d = JSON.parse(require('fs').readFileSync(0, 'utf8')).devices;
  const phones = Object.entries(d).filter(([k]) => k.includes('iOS')).flatMap(([, v]) => v).filter((x) => x.name.startsWith('iPhone'));
  if (phones.length === 0) process.exit(1);
  console.log(phones.at(-1).udid);")
xcrun simctl boot "${DEV}"
xcrun simctl bootstatus "${DEV}" -b > /dev/null

open_and_wait() {
  local OUT PID
  OUT=$(xcrun simctl launch "${DEV}" "${BID}")
  PID="${OUT##*: }"
  for _ in $(seq 1 25); do
    sleep 1
    kill -0 "${PID}" 2>/dev/null || {
      echo "失敗：開いた後に終了した（${1}）"
      xcrun simctl spawn "${DEV}" log show --last 2m --style compact --predicate "process == \"$(basename "${APP}" .app)\" OR subsystem == \"com.facebook.react.log\"" 2>&1 | grep -iE 'error|exception|fatal|terminat' | cut -c1-400 | tail -n 60
      exit 1
    }
  done
  xcrun simctl terminate "${DEV}" "${BID}"
  echo "通った：開いて 25 秒動き続けた（${1}）"
}
same() {
  [ "${2}" = "${3}" ] || { echo "失敗：${1}（${2}）"; exit 1; }
  echo "通った：${1}"
}

xcrun simctl install "${DEV}" "${APP}"
open_and_wait 1回目
DATA=$(xcrun simctl get_app_container "${DEV}" "${BID}" data)
DB=$(find "${DATA}" -name travelrate.db | head -1)
[ -n "${DB}" ] || { echo "失敗：DB が作られていない"; exit 1; }
same "DB が版 8" "$(sqlite3 "${DB}" 'PRAGMA user_version')" 8
same "表紙と色の欄が在る" "$(sqlite3 "${DB}" "SELECT count(*) FROM pragma_table_info('trips') WHERE name IN ('color', 'cover_photo', 'cover_x', 'cover_y', 'cover_scale')")" 5

# 中に在る物の代わり：表紙の付いた旅行 1 件・写真の付いた記録 1 件・写真のファイル（入れ直すと、アプリの置き場の名前は変わる）
mkdir -p "${DATA}/Documents/photos"
echo standalone-check > "${DATA}/Documents/photos/standalone-check.jpg"
sqlite3 "${DB}" "INSERT INTO trips (name, budget_jpy, base_currency, cover_photo, cover_scale) VALUES ('standalone-check', 12345, 'THB', 'standalone-check.jpg', 1.5)"
sqlite3 "${DB}" "INSERT INTO conversion_history (currency, foreign_amount, jpy_amount, rate_used, image_uri, trip_id) SELECT 'THB', 120, 540, 4.5, 'photos/standalone-check.jpg', id FROM trips WHERE name = 'standalone-check'"

xcrun simctl install "${DEV}" "${APP}"
open_and_wait 上から入れ直した後
DATA=$(xcrun simctl get_app_container "${DEV}" "${BID}" data)
DB=$(find "${DATA}" -name travelrate.db | head -1)
same "上から入れ直しても、旅行と表紙が残る" "$(sqlite3 "${DB}" "SELECT count(*) FROM trips WHERE name = 'standalone-check' AND budget_jpy = 12345 AND base_currency = 'THB' AND cover_photo = 'standalone-check.jpg' AND cover_scale = 1.5")" 1
same "上から入れ直しても、記録が残る" "$(sqlite3 "${DB}" "SELECT count(*) FROM conversion_history h JOIN trips t ON t.id = h.trip_id WHERE t.name = 'standalone-check' AND h.foreign_amount = 120 AND h.jpy_amount = 540 AND h.rate_used = 4.5")" 1
same "写真のファイルが残る" "$(cat "${DATA}/Documents/photos/standalone-check.jpg")" standalone-check
same "その旅行に色が付いた（新しい欄へ書けている）" "$(sqlite3 "${DB}" "SELECT count(*) FROM trips WHERE name = 'standalone-check' AND color IS NOT NULL")" 1
