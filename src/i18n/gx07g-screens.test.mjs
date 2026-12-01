/**
 * GX-07 画面群 G（その他）の1回目：データ管理・ヘルプ・アプリについて・通貨選択・各レイアウトの題と下タブのラベル。
 * 置き換え前に直書きだった日本語が、辞書の ja の値として1文字も変わっていないこと、
 * レイアウトが（下タブの構成を変えずに）そのキーを使っていること、CSV の中身を画面のキーと共用していないことを固定する。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { DICTIONARIES } = await import('./dict/index.ts');
const { translate } = await import('./i18n-core.ts');

const src = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const ja = (key, params) => translate(DICTIONARIES, 'ja', key, params);
const en = (key, params) => translate(DICTIONARIES, 'en', key, params);

// ─── 下タブ：ラベルだけをキーにする（数・順・name・表示条件は不変）──────────────

test('下タブ：7つの name と順は従来どおりで、ラベルは tabs.* のキー（ja は従来の表示）', () => {
  const tabs = src('../app/(tabs)/_layout.tsx');
  const screens = [...tabs.matchAll(/<Tabs\.Screen\s+name="([^"]+)"\s+options=\{\{\s+title: t\('([^']+)'\)/g)].map((m) => [m[1], m[2]]);
  deepEqual(screens, [
    ['index', 'tabs.camera'],
    ['translation', 'tabs.translation'],
    ['converter', 'tabs.converter'],
    ['history', 'tabs.history'],
    ['calendar', 'tabs.calendar'],
    ['analytics', 'tabs.analytics'],
    ['settings', 'tabs.settings'],
  ]);
  deepEqual(screens.map(([, k]) => ja(k)), ['カメラ', '翻訳', '換算', '履歴', 'カレンダー', '分析', '設定']);
  // 翻訳タブは iOS 以外では出さない条件が残っている
  ok(tabs.includes("...(Platform.OS !== 'ios' ? { href: null } : {})"));
  ok(tabs.includes('const t = useT();'));
});

test('下タブ：未保存の変更の確認 Alert は既存の itemEdit.alert.discard.* で、ja は従来の文', () => {
  const tabs = src('../app/(tabs)/_layout.tsx');
  for (const k of ['title', 'body', 'keep', 'confirm']) ok(tabs.includes(`t('itemEdit.alert.discard.${k}')`), k);
  equal(ja('itemEdit.alert.discard.title'), '変更内容を破棄しますか？');
  equal(ja('itemEdit.alert.discard.body'), '保存していない変更があります。移動すると変更は破棄されます。');
  equal(ja('itemEdit.alert.discard.keep'), '編集を続ける');
  equal(ja('itemEdit.alert.discard.confirm'), '破棄して移動');
});

test('Web のタブ：4つの name・href と、ラベルのキーが従来の表示', () => {
  const web = src('../components/app-tabs.web.tsx');
  const items = [...web.matchAll(/name: '([^']+)',\s+href: '([^']+)'\s+as const, label: '([^']+)'/g)].map((m) => [m[1], m[2], m[3]]);
  deepEqual(items.map(([n, h]) => [n, h]), [['index', '/'], ['converter', '/converter'], ['history', '/history'], ['settings', '/settings']]);
  deepEqual(items.map(([, , k]) => ja(k)), ['📷 カメラ', '換算', '履歴', '設定']);
  ok(web.includes('{t(label)}'));
});

// ─── レイアウトの題 ───────────────────────────────────────────────────

test('ルートの Stack：画面の題のキーと、ja が従来の題と同じ', () => {
  const layout = src('../app/_layout.tsx');
  const expected = {
    'rate-setup': ['レート設定'],
    'data-management': ['データ管理'],
    help: ['ヘルプ・使い方'],
    'app-info': ['アプリについて'],
    pro: ['旅レートカメラ Pro'],
    'purchase-confirm': ['購入の確認'],
    'trip-create': ['新しい旅行'],
    'pro-features': ['無料版とProの違い'],
    'trip-list': ['旅行'],
    'trip-edit': ['旅行を編集'],
    'trip-records': ['旅行の記録'],
    'trip-record-edit': ['編集'],
    'currency-select': ['通貨を選ぶ'],
    'translation-language-select': ['言語を選ぶ'],
    'purchase-restore': ['購入を復元'],
  };
  for (const [name, [title]] of Object.entries(expected)) {
    const m = new RegExp(`name="${name}"[\\s\\S]{0,160}?title: t\\('([^']+)'\\)`).exec(layout);
    ok(m, `${name}: title が t() でない`);
    equal(ja(m[1]), title, `${name}: ${m[1]}`);
  }
  ok(layout.includes("headerBackTitle: t('nav.tripRecords')"));
  equal(ja('nav.tripRecords'), '旅行の記録');
  // 下タブ（(tabs)）の題は空のまま
  ok(layout.includes(`<Stack.Screen name="(tabs)" options={{ title: '' }} />`));
  ok(layout.includes('const t = useT();'));
});

test('Pro+ の Stack：題のキーと、ja が従来の題と同じ。フラグが無効なら戻す処理は t の後ろ（フックの順を保つ）', () => {
  const layout = src('../app/proplus/_layout.tsx');
  const expected = { index: null, map: '買い物マップ', 'place-edit': '場所', schedule: '旅行の予定', 'event-edit': '予定', 'ai-translate': 'AI翻訳', plans: 'Pro+のプラン' };
  for (const [name, title] of Object.entries(expected)) {
    if (title === null) continue;
    const m = new RegExp(`name="${name}" options=\\{\\{ title: t\\('([^']+)'\\)`).exec(layout);
    ok(m, `${name}: title が t() でない`);
    equal(ja(m[1]), title, `${name}: ${m[1]}`);
  }
  ok(layout.includes("headerBackTitle: t('common.back')"));
  equal(ja('common.back'), '戻る');
  ok(layout.indexOf('const t = useT();') < layout.indexOf("access === 'hidden'"));
});

// ─── データ管理：画面の文と、CSV の中身の分離 ──────────────────────────────

test('データ管理：画面の ja は従来の文と1文字も違わない（補間・改行・複数形を含む）', () => {
  for (const [total, shown] of [[501, 500], [3, 2], [1234, 500]]) {
    equal(ja('dataManagement.alert.partial.body', { total, shown }), `この旅行には${total}件の記録がありますが、書き出せるのは新しい方から${shown}件です。`);
    equal(ja('dataManagement.alert.partial.confirm', { count: shown }), `${shown}件を書き出す`);
  }
  for (const n of [0, 1, 7, 500]) equal(ja('dataManagement.export.count', { count: n }), `${n}件`);
  equal(en('dataManagement.export.count', { count: 1 }), '1 record');
  equal(en('dataManagement.export.count', { count: 2 }), '2 records');
  equal(ja('dataManagement.note.backup.body'), '現在、データはこの端末内に保存されています。\nアプリを削除すると、保存した旅行・履歴・写真は失われる場合があります。\n機種変更やバックアップ機能は今後の検討項目です。');
  equal(ja('dataManagement.note.local.body'), '記録・写真はすべてこの端末内にのみ保存されます。クラウドには送信されません。');
  equal(ja('dataManagement.alert.noRecords.title'), '書き出せる記録がありません');
  equal(ja('dataManagement.alert.noRecords.body'), 'この旅行にはまだ保存された記録がありません。記録を保存してからお試しください。');
  equal(ja('dataManagement.alert.partial.title'), 'すべての記録は書き出せません');
  equal(ja('dataManagement.alert.unavailable.title'), 'この端末では書き出せません');
  equal(ja('dataManagement.alert.unavailable.body'), 'ファイルの共有に対応していません。');
  equal(ja('dataManagement.alert.exportFailed.title'), '書き出せませんでした');
  equal(ja('dataManagement.alert.exportFailed.body'), 'CSVの作成中にエラーが発生しました。もう一度お試しください。');
  equal(ja('dataManagement.alert.clear.title.trip'), 'この旅行の履歴を削除しますか？');
  equal(ja('dataManagement.alert.clear.title.all'), 'すべての履歴を削除しますか？');
  equal(ja('dataManagement.alert.clear.body'), 'この操作は取り消せません。削除した記録は元に戻せません。');
  equal(ja('dataManagement.alert.clearFailed.title'), '削除できませんでした');
  equal(ja('dataManagement.alert.clearFailed.body'), '履歴の削除中にエラーが発生しました。もう一度お試しください。');
  equal(ja('dataManagement.back'), '‹ 設定に戻る');
  equal(ja('dataManagement.section.export'), '書き出し');
  equal(ja('dataManagement.export.button'), 'CSVで書き出す');
  equal(ja('dataManagement.export.running'), '書き出し中…');
  equal(ja('dataManagement.section.danger'), '危険な操作');
  equal(ja('dataManagement.clear.row.trip'), 'この旅行の履歴をすべて削除');
  equal(ja('dataManagement.clear.row.all'), 'すべての履歴を削除');
  // 件数の見出しは既存のキー
  equal(ja('analytics.summary.totalCount'), '保存件数');
  equal(ja('tripList.title'), '旅行');
  equal(ja('converter.status.candidate'), '候補');
  equal(ja('converter.status.purchased'), '購入済み');
});

test('データ管理：CSV の中身（見出し・状態・カテゴリー名）は画面のキーと共用せず、ja の辞書の値のまま', () => {
  const dm = src('../app/data-management.tsx');
  // カテゴリー名は ja の辞書を直接引く（表示言語の t ではない）
  ok(dm.includes('categoryLabelOf: (slug) => ja[categoryLabelKey(slug)]'));
  // 円以外の追加の2列の見出しだけが csv.header.* のキー（今のまま）
  const csvKeys = [...dm.matchAll(/t\('(csv\.[^']+)'\)/g)].map((m) => m[1]);
  deepEqual(csvKeys, ['csv.header.convertedAmount', 'csv.header.convertedCurrency']);
  // 画面のキー（dataManagement.*）は buildHistoryCsv の呼び出しの中に入っていない
  const csvCall = dm.slice(dm.indexOf('buildHistoryCsv('), dm.indexOf('shareCsv(buildCsvFilename'));
  ok(!csvCall.includes("t('dataManagement."));
  ok(!csvCall.includes("t('common."));
  // CSV を組み立てる処理部は触っていない（日本語の見出し・状態は csv-export-core の中に残る）
  const core = src('../lib/csv-export-core.ts');
  for (const word of ['購入済み', '候補', 'レート']) ok(core.includes(word), word);
});

// ─── ヘルプ・アプリについて・通貨選択 ──────────────────────────────────────────

test('ヘルプ：6ステップと5つの質問のキーが並び、ja は従来の文（FREE_LIMITS の数は補間）', () => {
  const help = src('../app/help.tsx');
  deepEqual([...help.matchAll(/title: 'help\.step(\d)\.title', body: 'help\.step(\d)\.body'/g)].map((m) => [m[1], m[2]]), [['1', '1'], ['2', '2'], ['3', '3'], ['4', '4'], ['5', '5'], ['6', '6']]);
  deepEqual([...help.matchAll(/q: 'help\.faq\.(\w+)\.q', a: 'help\.faq\.(\w+)\.a'/g)].map((m) => [m[1], m[2]]), [['status', 'status'], ['rate', 'rate'], ['data', 'data'], ['plans', 'plans'], ['network', 'network']]);
  ok(help.includes('FREE_LIMITS.saves') && help.includes('FREE_LIMITS.trips'));
  deepEqual([1, 2, 3, 4, 5, 6].map((n) => ja(`help.step${n}.title`)), ['カメラで撮る', '日本円で確認', '候補か購入済みで保存', '履歴で見返す', 'カレンダーで確認', '分析で把握']);
  deepEqual([1, 2, 3, 4, 5, 6].map((n) => ja(`help.step${n}.body`)), [
    '値札やメニューをカメラで読み取ります。', 'その場で日本円に換算して表示します。', '迷い中は「候補」、買ったら「購入済み」。',
    '保存した商品を一覧で振り返れます。', '日別に、その日の記録をまとめて確認。', '残り予算や使い方の傾向をチェック。',
  ]);
  equal(ja('help.lead'), '使い方（6ステップ）');
  equal(ja('help.faqLead'), 'よくある質問');
  deepEqual(['status', 'rate', 'data', 'plans', 'network'].map((k) => ja(`help.faq.${k}.q`)), [
    '候補と購入済みの違いは？', 'レートはどう決まりますか？', 'データはどこに保存されますか？', '無料版とProの違いは？', '外部と通信する機能はありますか？',
  ]);
  for (const [saves, trips] of [[10, 1], [30, 2]]) {
    equal(ja('help.faq.plans.a', { saves, trips }), `無料版は、1つの旅行につき${saves}件まで保存でき、記録中の旅行は${trips}件までです。旅行を終了すれば新しい旅行を始められ、終了した旅行の記録・写真もそのまま見られます（無料版では終了した旅行に記録を追加・再開できません）。Proにすると保存件数の制限がなくなり、複数の旅行を同時に管理できるほか、カテゴリーの絞り込み・分析とCSV書き出しが使えます。`);
  }
  equal(ja('help.faq.status.a'), '「候補」は買うか迷っているもの、「購入済み」は買ったものです。残り予算は購入済みの合計だけを差し引いて表示します（候補は差し引きません）。');
  equal(ja('help.faq.rate.a'), '旅行ごとに手入力したレートで換算します。レートを変えても、保存済みの記録は保存時のレートを維持します。');
  equal(ja('help.faq.data.a'), '旅行・記録・写真は、この端末内にのみ保存されます。値札の文字認識や翻訳も端末上で処理します。独自のサーバーやクラウドへ記録を送信することはありません。');
  equal(ja('help.faq.network.a'), 'Proの購入・復元時はApp Storeと、課金管理サービス（RevenueCat）が購入情報を処理します。翻訳ページの音声入力はAppleの音声認識を使い、端末内で処理できない場合はAppleのサーバーで処理されることがあります。詳しくはプライバシーポリシーをご覧ください。');
  // 英語の本文に数の補間が残っている（無料版の上限が変わっても文が合う）
  ok(en('help.faq.plans.a', { saves: 10, trips: 1 }).includes('up to 10 records'));
});

test('アプリについて：ja は従来の表示で、外部ページを開けない時の文は既存のキーを使う', () => {
  const info = src('../app/app-info.tsx');
  ok(info.includes("t('plan.alert.openFailed.title')") && info.includes("t('purchaseConfirm.openFailed.body', { label })"));
  equal(ja('appInfo.version', { version: '1.0.0' }), 'バージョン 1.0.0');
  equal(ja('appInfo.tagline'), '撮って、円で見て、賢く旅する。');
  equal(ja('appInfo.iconMark'), '旅');
  equal(ja('appInfo.copyright'), '© 2026 旅レートカメラ');
  equal(ja('app.name'), '旅レートカメラ');
  equal(ja('appInfo.section.legal'), '規約・プライバシー');
  equal(ja('appInfo.licenses'), 'ライセンス');
  equal(ja('appInfo.contact'), 'お問い合わせ');
  for (const label of ['プライバシーポリシー', '利用規約', 'ライセンス', 'お問い合わせ']) {
    equal(ja('purchaseConfirm.openFailed.body', { label }), `${label}のページを開けませんでした。時間をおいて再度お試しください。`);
  }
  equal(ja('plan.alert.openFailed.title'), '開けませんでした');
  equal(ja('purchaseConfirm.legal.privacy'), 'プライバシーポリシー');
  equal(ja('purchaseConfirm.legal.terms'), '利用規約');
});

test('通貨選択・ボトムシート：ja は従来の表示', () => {
  equal(ja('currencySelect.search.placeholder'), '🔍  通貨名・コードで検索');
  equal(ja('currencySelect.section.popular'), 'よく使う通貨');
  equal(ja('currencySelect.section.results'), '検索結果');
  equal(ja('currencySelect.noResult'), '該当する通貨がありません');
  const sheet = src('../components/ui/ActionSheet.tsx');
  ok(sheet.includes("accessibilityLabel={t('common.close')}"));
  equal(ja('common.close'), '閉じる');
});

test('GX-07 G1 の新しいキー：en に日本語・直線の引用符が無い', () => {
  for (const [key, value] of Object.entries(DICTIONARIES.en)) {
    // G2（Pro+ の場所・地図・入口）・G3（Pro+ の予定）のキーも同じ検査に入れる（Fable 5.2 の監査 S2）
    if (!/^(nav|tabs|currencySelect|appInfo|dataManagement|help|proplus\.(ui|place|map|home|event|schedule))\./.test(key)) continue;
    const texts = typeof value === 'string' ? [value] : [value.other, ...(value.one !== undefined ? [value.one] : [])];
    for (const s of texts) {
      ok(!/[぀-ヿ一-鿿]/.test(s), `${key}: en に日本語`);
      ok(!/['"]/.test(s), `${key}: en に直線の引用符`);
    }
  }
});

test('データ管理の配線：全削除の確認の題・削除ボタン・件数の食い違い・書き出し中・注記の題を固定（Fable 5.2 の監査 should-fix 1）', () => {
  const dm = src('../app/data-management.tsx').replace(/\r\n/g, '\n');
  ok(dm.includes("scoped ? t('dataManagement.alert.clear.title.trip') : t('dataManagement.alert.clear.title.all'),"));
  ok(dm.includes("t('dataManagement.alert.clear.body'),"));
  ok(/text: t\('common\.delete'\),\s*style: 'destructive',/.test(dm));
  ok(dm.includes("t('dataManagement.alert.partial.body', { total: totalCount, shown: history.length })"));
  ok(dm.includes("label={isExporting ? t('dataManagement.export.running') : t('dataManagement.export.button')}"));
  ok(dm.includes("{t('dataManagement.note.local.title')}"));
  ok(dm.includes("{t('dataManagement.note.backup.title')}"));
  equal(ja('dataManagement.note.local.title'), "この端末に保存しています");
  equal(ja('dataManagement.note.backup.title'), "バックアップについて");
});

test('下タブの表示条件：href の指定は翻訳タブの1か所だけで、各タブのアイコンは従来どおり（Fable 5.2 の監査 should-fix 2）', () => {
  const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/^\s*\/\/.*$/gm, '');
  const code = strip(src('../app/(tabs)/_layout.tsx').replace(/\r\n/g, '\n'));
  equal((code.match(/href:/g) ?? []).length, 1);
  ok(code.includes("...(Platform.OS !== 'ios' ? { href: null } : {}),"));
  const icons = [...code.matchAll(/name="([a-z]+)"[\s\S]*?<TabIcon[\s\S]*?name=\{\{ ios: '([^']+)'/g)].map((m) => [m[1], m[2]]);
  deepEqual(icons, [["index","camera"],["translation","character.bubble"],["converter","arrow.left.arrow.right"],["history","clock"],["calendar","calendar"],["analytics","chart.bar"],["settings","gearshape"]]);
});

// ─── G3：Pro+ の予定（schedule・event-edit）─────────────────────────────────

test('GX-07 G3：予定の画面の文は ja が置き換え前の直書きと同じ', () => {
  const expected = {
    'proplus.schedule.pickTrip': '旅行を選ぶと、その旅行の予定を登録できます。',
    'proplus.schedule.add': '予定を追加',
    'proplus.schedule.empty.title': '予定はまだありません',
    'proplus.schedule.empty.body': '観光・食事・予約などの予定を登録し、端末のカレンダーへ追加できます。',
    'proplus.schedule.overlapRow': '時間が重なっています',
    'proplus.event.needTrip': '旅行を選んでから予定を追加してください。',
    'proplus.event.warning.title': '確認',
    'proplus.event.duplicate.title': '同じ予定があります',
    'proplus.event.duplicate.cancel': 'やめる',
    'proplus.event.duplicate.confirm': '追加する',
    'proplus.event.calendar.denied.title': 'カレンダーへのアクセスが許可されていません',
    'proplus.event.calendar.denied.body': '設定アプリで許可するか、Googleカレンダーで追加してください。',
    'proplus.event.calendar.failed.title': 'カレンダーを開けませんでした',
    'proplus.event.calendar.failed.body': 'Googleカレンダーでの追加もお試しください。',
    'proplus.event.google.failed': 'Googleカレンダーを開けませんでした',
    'proplus.event.delete.title': 'この予定を削除しますか？',
    'proplus.event.delete.body': '端末のカレンダーへ追加済みの予定は、そちらで削除してください。',
    'proplus.event.delete.button': 'この予定を削除',
    'proplus.event.title.label': 'タイトル',
    'proplus.event.title.placeholder': '例：美術館・ディナーの予約',
    'proplus.event.date.label': '日付（YYYY-MM-DD）',
    'proplus.event.start.label': '開始（HH:mm）',
    'proplus.event.end.label': '終了（任意）',
    'proplus.event.tz.label': 'タイムゾーン（現地）',
    'proplus.event.tz.placeholder': '例：Europe/Paris',
    'proplus.event.place.heading': '場所（任意）',
    'proplus.event.place.none': 'なし',
    'proplus.event.calendar.addDevice': '端末のカレンダーに追加',
    'proplus.event.calendar.addGoogle': 'Googleカレンダーで追加',
    'proplus.event.calendar.copyNote': 'カレンダーへはコピーとして追加されます。追加した後にここで変更しても、カレンダー側には反映されません。',
  };
  for (const [key, text] of Object.entries(expected)) equal(ja(key), text, key);
  // 補間つきの文
  equal(ja('proplus.schedule.subtitle', { name: 'パリ旅行' }), 'パリ旅行 の予定（買い物カレンダーの記録とは別に管理します）');
  equal(ja('proplus.schedule.overlapNotice', { count: 2 }), '時間が重なっている予定があります（2組）。');
  equal(ja('proplus.event.duplicate.body', { title: '夕食', start: '2026-11-21 19:00' }), '夕食（2026-11-21 19:00）が既にあります。追加しますか？');
  equal(ja('proplus.event.tz.device', { tz: 'Asia/Tokyo' }), 'この端末（Asia/Tokyo）');
  equal(ja('proplus.event.tz.previous', { tz: 'Europe/Paris' }), '前の予定（Europe/Paris）');
  equal(ja('proplus.event.rowTitle', { time: '10:00〜11:30', title: '美術館' }), '10:00〜11:30　美術館');
  // 日付の見出しは既存の曜日・日付のキーで、ja は「11月21日（土）」のまま
  equal(ja('date.monthDayWeekday', { month: 11, day: 21, weekday: ja('weekday.short.sat') }), '11月21日（土）');
  // 英語は件数で語形が変わる
  equal(en('proplus.schedule.overlapNotice', { count: 1 }), 'One pair of events overlaps in time.');
  equal(en('proplus.schedule.overlapNotice', { count: 3 }), '3 pairs of events overlap in time.');
});

test('GX-07 G3：予定の画面の配線（部品は useT・日付の見出しは既存キー・「・」連結は joinSubParts・ボタンの OK／保存／削除は共通キー）', () => {
  const schedule = src('../app/proplus/schedule.tsx');
  ok(schedule.includes('const t = useT();'));
  ok(schedule.includes("t('date.monthDayWeekday', { month: m, day: d, weekday: t(WEEKDAY_SHORT_KEYS[w]) })"));
  ok(!schedule.includes('WEEKDAYS ='), '曜日の配列の直書きが残っていない');
  ok(schedule.includes('joinSubParts(['));
  ok(schedule.includes("t('proplus.schedule.overlapNotice', { count: overlaps.length })"));
  const edit = src('../app/proplus/event-edit.tsx');
  ok(edit.includes('label={t(EVENT_KIND_KEYS[k])}'));
  ok(edit.includes("{ text: t('common.cancel'), style: 'cancel' },"));
  ok(edit.includes("{ text: t('common.delete'), style: 'destructive',"));
  ok(edit.includes("title={current ? t('common.save') : t('proplus.ui.add')}"));
  ok(edit.includes("toCalendarPayload(current, placeName(current.placeId), t)"));
  // 旅行の期間外の警告の Alert の題（Opus 5.5 の代替監査 N2）
  ok(edit.includes("Alert.alert(t('proplus.event.warning.title'), r.warnings.join("));
  const core = src('../lib/proplus/trip-events-core.ts');
  ok(!core.includes("from '@/i18n/") && !core.includes('useT(') && !core.includes('getT('), '処理部は useT・getT を呼ばない（型の import だけ）');
  ok(core.includes("import type { MessageKey, TypedTranslator } from '@/i18n';"));
  // 判定・計算用の Intl は表示の言語ではないので en-US のまま
  ok(core.includes("new Intl.DateTimeFormat('en-US', { timeZone: tz })"));
  ok(core.includes("const f = new Intl.DateTimeFormat('en-US', {"));
  // 検証は clock.t で呼ぶ
  const store = src('../lib/proplus/proplus-store-core.ts');
  ok(store.includes('validateEventInput(input, clock.t, trip)'));
  ok(store.includes('validateEventInput({ ...input, tripId: cur.tripId }, clock.t, trip)'));
});
