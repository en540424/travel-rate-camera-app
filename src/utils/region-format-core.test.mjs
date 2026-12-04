/**
 * GX-18 G3「地域の書式の土台」の純粋関数の検証（設計書 §4-3 の表・§2-5・INV-GX18-03）。
 *   (1) `normalizeSeparators`・`applySeparators`・`normalizeFirstWeekday`・`resolveRegionFormat` の表（全行）
 *   (2) 性質：既定の書式は恒等／数の部分以外は変わらない／区切りを既定へ戻せば元の文字列／`,`→`.`→`,` の二重の置き換えをしない
 *   (3) 端末の値の全組み合わせ（Node の `Intl` で作れる範囲のロケール）：フラグが偽なら何があっても既定
 *   (4) 静的：このファイルは react-native・expo・辞書の値を import しない（`device-locale-core` の純粋な関数だけ）
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const R = await import('./region-format-core.ts');

const NBSP = ' ';
const NNBSP = ' ';
const THIN = ' ';
const sep = (decimal, grouping) => ({ decimal, grouping });

// ─── (1) §4-3 の表 ─────────────────────────────────────────────────────

test('normalizeSeparators：§4-3 の表（全行）', () => {
  const rows = [
    // [decimal, grouping, 期待]
    [null, ',', sep('.', ',')],
    [undefined, '.', sep('.', ',')],
    ['', ',', sep('.', ',')],
    ['٫', '٬', sep('.', ',')],
    ['x', ' ', sep('.', ',')],
    [1, ',', sep('.', ',')],
    ['.', ',', sep('.', ',')],
    [',', '.', sep(',', '.')],
    [',', NNBSP, sep(',', NNBSP)],
    [',', NBSP, sep(',', NBSP)],
    [',', THIN, sep(',', THIN)],
    [',', ' ', sep(',', NBSP)], // U+0020 は改行しない空白にする
    ['.', '’', sep('.', '’')],
    ['.', "'", sep('.', "'")],
    [',', ',', sep(',', '.')], // 小数点と同じ → 小数点から決める
    ['.', '.', sep('.', ',')],
    ['.', null, sep('.', ',')],
    ['.', '', sep('.', ',')],
    ['.', '٬', sep('.', ',')],
    ['.', ',,', sep('.', ',')],
    ['.', '  ', sep('.', ',')],
    [',', null, sep(',', '.')],
    [',', '', sep(',', '.')],
    [',', '٬', sep(',', '.')],
    [',', 5, sep(',', '.')],
  ];
  for (const [d, g, want] of rows) deepEqual(R.normalizeSeparators(d, g), want, `${JSON.stringify([d, g])}`);
  // 既定は共有の定数（同じ中身）
  deepEqual(R.DEFAULT_SEPARATORS, sep('.', ','));
  deepEqual(R.normalizeSeparators('.', ','), R.DEFAULT_SEPARATORS);
});

test('GROUPING_CHARS は、設計書の8文字（, . U+0020 U+00A0 U+202F U+2009 U+0027 U+2019）', () => {
  deepEqual([...R.GROUPING_CHARS], [',', '.', ' ', NBSP, NNBSP, THIN, "'", '’']);
});

test('applySeparators：§4-3 の表（全行）', () => {
  const rows = [
    ['1,234.56', R.DEFAULT_SEPARATORS, '1,234.56'],
    ['1,234.56', sep(',', '.'), '1.234,56'],
    ['1,234.56', sep(',', ' '), '1 234,56'],
    ['1,234.56', sep('.', '’'), '1’234.56'],
    ['152.50', sep(',', '.'), '152,50'],
    ['0.0062', sep(',', '.'), '0,0062'],
    ['1,980', sep(',', '.'), '1.980'],
    ['1980', sep(',', '.'), '1980'],
    ['1980', sep('.', '’'), '1980'],
    ['', sep(',', '.'), ''],
    ['', R.DEFAULT_SEPARATORS, ''],
    // 第2版：負の符号・指数表記・NaN・∞ には触れない
    ['-1,234.5', sep(',', '.'), '-1.234,5'],
    ['1.5e-7', sep(',', '.'), '1,5e-7'],
    ['NaN', sep(',', '.'), 'NaN'],
    ['∞', sep(',', '.'), '∞'],
    ['-∞', sep(',', '.'), '-∞'],
  ];
  for (const [text, s, want] of rows) equal(R.applySeparators(text, s), want, `${text} ${JSON.stringify(s)}`);
  // 1回の走査：「,」→「.」→「,」の二重の置き換えをしない（ドイツ式の入れ替え）
  equal(R.applySeparators('1,234,567.89', sep(',', '.')), '1.234.567,89');
  equal(R.applySeparators(',.,.', sep(',', '.')), '.,.,');
});

test('normalizeFirstWeekday：1〜7 → 0〜6・それ以外は 0（日曜）', () => {
  for (let v = 1; v <= 7; v++) equal(R.normalizeFirstWeekday(v), v - 1);
  for (const v of [0, 8, -1, 1.5, '2', null, undefined, NaN, Infinity, {}, [], true]) equal(R.normalizeFirstWeekday(v), 0, String(v));
});

test('resolveRegionFormat：§4-3 の表（全行）', () => {
  const DE = { decimalSeparator: ',', digitGroupingSeparator: '.', regionCode: 'DE' };
  // フラグが真でない時は、端末の値を見ずに既定
  for (const enabled of [false, undefined, null, 0, 1, 'true', {}]) {
    deepEqual(R.resolveRegionFormat({ enabled, locales: [DE], calendars: [{ firstWeekday: 2, uses24hourClock: false }] }), R.DEFAULT_REGION_FORMAT, String(enabled));
  }
  // enabled・locales が null・空
  for (const locales of [null, undefined, []]) {
    const f = R.resolveRegionFormat({ enabled: true, locales, calendars: null });
    deepEqual(f.separators, R.DEFAULT_SEPARATORS);
    equal(f.regionCode, null);
  }
  // ドイツ
  deepEqual(R.resolveRegionFormat({ enabled: true, locales: [DE], calendars: [] }), {
    separators: sep(',', '.'),
    regionCode: 'DE',
    clock: '24h',
    firstWeekday: 0,
  });
  // 12/24時間
  equal(R.resolveRegionFormat({ enabled: true, locales: [], calendars: [{ uses24hourClock: false }] }).clock, '12h');
  for (const u of [true, null, undefined, 'false', 0]) equal(R.resolveRegionFormat({ enabled: true, locales: [], calendars: [{ uses24hourClock: u }] }).clock, '24h', String(u));
  equal(R.resolveRegionFormat({ enabled: true, locales: [], calendars: null }).clock, '24h');
  // 週の始まり
  equal(R.resolveRegionFormat({ enabled: true, locales: [], calendars: [{ firstWeekday: 2 }] }).firstWeekday, 1);
  equal(R.resolveRegionFormat({ enabled: true, locales: [], calendars: [{ firstWeekday: 7 }] }).firstWeekday, 6);
  for (const w of [undefined, null, 0, 8, '2', 1.5]) equal(R.resolveRegionFormat({ enabled: true, locales: [], calendars: [{ firstWeekday: w }] }).firstWeekday, 0, String(w));
  // 先頭の要素だけを見る
  equal(R.resolveRegionFormat({ enabled: true, locales: [DE, { decimalSeparator: '.', digitGroupingSeparator: ',' }], calendars: [] }).separators.decimal, ',');
  // 桁区切りが読めない・小数点と同じ → 小数点から決める
  deepEqual(R.resolveRegionFormat({ enabled: true, locales: [{ decimalSeparator: ',', digitGroupingSeparator: ',' }], calendars: [] }).separators, sep(',', '.'));
  deepEqual(R.resolveRegionFormat({ enabled: true, locales: [{ decimalSeparator: ',', digitGroupingSeparator: '٬' }], calendars: [] }).separators, sep(',', '.'));
  deepEqual(R.resolveRegionFormat({ enabled: true, locales: [{ decimalSeparator: '٫', digitGroupingSeparator: '٬' }], calendars: [] }).separators, R.DEFAULT_SEPARATORS);
  // 地域のコード：英字2文字だけ（大文字へ）
  equal(R.resolveRegionFormat({ enabled: true, locales: [{ regionCode: ' us ' }], calendars: [] }).regionCode, 'US');
  equal(R.resolveRegionFormat({ enabled: true, locales: [{ regionCode: '419' }], calendars: [] }).regionCode, null);
  // 既定の定数
  deepEqual(R.DEFAULT_REGION_FORMAT, { separators: sep('.', ','), regionCode: null, clock: '24h', firstWeekday: 0 });
});

// ─── (2) 性質 ───────────────────────────────────────────────────────────

const SEPS = [R.DEFAULT_SEPARATORS, sep(',', '.'), sep('.', '’'), sep(',', NBSP), sep(',', NNBSP), sep('.', "'"), sep(',', THIN)];

/** 設計書 §6-2：その区切りを既定へ戻す（applySeparators の逆）。数の部分に `,` `.` の元の文字が無い前提で1文字ずつ戻す */
function revert(text, s) {
  let out = '';
  for (const ch of text) out += ch === s.grouping ? ',' : ch === s.decimal ? '.' : ch;
  return out;
}

