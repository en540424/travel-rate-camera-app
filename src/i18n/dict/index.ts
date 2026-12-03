/** 全言語の辞書の束。言語を足す時はここへ足す（並びは `APP_LANGUAGES` と同じ） */
import type { Dictionaries } from '../i18n-core';
import { de } from './de';
import { en } from './en';
import { es } from './es';
import { fr } from './fr';
import { id } from './id';
import { it } from './it';
import { ja } from './ja';
import { ko } from './ko';
import { pt } from './pt';
import { th } from './th';
import { vi } from './vi';
import { zhHans } from './zh-Hans';
import { zhHant } from './zh-Hant';

export const DICTIONARIES: Dictionaries = {
  ja,
  en,
  ko,
  'zh-Hans': zhHans,
  'zh-Hant': zhHant,
  th,
  es,
  fr,
  de,
  pt,
  id,
  vi,
  it,
};
export type { MessageKey } from './ja';
