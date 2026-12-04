/**
 * 変更前（GX-09 U3 の commit `7dc844c`）の画面のコードの式を、**逐語で**写した物（型の注釈とコメント行だけ除く）。
 * U4 の前後比較の試験（`translation-wiring.test.mjs`）が、配線の後の画面のコードが使う式と突き合わせる。
 * 画面のコードそのものを変えた後でも、変更前の動きを実行して比べられるように持つ。直さない（直すと比較にならない）。
 * 取り出し方：`git show 7dc844c:<path>` の該当の範囲
 */
export const BEFORE_COMMIT = '7dc844c';

/** src/app/(tabs)/index.tsx の startMemoTranslation（関数ごと。型の注釈 `: string[]`・`as const` だけ除く） */
export const OLD_START_MEMO_TRANSLATION = "  function startMemoTranslation(memoLines) {\n    const generation = translationGenerationRef.current + 1;\n    translationGenerationRef.current = generation;\n    if (!isTranslationPlatformSupported) return;\n\n    const sourceLanguage = getTranslationSourceLanguage(currencyForDisplay);\n    if (sourceLanguage == null || memoLines.length === 0) {\n      setMemoCandidates(null);\n      return;\n    }\n\n    setMemoCandidates(createPendingCandidates(memoLines, sourceLanguage));\n    if (__DEV__) {\n      console.log('[Translation] start', `gen=${generation} lines=${memoLines.length} src=${sourceLanguage}`);\n    }\n\n    void (async () => {\n      try {\n        const result = await translateMemoLines({ lines: memoLines, sourceLanguage, generation });\n        const isStale = result.generation !== translationGenerationRef.current;\n        if (__DEV__) {\n          console.log(\n            '[Translation] result',\n            `gen=${result.generation} current=${translationGenerationRef.current}${isStale ? ' stale-discard' : ''}`,\n            result.candidates\n              .map((c) => c.translationStatus + (c.errorCode ? `:${c.errorCode}` : ''))\n              .join(','),\n          );\n        }\n        if (isStale) return;\n        setMemoCandidates(result.candidates);\n      } catch (error) {\n        if (__DEV__) console.warn('[Translation] error', error);\n        if (generation !== translationGenerationRef.current) return;\n        setMemoCandidates(\n          createPendingCandidates(memoLines, sourceLanguage).map((candidate) =>\n            candidate.translationStatus === 'pending'\n              ? { ...candidate, translationStatus: 'failed', errorCode: 'translation_failed' }\n              : candidate,\n          ),\n        );\n      }\n    })();\n  }\n";

/** src/app/(tabs)/index.tsx のスマートカメラを出す式（`Platform.OS === 'ios'` の判定を含む） */
export const OLD_SMART_CAMERA_EXPRESSION = "  const smartCameraSourceLanguage = getTranslationSourceLanguage(currencyForDisplay);\n  const smartCamera =\n    Platform.OS === 'ios' && smartCameraSourceLanguage != null\n      ? {\n          sourceLanguage: smartCameraSourceLanguage,\n          targetLanguage: DEFAULT_TARGET_LANGUAGE,\n          enabled: smartCameraEnabled,\n          onToggle: handleToggleSmartCamera,\n          conversion: smartCameraConversion,\n        }\n      : null;\n";

/** src/components/live-text/SmartCameraLayer.tsx の行ごとの訳元（翻訳の対象の組み立てと、訳文の引き当て） */
export const OLD_LAYER_ITEM_SOURCE = "          sourceLanguage: resolveSourceLanguageForText(text, sourceLanguage, targetLanguage),\n";
export const OLD_LAYER_LOOKUP_SOURCE = "        ? lookup(resolveSourceLanguageForText(original, sourceLanguage, targetLanguage), original)\n";

/** src/app/(tabs)/translation.tsx の初期の言語 */
export const OLD_TAB_INITIAL_LANGUAGES = "  const initialLanguages = useMemo(() => {\n    if (supportedLanguages === null) return null;\n    const hint = activeTrip ? getTranslationSourceLanguage(activeTrip.base_currency) : null;\n    return resolveInitialLanguages(hint, supportedLanguages);\n  }, [supportedLanguages, activeTrip]);";

