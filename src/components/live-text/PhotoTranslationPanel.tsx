// 翻訳ページの「写真翻訳」パネル。写真を撮る／選ぶ → 読み取った文章を段落ごとに翻訳して表示する。
// 読み上げ・コピーは翻訳ページの既存の仕組み（TTS・クリップボード）を呼び出し側から受け取って使う。
//
// 写真は写真そのものの縦横比の枠（`FitPhoto`）で大きく出し、タップで全画面の拡大表示を開く
// （拡大表示`PhotoZoomViewer`は翻訳画面のいちばん外側に置く。ここはタップを`onOpenPhoto`で伝えるだけ）。
// 写真に写った価格には、旅行の通貨・レートでの基準通貨への換算を添える（原文・翻訳・コピーする文章には混ぜない）。
import { SymbolView } from 'expo-symbols';
import { useMemo } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { FitPhoto } from '@/components/fit-photo';
import { formatTranslationPrice } from '@/components/live-text/translation-price-format';
import { ThemedText } from '@/components/themed-text';
import { ErrorMessage, GhostButton, PrimaryButton, SecondaryButton } from '@/components/ui';
import type { PhotoBlockTranslation, PhotoTranslationState } from '@/hooks/use-photo-translation';
import { annotatePhotoBlockPrices, extractTranslationPrices } from '@/lib/live-text-core';
import { canRetryPhotoTranslation, countPhotoTranslationProgress } from '@/lib/photo-translation-core';
import type { MemoTranslationErrorCode } from '@/lib/translation-types';
import { type MessageKey, useT } from '@/i18n';
import { color, radius, shadow, spacing } from '@/theme/tokens';
import type { ShownConversion } from '@/utils/conversion-display-core';
import { extractConfidentPriceCandidates } from '@/utils/extract-prices';
import { photoScreenEvidence } from '@/utils/price-unit-note';

const TRANSLATION_ERROR_MESSAGE_KEYS: Partial<Record<MemoTranslationErrorCode, MessageKey>> = {
  unsupported_os: 'photoTranslation.error.unsupportedOs',
  unsupported_language: 'photoTranslation.error.unsupportedLanguage',
  host_unavailable: 'translation.error.hostUnavailable',
  translation_failed: 'photoTranslation.error.partialFailed',
  cancelled: 'photoTranslation.error.cancelled',
};

export type PhotoTranslationPanelProps = {
  state: PhotoTranslationState;
  onTakePhoto: () => void;
  onPickPhoto: () => void;
  onRetry: () => void;
  onClear: () => void;
  onCopy: (text: string) => void;
  onUseAsInput: (text: string) => void;
  /** 読み上げ（翻訳ページ既存のTTS）。voice非対応ならundefined */
  onSpeak?: (text: string) => void;
  isSpeaking: boolean;
  /** 翻訳タブを離れている（知らせは戻った時に読む） */
  away?: boolean;
  speakFailed: boolean;
  /** 換算の表示（`planConversionDisplay` が出すと決めた物。国内・旅行なしなどはnull＝換算を出さない） */
  conversion: ShownConversion | null;
  /**
   * 写真のタップ（全画面の拡大表示を開く）。拡大表示は呼び出し側が画面のいちばん外側に置く
   * （ScrollViewの中でModalを開くと、TestFlight 1.0.0 (4) の実機で開かなかったため。`PhotoZoomViewer`参照）
   */
  onOpenPhoto: (uri: string) => void;
};

const EMPTY_BLOCKS: PhotoBlockTranslation[] = [];
const EMPTY_LINES: string[] = [];

/** 「$12.50（約¥2,038）」の並び。レート未設定なら「（レート未設定）」 */
function PriceLine({ amounts, conversion }: { amounts: readonly number[]; conversion: ShownConversion }) {
  const t = useT();
  return (
    <View style={styles.priceLine}>
      {amounts.map((amount, index) => {
        const price = formatTranslationPrice(amount, conversion, 'photo', t);
        return (
          <View key={`${index}:${amount}`} style={styles.priceChip}>
            <ThemedText style={styles.priceForeign}>{price.foreign}</ThemedText>
            <ThemedText style={price.home.resolved ? styles.priceJpy : styles.priceNoRate}>{price.home.text}</ThemedText>
          </View>
        );
      })}
    </View>
  );
}

