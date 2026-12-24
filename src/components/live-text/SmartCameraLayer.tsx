// メインカメラの「スマートカメラ」層（iOS）。カメラ枠（previewFrame）の中に重ねる。
//
// カメラを向けているだけで、商品名・短文の翻訳と、価格の現地通貨額・基準通貨での換算をカメラ枠の下部に出す。
// **「見て決める」ための補助であり、価格OCR・保存フロー（読み取るボタン）は一切置き換えない。**
// - 換算は保存と同じ旅行レートを使い、旅行の基準通貨の書式で出す（`planConversionDisplay`・`formatConversionAmount`）。新しい為替取得はしない
// - 長文は出さない。中央に近い最大3件まで（画面を価格表示で埋めない）
// - 映像フレームは端末内で認識して捨てる。保存・送信しない
import { SymbolView } from 'expo-symbols';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Announce } from '@/hooks/use-announce';
import { LiveTextScanner, type LiveTextScannerStatus } from '@/components/live-text/LiveTextScanner';
import { LocalLanguageRow } from '@/components/live-text/LocalLanguageRow';
import type { CurrencyCode } from '@/constants/currencies';
import { getOcrLanguagesForCurrency } from '@/config/ocr-languages';
import { getLanguageDisplayName } from '@/config/translation-language-names';
import { useLiveTextFrames, useSceneTranslationQueue } from '@/hooks/use-live-text-translation';
import {
  DEFAULT_SMART_CAMERA_OPTIONS,
  buildSmartCameraEntries,
  excludeForeignCurrencyLines,
  visibleRegionInImage,
  type Size,
  type SmartCameraEntry,
  linesInEvidenceOrder,
} from '@/lib/live-text-core';
import { useT } from '@/i18n';
import type { LocalLanguageChoice } from '@/lib/trip-local-language-core';
import { fallbackNotice, noTargetNotice, noticeText, unsupportedNotice } from '@/lib/translation-notice-core';
import { type TranslationPlan, lineSourceForNative } from '@/lib/translation-plan-core';
import { color } from '@/theme/tokens';
import { type ConversionText, type ShownConversion, conversionText, smartCameraToggleLabels } from '@/utils/conversion-display-core';
import { extractConfidentPriceCandidates } from '@/utils/extract-prices';
import { orderedScreenEvidence } from '@/utils/price-unit-note';
import { formatForeign } from '@/utils/format';

/** 認識の間隔(ms)。毎フレームではなく約1秒ごと（端末負荷と見やすさの両立） */
const SMART_CAMERA_INTERVAL_MS = 900;

export type SmartCameraLayerProps = {
  currency: CurrencyCode;
  /**
   * 換算の表示（`planConversionDisplay` が出すと決めた物。保存と同じ旅行レート・旅行の基準通貨）。
   * `no_rate`＝額を出さず「レート未設定」。**null＝換算の行を出さない**（国内・基準通貨が読めない旅行など）
   */
  conversion: ShownConversion | null;
  /** 翻訳の計画（`resolveTranslationPlan`）。**null＝翻訳しない形（換算だけ）**：価格の行だけを出し、何も送らない */
  plan: TranslationPlan | null;
  /** 翻訳の呼び出しに渡す端末の対応言語の一覧（general の訳元・訳先を端末の識別子に写す）。読めていない時は null */
  supported: readonly string[] | null;
  /** 翻訳の訳先の識別子（`plan` が null の時は使わない） */
  targetLanguage: string | null;
  /** 端末が表示言語も英語も持たない時の表示言語（翻訳できない案内を出す）。それ以外は null */
  unsupportedTarget: string | null;
  /** 英語へ切り替えた時の元の表示言語（翻訳する形で端末が表示言語へ訳せない時だけ）。それ以外は null */
  fallbackFrom: string | null;
  /** 「現地の言語」の選択の行（多言語の通貨の旅行だけ。層の案内の下に1行出す）。null＝出さない */
  localLanguage: LocalLanguageChoice | null;
  onChooseLocalLanguage: (code: string) => void;
  /** 利用者のON/OFF（OFFで映像フレーム出力をsessionから外す） */
  enabled: boolean;
  onToggle: () => void;
  /** カメラのsessionが開始済みか（onCameraReady後にだけ出力を追加する） */
  cameraReady: boolean;
  /** 撮影・OCR処理中／他タブ表示中。フレームを捨てて表示を畳むだけで、出力の付け外しはしない */
  paused: boolean;
  /** カメラの画面を離れている（読み上げの「読んだ」の覚えを捨てる） */
  away?: boolean;
};

type DisplayRow = {
  id: string;
  primary: string;
  secondary: string | null;
  price: string | null;
  /** 換算の文。換算の表示を出さない旅行・文字の行は null（行ごと出さない） */
  home: ConversionText | null;
};