test('性質：既定の区切りは恒等（どんな文字列でも1文字も変わらない）', () => {
  const samples = ['', '1,234.56', '-0', 'NaN', '∞', 'abc,def.ghi', '¥1,980', '1e+21', ',,..', ' '];
  for (const t of samples) equal(R.applySeparators(t, R.DEFAULT_SEPARATORS), t);
  // 既定と同じ中身の別オブジェクトでも恒等
  for (const t of samples) equal(R.applySeparators(t, sep('.', ',')), t);
});

test('性質：数の文字列（en-US 形式）に各区切りを当て、区切りを戻すと元の文字列。数字・符号の位置は変わらない', () => {
  const nums = ['0', '1', '12', '123', '1,234', '12,345', '123,456', '1,234,567', '1,234.5', '1,234.56', '0.0062', '0.5', '-1,234.5', '-0.5', '15,000', '999,999,999.99', '1e-7', '1.5e-7'];
  for (const n of nums) {
    for (const s of SEPS) {
      const shown = R.applySeparators(n, s);
      equal(shown.length, n.length, `${n} ${JSON.stringify(s)}: 長さが変わらない（1文字ずつの置き換え）`);
      equal(revert(shown, s), n, `${n} ${JSON.stringify(s)}`);
      // 数字・符号・e はそのまま
      equal(shown.replace(/[^0-9\-e]/g, ''), n.replace(/[^0-9\-e]/g, ''));
    }
  }
});

