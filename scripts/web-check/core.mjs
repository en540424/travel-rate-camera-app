// 台本の純粋な部分（引数・一覧の食い違い・分け方・1 画面の合否・まとめ）。ブラウザもファイルも触らない（試験：`src/lib/web-check-script.test.mjs`）

export const WIDTHS = [320, 393];

/** 表示言語 → ブラウザの `locale`（Web はルートのレイアウトがブラウザの言語へ切り替える。製品のコードは変えない） */
export const BROWSER_LOCALES = {
  ja: 'ja-JP', en: 'en-US', ko: 'ko-KR', 'zh-Hans': 'zh-CN', 'zh-Hant': 'zh-TW', th: 'th-TH', es: 'es-ES',
  fr: 'fr-FR', de: 'de-DE', pt: 'pt-BR', id: 'id-ID', vi: 'vi-VN', it: 'it-IT',
};

/** その言語で出ていたら「見つかりません」と数える文のキー */
export const NOT_FOUND_KEYS = [
  'proplus.openedTrip.notFound', 'proplus.place.error.notFound', 'proplus.event.error.notFound', 'proplus.notes.error.notFound',
  'proplus.reminders.error.notFound', 'proplus.attachments.error.notFound', 'proplus.attachments.error.ownerNotFound', 'tripEdit.notFound',
];

/** 画面の組。省くと `proplus` だけ（前からの 24 画面。流している途中の点検と同じ分け方・同じまとめになる） */
export const GROUPS = ['proplus', 'core', 'states'];

/**
 * `src/app/` のファイル名の一覧（下の階層は `/` か `\` 区切り）→ 画面の経路（拡張子なし）。
 * `_layout` と `+native-intent` は画面でないので除く。`.web`・`.native` などは 1 つにまとめる
 */
export function routeFiles(names) {
  const out = names
    .map((n) => n.replace(/\\/g, '/'))
    .filter((n) => {
      const base = n.slice(n.lastIndexOf('/') + 1);
      return /\.(tsx|ts|jsx|js)$/.test(base) && !/\.d\.ts$/.test(base) && !base.startsWith('_') && !base.startsWith('+native-intent.');
    })
    .map((n) => n.replace(/\.(tsx|ts|jsx|js)$/, '').replace(/\.(web|native|ios|android)$/, ''));
  return [...new Set(out)].sort();
}

/** 表の行 → `src/app/` からの経路。`root` の行は `file` がそのまま経路、無い行は `proplus/` の下 */
export const routeOf = (s) => (s.root ? s.file : `proplus/${s.file}`);

/** 経路 → URL の道（`(tabs)` などの組と、末尾の `index` は URL に出ない） */
export function urlPathOf(route) {
  const parts = route.split('/').filter((p) => !/^\(.*\)$/.test(p));
  if (parts.at(-1) === 'index') parts.pop();
  return `/${parts.join('/')}`;
}

/** 末尾の `/` をそろえる（最初の画面は `/`） */
export const normalizePath = (p) => p.replace(/\/+$/, '') || '/';

/** `files`（経路の一覧）の全部が「見る」か「開けない」のどちらか片方に在る事 */
export function screenMismatch(files, screens, unsupported) {
  const seen = new Set(screens.map(routeOf));
  const no = new Set(unsupported.map(routeOf));
  const listed = new Set([...seen, ...no]);
  const names = screens.map((s) => s.name);
  return {
    missing: files.filter((f) => !listed.has(f)),
    extra: [...listed].filter((f) => !files.includes(f)),
    duplicate: names.filter((n, i) => names.indexOf(n) !== i),
    both: [...seen].filter((f) => no.has(f)),
  };
}

function list(value, all, label) {
  if (value === undefined) return [...all];
  const picked = String(value).split(',').map((v) => v.trim()).filter(Boolean);
  const unknown = picked.filter((p) => !all.includes(p));
  if (picked.length === 0 || unknown.length > 0) throw new Error(`${label} の指定が違う: ${unknown.join(',') || '(空)'}（使える物: ${all.join(',')}）`);
  return all.filter((a) => picked.includes(a));
}

/**
 * `--名前 値`。知らない指定は投げる（打ち間違いで全部流れないように）。`screens` は表の行（`name`・`group`）。
 * `--group` を省くと `proplus`。ただし `--screens` で名前を指した時は全部の組から選べる
 */
