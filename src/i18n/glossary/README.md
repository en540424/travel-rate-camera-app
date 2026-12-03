# 用語表（言語ごとの訳語の統一）

辞書（`src/i18n/dict/<言語>.ts`）の訳で、同じ ja の語に別の訳が付かないよう縛る表です（GX-17）。
置き場は `src/i18n/glossary/<言語コード>.mjs`（言語コードは `APP_LANGUAGES` と同じ：`zh-Hans`・`th`・`es`・`fr`・`de`・`pt`・`id`・`vi`・`it`）。
`en`・`ko`・`zh-Hant` の用語表は `src/i18n/i18n-glossary.test.mjs` の中にあり、ここには置きません。

## 形

```js
// src/i18n/glossary/es.mjs
export default {
  terms: [
    // ja: ja の値に含まれるか見る正規表現（ソース）。allow: 訳に許す語（どれか1つを含めばよい。大文字・小文字は区別しない）
    { ja: '履歴', allow: ['historial'] },
    { ja: '記録(?!中)', allow: ['registro'] },       // 「記録中」は別の語として次の行で見る
    { ja: '記録中', allow: ['activ', 'grabando'] },
    { ja: '保存', allow: ['guard'] },
  ],
  // 例外：{ 用語（terms の ja の文字列そのもの）: { キー: 理由 } }。その用語だけ、そのキーは見ない
  except: {
    '保存': {
      'dataManagement.note.local.body': '「端末内にのみ保存」＝se almacena solo en el dispositivo（置き場所の話は almacenar）',
    },
  },
};
```

- `terms` は配列です。`{ 'ja の語': ['訳語', …] }` のオブジェクトの形でも読めますが、配列に統一してください。
- 正しい訳が複数ある語は `allow` に候補を並べます。
- `except` の理由は必須です。今は例外が要らなくなったキー（訳が訳語を含むようになった）は「古い例外」として不合格になります。外してください。
- 訳語は部分一致です。語順・文法・意味は見ません（「訳語を含む」ことだけ）。短い語は別の語の一部にも当たります。
- ja の値が語を含むキーだけが対象です（複数形の値は one・other などをつないで1つの文字列として見ます）。

## 検査

```
node scripts/i18n/check-glossary.mjs es        # その言語の用語表と辞書を読んで違反を表示（違反があれば終了コード 1・用語表が無ければ 2）
node --test src/i18n/i18n-glossary.test.mjs     # この置き場の用語表を全部検査して違反 0 件を求める
```

## 用語表を足す時

1. `src/i18n/glossary/<言語コード>.mjs` を作る。
2. `src/i18n/i18n-glossary.test.mjs` の `GLOSSARY_PENDING`（用語表がまだ無い言語の一覧）からその言語を**外す**。
   外し忘れると、`GLOSSARY_PENDING` が実際の置き場の状態と一致せずテストが失敗します（足したのに一覧に残っている・一覧に無いのに表が無い、のどちらも止まります）。
3. `node scripts/i18n/check-glossary.mjs <言語コード>` が合格すること。

ネイティブ確認（H-GX07）で訳を直す時は、この用語表も一緒に直します（ここは確認済みの訳を縛るためのものではなく、揺れを増やさないための番人です）。
