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

test('下タブ：5 つの name と順（UX-02 U7a）。ラベルと読み上げの順は tabs.* のキー', () => {
  const tabs = src('../app/(tabs)/_layout.tsx');
  const screens = [...tabs.matchAll(/<Tabs\.Screen\s+name="([^"]+)"\s+options=\{\{\s+\.\.\.tabName\(t\('([^']+)'\), (\d)\)/g)].map((m) => [m[1], m[2], Number(m[3])]);
  deepEqual(screens, [
    ['index', 'tabs.camera', 1],
    ['translation', 'tabs.translation', 2],
    ['converter', 'tabs.converter', 3],
    ['(records)', 'tabs.records', 4],
    ['trip', 'tabs.trip', 5],
  ]);
  deepEqual(screens.map(([, k]) => ja(k)), ['カメラ', '翻訳', '換算', '記録', '旅行']);
  // 翻訳タブは iOS 以外では出さない条件が残っている
  ok(tabs.includes("...(Platform.OS !== 'ios' ? { href: null } : {})"));
  ok(tabs.includes('const t = useT();'));
});

// UX-02 U4：5 タブの新しい文（画面で使うのは後の単位）
const RECORDS_TAB = { ja: '記録', en: 'Records', ko: '기록', 'zh-Hant': '記錄', 'zh-Hans': '记录', th: 'รายการ', es: 'Registros', fr: 'Registre', de: 'Einträge', pt: 'Registros', id: 'Catatan', vi: 'Bản ghi', it: 'Registro' };

test('UX-02 U4：新しいキーの ja の値と、13 言語の下タブの「旅行」「記録」', () => {
  equal(ja('tabs.records'), '記録');
  equal(ja('tabs.trip'), '旅行');
  equal(ja('nav.plans'), 'プラン');
  equal(ja('plans.proCta'), 'Proの購入へ進む');
  equal(ja('settings.currency.caption'), '通貨選択は新規旅行作成時などの初期通貨で、今の旅行の通貨は変わりません（変えるには「旅行を編集」から）。');
  deepEqual(Object.keys(DICTIONARIES).sort(), Object.keys(RECORDS_TAB).sort());
  for (const [lang, dict] of Object.entries(DICTIONARIES)) {
    for (const k of ['tabs.records', 'tabs.trip', 'nav.plans', 'plans.proCta', 'settings.currency.caption']) ok(typeof dict[k] === 'string' && dict[k].trim() !== '', `${lang} ${k}`);
    equal(dict['tabs.trip'], dict['tripList.title'], `${lang}: tabs.trip は旅行の一覧の題と同じ語`);
    equal(dict['tabs.records'], RECORDS_TAB[lang], `${lang}: tabs.records`);
  }
});

