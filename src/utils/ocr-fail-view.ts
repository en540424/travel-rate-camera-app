/**
 * 価格が読み取れなかった時の案内（メインカメラ・ホーム）の出し分け（W-02 独立検品の指摘 D1・D2）。
 * 判定に使う通貨は、**読み取りに使った通貨**（`ocrResult.currency`）。描くたびの `currencyForDisplay` ではない
 * （読み取りの後に旅行・通貨が変わると、読み取った通貨と案内の文がずれる）。
 *
 * - 読み取りに対応している通貨（`OCR_PRICE_READING_CURRENCIES`）：今までの文（`home.ocrFail.*`）と「もう一度読み取る」のボタン
 * - 対応していない通貨：読み取りに対応していない案内（`camera.ocrUnsupported.*`）。**「もう一度読み取る」は出さない**
 *   （撮り直しても読めない）。手入力・写真を残す導線は残す
 */
import { ocrPriceReadingEnabled } from '@/utils/extract-prices';

export interface OcrFailView {
  /** 読み取りに対応していない通貨の案内（camera.ocrUnsupported.*）を出すか */
  unsupported: boolean;
  /** 「もう一度読み取る」のボタンを出すか */
  showRescan: boolean;
}

export function ocrFailView(readCurrency: unknown): OcrFailView {
  const readable = ocrPriceReadingEnabled(readCurrency);
  return { unsupported: !readable, showRescan: readable };
}
