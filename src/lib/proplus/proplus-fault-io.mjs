/**
 * 保存の「落ちない故障」を総当たりするための偽のファイルと kv（テストではない。`*.test.mjs` から import する）。`proplus-fake-io.mjs`（書き込みの
 * 呼び出しだけを数えて落とす）と違い、**読み取りを含む全部の呼び出しに通し番号**を振り、`fault = { at, mode }` でその番号の呼び出しに故障を入れる。
 *
 * - 全部の呼び出し（`exists`・`readText`・`write`・`move`・`copy`・`remove`・`mkdir`・`listDir`・`stat`・`kv.*`）が通し番号を持つ（`st.n`）。書き込みだけを数えた
 *   `st.muts` もある（`blocked` の時に1回も呼ばれないことを数で確かめる）
 * - `move` は iOS の `moveAsync` と同じ：移動先を先に消す → 移動元が無ければ投げる（移動先は消えたまま）。更新日時は保つ
 * - mode：
 *   - `crash-before`／`crash-after`／`crash-torn`：落ちる（以後の呼び出しは全部投げる＝プロセスが死んだ状態。`revive()` で次の起動）。`torn` は write・copy が途中まで、move が移動先を消した所まで
 *   - `throw-before`：効果が出る前に普通の失敗（投げる）。`throw-after`：**効果が出たのに投げる**。`throw-torn`：write・copy が途中まで書いて投げる／move が移動先を消して投げる
 *   - `lie`：読み取りが嘘をつく（`exists` は逆・`readText` は違う内容・`stat` は null）。書き込みには効かない
 * - 故障の指定は `{ at, mode }`（通し番号）か `{ op, nth?, mode }`（その種類の呼び出しの nth 番目）
 * - `st.faults = [{ at, mode }, …]`：複数の故障（保存の失敗と、その後の読み取りの失敗の組を試す）。`st.fault` は1つ
 * - `st.sticky = [{ op, path? }]`：その呼び出しは毎回失敗する（落ちない。「存在確認だけが失敗する」など）
 */
export class Dead extends Error {}

export const CRASH_MODES = ['crash-before', 'crash-after', 'crash-torn'];
export const THROW_MODES = ['throw-before', 'throw-after', 'throw-torn', 'lie'];

