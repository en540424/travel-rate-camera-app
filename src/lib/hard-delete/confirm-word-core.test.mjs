/** `confirm-word-core.ts` の試験（設計書 §6-3・§11-2「語」） */
import { deepEqual, equal } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { APP_LANGUAGES } from '../../i18n/i18n-core.ts';
import { CONFIRM_WORD_KEY, matchesConfirmWord } from './confirm-word-core.ts';

/** 設計書 §6-3 の表 */
const WORDS = {
  ja: '削除', en: 'DELETE', ko: '삭제', 'zh-Hans': '删除', 'zh-Hant': '刪除', th: 'ลบ', vi: 'XÓA',
  id: 'HAPUS', fr: 'SUPPRIMER', de: 'LÖSCHEN', es: 'ELIMINAR', it: 'ELIMINA', pt: 'APAGAR',
};

const fullWidth = (s) => s.replace(/[!-~]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0));

test('表の語は 13 言語で、今の `common.delete` と同じ言葉', () => {
  deepEqual(Object.keys(WORDS).sort(), [...APP_LANGUAGES].sort());
  for (const [language, word] of Object.entries(WORDS)) {
    const dict = readFileSync(new URL(`../../i18n/dict/${language}.ts`, import.meta.url), 'utf8');
    const current = /'common\.delete': '([^']+)'/.exec(dict)?.[1];
    equal(current?.toLowerCase(), word.toLowerCase(), language);
  }
});

test('13 言語 × 正しい語・小文字・全角・前後の空白・分解した文字', () => {
  for (const [language, word] of Object.entries(WORDS)) {
    const inputs = [
      word, word.toLowerCase(), word.toUpperCase(), fullWidth(word), word.normalize('NFD'), word.toLowerCase().normalize('NFD'),
      ` ${word} `, `\u3000${word}\u3000`, `\t${word}\n`, `\u00a0${word}`,
      `\u200b${word}\u200b`, `\u200c${word}\u200d`, `\u2060${word}\ufeff`, `\u180e ${word} \u200b `,
    ];
    for (const input of inputs) equal(matchesConfirmWord(input, word), true, `${language} ${JSON.stringify(input)}`);
  }
});

test('13 言語 × ほかの言語の語・空・途中まで・余分・途中の空白は通さない', () => {
  for (const [language, word] of Object.entries(WORDS)) {
    for (const [other, input] of Object.entries(WORDS)) {
      if (other !== language) equal(matchesConfirmWord(input, word), false, `${language} <- ${other}`);
    }
    const head = word[0];
    const rest = word.slice(1);
    for (const input of ['', ' ', '\u3000', '\u200b', word.slice(0, -1), `${word}${head}`, `${word} ${word}`, `${head} ${rest}`, `${head}\u200b${rest}`, `「${word}」`, `${word}.`]) {
      equal(matchesConfirmWord(input, word), false, `${language} ${JSON.stringify(input)}`);
    }
  }
});

test('ベトナム語の声調の位置は 2 通り。ほかの言語では通らない', () => {
  for (const input of ['XÓA', 'xóa', 'XOÁ', 'xoá', 'XOÁ'.normalize('NFD')]) equal(matchesConfirmWord(input, WORDS.vi), true, input);
  for (const input of ['XOA', 'xoa', 'XÒA']) equal(matchesConfirmWord(input, WORDS.vi), false, input);
  for (const [language, word] of Object.entries(WORDS)) {
    if (language !== 'vi') equal(matchesConfirmWord('XOÁ', word), false, language);
  }
});

test('正解が空・欠けている・文字でない時は、何を入れても通さない', () => {
  for (const word of ['', ' ', '\u200b', undefined, null, 1]) {
    for (const input of ['', ' ', '\u200b', 'undefined', 'null', '1']) equal(matchesConfirmWord(input, word), false);
  }
  // t() は欠けたキーでキーそのものを返す
  equal(matchesConfirmWord(CONFIRM_WORD_KEY, CONFIRM_WORD_KEY), false);
  equal(CONFIRM_WORD_KEY, 'hardDelete.all.word');
  for (const input of [undefined, null, 1, ['DELETE']]) equal(matchesConfirmWord(input, 'DELETE'), false);
});