export function SmartCameraLayer({
  currency,
  conversion,
  plan,
  supported,
  targetLanguage,
  unsupportedTarget,
  fallbackFrom,
  localLanguage,
  onChooseLocalLanguage,
  enabled,
  onToggle,
  cameraReady,
  paused,
  away,
}: SmartCameraLayerProps) {
  const t = useT();
  const [viewSize, setViewSize] = useState<Size | null>(null);
  const [scannerStatus, setScannerStatus] = useState<LiveTextScannerStatus>('off');
  // 読み上げ：知らせを押してやり直した回数。回ごとに「読んだ」の覚えを新しくして、また失敗した時にも読む（UX-03 中1）
  const [noticeRetries, setNoticeRetries] = useState(0);
  // 映像出力をsessionへ付けておくか（利用者のON/OFFとカメラ準備だけで決め、タブ切替では付け外ししない）
  const attached = enabled && cameraReady;
  // 認識結果を表示・翻訳するか
  const active = attached && !paused;
  const { tracked, frameSize, onFrame } = useLiveTextFrames(active);

  const entries = useMemo<SmartCameraEntry[]>(() => {
    if (!active || frameSize == null || viewSize == null) return [];
    // 旅行の現地通貨ではありえない通貨の印（€・US$・CHF など）のある行は、組み立てる前に外す：価格の行にも、
    // 隣の価格の品名（label）の候補にも、翻訳の対象にもならない
    const evidence = orderedScreenEvidence(tracked.map((line) => line.text), linesInEvidenceOrder(tracked).map((line) => line.text), currency);
    return buildSmartCameraEntries(excludeForeignCurrencyLines(tracked, currency), (text) => extractConfidentPriceCandidates(text, currency, { ...evidence, firstOnly: true }), {
      ...DEFAULT_SMART_CAMERA_OPTIONS,
      currency,
      visibleRegion: visibleRegionInImage(frameSize, viewSize),
      imageSize: frameSize,
    });
  }, [active, tracked, frameSize, viewSize, currency]);

  // 翻訳しない形（plan が null）では何も送らない・文字の行は並べない（価格の行だけ）
  const translationItems = useMemo(
    () =>
      plan == null
        ? []
        : entries
            .map((entry) => (entry.kind === 'price' ? entry.label : entry.text))
            .filter((text): text is string => text != null)
            .map((text) => ({
              text,
              sourceLanguage: lineSourceForNative(text, plan, supported),
            })),
    [entries, plan, supported],
  );

  const { lookup, notice, activate } = useSceneTranslationQueue({
    enabled: active && plan != null,
    targetLanguage: targetLanguage ?? '',
    items: translationItems,
  });

  const shownEntries = plan == null ? entries.filter((entry) => entry.kind === 'price') : entries;
  const rows: DisplayRow[] = shownEntries.map((entry) => {
    const original = entry.kind === 'price' ? entry.label : entry.text;
    const translated = original != null && plan != null ? lookup(lineSourceForNative(original, plan, supported), original) : undefined;
    const hasTranslation = translated != null && translated !== '' && translated !== original;
    if (entry.kind === 'price') {
      return {
        id: entry.id,
        primary: hasTranslation ? translated : (original ?? t('liveTranslation.price.unnamed')),
        secondary: hasTranslation ? original : null,
        price: formatForeign(entry.amount, currency),
        home: conversionText(entry.amount, conversion, 'smartCamera', t),
      };
    }
    return {
      id: entry.id,
      primary: hasTranslation ? translated : entry.text,
      secondary: hasTranslation ? entry.text : null,
      price: null,
      home: null,
    };
  });

  function handleLayout(event: LayoutChangeEvent) {
    const { width, height } = event.nativeEvent.layout;
    setViewSize((prev) => (prev && prev.width === width && prev.height === height ? prev : { width, height }));
  }

  const showHint = active && rows.length === 0 && scannerStatus === 'scanning';

  // 切り替え・案内の文言は形で選ぶ（翻訳を出す形・換算だけの形）
  const labels = smartCameraToggleLabels(conversion, plan != null);
  const fallbackNote = fallbackNotice(plan, fallbackFrom);

  const noticeLine = notice == null
    ? null
    : notice.status === 'unsupported'
      ? noticeText(unsupportedNotice(plan, notice.sourceLanguage, supported), t)
      : notice.status === 'needs_download'
        ? t('liveTranslation.notice.needsDownload', { language: getLanguageDisplayName(notice.sourceLanguage, t) })
        : t('liveTranslation.notice.failed', { language: getLanguageDisplayName(notice.sourceLanguage, t) });

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none" onLayout={handleLayout}>
      <LiveTextScanner
        enabled={attached}
        paused={paused}
        languages={getOcrLanguagesForCurrency(currency)}
        intervalMs={SMART_CAMERA_INTERVAL_MS}
        onFrame={onFrame}
        onStatusChange={setScannerStatus}
      />

      {/* ON/OFF（左上。右上はズームボタン）。OFFで映像フレームの取得自体を止める */}
      <Pressable
        style={({ pressed }) => [styles.toggle, pressed && styles.pressed]}
        onPress={onToggle}
        // 撮影・読み取り中は切り替えない（撮影中に映像出力を付け外ししない）
        disabled={paused}
        hitSlop={6}
        accessibilityRole="switch"
        accessibilityState={{ checked: enabled, disabled: paused }}
        accessibilityLabel={t(labels.a11y, labels.params)}>
        <SymbolView
          name={{ ios: 'character.bubble', android: 'translate', web: 'translate' }}
          tintColor={enabled ? color.primaryAccent : 'rgba(255,255,255,0.7)'}
          size={14}
        />
        <ThemedText style={[styles.toggleText, !enabled && styles.toggleTextOff]}>
          {enabled ? t(labels.on, labels.params) : t(labels.off, labels.params)}
        </ThemedText>
      </Pressable>

      {/* 使えない・失敗だけを読む（映る行は読まない） */}
      <Announce key={noticeRetries} message={active ? noticeLine : null} onceEach forget={away} />
      {active && (
        <View style={styles.bottomArea} pointerEvents="box-none">
          {unsupportedTarget != null && (
            <View style={styles.notice} pointerEvents="none">
              <ThemedText style={styles.noticeText} numberOfLines={2}>
                {noticeText(noTargetNotice(unsupportedTarget), t)}
              </ThemedText>
            </View>
          )}
          {fallbackNote != null && (
            <View style={styles.notice} pointerEvents="none">
              <ThemedText style={styles.noticeText} numberOfLines={2}>
                {noticeText(fallbackNote, t)}
              </ThemedText>
            </View>
          )}
          {notice != null && (
            <Pressable
              style={({ pressed }) => [styles.notice, pressed && notice.status !== 'unsupported' && styles.pressed]}
              onPress={() => {
                if (notice.status === 'unsupported') return;
                setNoticeRetries((n) => n + 1);
                activate(notice.sourceLanguage);
              }}
              disabled={notice.status === 'unsupported'}
              accessibilityRole="button">
              <ThemedText style={styles.noticeText} numberOfLines={2}>
                {noticeLine}
              </ThemedText>
            </Pressable>
          )}

          {rows.length > 0 ? (
            <View style={styles.strip} pointerEvents="none">
              {rows.map((row, index) => (
                <View key={row.id} style={[styles.row, index > 0 && styles.rowDivider]}>
                  <View style={styles.rowText}>
                    <ThemedText style={styles.primary} numberOfLines={1}>
                      {row.primary}
                    </ThemedText>
                    {row.secondary != null && (
                      <ThemedText style={styles.secondary} numberOfLines={1}>
                        {row.secondary}
                      </ThemedText>
                    )}
                  </View>
                  {row.price != null && (
                    <View style={styles.rowPrice}>
                      <ThemedText style={styles.foreign} numberOfLines={1}>
                        {row.price}
                      </ThemedText>
                      {/* 換算の行：換算の表示を出さない旅行（home が null）では出さない */}
                      {row.home != null && (
                        <ThemedText style={row.home.resolved ? styles.jpy : styles.noRate} numberOfLines={1}>
                          {row.home.text}
                        </ThemedText>
                      )}
                    </View>
                  )}
                </View>
              ))}
            </View>
          ) : (
            showHint && (
              <View style={styles.hint} pointerEvents="none">
                <ThemedText style={styles.hintText}>{t(labels.hint, labels.params)}</ThemedText>
              </View>
            )
          )}
          {localLanguage != null && <LocalLanguageRow choice={localLanguage} onChoose={onChooseLocalLanguage} variant="camera" />}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  toggle: {
    position: 'absolute',
    top: 14,
    left: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(0,0,0,0.52)',
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  toggleText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  toggleTextOff: { color: 'rgba(255,255,255,0.7)' },
  pressed: { opacity: 0.8 },

  bottomArea: {
    position: 'absolute',
    left: 10,
    right: 10,
    bottom: 10,
    gap: 6,
  },
  notice: {
    alignSelf: 'center',
    backgroundColor: 'rgba(17,32,30,0.82)',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(127,216,204,0.45)',
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  noticeText: { color: '#fff', fontSize: 12, fontWeight: '600', textAlign: 'center' },

  strip: {
    backgroundColor: 'rgba(17,32,30,0.80)',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 7,
  },
  rowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.18)' },
  rowText: { flex: 1, minWidth: 0 },
  primary: { color: '#fff', fontSize: 15, fontWeight: '700' },
  secondary: { color: color.darkSub, fontSize: 11.5, fontWeight: '500', marginTop: 1 },
  rowPrice: { alignItems: 'flex-end', flexShrink: 0, maxWidth: '48%' },
  foreign: { color: color.darkSub, fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] },
  jpy: { color: color.primaryAccent, fontSize: 17, fontWeight: '800', fontVariant: ['tabular-nums'] },
  noRate: { color: color.darkMuted, fontSize: 11.5, fontWeight: '600' },

  hint: {
    alignSelf: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  hintText: { color: 'rgba(255,255,255,0.9)', fontSize: 11.5, fontWeight: '600' },
});
