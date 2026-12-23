/**
 * 辞書の検査（GX-03 の一部・2026-11-28）。全言語が ja と同じキー・同じ補間名・同じ形（文字列か複数形か）を持つ。
 * キーの欠けは `tsc`（`Record<MessageKey, …>`）でも止まるが、補間名と形は型では見えないのでここで見る。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { DICTIONARIES } = await import('./dict/index.ts');
const { APP_LANGUAGES, placeholdersOf, translate } = await import('./i18n-core.ts');

const ja = DICTIONARIES.ja;
const jaKeys = Object.keys(ja).sort();

test('全言語（13言語）の辞書がある', () => {
  equal(APP_LANGUAGES.length, 13);
  deepEqual(Object.keys(DICTIONARIES).sort(), [...APP_LANGUAGES].sort());
});

const KANA = /[぀-ヿㇰ-ㇿｦ-ﾟ]/; // ひらがな・カタカナ（U+3040〜30FF）・小書きのカタカナ・半角カナ
const HAN = /[㐀-䶿一-鿿豈-﫿]/; // 漢字（拡張A・統合漢字・互換漢字）。絵文字（サロゲート）は含まない
const textsOf = (v) => (typeof v === 'string' ? [v] : [v.other, ...(v.one !== undefined ? [v.one] : [])]);
/** 数で語形が変わる言語（one と other の両方を持つ）。ほかは other だけ */
const PLURAL_ONE_LANGS = ['en', 'es', 'fr', 'de', 'pt', 'it'];
/** ラテン文字・タイ文字の言語（漢字が残らない） */
const NO_HAN_LANGS = ['en', 'th', 'es', 'fr', 'de', 'pt', 'id', 'vi', 'it'];

for (const lang of APP_LANGUAGES) {
  const dict = DICTIONARIES[lang];
  test(`${lang}: ja と同じキー（欠け・余りなし）`, () => {
    deepEqual(Object.keys(dict).sort(), jaKeys);
  });
  test(`${lang}: 補間名と形が ja と一致・空の訳が無い`, () => {
    for (const key of jaKeys) {
      const v = dict[key];
      const base = ja[key];
      equal(typeof v, typeof base, `${lang} ${key}: 形が違う`);
      deepEqual(placeholdersOf(v), placeholdersOf(base), `${lang} ${key}: 補間名が違う`);
      const texts = typeof v === 'string' ? [v] : [v.other, ...(v.one !== undefined ? [v.one] : [])];
      for (const t of texts) ok(t.trim().length > 0, `${lang} ${key}: 空の訳`);
    }
  });
}

test('複数形の形：en・es・fr・de・pt・it は one と other の両方・それ以外は other だけ', () => {
  let plurals = 0;
  for (const lang of APP_LANGUAGES) {
    for (const key of jaKeys) {
      const v = DICTIONARIES[lang][key];
      if (typeof v === 'string') continue;
      plurals += 1;
      if (PLURAL_ONE_LANGS.includes(lang)) ok(typeof v.one === 'string' && typeof v.other === 'string', `${lang} ${key}: one と other の両方が要る`);
      else ok(v.one === undefined && typeof v.other === 'string', `${lang} ${key}: other だけ（one は持たない）`);
    }
  }
  ok(plurals > 0);
});

test('fr の one は、other が {count} を持つなら {count} を持つ（fr は 0 も one になるため）', () => {
  let checked = 0;
  for (const key of jaKeys) {
    const v = DICTIONARIES.fr[key];
    if (typeof v === 'string') continue;
    checked += 1;
    if (placeholdersOf(v.other).includes('count')) ok(placeholdersOf(v.one).includes('count'), `fr ${key}: one に {count} が無い`);
  }
  ok(checked > 0);
  // 実際の語形：0 と 1 は one（数字を文に出す）・2 は other
  equal(translate(DICTIONARIES, 'fr', 'proplus.schedule.overlapNotice', { count: 0 }).startsWith('0 paire d’'), true);
  equal(translate(DICTIONARIES, 'fr', 'proplus.schedule.overlapNotice', { count: 1 }).startsWith('1 paire d’'), true);
  equal(translate(DICTIONARIES, 'fr', 'proplus.schedule.overlapNotice', { count: 2 }).startsWith('2 paires d’'), true);
});

test('pt の複数形：0 は other（ブラジルの実用の「0 itens」）・1 は one', () => {
  const v = DICTIONARIES.pt['count.records'];
  equal(translate(DICTIONARIES, 'pt', 'count.records', { count: 0 }), v.other.replace('{count}', '0'));
  equal(translate(DICTIONARIES, 'pt', 'count.records', { count: 1 }), v.one.replace('{count}', '1'));
  equal(translate(DICTIONARIES, 'pt', 'count.records', { count: 2 }), v.other.replace('{count}', '2'));
});

test('ja 以外の12言語の訳に仮名（ひらがな・カタカナ）が残っていない', () => {
  for (const lang of APP_LANGUAGES) {
    if (lang === 'ja') continue;
    for (const key of jaKeys) for (const s of textsOf(DICTIONARIES[lang][key])) ok(!KANA.test(s), `${lang} ${key}: 仮名が残っている`);
  }
});

test('ラテン文字・タイ文字の言語（en・th・es・fr・de・pt・id・vi・it）の訳に漢字が残っていない', () => {
  for (const lang of NO_HAN_LANGS) {
    for (const key of jaKeys) for (const s of textsOf(DICTIONARIES[lang][key])) ok(!HAN.test(s), `${lang} ${key}: 漢字が残っている`);
  }
});

