# 会話の翻訳の「端末の中だけの音声認識」（PX-04 A2）下書き

**下書き。Build に入っていない・Swift は組んでいない・実機で動かしていない。** `modules/` へ移して初めて Build に入る。
作りの検査は `src/lib/ai/on-device-speech.test.mjs`（この置き場でも、`modules/` へ移した後でも動く）。

## 選んだ道

自作の native（`SFSpeechRecognizer`＋`requiresOnDeviceRecognition = true`＋`AVAudioEngine`）。

| | (a) 依存 `expo-speech-recognition` へ patch | (b) 自作（これ） |
|---|---|---|
| 端末内の指定 | JS のオプション。今は、未対応の言語だと**黙ってサーバーの認識になる**（`ExpoSpeechRecognizer.swift` 579〜581） | Swift の字面。JS から変えられない |
| 言語ごとの確認 | 無い（引数の無い確認だけ）。patch で足す | 確認と開始が同じ関数 |
| 翻訳タブの音声入力 | 同じ native なので動きが変わりうる | 触らない |
| 保ち方 | patch の仕組みが repo に無い。依存を更新すると外れうる | repo の中だけで済む |

**iOS 26 の `SpeechAnalyzer`／`SpeechTranscriber`**：Apple は、この道の音声認識は音声を Apple のサーバーへ送らないと書いており、保証はこちらの方が強い。ただし iOS 26 からで、言語の資産のダウンロードの画面も要る。今の最低の OS は 16.4 なので、これだけにすると古い端末で会話が使えなくなる。まず (b) を出し、後から iOS 26 以上だけ、同じ口の裏で替えるのを勧める。

## 送らない事を、どう作りで守るか・何が残るか

- 要求を作る所・認識器を作る所・認識を始める所は、それぞれ1か所。指定は `true` の字面
- 使う認識器そのもので、始める直前・マイクをつなぐ直前・結果のたびに、端末内の対応を見る。外れたら止める
- 通信・保存・ログの道具と、サーバーの認識へ替える枝・始め直す枝を持たない
- **残る危険**：Apple の文書では、端末内の指定は「認識器が端末内に対応している時だけ」守られる。見た直後に OS の答えが変わる場合までは、アプリの作りだけでは防げない。だから、下の 1・3・4 の実機の確認を公開の条件にする

## Build に入れる手順

EAS Build は **Human の GO が要る**。ほかの native の変更とまとめて 1 回にする。

1. フォルダーを `native-drafts/on-device-speech/` から `modules/on-device-speech/` へ**移す**（写さない。両方に在ると試験が落ちる）
2. 同じ commit で `git apply modules/on-device-speech/integration.patch`（入口・その試験・許可の用途の表・変異の表の 9 ファイル。2026-12-25 の `feat/next-stage2` の `4c6f030` で当たる事を確かめた）。後の変更で当たらなければ `git apply --3way`。当てた後、`integration.patch` は消す
3. `npx tsc --noEmit`・`npm test`・`npm run lint`・`node scripts/px04a-mutation-check.mjs`
4. Human の GO → DEV のアプリ（`development-isolated`）を Build。Swift の誤りはここで初めて分かる

`app.json`・許可の文・依存は変えない（今のマイクと音声認識の文で足りる）。古い Build では、今と同じ「確認できない」になり、始まらない（native が無くても読み込みでは投げない作り。実機では未確認）。
依存の前提の試験 R-15 は残してよい（会話は、もう依存の認識を使わない）。

## 実機の確認（DEV の Build）

準備（確かめる間だけ手元で直す。**commit しない・終わったら戻す**。どちらも JS なので Build は要らない）：

- 開発の Build は「見本の声」になるので、`src/lib/ai/ai-conversation-dev-recognition.ts` の `selectConversationRecognition` が、必ず `{ parts: real, sample: false }` を返すようにする
- 失敗の原因を見るため、`index.ts` の `addListener` の、番号を見る行のすぐ次に `if (event.type === 'error') console.warn(event.error, event.detail);` を足す（話した文字は出さない）。**失敗したら、出た名前と番号を必ず控える**。画面の文だけでは原因を見分けられない
- 機内モードは、アプリの画面が開いた**後**に入れる（先に入れると JS を読み込めない）

