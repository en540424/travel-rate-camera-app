/**
 * 「現地の言語」の選択（GX-09 U8）を使うかの、**フラグを見る唯一の場所**。画面の hook（`use-screen-translation.ts`）はこの値だけを使う。
 * 偽の間は、選択の行を出さず、入れ物（kv）を読まず・書かない（表示 ja × 今の7通貨は、フラグが真でも `localLanguageWanted` が偽で読まない）。
 * フラグの値そのものはここで変えない（`config/feature-flags.ts` が持つ）。
 */
import { DEV_MULTILINGUAL_PREVIEW, SHOW_MULTILINGUAL_UI } from '@/config/feature-flags';

export const LOCAL_LANGUAGE_ACTIVE = SHOW_MULTILINGUAL_UI || DEV_MULTILINGUAL_PREVIEW;
