/**
 * AI翻訳の中継（tabirate-ai-gateway）のURL。**未設定（null）の間、AI翻訳は「準備中」として動かない。**
 *
 * 中継の本番環境の作成・deploy・Secretの設定はHuman-only（H-P12）。URLを入れるのは、中継の外部入口・認証・
 * 利用量の台帳が揃い、Pro+の商品がASC・RevenueCatに登録された後。鍵（APIキー）はここにもアプリのどこにも入れない。
 *
 * 上書きの経路（この値は null のまま。`ai-gateway-resolved.ts`・判定は `ai-gateway-dev-url-core.ts`）。優先順位は `AI_GATEWAY_URL ?? 開発専用 ?? QA`：
 * 1. 開発専用の上書き（2026-12-02）：開発専用アプリ（`TABIRATE_APP_VARIANT=dev-isolated`・com.estep.travelratecamera.dev）の開発サーバー（`__DEV__`）でだけ、
 *    ローカルの `.env.local` の `EXPO_PUBLIC_AI_GATEWAY_DEV_URL`（https のみ・認証情報なし）を中継 URL として使える。
 *    release・正式版・preview・他の Build では `__DEV__` か種類が合わず無視される。
 * 2. QA の上書き：Pro+ の検証用 Build（EAS の `testflight-proplus-qa`・`EXPO_PUBLIC_PRO_PLUS_QA=1`＝`PRO_PLUS_QA`）でだけ、`EXPO_PUBLIC_AI_GATEWAY_QA_URL` を使える。
 *    通るのは開発用の中継の host（`tabirate-ai-gateway-dev.<label>.workers.dev`）の https だけ（本番の中継・他の host は通らない）。
 *    二重の壁として、開発用の中継は Sandbox の取引（APPLE_ENVIRONMENTS=Sandbox）だけを受け付ける。
 *    この変数は eas.json の `build.testflight-proplus-qa.env` にだけ置く。QA のプロファイルは `environment: production` を使うので、
 *    expo.dev の環境変数（production 環境）に置くと正式版の Build にも入ってしまう。そこには置かない。
 * 正式版（`production`）・preview・development のプロファイルには、どちらの上書きの変数も置かない（`ai-gateway-qa-url.test.mjs` が eas.json を検査する）。
 * 実際に使う値は `RESOLVED_AI_GATEWAY_URL`（この値が non-null ならそれが優先）。
 */
export const AI_GATEWAY_URL: string | null = null;

/**
 * リアルタイム音声翻訳の端末側（マイクのPCMの連続取得・訳の音声の連続再生）を release で使ってよいか。**実機で確かめるまで false。**
 * 2026-11-26：取り込み・再生のコード（react-native-audio-api 1.0.1・src/lib/ai/voice-audio.native.ts）と中継との手順は入ったが、
 * ネイティブ依存で Build が要り、実機（TEST_CHECKLIST #100〜#105）が未確認。
 * 2026-12：この PCM の音声はどの画面も使わない（画面は会話＝`AI_CONVERSATION_READY` に入れ替えた。コードは閉じて残す）。
 * true にする時は、同意文（`aiTranslate.consent.body`・今は音声を「準備中」と説明）に音声の送り先を書き、`AI_CONSENT_VERSION`（`src/lib/ai/ai-consent.ts`）を上げる
 * （音声は同意の版2だけを見て始まるため。2026-12-02 独立監査 N7）。
 */
export const AI_VOICE_CAPTURE_READY = false;

/**
 * 訳の音声の再生中はマイクの音声を中継へ送らない（半二重）か。スピーカーの訳を拾って訳し直す事故を防ぐ。
 * **暫定の値。音声の操作方式（H-P9：話す側1本か常時2本か・押している間だけか）と一緒に Human が決める。**
 * 端末のエコー対策（iOS の voice processing）だけで足りるかは実機で確かめる。
 */
export const AI_VOICE_HALF_DUPLEX = true;

/**
 * AI 音声翻訳の会話（PX-04 案B：端末内の認識の文字だけを中継へ送る）を使ってよいか。**実機で確かめるまで false。**
 * true にする前に、**同意文と版（A8）・端末内の認識の確認（A2）・実機の確認**が要る。
 * `AI_VOICE_CAPTURE_READY`（PCM の音声・閉じたまま）とは別。読むのは `use-conversation-session.ts`（AI 翻訳の画面の会話）と `use-proplus.ts`（購入画面の「準備中」）。
 */
export const AI_CONVERSATION_READY = false;