| # | する事 | 合格 |
|---|---|---|
| 1 | 機内モード（Wi-Fi も切る）で、日本語と英語を話す | 文字になる |
| 2 | 13 言語を順に選ぶ | 落ちない。使える・使えないを言語ごとに記録する（`zh-Hant`・`id` は使えない見込み） |
| 3 | 2 で「使える」と出た**全部の言語**で、機内モード → 通信あり → もう一度機内モード、の順に話す。キーボードにも音声入力にも足した事が無い言語を、必ず 1 つ以上入れる | 3 回とも文字になるか、3 回とも断る。**通信がある時だけ文字になる言語が 1 つでも在れば不合格**（サーバーへ行っている疑い）。1 回目だけ断り、後の 2 回が文字になった言語は、4 で宛先を見るまで「未確認」 |
| 4 | 通信を記録できるルーター等で、先に翻訳タブの音声入力（サーバーの認識）の宛先を控え、次に会話で話す | 会話の間は、その宛先への通信が無い。先の控えが取れなければ「未確認」とし、下の「決める事」へ |
| 5 | 話している途中に電話を受ける | 止まり、マイクの橙の点が消える。勝手に再開しない |
| 6 | 話している途中に Bluetooth のイヤホンをつなぐ・外す | 落ちない。続くか、文が出て終わる |
| 7 | 話している途中に、画面を離れる・ホームへ戻る | 橙の点がすぐ消える。戻っても勝手に始まらない |
| 8 | 入れ直して、マイクを「許可しない」 | 断りの文が出る。録音しない |
| 9 | 入れ直して、マイクだけ許可する（音声認識の許可は聞かれない） | 認識できる。**できなければ下の「決める事」へ** |
| 10 | 続けて 2 回話す・相手の言語へ替えて話す | 2 回目も始まる。前の文が混ざらない・別の言語で認識しない |
| 11 | 黙ったまま待つ・1 分より長く話す | 落ちない。いつ終わるかを記録する |
| 12 | 会話の後で、翻訳タブの音声入力と読み上げを使う | 今までどおり |

**1・3・4・5・7・8 は、1 つでも不合格なら公開しない。**「使えない」と出た言語の側は、始めるボタンが押せないことも見る。`AI_CONVERSATION_READY` は、合格するまで `false` のまま。

決める事（Human）：

- **音声認識の許可を求めるか。** Apple は認識の前に許可を求めるよう書き、依存の README は端末内ならマイクだけでよいと書いている。**推奨：まず求めずに 9 を確かめ、だめなら会話の始めに求める**（文は今の物を使う）
- **4 が「未確認」のままで公開してよいか。** 推奨：3 が全言語で合格なら公開してよい。ただし「音声は外へ送りません」の文は、4 で確かめるまで強めない

## 戻し方

入れた commit を `git revert` する（フォルダーと入口が一緒に戻る）。DB・保存・翻訳タブには触っていない。急ぐ時は `AI_CONVERSATION_READY = false` のままなら公開のアプリで会話は始まらない。

## 確かめた出典と、未確認

`https://developer.apple.com/documentation/` の後ろ：

- 端末内の指定：`speech/sfspeechrecognitionrequest/requiresondevicerecognition`、`speech/sfspeechrecognizer/supportsondevicerecognition`
- 認識器と言語：`speech/sfspeechrecognizer/init(locale:)`、`speech/sfspeechrecognizer/supportedlocales()`、`speech/sfspeechrecognizer/queue`
- 許可と iOS 26 の道：`speech/asking-permission-to-use-speech-recognition`、`speech/speechanalyzer`、`speech/speechtranscriber`、`speech/assetinventory`
- マイク：`avfaudio/avaudionode/installtap(onbus:buffersize:format:block:)`、`avfaudio/avaudioengine/inputnode`、`avfaudio/avaudioengineconfigurationchangenotification`、`avfaudio/handling-audio-interruptions`、`avfaudio/avaudiosession/setactive(_:options:)`

Expo：`https://docs.expo.dev/modules/module-api/` と、導入済みの `expo-modules-core` 56.0.13 のソース。

未確認：Swift が組めるか／機内モードでの `isAvailable`／言語ごとの対応／確認の最初の 1 回が正しく返るか／許可なしで動くか／失敗の番号（`kLSRErrorDomain`・`kAFAssistantErrorDomain` は Apple の文書に無く、依存のソースの注釈から取った）／iOS 18 より後の区切りの確定の形／認識の長さの上限（Apple は約 1 分と書く）／Bluetooth のつなぎ替え／iOS 27 の SDK での非推奨の印（`installTap` など）。
