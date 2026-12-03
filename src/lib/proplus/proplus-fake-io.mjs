/**
 * Pro+ の保存の手順（`proplus-storage-core.ts`・`proplus-engine-core.ts`・`attachment-files.ts`）を試すための偽のファイルと kv（テストではない）。
 * `*.test.mjs` から import する。
 *
 * - 書き込み・移動・コピー・削除・フォルダ作成・kv の書き込みは**すべて1つの数（`ctl.mut`）で数える**。`blocked` の時に1回も呼ばれないことを数で確かめる
 * - **落とし方**（`ctl.crashAt = { n, mode }`：n 番目の書き込みの呼び出しで）：
 *   - `before`：効果が出る前に落ちる（その後は何も動かない＝プロセスが死んだ状態。`revive()` で次の起動）
 *   - `after`：効果が出た後に落ちる
 *   - `torn`：書き込みなら途中までの文字列を残して落ちる（書き込み以外は `before`）
 *   - `move_dest_deleted`：移動なら、移動先を消したところで落ちる（iOS の `moveAsync` は「移動先を消してから移動」。移動以外は `before`）
 *   - `throw`：落ちずに、普通の失敗（投げる）。プロセスは生きていて、投げた後の後始末は動く
 * - 落ちた後（`ctl.dead`）は、読み取りを含む全部の呼び出しが投げる（落ちた後の `catch` の後始末が動かないことを再現する）
 */

export class Crash extends Error {
  constructor(msg = 'crash') {
    super(msg);
    this.name = 'Crash';
  }
}

export const CRASH_MODES = ['before', 'after', 'torn', 'move_dest_deleted', 'throw'];

export function createFakeEnv() {
  /** @type {Map<string, { text: string, mtimeMs: number }>} */
  const files = new Map();
  const kvStore = new Map();
  const ctl = {
    mut: 0,
    crashAt: null,
    dead: false,
    log: [],
    nowMs: Date.parse('2026-12-03T00:00:00.000Z'),
    /** 読み取りで投げさせるパス（`exists`・`readText`・`stat`・`listDir`） */
    failRead: new Set(),
    failKvGet: false,
  };

  const alive = () => {
    if (ctl.dead) throw new Crash('process is dead');
  };
  const readGuard = (path) => {
    alive();
    if (ctl.failRead.has(path)) throw new Error(`EIO ${path}`);
  };

  function mutate(label, run, { torn, partial } = {}) {
    alive();
    ctl.mut++;
    ctl.log.push(label);
    const c = ctl.crashAt;
    if (c && ctl.mut === c.n) {
      if (c.mode === 'throw') {
        ctl.crashAt = null;
        throw new Error(`EIO ${label}`);
      }
      if (c.mode === 'after') {
        run();
        ctl.dead = true;
        throw new Crash(`after ${label}`);
      }
      if (c.mode === 'torn' && torn) {
        torn();
        ctl.dead = true;
        throw new Crash(`torn ${label}`);
      }
      if (c.mode === 'move_dest_deleted' && partial) {
        partial();
        ctl.dead = true;
        throw new Crash(`partial ${label}`);
      }
      ctl.dead = true;
      throw new Crash(`before ${label}`);
    }
    run();
  }

  const put = (path, text, mtimeMs = ctl.nowMs) => {
    files.set(path, { text, mtimeMs });
  };

  const io = {
    async exists(path) {
      readGuard(path);
      return files.has(path);
    },
    async readText(path) {
      readGuard(path);
      const f = files.get(path);
      if (!f) throw new Error(`ENOENT ${path}`);
      return f.text;
    },
    async writeText(path, text) {
      mutate(`write ${path}`, () => put(path, text), { torn: () => put(path, text.slice(0, Math.max(1, Math.floor(text.length / 2)))) });
    },
    async move(from, to) {
      mutate(`move ${from} -> ${to}`, () => {
        const f = files.get(from);
        if (!f) throw new Error(`ENOENT ${from}`);
        files.delete(to);
        files.delete(from);
        files.set(to, f);
      }, { partial: () => { files.delete(to); } });
    },
    async copy(from, to) {
      mutate(`copy ${from} -> ${to}`, () => {
        const f = files.get(from);
        if (!f) throw new Error(`ENOENT ${from}`);
        files.set(to, { text: f.text, mtimeMs: ctl.nowMs });
      }, { torn: () => { const f = files.get(from); if (f) files.set(to, { text: f.text.slice(0, 1), mtimeMs: ctl.nowMs }); } });
    },
    async remove(path) {
      mutate(`remove ${path}`, () => {
        if (path.endsWith('/')) {
          for (const k of [...files.keys()]) if (k.startsWith(path)) files.delete(k);
        } else {
          files.delete(path);
        }
      });
    },
    async makeDir(path) {
      mutate(`mkdir ${path}`, () => {});
    },
    async listDir(path) {
      readGuard(path);
      const out = new Set();
      for (const k of files.keys()) {
        if (k.startsWith(path)) {
          const rest = k.slice(path.length);
          const name = rest.split('/')[0];
          if (name) out.add(name);
        }
      }
      return [...out];
    },
    async stat(path) {
      readGuard(path);
      const f = files.get(path);
      if (f) return { isDirectory: false, size: f.text.length, modifiedAtMs: f.mtimeMs };
      for (const k of files.keys()) if (k.startsWith(`${path}/`)) return { isDirectory: true, size: null, modifiedAtMs: null };
      return null;
    },
  };

  const kv = {
    async get(key) {
      alive();
      if (ctl.failKvGet) throw new Error('EIO kv');
      return kvStore.has(key) ? kvStore.get(key) : null;
    },
    async set(key, value) {
      mutate(`kv.set ${key}`, () => kvStore.set(key, value));
    },
    async remove(key) {
      mutate(`kv.remove ${key}`, () => kvStore.delete(key));
    },
  };

  return {
    io,
    kv,
    ctl,
    files,
    kvStore,
    put,
    /** 全ファイルと kv の中身（比べる用） */
    snapshot() {
      return { files: Object.fromEntries([...files].map(([k, v]) => [k, v.text])), kv: Object.fromEntries(kvStore) };
    },
    /** 次の起動（落ちた状態を直す。落とす指定も消す） */
    revive() {
      ctl.dead = false;
      ctl.crashAt = null;
    },
    /** 書き込みの呼び出しの数を0に戻す（ここから先を数える） */
    resetCount() {
      ctl.mut = 0;
      ctl.log = [];
    },
  };
}
