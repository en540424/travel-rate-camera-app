# 会話の翻訳の「端末の中だけの音声認識」（PX-04 A2）

**次の組み立てに入る形。Swift は未コンパイル・実機で動かしていない。** `modules/` に在るので、次の組み立てから全部の profile に入る（`eas.json` の profile では分けない）。
作りの検査は `src/lib/ai/on-device-speech.test.mjs`。大事な関数は本体ごと固定しているので、Swift を変える時は試験も一緒に直す。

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

## 入っている物と、組み立て

- この部品（`modules/on-device-speech/`）と、入口（`src/lib/ai/ai-voice-recognition.ts`）からのつなぎは、入れてある。`expo-modules-autolinking` が自動で拾うので、`app.json`・依存の追加は無い
- 音声認識の許可（Human 決定 75）は `src/hooks/use-conversation-session.ts` に在る。「始める」の後に、マイク → 音声認識の順に求め、どちらかが無ければ始めない。native は許可を求めない
- EAS Build は **Human の GO が要る**。ほかの native の変更とまとめて 1 回にする。Swift の誤りはそこ（または Mac の検査の `full_app`）で初めて分かる（`design/build-prep-2026-12.md` §10）
- 許可の文・依存は変えていない。部品の無い前の開発用アプリでは、新しい JS を動かしても今と同じ「確認できない」になり、始まらない（native が無くても読み込みでは投げない作り。実機では未確認）
- 依存の前提の試験 R-15 は残してある（会話は依存の認識を使わないが、翻訳タブは使う）

## 実機の確認（DEV の Build）

端末：**iOS 18 以上と、iOS 16〜17 を、最低 1 台ずつ**（区切りの確定の届き方と、許可を見る API が違う）。機種と iOS の版を一緒に記録する。

準備（コードの変更は、確かめる間だけ手元で直す。**commit しない・終わったら戻す**。どれも JS なので Build は要らない）：

- 開発サーバーは `EXPO_NO_METRO_LAZY=1` を付けて起動する（PowerShell：`$env:EXPO_NO_METRO_LAZY='1'; npm run start:dev-isolated`）。付けないと、動的に読み込む部品（音声認識など）を使う時に PC へ取りに行くので、機内モードで失敗する
- 機内モードは、アプリの画面が開いた**後**に入れる。途中でアプリを読み込み直さない
- `src/lib/ai/ai-conversation-dev-recognition.ts` の `selectConversationRecognition` が、必ず `{ parts: real, sample: false }` を返すようにする（そのままだと、部品が入ったアプリでも「見本の声」になる。部品の有無は見ていない）
- `EXPO_PUBLIC_AI_GATEWAY_DEV_URL` を設定しない（`.env.local` に在れば、その行を外して起動し直す）。在ると見本の中継にならず、`AI_CONVERSATION_READY = false` のままでは会話を始められない
- `index.ts` の `addListener` の、番号を見る行のすぐ次に `if (event.type === 'error') console.warn(event.error, event.detail);` を足す（話した文字は出さない）。**失敗したら、出た名前と番号を必ず控える**。画面の文だけでは原因を見分けられない
- 画面で選べるのは 11 言語。pt・id も見る時は、`src/lib/ai/ai-language-core.ts` の `AI_RELAY_CAPS_NOW` を `'any_pair'` にする（表示の言語を日本語にして、相手に pt・id を選ぶ）

| # | する事 | 合格 |
|---|---|---|
| 0 | **アプリを入れ直した直後、翻訳タブを使わず、許可を一度も聞かれていない状態で**、会話の画面を最初に開く | 言語の可否が、許可した後の 2 の記録と同じ。始めるボタンが押せて、マイク、音声認識の順に許可の画面が出る。不合格なら、許可を先に聞く形へ直す（アプリは、許可を聞く前に言語の可否を確かめる。iOS がここで「使えない」と答えると、初めての人は始められない） |
| 1 | 機内モード（Wi-Fi も切る）で、日本語と英語を話す | 文字になる |
| 2 | 11 言語（と pt・id）を順に選ぶ | 落ちない。使える・使えないを言語ごとに記録する（`zh-Hant`・`id` は使えない見込み）。使えない側は、話すボタンが押せない |
| 3 | 2 で「使える」と出た**全部の言語**で、機内モード → 通信あり → もう一度機内モード、の順に話す。キーボードにも音声入力にも足した事が無い言語を、必ず 1 つ以上入れる | 3 回とも文字になるか、3 回とも断る。**通信がある時だけ文字になる言語が 1 つでも在れば不合格**（サーバーへ行っている疑い）。1 回目だけ断り、後の 2 回が文字になった言語は、4 で宛先を見るまで「未確認」 |
| 4 | **必須。** 通信を記録できるルーター等で、①翻訳タブで、2 で「使えない」と出た言語を話し、サーバーの認識の宛先を控える（翻訳タブは端末内を先に試すので、使える言語では控えにならない。Apple の案内 https://support.apple.com/en-us/101555 では「Siri と音声入力」は `guzzoni.apple.com` の 443。この認識も同じかは書いていないので、①で見えた物を正とする）②通信ありのまま、会話で「使える」言語を話す | ②の間、①の宛先への通信が無い。①が取れなければ「未確認」で、**公開しない**（Human 決定 76） |
| 5 | 話している途中に電話を受ける | 止まり、マイクの橙の点が消える。勝手に再開しない |
| 6 | 話している途中に Bluetooth のイヤホンをつなぐ・外す | 落ちない。続くか、文が出て終わる（つなぎ直しは 1 回の認識で 5 回まで） |
| 7 | 話している途中に、画面を離れる・ホームへ戻る | 橙の点がすぐ消える。戻っても勝手に始まらない |
| 8 | 入れ直して、マイクを「許可しない」 | 断りの文が出る。録音しない |
| 9 | 設定アプリで、このアプリの「音声認識」だけを切る（**前に翻訳タブで断った人**と同じ状態）→ 会話を始める | 「マイクと音声認識の使用が許可されていません。設定から許可してください。」が出て、録音しない。**始めるボタンが押せず、許可の文も出ないなら不合格**（0 と同じ形：許可が無いので、言語の可否が「使えない」になっている） |
| 10 | 設定で Siri と音声入力を両方切る → 会話を始める（片方だけ切った時も） | 落ちない。断る時の番号が `kLSRErrorDomain 201`（名前は `dictation-disabled`）かを控える。言語が使えないと出る時は、「音声入力を有効にする」の案内（Human 決定 77）も出る |
| 11 | 続けて 2 回話す・相手の言語へ替えて話す | 2 回目も始まる。前の文が混ざらない・別の言語で認識しない |
| 12 | ①黙ったまま待つ ②止めずに話し続ける | ①約 10 秒で「声が聞き取れませんでした」②30 秒か 150 字のどちらか早い方で区切り、そこまでを訳す |
| 13 | 話し終えて「話し終わる」を**すぐ**押す | 語尾の言葉が欠けない。欠ける時は、一呼吸おいて押した時と比べて記録する |
| 14 | 「話し終わる」を押してから、訳が出るまでの時間を見る | 時間を記録する。**毎回ほぼ 5 秒なら、確定の知らせが届かず、見張り（5 秒）で閉じている**。iOS の版と一緒に記録する（文字は失われないが、直す対象） |
| 15 | 会話の後で、翻訳タブの音声入力と読み上げを使う | 今までどおり |