export function PhotoTranslationPanel({
  state,
  onTakePhoto,
  onPickPhoto,
  onRetry,
  onClear,
  onCopy,
  onUseAsInput,
  onSpeak,
  isSpeaking,
  away = false,
  speakFailed,
  conversion,
  onOpenPhoto,
}: PhotoTranslationPanelProps) {
  const t = useT();
  const blocks = state.phase === 'translating' || state.phase === 'done' ? state.blocks : EMPTY_BLOCKS;
  const lines = state.phase === 'translating' || state.phase === 'done' ? state.lines : EMPTY_LINES;
  const orderedLines = state.phase === 'translating' || state.phase === 'done' ? state.orderedLines : EMPTY_LINES;

  // 段落ごとの価格（原文から読む。翻訳の進み具合とは関係なく、読み取った時点から出す）
  const blockPrices = useMemo(() => {
    if (conversion == null) return null;
    const currency = conversion.local;
    const evidence = photoScreenEvidence(blocks.map((block) => block.original), lines, currency, orderedLines);
    return annotatePhotoBlockPrices(blocks, (text) =>
      extractTranslationPrices(text, currency, (value) => extractConfidentPriceCandidates(value, currency, evidence)),
      currency,
    );
  }, [blocks, lines, orderedLines, conversion]);

  if (state.phase === 'idle') {
    return (
      <View style={styles.introCard}>
        <ThemedText style={styles.introTitle}>{t('photoTranslation.intro.title')}</ThemedText>
        <ThemedText style={styles.introBody}>
          {t('photoTranslation.intro.body')}
        </ThemedText>
        <PrimaryButton
          title={t('photoTranslation.takePhoto')}
          onPress={onTakePhoto}
          icon={<SymbolView name={{ ios: 'camera.fill', android: 'photo_camera', web: 'photo_camera' }} tintColor="#fff" size={17} />}
        />
        <SecondaryButton
          title={t('photoTranslation.pickPhoto')}
          onPress={onPickPhoto}
          icon={<SymbolView name={{ ios: 'photo.on.rectangle', android: 'image', web: 'image' }} tintColor={color.text} size={17} />}
        />
      </View>
    );
  }

  const uri = state.uri;
  // 商品名の段落へ結び付けた「価格だけの段落」は単独の行として出さない
  const visibleBlocks = blocks
    .map((block, index) => ({ block, index, prices: blockPrices?.[index] ?? null }))
    .filter(({ prices }) => prices?.mergedInto == null);
  const translatedText = blocks
    .map((block) => block.translated ?? block.original)
    .join('\n');
  const originalText = blocks.map((block) => block.original).join('\n');
  const hasTranslation = blocks.some((block) => block.translated != null);
  const progress = countPhotoTranslationProgress(blocks);
  const canRetry = state.phase === 'done' && canRetryPhotoTranslation(state.errorCode, state.blocks);
  const errorMessageKey =
    state.phase === 'done' && state.errorCode != null ? TRANSLATION_ERROR_MESSAGE_KEYS[state.errorCode] : undefined;

  return (
    <View style={styles.wrap}>
      {uri != null && (
        <FitPhoto
          uri={uri}
          surface="photoTranslation"
          borderRadius={radius.card}
          onPress={() => onOpenPhoto(uri)}
          accessibilityLabel={t('photoTranslation.zoom.a11y')}
          overlay={
            <View style={styles.zoomBadge} pointerEvents="none">
              <SymbolView
                name={{ ios: 'arrow.up.left.and.arrow.down.right', android: 'zoom_in', web: 'zoom_in' }}
                tintColor="#fff"
                size={12}
              />
              <ThemedText style={styles.zoomBadgeText}>{t('photoTranslation.zoom.badge')}</ThemedText>
            </View>
          }
        />
      )}

      <View style={styles.photoActions}>
        <Pressable style={({ pressed }) => [styles.smallBtn, pressed && styles.pressed]} onPress={onTakePhoto} hitSlop={{ top: 4, bottom: 4 }} accessibilityRole="button">
          <SymbolView name={{ ios: 'camera', android: 'photo_camera', web: 'photo_camera' }} tintColor={color.primaryDark} size={15} />
          <ThemedText style={styles.smallBtnText}>{t('photoTranslation.retake')}</ThemedText>
        </Pressable>
        <Pressable style={({ pressed }) => [styles.smallBtn, pressed && styles.pressed]} onPress={onPickPhoto} hitSlop={{ top: 4, bottom: 4 }} accessibilityRole="button">
          <SymbolView name={{ ios: 'photo.on.rectangle', android: 'image', web: 'image' }} tintColor={color.primaryDark} size={15} />
          <ThemedText style={styles.smallBtnText}>{t('photoTranslation.pickPhoto')}</ThemedText>
        </Pressable>
        <GhostButton title={t('translation.clear')} onPress={onClear} />
      </View>

      {state.phase === 'recognizing' && (
        <View style={styles.progress}>
          <ActivityIndicator color={color.primaryDark} />
          <ThemedText style={styles.progressText}>{t('photoTranslation.recognizing')}</ThemedText>
        </View>
      )}

      {state.phase === 'no_text' && (
        <ErrorMessage message={t('photoTranslation.noText')} hold={away || isSpeaking} />
      )}

      {state.phase === 'error' && (
        <ErrorMessage
          hold={away || isSpeaking}
          message={
            state.reason === 'ocr_unavailable'
              ? t('photoTranslation.error.ocrUnavailable')
              : t('photoTranslation.error.ocrFailed')
          }
        />
      )}

      {(state.phase === 'translating' || state.phase === 'done') && (
        <View style={styles.resultCard}>
          <View style={styles.resultHeader}>
            <ThemedText style={styles.resultLabel}>{t('photoTranslation.result.label')}</ThemedText>
            <ThemedText style={styles.resultCount}>{t('photoTranslation.result.count', { count: visibleBlocks.length })}</ThemedText>
          </View>

          {state.phase === 'translating' && (
            <View style={styles.progressInline}>
              <ActivityIndicator size="small" color={color.primaryDark} />
              <ThemedText style={styles.progressText}>
                {state.needsDownload
                  ? t('photoTranslation.progress.needsDownload')
                  : t('photoTranslation.progress.translating', { translated: progress.translated, total: progress.total })}
              </ThemedText>
            </View>
          )}

          {state.phase === 'translating' && state.slow && (
            <View style={styles.errorWrap}>
              <ThemedText style={styles.note}>
                {state.needsDownload
                  ? t('photoTranslation.slow.needsDownload')
                  : t('photoTranslation.slow.waiting')}
              </ThemedText>
              <GhostButton title={t('photoTranslation.redo')} tone="primary" onPress={onRetry} />
            </View>
          )}

          {visibleBlocks.map(({ block, index, prices }, position) => {
            const amounts = prices?.amounts ?? [];
            // 価格だけの段落は原文（"$12.50"）の代わりに「$12.50（約¥2,038）」を出す
            const priceOnly = prices?.priceOnly === true;
            return (
              <View key={`${index}:${block.original}`} style={[styles.block, position > 0 && styles.blockDivider]}>
                {priceOnly ? null : block.translated != null ? (
                  <ThemedText style={styles.blockTranslated} selectable>
                    {block.translated}
                  </ThemedText>
                ) : block.sourceLanguage == null ? null : (
                  <ThemedText style={styles.blockPending}>{state.phase === 'done' ? t('photoTranslation.block.failed') : '…'}</ThemedText>
                )}
                {!priceOnly && (
                  <ThemedText style={block.translated != null ? styles.blockOriginal : styles.blockOriginalOnly} selectable>
                    {block.original}
                  </ThemedText>
                )}
                {conversion != null && amounts.length > 0 && (
                  <PriceLine amounts={amounts} conversion={conversion} />
                )}
              </View>
            );
          })}

          {state.phase === 'done' && (state.errorCode != null || canRetry) && (
            <View style={styles.errorWrap}>
              <ErrorMessage
                hold={away || isSpeaking}
                message={
                  t(errorMessageKey ?? 'photoTranslation.error.someFailed')
                }
              />
              {canRetry && <GhostButton title={t('photoTranslation.retry')} tone="primary" onPress={onRetry} />}
            </View>
          )}

          {/* 原文を編集は翻訳の途中でも使える（翻訳を待たずに誤読を直して訳し直せるように） */}
          <View style={styles.resultActions}>
            {state.phase === 'done' && onSpeak != null && hasTranslation && (
              <Pressable
                style={({ pressed }) => [styles.actionBtn, isSpeaking && styles.actionBtnActive, pressed && styles.pressed]}
                onPress={() => onSpeak(translatedText)}
                hitSlop={{ top: 2, bottom: 2 }}
                accessibilityRole="button"
                accessibilityLabel={isSpeaking ? t('translation.speak.stopLabel') : t('translation.speak.startLabel')}>
                <SymbolView
                  name={{ ios: isSpeaking ? 'stop.fill' : 'speaker.wave.2.fill', android: 'volume_up', web: 'volume_up' }}
                  tintColor={isSpeaking ? '#fff' : color.primaryDark}
                  size={15}
                />
                <ThemedText style={[styles.actionBtnText, isSpeaking && styles.actionBtnTextActive]}>
                  {isSpeaking ? t('translation.stop') : t('translation.speak.label')}
                </ThemedText>
              </Pressable>
            )}
            {state.phase === 'done' && (
              <Pressable
                style={({ pressed }) => [styles.actionBtn, pressed && styles.pressed]}
                onPress={() => onCopy(translatedText)}
                hitSlop={{ top: 2, bottom: 2 }}
                accessibilityRole="button">
                <SymbolView name={{ ios: 'doc.on.doc', android: 'content_copy', web: 'content_copy' }} tintColor={color.primaryDark} size={15} />
                <ThemedText style={styles.actionBtnText}>{t('translation.copy')}</ThemedText>
              </Pressable>
            )}
            <Pressable
              style={({ pressed }) => [styles.actionBtn, pressed && styles.pressed]}
              onPress={() => onUseAsInput(originalText)}
              hitSlop={{ top: 2, bottom: 2 }}
              accessibilityRole="button"
              accessibilityLabel={t('photoTranslation.useAsInput.a11y')}>
              <SymbolView name={{ ios: 'square.and.pencil', android: 'edit', web: 'edit' }} tintColor={color.primaryDark} size={15} />
              <ThemedText style={styles.actionBtnText}>{t('photoTranslation.useAsInput')}</ThemedText>
            </Pressable>
          </View>
          {speakFailed && <ThemedText style={styles.note}>{t('translation.tts.failed')}</ThemedText>}
        </View>
      )}

    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  introCard: {
    borderRadius: radius.cardLg,
    backgroundColor: color.card,
    borderWidth: 1,
    borderColor: color.line,
    padding: 16,
    gap: 12,
    ...shadow.card,
  },
  introTitle: { fontSize: 16, fontWeight: '700', color: color.text },
  introBody: { fontSize: 13, lineHeight: 20, fontWeight: '500', color: color.muted },

  zoomBadge: {
    position: 'absolute',
    right: 8,
    bottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  zoomBadgeText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  photoActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
  smallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: color.primaryBorder,
    backgroundColor: color.primarySoft,
  },
  smallBtnText: { fontSize: 13, fontWeight: '700', color: color.primaryDark },

  progress: { alignItems: 'center', gap: 8, paddingVertical: 18 },
  progressInline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  progressText: { fontSize: 12.5, fontWeight: '500', color: color.muted, flexShrink: 1 },

  resultCard: {
    borderRadius: radius.cardLg,
    backgroundColor: color.primarySoft,
    borderWidth: 1,
    borderColor: color.primaryBorder,
    padding: 16,
    gap: 6,
    ...shadow.card,
  },
  resultHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 2 },
  resultLabel: { fontSize: 13, fontWeight: '700', color: color.primaryDark },
  resultCount: { fontSize: 11.5, fontWeight: '600', color: color.primaryDark, opacity: 0.7 },
  block: { paddingVertical: 8, gap: 3 },
  blockDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.primaryBorder },
  blockTranslated: { fontSize: 16, lineHeight: 24, fontWeight: '600', color: color.text },
  blockPending: { fontSize: 13, fontWeight: '500', color: color.muted },
  blockOriginal: { fontSize: 12.5, lineHeight: 18, fontWeight: '500', color: color.muted },
  blockOriginalOnly: { fontSize: 15, lineHeight: 22, fontWeight: '500', color: color.text },
  priceLine: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 10, rowGap: 2, marginTop: 1 },
  priceChip: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap' },
  priceForeign: { fontSize: 14, fontWeight: '700', color: color.text, fontVariant: ['tabular-nums'] },
  priceJpy: { fontSize: 14, fontWeight: '800', color: color.primaryDark, fontVariant: ['tabular-nums'] },
  priceNoRate: { fontSize: 12, fontWeight: '600', color: color.muted },
  errorWrap: { gap: 4 },
  resultActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap', marginTop: 4 },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: radius.button,
    backgroundColor: color.card,
    borderWidth: 1,
    borderColor: color.primaryBorder,
  },
  actionBtnActive: { backgroundColor: color.primary, borderColor: color.primary },
  actionBtnText: { fontSize: 13.5, fontWeight: '700', color: color.primaryDark },
  actionBtnTextActive: { color: '#fff' },
  note: { fontSize: 12, fontWeight: '500', color: color.muted },
  pressed: { opacity: 0.85 },
});
