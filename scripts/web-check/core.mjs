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
export const GROUPS = ['proplus', 'core', 'states', 'home', 'colors', 'cover'];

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
export function parseArgs(argv, { languages, screens, shapeRows }) {
  const valued = ['dist', 'out', 'lang', 'width', 'group', 'screens', 'part', 'limit-ms', 'shape'];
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
  // `--shape` は公開する形の表（`shapes.mjs`）で行を上書きする。省くと組は全部
  const shape = got.shape ?? null;
  const rows = shape === null ? screens : shapeRows(shape, screens).rows;
  let groups = got.screens === undefined && shape === null ? ['proplus'] : [...GROUPS];
  if (got.group !== undefined) groups = got.group === 'all' ? [...GROUPS] : list(got.group, GROUPS, '--group');
  const pool = rows.filter((s) => groups.includes(s.group)).map((s) => s.name);
  return {
    dist: got.dist ?? null,
    out: got.out ?? null,
    langs: list(got.lang, languages, '--lang'),
    widths: list(got.width, WIDTHS.map(String), '--width').map(Number),
    groups,
    screens: list(got.screens, pool, '--screens'),
    shape,
    rows,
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

/** キーの形に見えても数えない末尾（ファイル名・ドメイン） */
const NOT_KEY_TAIL = /\.(csv|json|pdf|png|jpe?g|txt|zip|db|com|net|org|jp|app|io|html)$/i;

const namespaces = new WeakMap();

/**
 * 文の中の、辞書のキーの形（先頭の区切りが辞書の名前空間に在る `a.b.c`。辞書に無いキーも出ていれば数える）と、埋まっていない `{名前}`。
 * URL・メールの宛先・ファイル名・版の番号（数字で始まる・`v1.2`）は数えない
 */
export function findRawKeys(text, keys) {
  let spaces = namespaces.get(keys);
  if (!spaces) namespaces.set(keys, (spaces = new Set([...keys].map((k) => k.split('.')[0]))));
  const bare = text.replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, ' ').replace(/\S+@\S+/g, ' ');
  const tokens = bare.match(/[A-Za-z][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+)+/g) ?? [];
  const holes = text.match(/\{[A-Za-z0-9_]+\}/g) ?? [];
  return [...new Set([...tokens.filter((t) => keys.has(t) || (spaces.has(t.split('.')[0]) && !NOT_KEY_TAIL.test(t))), ...holes])];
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
  if (row.hidden) out.push('hidden');
  // `--shape` の行だけが持つ
  if (row.forbidden?.length > 0) out.push('forbidden');
  return out;
}

/**
 * 「要確認」（合格にも失敗にも数えない）：省略（…）された文のうち、利用者が入れる文（見本の長い名前を含む）と「タブ」の区分でない物、
 * と、出るはずの物の待ちが時間切れになった事
 */
export const reviewOf = (row) => [
  ...new Set((row.omitted ?? []).filter((o) => !o.name && !o.tab).map((o) => o.text)),
  ...(row.timedOut ? ['(待ちの時間切れ)'] : []),
  ...(row.deadEnd ? ['(押せる物が無い)'] : []),
  ...(row.editableInputs?.length > 0 ? [`(書き込める入力欄: ${row.editableInputs.join(' / ')})`] : []),
];

/** 下のタブの名前と、上の帯の戻るの字の省略（Web の字の幅・部品は実機と違うので、別の区分） */
export const tabsOf = (row) => [...new Set((row.omitted ?? []).filter((o) => o.tab && !o.name).map((o) => o.text))];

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
  const review = [];
  const tabs = [];
  // 道具の commit・書き出しの commit・書き出しの時刻。どれかが 2 つ以上なら混ざっている
  const seen = { build: new Set(), tool: new Set(), source: new Set() };
  let passed = 0;
  for (const lang of langs) {
    for (const width of widths) {
      for (const screen of screens) {
        const row = latest.get(cellKey(lang, width, screen));
        if (!row) notRun.push({ lang, width, screen });
        else {
          for (const [k, v] of Object.entries(seen)) v.add(row[k] ?? '不明');
          const problems = problemsOf(row);
          if (tabsOf(row).length > 0) tabs.push({ lang, width, screen, items: tabsOf(row) });
          if (problems.length > 0) failed.push({ lang, width, screen, problems });
          if (reviewOf(row).length > 0) review.push({ lang, width, screen, items: reviewOf(row) });
          else if (problems.length === 0) passed += 1;
        }
      }
    }
  }
  // 今回の指定で数えていない行（ほかの組・言語・幅・表から消えた画面）
  const wanted = new Set(langs.flatMap((l) => widths.flatMap((w) => screens.map((s) => cellKey(l, w, s)))));
  const ignored = [...latest.keys()].filter((key) => !wanted.has(key));
  const mixed = Object.entries(seen).filter(([, v]) => v.size > 1).map(([k]) => k);
  // 全部の行で印が取れていない（混ざっていても気付けない）
  const unknown = ['tool', 'source'].filter((k) => seen[k].size === 1 && seen[k].has('不明'));
  const ignoredFailed = ignored.filter((key) => problemsOf(latest.get(key)).length > 0);
  return { total: langs.length * widths.length * screens.length, passed, failed, review, tabs, notRun, ignored, ignoredFailed, mixed, unknown, mixedBuilds: mixed.length > 0 };
}

/** 終了コード：0 画面は 2・失敗あり 1・流していない物あり（または別の版が混ざった） 3・失敗は無いが要確認あり 4・全部合格 0 */
export function exitCodeOf(summary) {
  if (summary.total === 0) return 2;
  if (summary.failed.length > 0) return 1;
  if (summary.notRun.length > 0 || summary.mixedBuilds) return 3;
  return summary.review.length > 0 ? 4 : 0;
}

/** 失敗と要確認の両方に在る行の数（合格＋失敗＋要確認−これ＋未実施＝全部） */
const overlapOf = (summary) => summary.review.filter((r) => summary.failed.some((f) => cellKey(f.lang, f.width, f.screen) === cellKey(r.lang, r.width, r.screen))).length;

/** 結果の文（`run.mjs`・`merge.mjs` の表示） */
export function reportLines(summary) {
  const at = (r) => `${r.lang} ${r.width} ${r.screen}`;
  return [
    `合格 ${summary.passed}／失敗 ${summary.failed.length}／要確認 ${summary.review.length}（うち失敗と重なる ${overlapOf(summary)}）／未実施 ${summary.notRun.length}（全 ${summary.total}）`,
    ...summary.failed.map((f) => `NG ${at(f)} ${f.problems.join(',')}`),
    ...summary.review.map((r) => `要確認 ${at(r)} ${r.items.join(' | ')}`),
    ...summary.tabs.map((r) => `タブ ${at(r)} ${r.items.join(' | ')}`),
    ...(summary.unknown.length > 0 ? [`注意: どの行も印が「不明」（${summary.unknown.join(',')}。書き出しの後の stamp.mjs と git を確かめる。版が混ざっても気付けない）`] : []),
    ...(summary.mixedBuilds ? [`注意: 違う版の結果が混ざっている（${summary.mixed.join(',')}。結果の場所を空にして流し直す）`] : []),
  ];
}
