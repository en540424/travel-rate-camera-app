/**
 * 試験の道具（W-10a3・設計書 §4-14 (12)）：設定の書き込みのレーン（列・取り消しの印・打ち切り・書き直し）の**全部の順**を、偽の置き場と偽のタイマーで流す。
 * W-10a2 の確認の検品（`d26b185` の前の `78f1c2b`）が、本物の `createFxStorage` へ「読み・書き・届く・返る・失敗・打ち切り」を 1 つずつ進めて、
 * 取り消しが消える道（中-F）を見つけた方法を、そのまま試験の道具にした物。
 *
 * - 置き場（`io`）の読み・書きは、検品者（この道具の呼び手）が 1 件ずつ進める。書きは「届く（置き場の中身が変わる）」と「返る（promise が解ける）」を分けられる
 *   （`K`＝届いて返る・`L`＝届くが返らない・`A`＝届いた後で返る・`F`＝届かずに失敗）。タイマー（打ち切り）も 1 つずつ進める
 * - 操作：`R`＝取り消し・`C`＝同意（受け取った日時が違う別々の値）・`P`＝定期更新の切り替え（呼ぶたびに値が反転）・`Q`＝同意と定期更新の選択を 1 回で書く（小-14）
 * - どの時点でも見る線：**S**＝最後の同意の操作が取り消しなら、同意の状態・設定・読み直しの全部が「同意なし」
 * - 終わりの状態（全部の操作が返り、残りの書き込みを「返す」か「返さずに打ち切りを進める」）で見る線：
 *   **L**（逆向き）＝最後が同意で true を返したのに、最後まで同意なし／**F**＝同意が false を返したのに、その同意が効く／
 *   **P**（取りこぼし）＝最後が定期更新で true を返したのに、置き場の値が違う／**Q**＝同意と選択を 1 回で書いた操作が true なのに、片方が置き場に無い／
 *   **H**＝返らない操作
 * - **R2**（置き場の線・W-10a3 小-28）＝最後の同意の操作が取り消しで、それが true を返したのに、置き場に同意が在る。道の途中（窓：返った後〜）と終わりの状態の両方で見る。
 *   置き場が出した順に終わる（`opt.order`）時は 0。出した順でない順で終わる時だけ、置き場に同意が残り得る（取り消しが true を返した後でも、再起動で同意が戻る）
 * - タイマーは `globalThis.setTimeout` を差し替える（`run*` の間だけ。呼び手が `restore()` で戻す）。本物の時間は進めない
 *
 * 置き場が `src` の外（`tools/test-helpers`）なのは、`src` の動的 import を数える W-09 の静的な試験に、この道具を数えさせないため。
 * 標準出力へは書かない（結果は戻り値）。
 */
const SET = 'fx_settings_v1';
const C0 = { version: 1, acceptedAt: '2026-12-01T00:00:00.000Z' };
const INIT = {
  has: JSON.stringify({ consent: C0, periodicUpdate: true }),
  none: null,
};

/** 見つけた違反の集計。`byKind` は種類ごとの `{ paths, example }` */
function newFound() {
  return new Map();
}
function note(found, kind, script, init, path) {
  const e = found.get(kind) ?? { n: 0, scripts: new Set(), example: null };
  e.n += 1;
  e.scripts.add(`${init}:${script}`);
  if (e.example === null || path.length < e.example.path.length) e.example = { script, init, path: [...path] };
  found.set(kind, e);
}

