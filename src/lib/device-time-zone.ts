/**
 * 端末の時刻帯の名前（IANA。`Asia/Tokyo` など）を読む（H-X18）。記録を保存する時の「札」の素材。
 *
 * - `Intl.DateTimeFormat().resolvedOptions().timeZone` を try で読む。失敗・未対応・空は `null`（**`'UTC'` を補わない**。
 *   `lib/proplus/device-services.ts` の `deviceTimeZone()` は読めない時に `'UTC'` を返すので、ここでは使わない：見ていない時刻帯を書くことになる）
 * - 返すのは「読んだ値そのまま」（`unknown`）。形の検査は `db/queries/history-local-time-core.ts` の `normalizeTimeZoneName` が行う
 * - Hermes の `Intl` は一部だけで、実機の出力は【未確認】（返さなければ名前は NULL・時差は残る。復元は時差だけで行うので影響しない）
 * - react-native・expo を import しない（同期の関数。保存の途中に await を作らない）
 */
export function readDeviceTimeZoneName(): unknown {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return typeof zone === 'string' && zone !== '' ? zone : null;
  } catch {
    return null;
  }
}