test('下タブ：未保存の変更の確認 Alert は既存の itemEdit.alert.discard.* で、ja は従来の文', () => {
  // Alert の本体は、下タブと外からのリンクが使う 1 か所
  ok(src('../app/(tabs)/_layout.tsx').includes('confirmDiscard(t, '));
  const confirm = src('../lib/discard-confirm.ts');
  for (const k of ['title', 'body', 'keep', 'confirm']) ok(confirm.includes(`t('itemEdit.alert.discard.${k}')`), k);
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
    'trip-record-add': ['記録を追加'],
    'currency-select': ['通貨を選ぶ'],
    'translation-language-select': ['言語を選ぶ'],
    settings: ['設定'],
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
  const expected = { index: null, map: '買い物マップ', 'place-edit': '場所', schedule: '旅行の予定', 'event-edit': '予定', plans: 'Pro+のプラン' };
  // AI 翻訳の題だけは、音声翻訳を出すかで 2 つ（出し分けは proplus-public-build-render が描いて見る）
  const ai = /name="ai-translate" options=\{\{ title: t\(hasVoice \? '([^']+)' : '([^']+)'\)/.exec(layout);
  ok(ai, 'ai-translate の題');
  deepEqual([ja(ai[1]), ja(ai[2])], ['AI翻訳', 'AIテキスト翻訳']);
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
  for (const n of [0, 1, 7, 500]) equal(ja('dataManagement.export.count', { count: n }), `${n}件`);
  equal(en('dataManagement.export.count', { count: 1 }), '1 record');
  equal(en('dataManagement.export.count', { count: 2 }), '2 records');
  equal(ja('dataManagement.note.backup.body'), 'データはこの端末の中に保存しています。\nアプリを削除すると、保存した旅行・履歴・写真は失われる場合があります。\nこのアプリには、データをバックアップする機能や、機種変更の時にデータを移す機能はまだありません。');
  equal(ja('dataManagement.note.local.body'), '記録と写真は、この端末の中に保存します。開発元のサーバーへは送りません。端末のバックアップ（iCloudなど）を使っている場合は、その中に入ることがあります。');
  equal(ja('dataManagement.alert.unavailable.title'), 'この端末では書き出せません');
  equal(ja('dataManagement.alert.unavailable.body'), 'ファイルの共有に対応していません。');
  equal(ja('dataManagement.alert.exportFailed.title'), '書き出せませんでした');
  equal(ja('dataManagement.alert.exportFailed.body'), 'CSVの作成中にエラーが発生しました。もう一度お試しください。');
  equal(ja('dataManagement.alert.clear.title.trip'), 'この旅行の履歴を削除しますか？');
  equal(ja('dataManagement.alert.clear.body'), 'この操作は取り消せません。削除した記録は元に戻せません。');
  equal(ja('dataManagement.alert.clearFailed.title'), '削除できませんでした');
  equal(ja('dataManagement.alert.clearFailed.body'), '履歴の削除中にエラーが発生しました。もう一度お試しください。');
  equal(ja('dataManagement.back'), '‹ 設定に戻る');
  equal(ja('dataManagement.section.export'), '書き出し');
  equal(ja('dataManagement.export.button'), 'CSVで書き出す');
  equal(ja('dataManagement.export.running'), '書き出し中…');
  equal(ja('dataManagement.section.danger'), '危険な操作');
  equal(ja('dataManagement.clear.row.trip'), 'この旅行の履歴をすべて削除');
  // 件数の見出しは既存のキー
  equal(ja('analytics.summary.totalCount'), '保存件数');
  equal(ja('tripList.title'), '旅行');
  equal(ja('converter.status.candidate'), '候補');
  equal(ja('converter.status.purchased'), '購入済み');
});

test('データ管理：CSV の中身（見出し・状態・カテゴリー名）は画面のキーと共用せず、すべて同じ表示言語の t から（H-GX12）', () => {
  const dm = src('../lib/trip-csv-export.ts');
  // 2026-12-01 Human 決定A：CSV の言語＝表示言語。分類名も見出し・状態と同じ t（以前の ja 固定＋2列だけ t の混在を解消）
  ok(dm.includes('categoryLabelOf: (slug) => t(categoryLabelKey(slug))'));
  // 画面のキー（dataManagement.*）は buildHistoryCsv の呼び出しの中に入っていない
  const csvCall = dm.slice(dm.indexOf('buildHistoryCsv('), dm.indexOf('shareCsv(buildCsvFilename'));
  ok(csvCall.length > 0, '切り出しが空でない');
  ok(!csvCall.includes("t('dataManagement."));
  ok(!csvCall.includes("t('common."));
  // 見出しの10列・円以外の2列・「状態」の2つは csvLabelsFromTranslator(t) の1か所で、csv.* のキーだけから作る
  ok(csvCall.includes('...csvLabelsFromTranslator(t),'));
  ok(!/\bja\[/.test(dm) && !dm.includes("from '@/i18n/dict/ja'"), 'ja の辞書の値を混ぜない');
  ok(!/(headerLabels|statusLabels|multiCurrencyHeaders):/.test(csvCall), '画面で個別に組み立てない');
  const coreSrc = src('../lib/csv-export-core.ts');
  const fn = coreSrc.slice(coreSrc.indexOf('export function csvLabelsFromTranslator'), coreSrc.indexOf('export function hasNonJpyHome'));
  const keysInFn = [...fn.matchAll(/t\(['`]([^'`]+)['`]\)/g)].map((m) => m[1]).sort();
  deepEqual(keysInFn, [
    'csv.header.${key}',
    'csv.header.convertedAmount',
    'csv.header.convertedCurrency',
    'csv.header.savedAtLocal', // H-X18：保存時の時差のある行がある時の見出し（3つ）
    'csv.header.savedAtUtc',
    'csv.header.utcOffset',
    'csv.status.candidate',
    'csv.status.purchased',
  ]);
  // 画面のキー（converter.status.* など）とは共用しない
  ok(!csvCall.includes('converter.status'));
  // CSV を組み立てる処理部は日本語を持たない（見出し・状態は呼び出し側から注入される）
  const core = src('../lib/csv-export-core.ts');
  const coreCode = core.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  for (const word of ['購入済み', '候補', 'レート', '保存日時']) ok(!coreCode.includes(word), word);
  ok(core.includes('statusLabels.purchased') && core.includes('statusLabels.candidate'));
});

// ─── ヘルプ・アプリについて・通貨選択 ──────────────────────────────────────────

test('ヘルプ：6ステップと5つの質問のキーが並び、ja は従来の文（FREE_LIMITS の数は補間）', () => {
  const help = src('../app/help.tsx');
  deepEqual([...help.matchAll(/title: 'help\.step(\d)\.title', body: 'help\.step(\d)\.body'/g)].map((m) => [m[1], m[2]]), [['1', '1'], ['2', '2'], ['3', '3'], ['4', '4'], ['5', '5'], ['6', '6']]);
  deepEqual([...help.matchAll(/q: 'help\.faq\.(\w+)\.q', a: 'help\.faq\.(\w+)\.a'/g)].map((m) => [m[1], m[2]]), [['status', 'status'], ['rate', 'rate'], ['data', 'data'], ['plans', 'plans'], ['network', 'network']]);
  ok(help.includes('FREE_LIMITS.saves') && help.includes('FREE_LIMITS.trips'));
  deepEqual([1, 2, 3, 4, 5, 6].map((n) => ja(`help.step${n}.title`)), ['カメラで撮る', '自分の通貨で確認', '候補か購入済みで保存', '履歴で見返す', 'カレンダーで確認', '分析で把握']);
  deepEqual([1, 2, 3, 4, 5, 6].map((n) => ja(`help.step${n}.body`)), [
    '値札やメニューをカメラで読み取ります。', 'その場で自分の通貨に換算して表示します。', '迷い中は「候補」、買ったら「購入済み」。',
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
  equal(ja('help.faq.data.a'), '旅行・記録・写真は、この端末の中に保存します。開発元のサーバーへは送りません。端末のバックアップ（iCloudなど）を使っている場合は、その中に入ることがあります。値札の文字認識や翻訳も端末上で処理します。');
  equal(ja('help.faq.network.a'), 'あります。主に次の時です。\n・契約の確認：アプリを開いた時などに、契約の状態と価格を、App Storeと課金管理サービス（RevenueCat）に確認することがあります。無料版でも行います。\n・購入と復元：操作した時に、App StoreとRevenueCatが購入情報を処理します。\n・音声入力：翻訳ページではAppleの音声認識を使います。端末内で処理できない場合は、話した声がAppleのサーバーで処理されることがあります。\n・翻訳の言語データ：端末に無い時に、Appleから取り寄せます。\n・CSVの書き出し：共有先に選んだアプリや相手へ渡します。\n・プライバシーポリシー、利用規約、お問い合わせなどのページ：開いた時に、公式サイトやAppleのページにつながります。\n詳しくはプライバシーポリシーをご覧ください。');
  // 英語の本文に数の補間が残っている（無料版の上限が変わっても文が合う）
  ok(en('help.faq.plans.a', { saves: 10, trips: 1 }).includes('up to 10 records'));
});

// ─── 保存の場所と通信の文は、実際の動きに合わせる（2026-12-24 Human の決定）────────────

test('保存と通信の 4 つの文：どの言語も「この端末だけ」と言い切らず、バックアップ（iCloud）と、開発元のサーバーへ送らない事・契約の確認は無料版でも行う事を書く', () => {
  const ONLY = {
    ja: /のみ|だけ|すべて/, en: /\bonly\b|\bnothing\b|\bnever\b/i, ko: /만 저장|모두/, 'zh-Hant': /只|僅|所有/, 'zh-Hans': /只|仅|都只/, th: /เท่านั้น|ทั้งหมด/,
    es: /\bs[oó]lo\b|únicamente|exclusivamente|\bnunca\b|\bnada\b/i, fr: /uniquement|exclusivement|seulement|jamais|\brien\b/i, de: /\bnur\b|ausschließlich|\bnichts\b/i, pt: /somente|apenas|exclusivamente|(?<!\p{L})só(?!\p{L})|\bnunca\b|\bnada\b/iu,
    id: /\bhanya\b/i, vi: /(?<!\p{L})chỉ(?!\p{L})|toàn bộ/iu, it: /\bsolo\b|soltanto|esclusivamente|\bmai\b/i,
  };
  // 「開発元のサーバーへは送りません」と「無料版でも」。言い方を変えたら、意味が残っている事を見てから直す
  const SAYS = {
    ja: ['開発元のサーバーへは送りません', '無料版でも'], en: ['not sent to the developer’s servers', 'also happens on the free plan'], ko: ['개발사 서버로는 전송하지 않습니다', '무료 버전에서도'],
    'zh-Hant': ['不會傳送到開發者的伺服器', '免費版也會'], 'zh-Hans': ['不会发送到开发者的服务器', '免费版也会'], th: ['ไม่มีการส่งไปยังเซิร์ฟเวอร์ของผู้พัฒนา', 'เวอร์ชันฟรีด้วย'],
    es: ['No se envían a los servidores del desarrollador', 'También ocurre en el plan gratuito'], fr: ['ne sont pas envoyés aux serveurs du développeur', 'aussi le cas avec la version gratuite'],
    de: ['An Server des Entwicklers werden sie nicht gesendet', 'auch für die Gratisversion'], pt: ['não são enviados aos servidores do desenvolvedor', 'também acontece no plano gratuito'],
    id: ['tidak dikirim ke server pengembang', 'juga berlaku pada versi gratis'], vi: ['không được gửi đến máy chủ của nhà phát triển', 'Bản miễn phí cũng vậy'], it: ['Non vengono inviat', 'anche con la versione gratuita'],
  };
  for (const words of [ONLY, SAYS]) deepEqual(Object.keys(words).sort(), Object.keys(DICTIONARIES).sort());
  for (const lang of Object.keys(ONLY)) {
    const text = (key) => translate(DICTIONARIES, lang, key);
    for (const key of ['dataManagement.note.local.body', 'help.faq.data.a']) {
      ok(!ONLY[lang].test(text(key)), `${lang} ${key}：言い切り`);
      ok(text(key).includes('iCloud'), `${lang} ${key}：バックアップ`);
      ok(text(key).includes(SAYS[lang][0]), `${lang} ${key}：サーバーへ送らない`);
    }
    equal(text('dataManagement.note.backup.body').split('\n').length, 3, lang);
    const lines = text('help.faq.network.a').split('\n');
    equal(lines.length, 8, lang);
    ok(lines.slice(1, 7).every((l) => l.startsWith(lang === 'ja' ? '・' : '• ')), lang);
    ok(lines[1].includes('RevenueCat') && lines[1].includes('App Store') && lines[1].includes(SAYS[lang][1]), `${lang}：契約の確認`);
  }
});

test('保存と通信の 4 つの文の根拠：公開の設定では、AI と為替の中継・Pro+ が閉じている（開けたら、4 つの文も 13 言語で直す）', () => {
  ok(/^export const AI_GATEWAY_URL: string \| null = null;$/m.test(src('../config/ai-gateway.ts').replaceAll('\r', '')), 'AI の中継：「開発元のサーバーへは送りません」が合わなくなる');
  ok(/^export const FX_RELAY_URL = '';$/m.test(src('../config/fx.ts').replaceAll('\r', '')), '為替の中継：「外部と通信する機能」に足す');
  ok(/^export const SHOW_PRO_PLUS = false;$/m.test(src('../config/feature-flags.ts').replaceAll('\r', '')), 'Pro+：地図・カレンダー・AI の通信を「外部と通信する機能」に足す');
  // 契約の確認は、起動した時と画面へ戻った時に、プランを見ずに行う
  const purchases = src('../hooks/use-purchases.ts').replaceAll('\r', '');
  const init = purchases.slice(purchases.indexOf('export function usePurchasesInit()'), purchases.indexOf('export function usePurchases()'));
  ok(/^\s*usePurchasesInit\(\);/m.test(src('../app/_layout.tsx')));
  equal(init.split('fetchCustomerInfo()').length - 1, 2);
  equal(init.split('loadOfferingsOnce()').length - 1, 2);
  ok(init.includes("AppState.addEventListener('change'"));
  ok(!/planTier|isPro/.test(init), 'プランを見て止めるなら、「無料版でも行います」を直す');
});

// 「一緒に直す物」の文（design/t05-release-switches-2026-12.md の「文の行ごとの一覧」。13 言語の案は design/fx-release-copy-2026-12.md）。
// 設定が閉じている間は文を見ない。開けたのに文が前のままなら落ちる。言い方を変えたら、意味が残っている事を見てから直す
test('為替の自動取得・Pro+ を開けたら、料金とレートの文と購入の画面の項目も直す', () => {
  const flag = (file, pattern) => {
    const found = src(file).replaceAll('\r', '').match(pattern);
    ok(found, `${file}：設定の行が読めない`);
    return found[1];
  };
  const fxOpen = flag('../config/fx.ts', /^export const FX_RELAY_URL = '([^']*)';$/m) !== '';
  const proPlusOpen = flag('../config/feature-flags.ts', /^export const SHOW_PRO_PLUS = (true|false);$/m) === 'true';
  for (const [file, name, screen] of [['../app/purchase-confirm.tsx', 'INCLUDED', '購入画面の「含まれる機能」'], ['../app/purchase-complete.tsx', 'UNLOCKED', '購入の完了の一覧']]) {
    const list = src(file).replaceAll('\r', '').match(new RegExp(`^const ${name}\\b[^=]*= \\[\\n([\\s\\S]*?)^\\];$`, 'm'));
    ok(list, `${screen}の並びが読めない`);
    if (fxOpen) ok(/^\s*\{ labelKey: '(fx\.settings\.title|plan\.feature\.fx\w*)'/m.test(list[1]), `${screen}に為替の自動取得が無い`);
  }
  for (const lang of Object.keys(DICTIONARIES)) {
    const text = (key) => translate(DICTIONARIES, lang, key, { saves: 10, trips: 1 });
    if (fxOpen) {
      const feature = text('fx.settings.title').toLowerCase();
      // 「レート設定」の項目名は大文字小文字も合わせる（es の項目名は、本文の小文字の語と同じ綴り）
      for (const word of ['Pro', text('settings.row.rateSetup')]) ok(text('help.faq.rate.a').includes(word), `${lang} help.faq.rate.a：手入力だけの文のまま（${word} が無い）`);
      for (const key of ['help.faq.plans.a', 'help.faq.network.a']) ok(text(key).toLowerCase().includes(feature), `${lang} ${key}：為替の自動取得が無い`);
    }
    if (proPlusOpen) {
      for (const key of ['help.faq.plans.q', 'help.faq.plans.proPlus']) ok(text(key).includes('Pro+'), `${lang} ${key}：Pro+ が無い`);
    }
  }
});

// AI の相談・旅程の読み取り・AI の会話・多言語を開ける時に直す文。言語ごとの目印の語で見る（言い方を変えたら、意味が残っている事を見てから直す）
const ITINERARY_WORD = { ja: '旅程', en: 'itinerar', ko: '일정 읽기', 'zh-Hant': '行程讀取', 'zh-Hans': '行程识别', th: 'อ่านกำหนดการ', es: 'itinerario', fr: 'itinéraire', de: 'Reiseplänen', pt: 'roteiro', id: 'itinerari', vi: 'đọc lịch trình', it: 'itinerario' };
const VOICE_PREPARING = { ja: '準備中', en: 'coming soon', ko: '준비 중', 'zh-Hant': '準備中', 'zh-Hans': '准备中', th: 'อยู่ระหว่างเตรียม', es: 'en preparación', fr: 'en préparation', de: 'in Vorbereitung', pt: 'em preparação', id: 'masih disiapkan', vi: 'đang được chuẩn bị', it: 'in preparazione' };
const YEN_WORD = { ja: '円', en: 'yen', ko: '엔', 'zh-Hant': '日圓', 'zh-Hans': '日元', th: 'เยน', es: 'yen', fr: 'yen', de: 'Yen', pt: 'ien', id: 'yen', vi: 'yên', it: 'yen' };

/** `open`：開いている設定。返すのは、直っていない文（言語 鍵） */
function staleReleaseTexts(open) {
  const stale = [];
  for (const lang of Object.keys(DICTIONARIES)) {
    const text = (key) => translate(DICTIONARIES, lang, key).toLowerCase();
    const has = (key, word) => text(key).includes(word.toLowerCase());
    const need = (ok_, key) => { if (!ok_) stale.push(`${lang} ${key}`); };
    if (open.assistant) {
      for (const key of ['help.faq.data.a', 'help.faq.network.a', 'dataManagement.note.local.body']) need(has(key, text('proplus.assist.title')), key);
    }
    if (open.itinerary) {
      for (const key of ['help.faq.data.a', 'help.faq.network.a']) need(has(key, ITINERARY_WORD[lang]), key);
    }
    if (open.conversation) need(!has('aiTranslate.consent.body', VOICE_PREPARING[lang]), 'aiTranslate.consent.body');
    if (open.multilingual) {
      for (const key of ['help.step2.title', 'help.step2.body', 'appInfo.tagline']) need(!has(key, YEN_WORD[lang]), key);
    }
  }
  return stale;
}

test('AI の相談・旅程・会話・多言語を開けたら、一緒に直す文が前のままなら落ちる', () => {
  for (const words of [ITINERARY_WORD, VOICE_PREPARING, YEN_WORD]) deepEqual(Object.keys(words).sort(), Object.keys(DICTIONARIES).sort());
  const flag = (file, name) => {
    const found = src(file).replaceAll('\r', '').match(new RegExp(`^export const ${name} = (true|false);$`, 'm'));
    ok(found, `${file}：${name} の行が読めない`);
    return found[1] === 'true';
  };
  deepEqual(staleReleaseTexts({
    assistant: flag('../config/feature-flags.ts', 'SHOW_AI_ASSISTANT'),
    itinerary: flag('../config/feature-flags.ts', 'SHOW_ITINERARY_IMPORT'),
    conversation: flag('../config/ai-gateway.ts', 'AI_CONVERSATION_READY'),
    multilingual: flag('../config/feature-flags.ts', 'SHOW_MULTILINGUAL_UI'),
  }), []);
});

test('上の目印は、今の文のまま開けたと見なすと、13 言語の全部の鍵で落ちる', () => {
  const languages = Object.keys(DICTIONARIES).length;
  // 旅程の目印が、ふつうの「旅行の予定」の語に当たると、Pro+ を開けた時の直しだけで通ってしまう
  for (const lang of Object.keys(DICTIONARIES)) {
    for (const key of ['currentPlan.proPlus.body', 'proplus.result.success.body', 'nav.proplus.event']) {
      ok(!translate(DICTIONARIES, lang, key).toLowerCase().includes(ITINERARY_WORD[lang].toLowerCase()), `${lang} ${key}`);
    }
  }
  for (const [name, keys] of [['assistant', 3], ['itinerary', 2], ['conversation', 1]]) {
    equal(staleReleaseTexts({ [name]: true }).length, keys * languages, name);
  }
  // 多言語で直す 3 つの文は直した（質問票 74-6）。開けても前の文は残っていない
  deepEqual(staleReleaseTexts({ multilingual: true }), []);
});

test('アプリについて：ja は従来の表示で、外部ページを開けない時の文は既存のキーを使う', () => {
  const info = src('../app/app-info.tsx');
  ok(info.includes("t('plan.alert.openFailed.title')") && info.includes("t('purchaseConfirm.openFailed.body', { label })"));
  equal(ja('appInfo.version', { version: '1.0.0' }), 'バージョン 1.0.0');
  equal(ja('appInfo.tagline'), '撮って、自分の通貨で見て、賢く旅する。');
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
    // G2（Pro+ の場所・地図・入口）・G3（Pro+ の予定）・G4（Pro+ の AI 翻訳）のキーも同じ検査に入れる（Fable 5.2 の監査 S2）
    if (!/^(nav|tabs|currencySelect|appInfo|dataManagement|help|proplus\.(ui|place|map|home|event|schedule)|aiTranslate|aiTranslation)\./.test(key)) continue;
    const texts = typeof value === 'string' ? [value] : [value.other, ...(value.one !== undefined ? [value.one] : [])];
    for (const s of texts) {
      ok(!/[぀-ヿ一-鿿]/.test(s), `${key}: en に日本語`);
      ok(!/['"]/.test(s), `${key}: en に直線の引用符`);
    }
  }
});

test('データ管理の配線：全削除の確認の題・削除ボタン・書き出しの行・注記の題を固定（Fable 5.2 の監査 should-fix 1）', () => {
  const dm = src('../app/data-management.tsx').replace(/\r\n/g, '\n');
  ok(dm.includes("t('dataManagement.alert.clear.title.trip'),"));
  ok(dm.includes("t('dataManagement.alert.clear.body'),"));
  ok(/text: t\('common\.delete'\),\s*style: 'destructive',/.test(dm));
  ok(dm.includes("label={t('dataManagement.export.button')}"));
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
  const icons = [...code.matchAll(/name="([a-z()/]+)"[\s\S]*?<TabIcon[\s\S]*?name=\{\{ ios: '([^']+)'/g)].map((m) => [m[1], m[2]]);
  deepEqual(icons, [["index","camera"],["translation","character.bubble"],["converter","arrow.left.arrow.right"],["(records)","clock"],["trip","suitcase"]]);
});

// ─── G3：Pro+ の予定（schedule・event-edit）─────────────────────────────────

test('GX-07 G3：予定の画面の文は ja が置き換え前の直書きと同じ', () => {
  const expected = {
    // H-X28 3-A：'proplus.schedule.pickTrip'・'proplus.event.needTrip'・'proplus.schedule.pickTrip.action' は、旅行が無い時の共通の案内（proplus.ui.noTrip.*）へ替えて辞書から消した
    'proplus.schedule.add': '予定を追加',
    'proplus.schedule.empty.title': '予定はまだありません',
    'proplus.schedule.empty.body': '観光・食事・予約などの予定を登録し、端末のカレンダーへ追加できます。',
    'proplus.schedule.overlapRow': '時間が重なっています',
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
  // 日の見出しは、予定の画面から `schedule-nav-core.ts` の `formatDayLabel` へ移した（同じ式。`schedule-nav-core.test.mjs` が昔の式と全日で比べる）
  ok(schedule.includes('formatDayLabel('));
  ok(src('../lib/proplus/schedule-nav-core.ts').includes("t('date.monthDayWeekday', { month: m, day: d, weekday: t(WEEKDAY_SHORT_KEYS[w]) })"));
  ok(!schedule.includes('WEEKDAYS ='), '曜日の配列の直書きが残っていない');
  ok(schedule.includes('joinSubParts(['));
  ok(schedule.includes("t('proplus.schedule.overlapNotice', { count: overlaps.length })"));
  const edit = src('../app/proplus/event-edit.tsx');
  ok(edit.includes('label={t(EVENT_KIND_KEYS[k])}'));
  ok(edit.includes("{ text: t('common.cancel'), style: 'cancel' },"));
  ok(edit.includes("{ text: t('common.delete'), style: 'destructive',"));
  // 単位3：ボタンの名前（追加／保存）は core の `eventFormControls.saveLabel`・カレンダーの内容は core の `eventCalendarRequest`（今までと同じ式）
  ok(edit.includes('title={t(controls.saveLabel)}'));
  ok(src('../lib/proplus/events-screen-core.ts').includes("a.mode === 'edit' ? 'common.save' : 'proplus.ui.add'"));
  ok(src('../lib/proplus/events-screen-core.ts').includes('toCalendarPayload(cur, placeName, args.t)'));
  // 旅行の期間外の警告の Alert の題（Opus 5.5 の代替監査 N2）。`flow.run` は結果を返さないので、保存と同じ検査で求めた警告を出す
  ok(edit.includes("Alert.alert(t('proplus.event.warning.title'), warnings.join("));
  const core = src('../lib/proplus/trip-events-core.ts');
  ok(!core.includes("from '@/i18n/") && !core.includes('useT(') && !core.includes('getT('), '処理部は useT・getT を呼ばない（型の import だけ）');
  ok(core.includes("import type { MessageKey, TypedTranslator } from '@/i18n';"));
  // 判定・計算用の Intl は表示の言語ではないので en-US のまま
  // 整形器は時刻帯ごとに 1 つ（作る所は 1 か所）
  ok(core.split('new Intl.DateTimeFormat(').length === 2 && core.includes("f = new Intl.DateTimeFormat('en-US', {"));
  // 検証は clock.t で呼ぶ
  const store = src('../lib/proplus/proplus-store-core.ts');
  ok(store.includes('validateEventInput(input, clock.t, trip)'));
  ok(store.includes('validateEventInput({ ...input, tripId: cur.tripId }, clock.t, trip)'));
});


// ─── GX-07 G4：Pro+ の AI 翻訳 ───────────────────────────────────────

test('GX-07 G4：AI 翻訳の画面の文の ja は置き換え前と同じ', () => {
  const expected = {
    'aiTranslate.dev.mock': '開発用の模擬の中継で動いています。訳文は入力の写しで、翻訳ではありません（通信・課金なし）。',
    'aiTranslate.consent.title': 'AI翻訳を使う前に',
    'aiTranslate.consent.agree': '同意してAI翻訳を使う',
    'aiTranslate.direction.fromJa': '日本語 → 相手の言語',
    'aiTranslate.direction.toJa': '相手の言語 → 日本語',
    'aiTranslate.text.heading': 'テキスト',
    'aiTranslate.text.translate': 'AIで翻訳',
    'aiTranslate.voice.heading': 'リアルタイム音声',
    'aiTranslate.voice.phase.idle': '待機中',
    'aiTranslate.voice.phase.connecting': '接続中…',
    'aiTranslate.voice.phase.active': '通訳中',
    'aiTranslate.voice.phase.draining': '終了中…',
    'aiTranslate.voice.phase.reconnecting': '再接続中…',
    'aiTranslate.voice.phase.closed': '終了しました',
    'aiTranslate.voice.phase.error': 'エラー',
    'aiTranslate.voice.notReady': 'リアルタイム音声は提供開始の準備中です。翻訳タブの音声入力（無料）をお使いください。',
    'aiTranslate.voice.playing': '訳を再生中…（再生中はマイクの音声を送りません）',
    'aiTranslate.voice.listening': 'マイクで聞き取り中。話してください',
    'aiTranslate.voice.provisional': '契約の確認中のため、小さな利用枠で動いています。',
    'aiTranslate.voice.stop': '終了',
    'aiTranslate.voice.start': '音声で通訳を始める',
    'aiTranslate.voice.stopPlayback': '訳の再生を止める',
    'aiTranslate.recovery.openTranslation': '通常の翻訳を開く',
    'aiTranslate.recovery.retry': 'もう一度',
    'aiTranslate.alert.invalid.title': '確認',
    'aiTranslate.alert.saveFailed.title': '保存できませんでした',
    'aiTranslate.alert.saveFailed.body': 'もう一度お試しください。',
    // 再利用した既存のキー
    'translation.speak.label': '読み上げ',
    'plan.restore': '購入を復元',
    'aiTranslation.error.unconfigured': 'AI翻訳は提供開始の準備中です。通常の翻訳（端末内・無料）をお使いください。',
  };
  for (const [key, text] of Object.entries(expected)) equal(ja(key), text, key);
  // 同意の文：2026-12-02 に送信先を Anthropic（Claude）へ変えたので、AI であること・確かめること・18歳未満・音声の準備中を足した版（同意の版は 2）
  equal(
    ja('aiTranslate.consent.body', { app: ja('app.name') }),
    'AI翻訳では、入力した文章を旅レートカメラの中継サーバー経由で Anthropic 社の AI（Claude）へ送って翻訳します。中継サーバーは文章と訳を保存しません。利用回数の管理と不正な使い方の確認のため、名前や連絡先を含まない利用者の記号もいっしょに送ります。Anthropic 社では、不正な使い方を調べるために一定の期間保存されることがありますが、AIの学習には使われません。\n訳はAIが作るので、まちがいがあることがあります。アレルギー・薬・料金など大切なことは、お店の人や表示で確かめてください。\n18歳未満の方は、保護者の方といっしょにこの説明を読んでから使ってください。\nリアルタイム音声は準備中です。使えるようになる時に、送り先を改めてお知らせします。\n通常の翻訳（翻訳タブ）は端末内で動き、送信しません。',
  );
  equal(ja('aiTranslate.text.label', { count: 12, max: 500 }), '文章（12/500文字）');
  equal(ja('aiTranslate.voice.status', { phase: ja('aiTranslate.voice.phase.idle') }), '状態：待機中');
  equal(ja('aiTranslate.voice.statusRemaining', { phase: ja('aiTranslate.voice.phase.active'), remaining: '4分05秒' }), '状態：通訳中・この回の残り 4分05秒');
});

test('GX-07 G4：AI 翻訳の処理部の文の ja は置き換え前と同じ（エラーの案内・端末の問題・終了の理由・入力の検査・残量）', () => {
  const errors = {
    'aiTranslation.error.notEntitled': 'AI翻訳はPro+の機能です。契約中の場合は購入の復元をお試しください。',
    'aiTranslation.error.quotaExceeded': '今月のAI翻訳の利用枠を使い切りました。通常の翻訳（端末内・無料）は引き続き使えます。',
    'aiTranslation.error.busy': '混み合っています。少し待ってからもう一度お試しください。',
    'aiTranslation.error.budgetStop': 'AI翻訳を一時停止しています。通常の翻訳（端末内）をお使いください。',
    'aiTranslation.error.providerError': '翻訳サービスで問題が起きました。もう一度お試しください。',
    'aiTranslation.error.pendingLink': '契約の確認に少し時間がかかっています。しばらくしてからお試しください（体験の範囲で使えます）。',
    'aiTranslation.error.resumeRejected': '接続を続けられませんでした。新しく始めてください。',
    'aiTranslation.error.rateLimited': '短い間に続けて使われています。少し待ってからお試しください。',
    'aiTranslation.error.inputTooLong': '文章が長すぎます。分けて翻訳してください。',
    'aiTranslation.error.offline': 'インターネットに接続できません。AI翻訳は通信が必要です。通常の翻訳（端末内）は使えます。',
    'aiTranslation.error.consentRequired': 'AI翻訳を使う前に、送信する内容の確認が必要です。',
    'aiTranslation.error.unknown': 'AI翻訳でエラーが起きました。もう一度お試しください。',
    'aiTranslation.voiceIssue.audioUnavailable': 'この端末では音声の通訳を始められませんでした。通常の翻訳（翻訳タブの音声入力）をお使いください。',
    'aiTranslation.voiceIssue.proofUnavailable': 'Pro+ の契約を確認できませんでした。契約中の場合は購入の復元をお試しください。',
    'aiTranslation.closed.stopped': '通訳を終了しました。',
    'aiTranslation.closed.limit': '利用の上限に達したため終了しました（今月の残り・1回の長さの上限、または契約の確認）。通常の翻訳（端末内・無料）は引き続き使えます。',
    'aiTranslation.closed.providerError': '翻訳サービスで問題が起きたため終了しました。もう一度お試しください。',
    'aiTranslation.closed.clientDisconnected': '通信が途切れたため終了しました。もう一度始めてください。',
    'aiTranslation.closed.timeout': '応答が無かったため終了しました。通信の状態を確かめて、もう一度お試しください。',
    'aiTranslation.closed.idle': 'しばらく音声が届かなかったため終了しました。',
    'aiTranslation.closed.killSwitch': 'AI翻訳を一時停止しているため終了しました。通常の翻訳（端末内）をお使いください。',
    'aiTranslation.closed.superseded': '別の端末・別の接続で通訳が始まったため、この接続を終了しました。',
    'aiTranslation.closed.background': 'アプリが閉じられたため通訳を終了しました。もう一度始めてください。',
    'aiTranslation.closed.quotaExceeded': '今月のAI音声の利用枠を使い切りました。通常の翻訳（端末内・無料）は引き続き使えます。',
    'aiTranslation.closed.sessionLimit': '1回の通訳の長さの上限に達したため終了しました。続ける場合はもう一度始めてください。',
    'aiTranslation.closed.default': '通訳が終了しました。',
    'aiTranslation.validate.empty': '翻訳する文章を入力してください',
    'aiTranslation.validate.partner': '相手の言語を選んでください',
    'aiTranslation.quota.checking': '今月の残り：確認中',
  };
  for (const [key, text] of Object.entries(errors)) equal(ja(key), text, key);
  equal(ja('aiTranslation.voiceIssue.micDenied', { app: ja('app.name') }), 'マイクの使用が許可されていません。設定アプリで旅レートカメラのマイクを許可してから、もう一度お試しください。');
  equal(ja('aiTranslation.validate.tooLong', { max: 500, count: 501 }), '1回に翻訳できるのは500文字までです（今は501文字）。分けて翻訳してください');
  equal(ja('aiTranslation.duration.minSec', { minutes: 12, seconds: '05' }), '12分05秒');
  equal(ja('aiTranslation.duration.sec', { seconds: 59 }), '59秒');
  equal(ja('aiTranslation.quota.text', { count: 180 }), 'テキスト 180回');
  equal(ja('aiTranslation.quota.voice', { duration: '12分30秒' }), '音声 12分30秒');
  equal(ja('aiTranslation.quota.both', { text: 'テキスト 180回', voice: '音声 12分30秒' }), 'テキスト 180回・音声 12分30秒');
  equal(ja('aiTranslation.quota.month', { parts: 'P' }), '今月の残り：P');
  equal(ja('aiTranslation.quota.monthRenews', { parts: 'P', month: 12, day: 1 }), '今月の残り：P（12月1日に更新）');
  equal(ja('aiTranslation.quota.trial', { parts: 'P' }), '無料体験の残り：P');
  equal(ja('aiTranslation.voice.warn', { remaining: '1分00秒' }), '今月の音声の残りが1分00秒です');
});

test('GX-07 G4：AI 翻訳の画面の配線（部品は useT・会話の文は処理部が出す・表示の文は処理部へ t を渡して作る）', () => {
  const screen = src('../app/proplus/ai-translate.tsx');
  ok(/import \{[^}]*\buseT\b[^}]*\} from '@\/i18n';/.test(screen));
  ok(screen.includes('const t = useT();'));
  // 会話の状態の文：phase → キーの表は処理部（ai-conversation-screen-core）が持つ
  const view = src('../lib/ai/ai-conversation-screen-core.ts');
  for (const phase of ['connecting', 'active', 'draining', 'reconnecting']) ok(view.includes(`  ${phase}: 'aiTranslate.voice.phase.${phase}',`), phase);
  ok(view.includes('t(PHASE_KEYS[state.link])'));
  ok(!view.includes('useT(') && !view.includes('getT(') && view.includes("import type { MessageKey, TypedTranslator } from '@/i18n';"));
  // 処理部の関数へは t を渡す
  ok(screen.includes('validateTextRequest(req, t)'));
  ok(screen.includes('describeAiError(error, t)'));
  ok(screen.includes('conversationQuotaLine(shownQuota, link, t)'));
  ok(screen.includes('buildConversationView({') && screen.includes('}, t);'));
  ok(screen.includes("t('aiTranslate.text.label', { count: n, max: DEFAULT_TEXT_MAX_CHARS })"));
  // 既存のキーを再利用
  ok(screen.includes("title={t('translation.speak.label')}"));
  ok(screen.includes("title={t('plan.restore')}"));
  // 中継へ送る値・要求の種類・利用枠・冪等キー・再試行は不変（画面の文を渡していない）
  ok(screen.includes('const req = { text, direction, partnerLang: partner, ...(requestPair ? { pair: requestPair } : {}) };'));
  ok(screen.includes('const body = aiIdempotencyBody({ text, direction, partnerLang: partner, pair: requestPair });'));
  ok(screen.includes("const r = await gateway.translateText(req, keyRef.current.key);"));
  ok(screen.includes("if (!keepIdempotencyKey(r.ok ? 'success' : r.code)) keyRef.current = { body, key: newLocalId() };"));
  ok(screen.includes('if (!shouldRetryText(r.code, attempt)) {') && screen.includes('setError(r.code);'));
  ok(screen.includes("setError('consent_required')"));
  // 処理部：useT・getT を呼ばず、型だけを import する。中継の code・reason と比べる文字列は不変
  const core = src('../lib/ai/ai-translation-core.ts');
  ok(!core.includes('useT(') && !core.includes('getT(') && !core.includes("from '@/i18n/"));
  ok(core.includes("import type { MessageKey, TypedTranslator } from '@/i18n';"));
  ok(core.includes("const KNOWN_CODES = new Set<AiErrorCode>(["));
  ok(core.includes("return outcome === 'offline' || outcome === 'busy';"));
  ok(core.includes("if (m.reason === 'client_disconnected' && s.phase !== 'draining') return voiceReducer(s, { type: 'socket_lost' });"));
  ok(core.includes("resumeToken: isAiErrorResumable(code) ? s.resumeToken : null"));
  // 模擬の中継：件数だけを見る（文を作らない）。訳文の「［模擬・…］」は開発用のデータ
  const mock = src('../lib/ai/ai-gateway-mock.ts');
  ok(mock.includes('textRequestIssues(req).length'));
  ok(mock.includes('［模擬・${target}］'));
});

test('AI 翻訳の画面：残りの警告は数が null でない時だけ出す（0 で出ないのを防ぐ・Fable 5.2 の監査 N1）', () => {
  const view = src('../lib/ai/ai-conversation-screen-core.ts');
  ok(view.includes('state.warnRemainingMs !== null && !quota.trial) view.notes.push('));
});

test('CSV の共有の題：データ管理の CSV の共有（trip-csv-export）が dataManagement.export.dialogTitle を渡し、ja は従来の「CSVを書き出す」（Fable 5.2 の監査 nit 1）', () => {
  const dm = src('../lib/trip-csv-export.ts');
  ok(dm.includes("csv, t('dataManagement.export.dialogTitle'));"));
  equal(ja('dataManagement.export.dialogTitle'), 'CSVを書き出す');
  ok(src('../lib/csv-export-service.ts').includes('dialogTitle: string'));
});

// ─── UX-02 U7a：場所を言う文 ─────────────────────────────────────────

/** ja で「設定」と言うキーの全部（UX-02 U7a の時点）。増えた時は、場所（下タブ・歯車・iPhone の設定）が合っているかを見てから足す */
const JA_SAYS_SETTINGS = [
  'converter.editLink.rate', 'converter.editLink.trip', 'converter.rateUnset', 'converter.result.needRate',
  'settings.language.followsSystem', 'settings.language.openSystemSettings', 'rateSetup.domesticNote', 'tripCreated.rateHintWarn',
  'home.alert.cameraDenied.body', 'home.alert.cameraDenied.openSettings', 'home.noTrip.chip', 'home.saveSettings.title',
  'home.web.rateUnset', 'home.web.summary.unset', 'camera.permission.openSettings', 'history.summary.unset',
  'itemEdit.rateHint.unset', 'trip.form.endDate.clear', 'trip.form.alert.startRequired.body', 'tripCreate.hint.endDate',
  'tripEdit.hint.endDate', 'rateSetup.domesticNote.jpy', 'tripCreated.unset', 'tripCreated.rateHintWarn.jpy',
  'tripCreated.button.setRate', 'trip.budgetUnset', 'settings.title', 'settings.row.rateSetup',
  'translation.speechError.permissionDenied', 'translation.alert.cameraDenied.body', 'translation.tripBadge', 'translation.openSettings',
  'translation.voiceSettings', 'voiceSelect.title', 'photoTranslation.price.noRate', 'purchaseConfirm.autoRenew.note',
  'purchaseComplete.toSettings', 'tripRecordAdd.rate.hint.last', 'tripRecordAdd.rate.hint.none', 'tabs.settings',
  'dataManagement.back', 'proplus.map.locationDenied.body', 'proplus.event.calendar.denied.body', 'aiTranslate.conv.language.dictationHint',
  'aiTranslation.voiceIssue.micDenied', 'proplus.notificationPermission.denied', 'proplus.notificationPermission.openSettings', 'proplus.reminders.field.amount.hint',
  'proplus.reminders.edit.noEvents', 'proplus.reminders.edit.allDayExisting', 'fx.edit.toRateSetup', 'fx.consent.periodicTitle',
  'fx.consent.periodicSaveFailed', 'fx.consent.mayApplyLater', 'fx.settings.periodicUnset', 'fx.settings.periodicSetup',
  'hardDelete.all.gate.failedAfterOpen', 'hardDelete.all.gate.askAfter', 'hardDelete.trip.failed.invalid', 'hardDelete.all.first.body',
  'hardDelete.all.failed.unreadable',
];

/** 旅行タブの行き先へ直した 7 つ */
const MOVED = ['converter.empty.body', 'converter.empty.action', 'home.noTrip.body', 'home.noTrip.action', 'home.web.noTrip.link', 'history.noTrip.action', 'tripCreated.rateHint'];

test('UX-02 U7a：ja の辞書で「設定」を含むキーの全部', () => {
  const texts = (v) => (typeof v === 'string' ? [v] : Object.values(v));
  deepEqual(Object.entries(DICTIONARIES.ja).filter(([, v]) => texts(v).some((s) => s.includes('設定'))).map(([k]) => k).sort(), JA_SAYS_SETTINGS.slice().sort());
});

test('UX-02 U7a：直した 7 つの文は、13 言語とも旅行タブの名前を言い、「設定」の語が残らない（案の文のとおり）', () => {
  const draft = JSON.parse(src('../../design/ux02-u7a-texts-draft.json'));
  deepEqual(Object.keys(draft).sort(), MOVED.slice().sort());
  for (const [lang, dict] of Object.entries(DICTIONARIES)) {
    for (const key of MOVED) {
      equal(dict[key], draft[key][lang], `${lang} ${key}`);
      const text = dict[key].toLowerCase();
      ok(text.includes(dict['tabs.trip'].toLowerCase()), `${lang} ${key}: ${dict[key]}`);
      ok(!text.includes(dict['settings.title'].toLowerCase()), `${lang} ${key}: ${dict[key]}`);
    }
    ok(!('settings.tripRate.caption' in dict), lang);
    ok(dict['settings.currency.caption'], lang);
  }
});
