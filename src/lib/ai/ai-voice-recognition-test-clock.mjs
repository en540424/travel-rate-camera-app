// テスト専用：偽の時計（`StrictClock` と同じ形）。時間は `advance(ms)` で進めた分だけ進む（本物の待ちを使わない）。
// `ai-voice-recognition-core.test.mjs`（ゲートの確認の時間切れ）と `ai-voice-recognition.test.mjs`（入口の `end` 待ち・停止の見張り）が使う。

export function makeFakeClock() {
  let now = 0;
  let nextHandle = 1;
  const timers = new Map();
  return {
    setTimeout(callback, ms) {
      const handle = nextHandle++;
      timers.set(handle, { at: now + ms, callback });
      return handle;
    },
    clearTimeout(handle) {
      timers.delete(handle);
    },
    /** 時間を進め、期限の来た物を期限の順に呼ぶ（呼んだ先で足された物も、期限が来ていれば呼ぶ） */
    advance(ms) {
      now += ms;
      for (;;) {
        const due = [...timers.entries()].filter(([, timer]) => timer.at <= now).sort((a, b) => a[1].at - b[1].at || a[0] - b[0]);
        if (due.length === 0) return;
        const [handle, timer] = due[0];
        timers.delete(handle);
        timer.callback();
      }
    },
    /** まだ動いている（外されていない・鳴っていない）時計の数 */
    get pending() {
      return timers.size;
    },
  };
}