**0・1・3・4・5・7・8・9 は、1 つでも不合格なら公開しない。4 は「未確認」でも公開しない（Human 決定 76）。** `AI_CONVERSATION_READY` は、合格するまで `false` のまま。

## Human の決定（2026-12-25・質問票 75〜77）

- **75**：音声認識の許可も求める（「始める」を押した後に聞く）。断られた時の文は翻訳タブと同じ
- **76**：会話を公開する条件に、「通信がある時も、音声を端末の外へ送っていない」事の実機の確かめを入れる（上の 3・4）。Apple の文書だけを根拠に公開しない
- **77**：「Siri と音声入力」を切っている人への案内を足す。画面に入っている（`aiTranslate.conv.language.dictationHint`）。出るのは「端末の中で文字にできない」言語がある時で、切かどうかは画面では分からないので言い切らない文

## 戻し方

`design/build-prep-2026-12.md` §10 のとおり、取り込みの merge の commit を 1 つだけ `git revert -m 1` する（フォルダーと入口が一緒に戻る。組み立てが落ちた時も同じ）。DB・保存・翻訳タブには触っていない。急ぐ時は `AI_CONVERSATION_READY = false` のままなら公開のアプリで会話は始まらない。

## 失敗の番号（Apple の表：`speech/sfspeechrecognitiontask/error`）

| 番号 | Apple の説明 | 渡す名前 → 画面 |
|---|---|---|
| kLSR 102 | 資産が入っていない | `language-not-supported` → この言語は使えない |
| kLSR 201 | Siri か音声入力が切 | `dictation-disabled` → 同じ文と、設定の案内（決定 77） |
| kAF 1110 | 声を認識できなかった | `no-speech` → 声が聞き取れませんでした |
| kAF 1700 | 許可が無い | `not-allowed` → 許可の断りの文 |
| kLSR 300・301／kAF 203・1100・1101・1107 | 用意の失敗・取り消し／認識の失敗・前の認識が動いている・認識の処理との接続が切れた | `recognition-failed` → 聞き取りに失敗しました |

1101・1107 は依存が `network` と呼ぶが、Apple の説明は「speech process との接続」なので、通信の失敗にしない。

## 確かめた出典と、未確認

`https://developer.apple.com/documentation/` の後ろ：

- 端末内の指定：`speech/sfspeechrecognitionrequest/requiresondevicerecognition`、`speech/sfspeechrecognizer/supportsondevicerecognition`
- 認識器と言語：`speech/sfspeechrecognizer/init(locale:)`、`speech/sfspeechrecognizer/supportedlocales()`、`speech/sfspeechrecognizer/queue`
- 止め方：`speech/sfspeechaudiobufferrecognitionrequest/endaudio()`、`speech/sfspeechrecognitiontask/finish()`
- 許可と iOS 26 の道：`speech/asking-permission-to-use-speech-recognition`、`speech/speechanalyzer`、`speech/speechtranscriber`、`speech/assetinventory`
- マイク：`avfaudio/avaudionode/installtap(onbus:buffersize:format:block:)`、`avfaudio/avaudioengine/inputnode`、`avfaudio/avaudioengineconfigurationchangenotification`、`avfaudio/handling-audio-interruptions`、`avfaudio/avaudiosession/setactive(_:options:)`

Expo：`https://docs.expo.dev/modules/module-api/` と、導入済みの `expo-modules-core` 56.0.13・`expo` の CLI のソース。

未確認：Swift が組めるか／許可を聞く前の、言語の可否の答え／機内モードでの `isAvailable`／言語ごとの対応／確認の最初の 1 回が正しく返るか／上の番号が、実際にその場面で来るか（特に 201 と、許可を断った時の 1700）／iOS 18 より後の区切りの確定の形／Bluetooth のつなぎ替え／iOS 27 の SDK での非推奨の印（`installTap` など）。
