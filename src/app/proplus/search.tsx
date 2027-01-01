/**
 * 横断検索（PP-08・W-18）。予定・場所・メモ・持ち物と買い物・リマインダー・添付（Pro+ のデータ。端末のメモリの中）と、記録のメモ（DB の読み取りだけ）を、
 * 全部の旅行にまたがって探す。語は NFKC で正規化して小文字にし、語のままの部分一致を先頭に、分けた語の一致を後ろに並べる（`search-terms-core`）。
 * 結果は種類ごとにまとめ、各 50 件まで（超えた分は「ほか n 件」）。行に旅行の名前を出し、予定は日付と時刻、持ち物と買い物はチェックの状態も出す。
 * 状態の決め・結果のまとめ・抜粋・行き先・旅行の名前・古い結果を捨てる門は `lib/proplus/search-screen-core.ts`、画面はそれを描くだけ。
 * **書き込みは1つも無い**（`flow.run`・store の `apply` を使わない）。通信なし・AI なし。`access` は案内の部品（`AccessNotice`）へ渡すだけ
 * （静的テストで固定：`proplus-static-sources.mjs` の `proplusScreenViolations`＋`readOnlyScreenViolations`）。
 * 見るだけ（`read_only`）でも検索できる。`upsell` では画面を出さず案内だけ（旅行の名前・記録のメモの読み取りもしない）。
 */
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { FeatureCard, type FeatureCardProps } from '@/components/domain/FeatureHead';
import { RECORDS_ICON } from '@/components/domain/feature-icons';
import { AccessNotice, joinSubParts, Notice, pp, Row } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { EmptyState } from '@/components/ui/EmptyState';
import { FormInput } from '@/components/ui/FormInput';
import { KeyboardDoneBar } from '@/components/ui/KeyboardDoneBar';
import { SectionCard } from '@/components/ui/SectionCard';
import { useAllTripNames } from '@/hooks/use-all-trip-names';
import { useAskSearchCount } from '@/hooks/use-ask-search-count';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { useHistoryMemoSearch } from '@/hooks/use-history-memo-search';
import { useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';
import { useSearchView } from '@/hooks/use-search-view';
import { useAppLanguage, useT } from '@/i18n';
import { REGION_FORMAT } from '@/i18n/region-format';
import { deviceTimeZone } from '@/lib/proplus/device-services';
import { createTapGate, internalHref } from '@/lib/proplus/screen-flow-core';
import {
  factText, groupHeadingCountKey, pickSearchTerm, resolveSearchScreen, scopeText, SEARCH_DEBOUNCE_MS, SEARCH_GROUP_HEADINGS, SEARCH_NOTICE_KEYS, SEARCH_QUERY_MAX_LENGTH,
  type SearchRow,
} from '@/lib/proplus/search-screen-core';
import { formatDisplayNumberText } from '@/utils/format';
import { formatEventTimeLocal } from '@/utils/locale-date-core';

const KEYBOARD_BAR_ID = 'proplus-search';

// 持ち物・買い物は 2 つの機能が混ざるので色を決めない。記録は旅行ホームの行と同じ（買い物の色と記録のアイコン）
const GROUP_LOOKS: Record<SearchRow['kind'], Pick<FeatureCardProps, 'feature' | 'icon'> | null> = {
  events: { feature: 'schedule' },
  places: { feature: 'map' },
  notes: { feature: 'note' },
  listItems: null,
  reminders: { feature: 'reminder' },
  attachments: { feature: 'attachment' },
  history: { feature: 'shopping', icon: RECORDS_ICON },
};

export default function SearchScreen() {
  const t = useT();
  const language = useAppLanguage();
  const deviceTz = deviceTimeZone();
  const access = useProPlusAccess();
  const { data, loadStatus, deleteIncomplete, saveUnknown } = useProPlusData();
  const [query, setQuery] = useState('');
  const settled = useDebouncedValue(query, SEARCH_DEBOUNCE_MS);
  const term = pickSearchTerm(query, settled);
  // 画面を開く操作の連打を止める（同じ画面が2枚重ならない）。押された時の処理の中でだけ触る
  const tapGate = useRef(createTapGate(Date.now));

  const screen = resolveSearchScreen({ access, loadStatus, deleteIncomplete, saveUnknown });
  const ready = screen.kind === 'ready';
  // 画面が ready でない間（upsell など）は、旅行の名前も記録のメモも読まない
  const names = useAllTripNames(ready);
  const history = useHistoryMemoSearch(term, ready);
  const view = useSearchView({ ready, state: data, term, names, history });
  // 件数の記録（離れる時か行を開いた時に 1 回。打つたびには数えない）
  const countSearch = useAskSearchCount({ ready, state: data, term, history });

  if (screen.kind === 'hidden') return null;
  if (screen.kind === 'loading') {
    return <View style={pp.content}><ThemedText style={pp.muted}>{t('proplus.ui.loading')}</ThemedText></View>;
  }
  if (screen.kind === 'blocked') {
    return <ScrollView style={pp.screen} contentContainerStyle={pp.content}><AccessNotice access={access} blocked={screen.reason} /></ScrollView>;
  }
  if (screen.kind === 'upsell' || view === null) {
    return <ScrollView style={pp.screen} contentContainerStyle={pp.content}><AccessNotice access={access} /></ScrollView>;
  }

  const open = (row: SearchRow) => {
    countSearch();
    if (row.target.kind === 'route' && tapGate.current.tap()) router.push(internalHref({ pathname: row.target.pathname, params: row.target.params }));
  };

  const timeOf = (e: Parameters<typeof formatEventTimeLocal>[0]) => formatEventTimeLocal(e, t, REGION_FORMAT.clock, language);

  return (
    <>
      <ScrollView style={pp.screen} contentContainerStyle={pp.content} keyboardShouldPersistTaps="handled">
        <AccessNotice access={access} />
        {screen.notice !== null && <Notice>{t(SEARCH_NOTICE_KEYS[screen.notice])}</Notice>}
        <FormInput
          label={t('proplus.search.field.label')}
          accessibilityLabel={t('proplus.search.field.label')}
          value={query}
          onChangeText={setQuery}
          placeholder={t('proplus.search.field.placeholder')}
          maxLength={SEARCH_QUERY_MAX_LENGTH}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          clearButtonMode="while-editing"
          inputAccessoryViewID={KEYBOARD_BAR_ID}
        />
        {view.kind === 'prompt' ? (
          <EmptyState title={t('proplus.search.prompt.title')} body={t('proplus.search.prompt.body')} />
        ) : (
          <>
            {view.history.status === 'loading' && <ThemedText style={pp.muted}>{t('proplus.search.searching')}</ThemedText>}
            {view.history.status === 'failed' && <Notice tone="danger">{t('proplus.search.history.failed')}</Notice>}
            {view.history.scanCapped && <Notice>{t('proplus.search.history.scanCapped')}</Notice>}
            {view.groups.map((g) => {
              const look = GROUP_LOOKS[g.kind];
              const heading = t(groupHeadingCountKey(g), { label: t(SEARCH_GROUP_HEADINGS[g.kind]), count: g.count });
              const rows = g.rows.map((row) => (
                <Row
                  key={row.key}
                  title={row.title}
                  sub={joinSubParts([factText(row.fact, t, { deviceTz, timeOf, numberText: formatDisplayNumberText }), scopeText(row.scope, t), row.excerpt], t)}
                  onPress={row.target.kind === 'route' ? () => open(row) : undefined}
                />
              ));
              return (
                <View key={g.kind}>
                  {look ? (
                    <FeatureCard feature={look.feature} icon={look.icon} title={heading} heading>
                      {/* 行どうしは詰める（カードの中身の間を行に入れない） */}
                      <View>{rows}</View>
                    </FeatureCard>
                  ) : (
                    <>
                      <ThemedText style={pp.h2} accessibilityRole="header">{heading}</ThemedText>
                      <SectionCard>{rows}</SectionCard>
                    </>
                  )}
                  {g.more.kind === 'count' && <ThemedText style={pp.muted}>{t('proplus.search.more', { count: g.more.count })}</ThemedText>}
                  {g.more.kind === 'unknown' && <ThemedText style={pp.muted}>{t('proplus.search.more.unknown')}</ThemedText>}
                </View>
              );
            })}
            {view.empty && <EmptyState title={t('proplus.search.empty.title')} body={t('proplus.search.empty.body')} />}
          </>
        )}
      </ScrollView>
      <KeyboardDoneBar id={KEYBOARD_BAR_ID} />
    </>
  );
}
