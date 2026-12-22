/**
 * 地図のリンクを貼る公式の貼り付けボタン（iOS 16 以降。許可の問いが出ない）。使えない端末では何も出さない（入力欄への貼り付けだけ）。
 * クリップボードは、利用者がこのボタンを押した時に OS が渡す文だけを受ける（画面を開いただけでは読まない）。
 * `expo-clipboard` は静的 import：部品（`ClipboardPasteButton`）を描くには読み込みの時に要る。依存は 2026-08-16 から `package.json` にある。
 */
import { ClipboardPasteButton, isPasteButtonAvailable } from 'expo-clipboard';
import { StyleSheet } from 'react-native';

import { button, color } from '@/theme/tokens';

export function MapLinkPasteButton({ onPaste }: { onPaste: (text: string) => void }) {
  if (!isPasteButtonAvailable) return null;
  return (
    <ClipboardPasteButton
      acceptedContentTypes={['plain-text', 'url']}
      displayMode="iconAndLabel"
      cornerStyle="large"
      backgroundColor={color.primarySoft}
      foregroundColor={color.primaryDark}
      style={styles.paste}
      onPress={(data) => { if (data.type === 'text' && typeof data.text === 'string') onPaste(data.text); }}
    />
  );
}

const styles = StyleSheet.create({
  paste: { height: button.ghost.height, alignSelf: 'stretch' },
});
