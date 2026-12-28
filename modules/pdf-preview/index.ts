/**
 * 添付の PDF をアプリの中で見る部品（PP-07・iOS の Quick Look）。使うのは `src/lib/proplus/pdf-preview-bridge.ts` だけ。
 * native の無い Build・Android・Web では null（読み込みでは落ちない）。
 */
export { default } from './src/TabiratePdfPreviewModule';