export function makeFaultEnv() {
  /** @type {Map<string, { text: string, mtimeMs: number }>} */
  const files = new Map();
  const kvStore = new Map();
  const st = {
    n: 0, dead: false, fault: null, sticky: [], log: [], muts: [], nowMs: Date.parse('2026-12-03T00:00:00.000Z'), faultHit: null,
  };
  const MUT = new Set(['write', 'move', 'copy', 'remove', 'mkdir', 'kv.set', 'kv.remove']);

  function call(op, args, { effect, torn, lie, read }) {
    if (st.dead) throw new Dead('dead');
    st.n++;
    const idx = st.n;
    st.log.push({ idx, op, args });
    if (MUT.has(op)) st.muts.push({ idx, op, args });
    for (const s of st.sticky) {
      if (s.op === op && (s.path === undefined || s.path === args[0])) throw new Error(`EIO(sticky) ${op} ${args.join(' ')}`);
    }
    // 故障の指定：`at`（通し番号）か、`op`（その種類の呼び出しの `nth` 番目＝既定は1番目。通し番号が前の手順の増減でずれないように）
    const matches = (x) => {
      if (x.at !== undefined) return x.at === idx;
      if (x.op !== op) return false;
      x.seen = (x.seen ?? 0) + 1;
      return x.seen === (x.nth ?? 1);
    };
    const f = [st.fault, ...(st.faults ?? [])].find((x) => x && matches(x));
    if (f) {
      st.faultHit = { idx, op, args, mode: f.mode };
      switch (f.mode) {
        case 'crash-before': st.dead = true; throw new Dead('crash-before');
        case 'crash-after': if (effect) effect(); st.dead = true; throw new Dead('crash-after');
        case 'crash-torn': if (torn) torn(); st.dead = true; throw new Dead('crash-torn');
        case 'throw-before': throw new Error(`EIO ${op}`);
        case 'throw-after': if (effect) effect(); throw new Error(`EIO-after ${op}`);
        case 'throw-torn': if (torn) torn(); throw new Error(`EIO-torn ${op}`);
        case 'lie': if (lie) return lie(); break;
        default: throw new Error(`unknown mode ${f.mode}`);
      }
    }
    if (read) return read();
    if (effect) effect();
    return undefined;
  }

  const put = (p, text, mtimeMs = st.nowMs) => files.set(p, { text, mtimeMs });
  const isDirPrefix = (p) => (p.endsWith('/') ? p : `${p}/`);
  const moveEffect = (from, to) => () => {
    files.delete(to);
    const f = files.get(from);
    if (!f) throw new Error(`ENOENT ${from}`);
    files.delete(from);
    files.set(to, f);
  };

  const io = {
    async exists(p) {
      return call('exists', [p], { read: () => files.has(p) || [...files.keys()].some((k) => k.startsWith(isDirPrefix(p))), lie: () => !files.has(p) });
    },
    async readText(p) {
      return call('readText', [p], {
        read: () => { const f = files.get(p); if (!f) throw new Error(`ENOENT ${p}`); return f.text; },
        lie: () => { const f = files.get(p); return f ? f.text.slice(0, -1) : ''; },
      });
    },
    async writeText(p, text) {
      return call('write', [p], { effect: () => put(p, text), torn: () => put(p, text.slice(0, Math.max(1, Math.floor(text.length / 2)))) });
    },
    async move(from, to) {
      return call('move', [from, to], { effect: moveEffect(from, to), torn: () => { files.delete(to); } });
    },
    async copy(from, to) {
      return call('copy', [from, to], {
        effect: () => { const f = files.get(from); if (!f) throw new Error(`ENOENT ${from}`); files.set(to, { text: f.text, mtimeMs: f.mtimeMs }); },
        torn: () => { const f = files.get(from); if (f) files.set(to, { text: f.text.slice(0, 1), mtimeMs: st.nowMs }); },
      });
    },
    async remove(p) {
      return call('remove', [p], {
        effect: () => {
          if (p.endsWith('/')) { for (const k of [...files.keys()]) if (k.startsWith(p)) files.delete(k); } else files.delete(p);
        },
      });
    },
    async makeDir(p) {
      return call('mkdir', [p], { effect: () => {} });
    },
    async listDir(p) {
      return call('listDir', [p], {
        read: () => {
          const out = new Set();
          for (const k of files.keys()) if (k.startsWith(p)) { const name = k.slice(p.length).split('/')[0]; if (name) out.add(name); }
          return [...out];
        },
      });
    },
    async stat(p) {
      return call('stat', [p], {
        read: () => {
          const f = files.get(p);
          if (f) return { isDirectory: false, size: f.text.length, modifiedAtMs: f.mtimeMs };
          for (const k of files.keys()) if (k.startsWith(isDirPrefix(p))) return { isDirectory: true, size: null, modifiedAtMs: null };
          return null;
        },
        lie: () => null,
      });
    },
  };
  const kv = {
    async get(k) { return call('kv.get', [k], { read: () => (kvStore.has(k) ? kvStore.get(k) : null) }); },
    async set(k, v) { return call('kv.set', [k], { effect: () => kvStore.set(k, v) }); },
    async remove(k) { return call('kv.remove', [k], { effect: () => kvStore.delete(k) }); },
  };

  return {
    io, kv, files, kvStore, st, put,
    snap() { return { files: Object.fromEntries([...files].map(([k, v]) => [k, v.text])), kv: Object.fromEntries(kvStore) }; },
    revive() { st.dead = false; st.fault = null; st.faults = []; st.sticky = []; },
    resetCount() { st.n = 0; st.log = []; st.muts = []; st.faultHit = null; },
    clone() {
      const e = makeFaultEnv();
      for (const [k, v] of files) e.files.set(k, { ...v });
      for (const [k, v] of kvStore) e.kvStore.set(k, v);
      e.st.nowMs = st.nowMs;
      return e;
    },
  };
}