test('自分の言語の名前（language.name.<自分のコード>）：13言語ぶん・空でなく・ja 以外は仮名を含まない', () => {
  for (const lang of APP_LANGUAGES) {
    const name = DICTIONARIES[lang][`language.name.${lang}`];
    ok(typeof name === 'string' && name.trim().length > 0, `${lang}: 自分の言語の名前が空`);
    if (lang !== 'ja') ok(!KANA.test(name), `${lang}: ${name} に仮名`);
  }
  // 自分の呼び名（その言語の文字で）
  const own = Object.fromEntries(APP_LANGUAGES.map((l) => [l, DICTIONARIES[l][`language.name.${l}`]]));
  equal(own.ja, '日本語');
  equal(own.en, 'English');
  equal(own.ko, '한국어');
  equal(own['zh-Hans'], '简体中文');
  equal(own['zh-Hant'], '繁體中文');
  ok(/^[฀-๿ ]+$/.test(own.th), own.th);
  equal(own.es, 'Español');
  equal(own.fr, 'Français');
  equal(own.de, 'Deutsch');
  equal(own.pt, 'Português');
  equal(own.id, 'Bahasa Indonesia');
  equal(own.vi, 'Tiếng Việt');
  equal(own.it, 'Italiano');
  equal(new Set(Object.values(own)).size, 13, '13言語の名前は重複しない');
});

test('アプリ名：正式な多言語名称（Human 判断 T49）が決まるまで、th・es・fr・de・pt・id・vi・it は英語の名前', () => {
  const NAME = 'Travel Rate Camera';
  const withName = jaKeys.filter((k) => textsOf(DICTIONARIES.en[k]).some((s) => s.includes(NAME)));
  ok(withName.length >= 6, 'アプリ名を含むキーが en にある（app.name・currentPlan.a11y.*・nav.pro・appInfo.copyright）');
  for (const lang of ['th', 'es', 'fr', 'de', 'pt', 'id', 'vi', 'it']) {
    equal(DICTIONARIES[lang]['app.name'], NAME, `${lang} app.name`);
    // アプリ名を含む文は、ja も en も同じキー（旧：独自の訳名）で英語の名前を含む
    for (const key of withName) for (const s of textsOf(DICTIONARIES[lang][key])) ok(s.includes(NAME), `${lang} ${key}: 英語の名前が無い`);
    equal(DICTIONARIES[lang]['appInfo.iconMark'], 'T', `${lang} iconMark`);
  }
  // ja の文でアプリ名を含むキーは、en でも含む（取りこぼしなし）
  for (const key of jaKeys) if (textsOf(DICTIONARIES.ja[key]).some((s) => s.includes('旅レートカメラ'))) ok(withName.includes(key), `${key}: en にアプリ名が無い`);
  // zh-Hans は zh-Hant にならった今の訳のまま
  equal(DICTIONARIES['zh-Hans']['app.name'], '旅行汇率相机');
  equal(DICTIONARIES['zh-Hans']['appInfo.iconMark'], '旅');
});

test('ko・zh-Hans・zh-Hant の訳に英語の訳がそのまま残っていない・仮名が混ざっていない', () => {
  const allowSame = new Set(['fx.provider.frankfurter', 'proplus.attachments.kind.pdf', 'proplus.attachments.kind.url', 'proplus.attachments.field.url', 'proplus.attachments.field.url.placeholder', 'purchaseConfirm.legal.separator', 'date.monthDayShort', 'common.ok', 'converter.tripSub', 'converter.direction', 'converter.result.foreignWithRate', 'home.hero.foreignWithRate', 'history.cardSub.foreign', 'tripSwitch.rowSub', 'tripRecords.placePeriod', 'photoTranslation.price.jpyWrap', 'proplus.place.record.label', 'proplus.event.rowTitle', 'aiTranslate.result.pair', 'proplus.assist.draft.change']); // 'OK' は英字2文字なので下の判定にかからないが、意図して同じにする値はここへ書く
  for (const lang of ['ko', 'zh-Hans', 'zh-Hant']) {
    for (const key of jaKeys) {
      const v = DICTIONARIES[lang][key];
      const e = DICTIONARIES.en[key];
      if (typeof v === 'string' && typeof e === 'string' && v === e && !allowSame.has(key) && /[A-Za-z]{3,}/.test(v)) {
        throw new Error(`${lang} ${key}: 英語の訳が残っている`);
      }
      const texts = typeof v === 'string' ? [v] : [v.other, ...(v.one !== undefined ? [v.one] : [])];
      for (const s of texts) if (/[぀-ヿ]/.test(s)) throw new Error(`${lang} ${key}: 仮名が残っている`);
    }
  }
});

test('曜日の並びと状態のラベルのキーは ja で今までの表示と同じ（3画面の共有・Fable 5.2 の監査 nit 2）', async () => {
  const { WEEKDAY_SHORT_KEYS } = await import('./weekday-keys.ts');
  const ja = DICTIONARIES.ja;
  equal(WEEKDAY_SHORT_KEYS.map((k) => ja[k]).join(''), '日月火水木金土');
  const { statusColor } = await import('../theme/tokens.ts');
  equal(ja[statusColor.purchased.labelKey], '購入済み');
  equal(ja[statusColor.candidate.labelKey], '候補');
});