export function parseArgs(argv, { languages, screens }) {
  const valued = ['dist', 'out', 'lang', 'width', 'group', 'screens', 'part', 'limit-ms'];
  const got = {};
  for (let i = 0; i < argv.length; i += 1) {
    const name = argv[i].replace(/^--/, '');
    if (argv[i] === '--shots') got.shots = true;
    else if (argv[i].startsWith('--') && valued.includes(name) && argv[i + 1] !== undefined) got[name] = argv[(i += 1)];
    else throw new Error(`知らない指定: ${argv[i]}`);
  }
  let part = null;
  if (got.part !== undefined) {
    const m = /^([1-9]\d*)\/([1-9]\d*)$/.exec(got.part);
    if (!m || Number(m[1]) > Number(m[2])) throw new Error(`--part は 1/3 の形: ${got.part}`);
    part = { index: Number(m[1]), of: Number(m[2]) };
  }
  const limitMs = got['limit-ms'] === undefined ? 55000 : Number(got['limit-ms']);
  if (!Number.isFinite(limitMs) || limitMs <= 0) throw new Error(`--limit-ms は正の数: ${got['limit-ms']}`);
  let groups = got.screens === undefined ? ['proplus'] : [...GROUPS];
  if (got.group !== undefined) groups = got.group === 'all' ? [...GROUPS] : list(got.group, GROUPS, '--group');
  const pool = screens.filter((s) => groups.includes(s.group)).map((s) => s.name);
  return {
    dist: got.dist ?? null,
    out: got.out ?? null,
    langs: list(got.lang, languages, '--lang'),
    widths: list(got.width, WIDTHS.map(String), '--width').map(Number),
    groups,
    screens: list(got.screens, pool, '--screens'),
    part,
    limitMs,
    shots: got.shots === true,
  };
}

/** 言語×組ごとの `run.mjs` の命令（`commands.mjs`。幅は 1 本にまとめる＝1 本 1 分前後）。場所に空白があってもよいように引用符で囲む */
export function commandLines({ dist, out, langs, widths, groups }) {
  return langs.flatMap((lang) => groups.map(
    (group) => `node scripts/web-check/run.mjs --dist "${dist}" --out "${out}" --group ${group} --lang ${lang} --width ${widths.join(',')} --limit-ms 150000`,
  ));
}

/** `i/n` の分け（n 個に順に配る。全部を合わせると元の一覧） */
export function partOf(items, part) {
  return part === null ? [...items] : items.filter((_, i) => i % part.of === part.index - 1);
}

/** 文の中の、辞書のキーそのもの（訳されていない）と、埋まっていない `{名前}` */
export function findRawKeys(text, keys) {
  const tokens = text.match(/[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)+/g) ?? [];
  const holes = text.match(/\{[A-Za-z0-9_]+\}/g) ?? [];
  return [...new Set([...tokens.filter((t) => keys.has(t)), ...holes])];
}

/** 1 画面の見た結果 → 落とした理由の一覧（空なら合格） */
export function problemsOf(row) {
  const out = [];
  if (row.crashed.length > 0) out.push('crashed');
  if (row.notFound.length > 0) out.push('notFound');
  if (row.external.length > 0) out.push('external');
  if (row.missing.length > 0) out.push('missing');
  if (row.wrongPath !== null) out.push('wrongPath');
  if (row.rawKeys.length > 0) out.push('rawKeys');
  if (row.overflow.length > 0) out.push('overflow');
  if (row.clipped.length > 0) out.push('clipped');
  return out;
}

export const cellKey = (lang, width, screen) => `${lang}|${width}|${screen}`;

/** 流した物を後でまとめる。同じ 言語×幅×画面 は新しい方。流していない組は「未実施」（合格にしない） */
export function summarize(rows, { langs, widths, screens }) {
  const latest = new Map();
  for (const row of rows) {
    const key = cellKey(row.lang, row.width, row.screen);
    const prev = latest.get(key);
    if (!prev || prev.at <= row.at) latest.set(key, row);
  }
  const failed = [];
  const notRun = [];
  const builds = new Set();
  let passed = 0;
  for (const lang of langs) {
    for (const width of widths) {
      for (const screen of screens) {
        const row = latest.get(cellKey(lang, width, screen));
        if (!row) notRun.push({ lang, width, screen });
        else {
          builds.add(row.build);
          const problems = problemsOf(row);
          if (problems.length > 0) failed.push({ lang, width, screen, problems });
          else passed += 1;
        }
      }
    }
  }
  return { total: langs.length * widths.length * screens.length, passed, failed, notRun, mixedBuilds: builds.size > 1 };
}

/** 終了コード：失敗あり 1・失敗は無いが流していない物あり（または別の書き出しが混ざった） 3・全部合格 0 */
export function exitCodeOf(summary) {
  if (summary.failed.length > 0) return 1;
  return summary.notRun.length > 0 || summary.mixedBuilds ? 3 : 0;
}