export function createLattice(ST, { now, flushTicks = 40 }) {
  const realSetTimeout = globalThis.setTimeout;
  const realClearTimeout = globalThis.clearTimeout;
  let W = null;
  globalThis.setTimeout = (fn) => {
    const t = { fn, id: ++W.tid, live: true };
    W.timers.push(t);
    return t;
  };
  globalThis.clearTimeout = (t) => {
    if (t && typeof t === 'object') t.live = false;
  };
  const restore = () => {
    globalThis.setTimeout = realSetTimeout;
    globalThis.clearTimeout = realClearTimeout;
  };
  const flush = async (n = flushTicks) => {
    for (let i = 0; i < n; i++) await Promise.resolve();
  };

  function makeWorld(script, init, opt) {
    const w = { seq: 0, data: INIT[init], timers: [], tid: 0, sets: [], gets: [], observing: false, ops: [], next: 0, script, cN: 0, pVal: true };
    const io = {
      get() {
        if (w.observing || !opt.deferGet) return Promise.resolve(w.data);
        return new Promise((res, rej) => {
          w.gets.push({ res, rej, done: false, n: w.gets.length + 1, seq: ++w.seq });
        });
      },
      set(key, value) {
        return new Promise((res, rej) => {
          w.sets.push({ value, res, rej, landed: false, done: false, n: w.sets.length + 1, seq: ++w.seq });
        });
      },
    };
    w.st = ST.createFxStorage(io, { now: () => now, writeTimeoutMs: 5000 });
    return w;
  }

  function issue(w) {
    const kind = w.script[w.next++];
    const op = { kind, result: 'pending', value: null, periodic: null };
    w.ops.push(op);
    let p;
    if (kind === 'R') p = w.st.writeConsent(null);
    else if (kind === 'C') {
      op.value = `2026-12-02T00:00:0${++w.cN}.000Z`;
      p = w.st.writeConsent({ version: 1, acceptedAt: op.value });
    } else if (kind === 'Q') {
      op.value = `2026-12-02T00:00:0${++w.cN}.000Z`;
      w.pVal = !w.pVal;
      op.periodic = w.pVal;
      p = w.st.writeConsent({ version: 1, acceptedAt: op.value }, w.pVal);
    } else {
      w.pVal = !w.pVal;
      op.value = w.pVal;
      p = w.st.writePeriodicUpdate(w.pVal);
    }
    p.then(
      (v) => {
        op.result = v;
      },
      () => {
        op.result = 'threw';
      },
    );
  }

  function events(w, opt) {
    const ev = [];
    if (w.next < w.script.length) ev.push('op');
    if (opt.order) {
      const pend = [
        ...w.gets.filter((g) => !g.done).map((g) => ({ k: 'G', o: g })),
        ...w.sets.filter((x) => !x.done).map((x) => ({ k: 'S', o: x })),
      ].sort((a, b) => a.o.seq - b.o.seq);
      if (pend.length > 0) {
        const h = pend[0];
        if (h.k === 'G') ev.push(`G${h.o.n}`);
        else {
          ev.push(`K${h.o.n}`);
          ev.push(`F${h.o.n}`);
        }
      }
      for (const t of w.timers) if (t.live) ev.push(`T${t.id}`);
      return ev;
    }
    for (const g of w.gets) if (!g.done) ev.push(`G${g.n}`);
    for (const s of w.sets) {
      if (s.done) continue;
      if (!s.landed) {
        ev.push(`K${s.n}`);
        ev.push(`F${s.n}`);
        if (opt.split) ev.push(`L${s.n}`);
      } else ev.push(`A${s.n}`);
    }
    for (const t of w.timers) if (t.live) ev.push(`T${t.id}`);
    return ev;
  }

  function apply(w, e) {
    if (e === 'op') return issue(w);
    const n = Number(e.slice(1));
    const c = e[0];
    if (c === 'G') {
      const g = w.gets[n - 1];
      g.done = true;
      g.res(w.data);
    } else if (c === 'K') {
      const s = w.sets[n - 1];
      s.landed = true;
      s.done = true;
      w.data = s.value;
      s.res();
    } else if (c === 'L') {
      const s = w.sets[n - 1];
      s.landed = true;
      w.data = s.value;
    } else if (c === 'A') {
      const s = w.sets[n - 1];
      s.done = true;
      s.res();
    } else if (c === 'F') {
      const s = w.sets[n - 1];
      s.done = true;
      s.rej(new Error('set'));
    } else if (c === 'T') {
      const t = w.timers.find((x) => x.id === n);
      t.live = false;
      t.fn();
    }
  }

  async function observe(w) {
    w.observing = true;
    const status = await w.st.readConsentStatus();
    const settings = await w.st.readSettings();
    const checked = await w.st.readSettingsChecked();
    w.observing = false;
    return { status, consent: settings?.consent ?? null, checked: checked.ok ? (checked.settings?.consent ?? null) : 'unreadable' };
  }

  const lastConsentOp = (w) => {
    for (let i = w.ops.length - 1; i >= 0; i--) if (w.ops[i].kind !== 'P') return w.ops[i];
    return null;
  };
  const isConsentKind = (k) => k === 'C' || k === 'Q';
  /** 置き場に同意が在るか（置き場の中身そのものを見る。レーンの印は関係しない） */
  const storedHasConsent = (w) => {
    try {
      return (JSON.parse(w.data)?.consent ?? null) !== null;
    } catch {
      return false;
    }
  };
  const revokeReturnedTrue = (w) => {
    const l = lastConsentOp(w);
    return l?.kind === 'R' && l.result === true;
  };
  const sawConsent = (o) => o.status !== 'none' || o.consent !== null || (o.checked !== null && o.checked !== 'unreadable');

  /** 道を流す。`finalize`：false（途中まで）・'hang'（返らない書き込みは返さず、打ち切りだけ進める）・'benign'（残りの書き込みを順に返してから打ち切りを進める） */
  async function run(script, init, path, opt, finalize, observeAll = false) {
    W = makeWorld(script, init, opt);
    const w = W;
    const viol = [];
    // 深さ優先では、道の途中の状態は親の節として見終わっている。ここでは最後の 1 手の後だけ見る（`observeAll` なら全部見る）
    for (let i = 0; i < path.length; i++) {
      apply(w, path[i]);
      await flush();
      if (observeAll || i === path.length - 1) {
        const o = await observe(w);
        const last = lastConsentOp(w);
        if (last?.kind === 'R' && sawConsent(o)) viol.push('S');
        if (revokeReturnedTrue(w) && storedHasConsent(w)) viol.push('R2');
      }
    }
    const avail = events(w, opt);
    if (finalize) {
      if (finalize === 'benign') {
        for (let guard = 0; guard < 60; guard++) {
          const g = w.gets.find((x) => !x.done);
          const st = w.sets.find((x) => !x.done);
          if (g) {
            g.done = true;
            g.res(w.data);
          } else if (st) {
            if (!st.landed) {
              st.landed = true;
              w.data = st.value;
            }
            st.done = true;
            st.res();
          } else break;
          await flush();
          const o1 = await observe(w);
          const l1 = lastConsentOp(w);
          if (l1?.kind === 'R' && sawConsent(o1)) viol.push('S');
          if (guard === 59) viol.push('W');
        }
      }
      for (let guard = 0; guard < 50; guard++) {
        const live = w.timers.filter((t) => t.live);
        if (live.length === 0) break;
        for (const t of live) {
          t.live = false;
          t.fn();
          await flush();
        }
        if (guard === 49) viol.push('H');
      }
      await flush();
      const o = await observe(w);
      const last = lastConsentOp(w);
      const stored = (() => {
        try {
          return JSON.parse(w.data);
        } catch {
          return null;
        }
      })();
      if (w.ops.some((x) => x.result === 'pending' || x.result === 'threw')) viol.push('H');
      if (last?.kind === 'R' && o.status !== 'none') viol.push('S');
      if (revokeReturnedTrue(w) && storedHasConsent(w)) viol.push('R2');
      if (last && isConsentKind(last.kind) && last.result === true && o.status !== 'present') viol.push('L');
      if (last && isConsentKind(last.kind) && last.result === true && o.status === 'present' && stored?.consent?.acceptedAt !== last.value) viol.push('L2');
      if (last && isConsentKind(last.kind) && last.result === false && o.status === 'present' && stored?.consent?.acceptedAt === last.value) viol.push('F');
      if (last && isConsentKind(last.kind) && last.result === false && o.status === 'present' && stored?.consent?.acceptedAt !== last.value && init !== 'has') viol.push('F2');
      const lastP = [...w.ops].reverse().find((x) => x.kind === 'P');
      if (lastP && lastP.result === true && w.ops[w.ops.length - 1] === lastP && stored?.periodicUpdate !== lastP.value) viol.push('P');
      // Q（同意と選択を 1 回で書いた）：true を返した最後の Q の選択が、その後に書いた物が無ければ、置き場に残る
      const lastQ = [...w.ops].reverse().find((x) => x.kind === 'Q');
      if (lastQ && lastQ.result === true && w.ops[w.ops.length - 1] === lastQ && stored?.periodicUpdate !== lastQ.periodic) viol.push('Q');
    }
    return { avail, viol, ops: w.ops.map((x) => `${x.kind}=${x.result}`).join(' '), sets: w.sets.length, data: w.data };
  }

  /** 台本の全部（操作 `len` 個・種類は `kinds`・取り消しか同意を 1 つは含む） */
  function scriptsOf(len, kinds) {
    const out = [];
    const gen = (p) => {
      if (p.length === len) {
        if (p.some((k) => k === 'R' || k === 'C' || k === 'Q')) out.push(p);
        return;
      }
      for (const k of kinds) gen([...p, k]);
    };
    gen([]);
    return out;
  }

  /** 全部の順（深さ優先）。返り値：{ nodes, leaves, found:Map(kind→{n,scripts,example}) } */
  async function dfs({ len, kinds = ['R', 'C', 'P'], opt, inits = ['has', 'none'], only = null, maxNodes = Infinity, trace = null, extraSets = 1 }) {
    const scripts = scriptsOf(len, kinds).filter((s) => only === null || only.test(s.join('')));
    const found = newFound();
    let nodes = 0;
    let leaves = 0;
    for (const init of inits) {
      for (const script of scripts) {
        const stack = [[]];
        while (stack.length > 0 && nodes < maxNodes) {
          const path = stack.pop();
          nodes += 1;
          const t0 = trace ? Date.now() : 0;
          const r = await run(script, init, path, opt, false);
          if (trace) trace(path, Date.now() - t0, r.avail);
          for (const v of r.viol) note(found, v, script.join(''), init, path);
          const done = !r.avail.includes('op');
          if (done) {
            leaves += 1;
            for (const fin of ['hang', 'benign']) {
              const f = await run(script, init, path, opt, fin);
              for (const v of f.viol) note(found, `${v}/${fin}`, script.join(''), init, path);
            }
          }
          // 書き直しが書き込みを増やし続ける道（失敗 → 書き直し → 失敗 …）は、台本の操作の数 + `extraSets` 個目から先を開かない（終わりの状態の判定は、この点でも行う）
          if (r.sets > script.length + extraSets) continue;
          for (const e of r.avail) stack.push([...path, e]);
        }
      }
    }
    return { nodes, leaves, found };
  }

  /** 無作為の道（種つき）。操作 3〜5 個 */
  async function random({ total, seed, opt, kinds = ['R', 'C', 'P'], maxDepth = 40 }) {
    let s = seed;
    const rnd = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    const found = newFound();
    let steps = 0;
    for (let i = 0; i < total; i++) {
      const len = 3 + Math.floor(rnd() * 3);
      const script = Array.from({ length: len }, () => kinds[Math.floor(rnd() * kinds.length)]);
      const init = rnd() < 0.7 ? 'has' : 'none';
      W = makeWorld(script, init, opt);
      const w2 = W;
      const real = [];
      let broke = false;
      for (let d = 0; d < maxDepth; d++) {
        const avail = events(w2, opt);
        if (avail.length === 0) break;
        if (!avail.includes('op') && rnd() < 0.12) break;
        const e = avail[Math.floor(rnd() * avail.length)];
        real.push(e);
        steps += 1;
        apply(w2, e);
        await flush();
        const o = await observe(w2);
        const last = lastConsentOp(w2);
        if (last?.kind === 'R' && sawConsent(o)) {
          note(found, 'S', script.join(''), init, real);
          broke = true;
          break;
        }
        if (revokeReturnedTrue(w2) && storedHasConsent(w2)) note(found, 'R2', script.join(''), init, real);
      }
      if (!broke && w2.next >= script.length) {
        for (const fin of ['hang', 'benign']) {
          const f = await run(script, init, real, opt, fin);
          for (const v of f.viol) note(found, v, script.join(''), init, real);
        }
      }
    }
    return { steps, found };
  }

  return { run, dfs, random, restore, SET };
}

/** 集計を `{ 種類: 道の数 }` にする */
export function countsOf(found) {
  const out = {};
  for (const [k, e] of found) out[k] = e.n;
  return out;
}