/** src/components/live-text/SmartCameraLayer.tsx の「対応していません」の案内の式（変更前。名前は識別子をそのまま引く） */
export const OLD_LAYER_UNSUPPORTED_NOTICE = "t('liveTranslation.notice.unsupported', { language: getLanguageDisplayName(notice.sourceLanguage, t) })";

/**
 * 旧い表 `src/config/translation-languages.ts`（変更前 `7dc844c`・U5 で削除）の値の写し（値としてここに持つ。画面のコードは import しない）。
 * 前後比較の試験が、旧い関数の動きを実行して今の動きと比べるために使う。**直さない**（直すと比較にならない）。
 * 写しが `git show 7dc844c:src/config/translation-languages.ts` と同じことは、削除の前に試験で確かめた（U5 の commit の記録）。
 * 削除の後は `translation-plan-core.test.mjs` の「旧い表の写し」の試験が値を固定する
 */
export const OLD_CURRENCY_TRANSLATION_SOURCE = Object.freeze({
  USD: 'en',
  GBP: 'en',
  EUR: 'en',
  KRW: 'ko',
  TWD: 'zh-Hant',
  THB: 'th',
  JPY: null,
});

/** 旧い `getTranslationSourceLanguage` の本体の写し（`Object.prototype.hasOwnProperty` で引く・無い通貨は null） */
export function getTranslationSourceLanguage(currency) {
  return Object.prototype.hasOwnProperty.call(OLD_CURRENCY_TRANSLATION_SOURCE, currency)
    ? (OLD_CURRENCY_TRANSLATION_SOURCE[currency] ?? null)
    : null;
}

/** src/app/translation-language-select.tsx（変更前 7dc844c）：一覧の読み込み（画面が自分で端末へ読みに行く）。型の注釈 `<string[] | null>` とコメント行だけ除く（それ以外は逐語） */
export const OLD_SELECT_LOAD = "  const [languages, setLanguages] = useState(null);\n  const [query, setQuery] = useState('');\n\n  useEffect(() => {\n    let cancelled = false;\n    void (async () => {\n      const env = await getTranslationEnvironment();\n      if (cancelled) return;\n      setLanguages(env.supportedLanguages);\n    })();\n    return () => {\n      cancelled = true;\n    };\n  }, []);\n";

/** 同：表示する言語の絞り込みと並び（`results`）。コメント行だけ除く */
export const OLD_SELECT_RESULTS = "  const results = useMemo(() => {\n    const list = languages ?? [];\n    const sorted = sortLanguageCodesByName(list, t, language);\n    return sorted.filter((code) => matchesLanguageQuery(code, query, t, getSourceT()));\n  }, [languages, query, t, language]);\n";

/** 同：読み込み中・行・「取得できません」「見つかりません」の描き（JSX） */
export const OLD_SELECT_RENDER = "        {languages === null ? (\n          <View style={styles.loadingWrap}>\n            <ActivityIndicator color={color.primary} />\n            <ThemedText style={styles.loadingText}>{t('translationLanguageSelect.loading')}</ThemedText>\n          </View>\n        ) : (\n          <View style={styles.card}>\n            {results.map((code, i) => {\n              const isSel = current === code;\n              return (\n                <View key={code}>\n                  {i > 0 && <View style={styles.sep} />}\n                  <Pressable\n                    onPress={() => pick(code)}\n                    style={({ pressed }) => [styles.row, pressed && styles.pressed]}>\n                    <View style={styles.rowText}>\n                      <ThemedText style={styles.name}>{getLanguageDisplayName(code, t)}</ThemedText>\n                      <ThemedText style={styles.code}>{code}</ThemedText>\n                    </View>\n                    {isSel && <ThemedText style={styles.check}>✓</ThemedText>}\n                  </Pressable>\n                </View>\n              );\n            })}\n            {results.length === 0 && (\n              <ThemedText style={styles.noResult}>\n                {languages.length === 0\n                  ? t('translationLanguageSelect.loadFailed')\n                  : t('translationLanguageSelect.noResult')}\n              </ThemedText>\n            )}\n";