test('性質：小数点は「.」→ 小数点・桁区切りは「,」→ 桁区切りの数だけ（個数が保たれる）', () => {
  for (const s of SEPS) {
    const shown = R.applySeparators('1,234,567.89', s);
    equal([...shown].filter((c) => c === s.grouping).length >= 2, true);
    equal(shown.endsWith(`${s.decimal}89`), true, JSON.stringify(s));
  }
});

// ─── (3) 端末の値の全組み合わせ：フラグが偽なら何があっても既定 ─────────────────────────

test('端末の値（Node の Intl で作れる48ロケール × 暦の設定 × フラグの値）：フラグが偽なら常に既定。真なら区切りは正規化された組', (t) => {
  const LOCALES = [
    'ja-JP', 'en-US', 'en-GB', 'en-IN', 'en-AU', 'de-DE', 'de-CH', 'de-AT', 'fr-FR', 'fr-CH', 'fr-CA', 'es-ES', 'es-MX', 'es-AR', 'it-IT', 'it-CH', 'pt-BR', 'pt-PT',
    'nl-NL', 'sv-SE', 'nb-NO', 'da-DK', 'fi-FI', 'pl-PL', 'cs-CZ', 'hu-HU', 'ru-RU', 'uk-UA', 'tr-TR', 'el-GR', 'ar-EG', 'ar-SA', 'fa-IR', 'he-IL', 'hi-IN', 'bn-BD',
    'th-TH', 'vi-VN', 'id-ID', 'ms-MY', 'ko-KR', 'zh-CN', 'zh-TW', 'zh-HK', 'bg-BG', 'ro-RO', 'sk-SK', 'hr-HR',
  ];
  let n = 0;
  for (const tag of LOCALES) {
    const parts = new Intl.NumberFormat(tag).formatToParts(1234567.5);
    const locale = {
      languageTag: tag,
      regionCode: tag.split('-')[1],
      decimalSeparator: parts.find((p) => p.type === 'decimal')?.value ?? null,
      digitGroupingSeparator: parts.find((p) => p.type === 'group')?.value ?? null,
    };
    for (const calendar of [{ firstWeekday: 1, uses24hourClock: true }, { firstWeekday: 2, uses24hourClock: false }, { firstWeekday: 7 }, {}, null]) {
      for (const enabled of [false, undefined, 'true', 1]) {
        deepEqual(R.resolveRegionFormat({ enabled, locales: [locale], calendars: calendar ? [calendar] : [] }), R.DEFAULT_REGION_FORMAT, `${tag} enabled=${String(enabled)}`);
        n++;
      }
      const f = R.resolveRegionFormat({ enabled: true, locales: [locale], calendars: calendar ? [calendar] : [] });
      // 正規化された組：小数点は . か ,・桁区切りは許可の文字1つで小数点と違う
      ok(f.separators.decimal === '.' || f.separators.decimal === ',', tag);
      ok(R.GROUPING_CHARS.includes(f.separators.grouping), `${tag}: ${JSON.stringify(f.separators)}`);
      ok(f.separators.grouping !== f.separators.decimal, tag);
      ok(f.separators.grouping !== ' ', `${tag}: U+0020 は残さない`);
      // 数の表示が壊れない（区切りを当てて戻せる）
      equal(revert(R.applySeparators('1,234,567.5', f.separators), f.separators), '1,234,567.5', tag);
      n++;
    }
  }
  t.diagnostic(`ℹ 端末の値の全組み合わせ：${n} 件（フラグが偽は全部既定）`);
});

// ─── (4) 静的 ───────────────────────────────────────────────────────────

const SRC = join(import.meta.dirname, '..');
const code = (s) => s.replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

test('静的：region-format-core.ts は react-native・expo・辞書・画面を import しない（device-locale-core の純粋な関数・型だけ）', () => {
  const src = code(readFileSync(join(SRC, 'utils', 'region-format-core.ts'), 'utf8'));
  const imports = [...src.matchAll(/from '([^']+)'/g)].map((m) => m[1]);
  deepEqual(imports, ['@/i18n/device-locale-core']);
  ok(!/\bIntl\b|toLocaleString|navigator|Platform\.|from 'expo|react-native/.test(src), 'Intl・toLocaleString・端末の値を直接読まない');
  // 日本語の文字列をコードに置かない（ja-literals）
  ok(!/['"`][^'"`\n]*[぀-ヿ一-鿿][^'"`\n]*['"`]/.test(src));
});
