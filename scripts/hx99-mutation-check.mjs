/**
 * H-X99（旅行の写真を表紙にする）の変異テスト：写真を消さない・DB と写真を食い違わせない・切り方・帯の出し分け。
 * 実行：`node scripts/hx99-mutation-check.mjs`（番号の指定・`--check` も可。終了コード 0＝全部の変異が落ちた）。共通の走らせ方は `scripts/lib/gx18-mutation-runner.mjs`。
 * 使用中の確かめの核の変異は `hx66-mutation-check.mjs`。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runMutations } from './lib/gx18-mutation-runner.mjs';
import { guardCli } from './lib/mutation-cli-guard.mjs';

guardCli(import.meta.url);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAVE = 'src/lib/trip-cover-core.ts';
const DB = 'src/db/queries/trip-cover.ts';
const CROP = 'src/utils/cover-crop-core.ts';
const DRAFT = 'src/hooks/use-trip-cover-draft.ts';
const POSITION = 'src/app/trip-cover-position.tsx';
const FIELD = 'src/components/domain/TripCoverField.tsx';
const EDIT = 'src/app/trip-edit.tsx';
const CREATE = 'src/app/trip-create.tsx';
const DELETE = 'src/lib/hard-delete/trip-delete-flow-core.ts';
const HOME = 'src/components/proplus/plus-home.tsx';
const PARTS = 'src/components/proplus/plus-home-parts.tsx';
const TAB = 'src/app/(tabs)/trip.tsx';
const CARD = 'src/components/domain/CurrentTripCard.tsx';
const LIST = 'src/app/trip-list.tsx';
const HISTORY = 'src/app/(tabs)/(records)/history/index.tsx';

const TESTS = [
  'src/lib/trip-cover-core.test.mjs', 'src/utils/cover-crop-core.test.mjs', 'src/db/queries/trip-cover.test.mjs', 'src/lib/hard-delete/trip-delete-flow-core.test.mjs',
  'src/components/trip-cover-edit-render.test.mjs', 'src/components/trip-cover-position-render.test.mjs', 'src/components/trip-cover-home-render.test.mjs', 'src/components/trip-cover-list-render.test.mjs', 'src/lib/trip-cover-files.test.mjs',
];

const STALE = "if (draft?.source.kind === 'saved' && draft.source.photo !== previous) return result;";
const DISCARD = 'for (const photo of leftovers) await deps.discard(photo);';
const SAVE_COVER = 'if (!(await cover.save(trip.id)))';

const MUTANTS = [
  { id: '保存：古い下書きの確かめを外す', file: SAVE, find: STALE, replace: '' },
  { id: '保存：前の写真を片付けない', file: SAVE, find: 'if (previous !== null) leftovers.add(previous);', replace: '' },
  { id: '保存：書けなかった新しい写しを片付けない', file: SAVE, find: 'leftovers.add(name); // 写す途中で止まった物も片付ける', replace: '' },
  { id: '保存：書けた時だけ片付ける', file: SAVE, find: DISCARD, replace: `if (result.ok) ${DISCARD}` },
  { id: '保存：書く前に片付ける', file: SAVE, find: '    if (await deps.write(tripId, cover)) {', replace: `    ${DISCARD}\n    if (await deps.write(tripId, cover)) {` },
  { id: '保存：書けなくても成功と返す', file: SAVE, find: 'if (await deps.write(tripId, cover)) {', replace: 'await deps.write(tripId, cover);\n    {' },
  { id: '選ぶ：使わない元の写しを消さない', file: SAVE, find: 'if (original !== null && used !== original) await deps.dropCopy(original);', replace: '' },
  { id: '選ぶ：使う写しまで消す', file: SAVE, find: 'original !== null && used !== original', replace: 'original !== null' },
  { id: '選ぶ：大きすぎる写真を通す', file: SAVE, find: 'size !== null && size > PROPLUS_LIMITS.imageMaxBytes', replace: 'false' },
  { id: '選ぶ：断った時に小さくした写しを残す', file: SAVE, find: 'await shrunk?.discard();', replace: '' },

  { id: '選ぶ：画素数が多すぎる写真を開く', file: SAVE, find: 'if (Number(asset.width) * Number(asset.height) > PROPLUS_LIMITS.imageShrinkMaxInputPixels) return unreadable;', replace: '' },
  { id: '縮める：短い辺の画素を残さない', file: SAVE, find: 'Math.max(PROPLUS_LIMITS.imageShrinkMaxEdge, Math.min(COVER_LONG_EDGE_MAX, Math.round((long * COVER_SHORT_EDGE) / short)))', replace: 'PROPLUS_LIMITS.imageShrinkMaxEdge' },
  { id: '縮める：細長い写真の上限を外す', file: SAVE, find: 'Math.min(COVER_LONG_EDGE_MAX, Math.round((long * COVER_SHORT_EDGE) / short))', replace: 'Math.round((long * COVER_SHORT_EDGE) / short)' },

  { id: '使っている写真：表紙を数えない', file: DB, find: 'return [...records, ...covers.map((r) => r.cover_photo)];', replace: 'return records;' },
  { id: '使っている写真：使用中の旅行だけ数える', file: DB, find: 'FROM trips WHERE cover_photo IS NOT NULL', replace: 'FROM trips WHERE cover_photo IS NOT NULL AND is_active = 1' },
  { id: '使っている写真：ほかの列が欠けた DB で数えない', file: DB, find: "(await tripColumns(db)).has('cover_photo')", replace: '(await hasTripCoverColumns(db))' },
  { id: '書く：列の無い DB でも書きに行く', file: DB, find: 'if (!(await hasTripCoverColumns(db))) return false;', replace: '' },
  { id: '書く：全部の旅行へ書く', file: DB, find: "updated_at = datetime('now') WHERE id = ?", replace: "updated_at = datetime('now') WHERE id = id OR id = ?" },
  { id: '書く：旅行が無くても書けたと返す', file: DB, find: 'return result.changes === 1;', replace: 'return true;' },

  { id: '旅行の削除：表紙を印へ入れない', file: DELETE, find: 'isPhotoFileName(cover) ? [...previous.photos, cover] : previous.photos', replace: 'previous.photos' },
  { id: '旅行の削除：名前の形を確かめない', file: DELETE, find: 'isPhotoFileName(cover) ? [...previous.photos, cover]', replace: 'cover !== null ? [...previous.photos, cover]' },

  { id: '切り方：端で止めない', file: CROP, find: 'Math.min(0, Math.max(frame - size, frame / 2 - center * size))', replace: 'frame / 2 - center * size' },
  { id: '切り方：倍率の上限を外す', file: CROP, find: 'Math.min(COVER_SCALE.max, Math.max(COVER_SCALE.min, scale))', replace: 'Math.max(COVER_SCALE.min, scale)' },
  { id: '切り方：倍率の下限を外す', file: CROP, find: 'Math.min(COVER_SCALE.max, Math.max(COVER_SCALE.min, scale))', replace: 'Math.min(COVER_SCALE.max, scale)' },
  { id: '切り方：指の向きを逆にする', file: CROP, find: 'from.x - dx / rect.width', replace: 'from.x + dx / rect.width' },

  { id: '下書き：触っていない時も書く', file: DRAFT, find: 'if (sameCoverDraft(draft, trip?.id === id ? coverDraftOf(trip) : null)) return true;', replace: '' },
  { id: '下書き：2 回目の保存で写し直す', file: DRAFT, find: 'next = { ...draft, source: written.result.source };', replace: '' },
  { id: '下書き：離れた後に届いた写真で位置の画面を開く', file: DRAFT, find: "if (!aliveRef.current) {\n      if (picked.kind === 'picked')", replace: "if (false) {\n      if (picked.kind === 'picked')" },
  { id: '下書き：写真を読み込んでいる間も保存を始める', file: DRAFT, find: 'if (openRef.current || savingRef.current) return null;', replace: 'if (savingRef.current) return null;' },
  { id: '下書き：保存の間も写真を選べる', file: DRAFT, find: 'if (savingRef.current || !tryBeginPick(openRef)) return;\n    Keyboard', replace: 'if (!tryBeginPick(openRef)) return;\n    Keyboard' },
  { id: '下書き：離れた後に保存が終わっても写しを残す', file: DRAFT, find: 'if (!aliveRef.current) copiesRef.current.forEach(removeCoverCopy);\n      else if (!leaving)', replace: 'if (!leaving)' },
  { id: '欄：読み込んでいる間の覆いを出さない', file: FIELD, find: 'if (!cover.picking) return null;', replace: 'return null;' },
  { id: '下書き：離れた時に写しを残す', file: DRAFT, find: 'if (!savingRef.current) copies.forEach(removeCoverCopy);', replace: '' },
  { id: '下書き：保存の途中でも写しを消す', file: DRAFT, find: 'if (!savingRef.current) copies.forEach(removeCoverCopy);', replace: 'copies.forEach(removeCoverCopy);' },
  { id: '下書き：保存した後も「元に戻す」が残る', file: DRAFT, find: 'if (aliveRef.current && result.ok) setEdited((prev) => (prev === null ? null : { ...prev, undo: null }));', replace: '' },
  { id: '下書き：片付けへ名前だけを渡す', file: DRAFT, find: 'discardUnsavedPhoto(coverPhotoUri(photo) ?? undefined)', replace: 'discardUnsavedPhoto(photo)' },
  { id: '下書き：列の無い DB でも欄を出す', file: DRAFT, find: 'if (alive) setSupported(ok === true);', replace: 'if (alive) setSupported(true);' },

  { id: '位置：渡した写しまで消す', file: POSITION, find: 'if (copy !== deliveredRef.current) removeCoverCopy(copy);', replace: 'removeCoverCopy(copy);' },
  { id: '位置：「これにする」の 2 度押しを通す', file: POSITION, find: 'if (leavingRef.current || pickingRef.current || size === null) return;', replace: 'if (pickingRef.current || size === null) return;' },
  { id: '位置：縦横が分かる前に「これにする」を通す', file: POSITION, find: 'if (leavingRef.current || pickingRef.current || size === null) return;', replace: 'if (leavingRef.current || pickingRef.current) return;' },
  { id: '位置：別の写真を読み込んでいる間に「これにする」を通す', file: POSITION, find: 'if (leavingRef.current || pickingRef.current || size === null) return;', replace: 'if (leavingRef.current || size === null) return;' },
  { id: '位置：点線を全部のプランに出す', file: POSITION, find: '{proPlus && (', replace: '{true && (' },

  { id: '編集：表紙を保存しない', file: EDIT, find: 'const coverFailed = !(await cover.save(id));', replace: 'const coverFailed = false;' },
  { id: '編集：表紙の失敗を知らせない', file: EDIT, find: "if (coverFailed) Alert.alert(t('trip.cover.label'), t('trip.alert.saveFailed.title'), [{ text: t('common.ok') }]);", replace: '' },
  { id: '作成：表紙を保存しない', file: CREATE, find: SAVE_COVER, replace: 'if (false)' },

  { id: 'ホーム：読めない写真でも写真の帯のまま', file: HOME, find: 'onError={onError} overlap top={top} />', replace: 'onError={() => undefined} overlap top={top} />' },
  { id: 'ホーム：「次の予定」を写真に重ねない', file: HOME, find: 'onError={onError} overlap top={top} />', replace: 'onError={onError} top={top} />' },
  { id: 'ホーム：知らせを写真の時に出さない', file: HOME, find: '{cover !== null && notices}', replace: '' },
  { id: 'ホーム：カードの重なりを 24pt にする', file: PARTS, find: '-(HOME_GAP + COVER_HOME.overlap)', replace: '-(HOME_GAP + BAND_OVERLAP)' },
  { id: 'ホーム：帯が文字で伸びない', file: PARTS, find: 'minHeight: Math.min(width, SCREEN_MAX_WIDTH) / COVER_ASPECT', replace: 'height: Math.min(width, SCREEN_MAX_WIDTH) / COVER_ASPECT' },
  { id: 'タブ：写真の時も上の安全域を空ける', file: TAB, find: "edges={photo ? [] : ['top']}", replace: "edges={['top']}" },
  { id: 'タブ：送っても時計の後ろに色を敷かない', file: TAB, find: '{photo && (\n          <Animated.View', replace: '{false && (\n          <Animated.View' },
  { id: 'タブ：時計の後ろの濃さが送りに付いてこない', file: TAB, find: 'Math.min(1, Math.max(0, nativeEvent.contentOffset.y / CLOCK_SHADE_FULL))', replace: '0' },
  { id: 'タブ：今の見せ方の間の送りを追わない', file: TAB, find: "onScroll={proPlusAccess === 'full' ? followScroll : undefined}", replace: 'onScroll={band !== null ? followScroll : undefined}' },
  { id: 'カード：通貨の行を折り返さない', file: CARD, find: "  heroTopRow: {\n    flexDirection: 'row',\n    flexWrap: 'wrap',", replace: "  heroTopRow: {\n    flexDirection: 'row'," },
  { id: '一覧：読めない写真でもかばんを出さない', file: LIST, find: '<CoverPhoto {...cover} onError={onError} />', replace: '<CoverPhoto {...cover} />' },
  { id: '記録の一覧：大きい文字でも品名を 1 行で切る', file: HISTORY, find: '!hasMemo && styles.cardTitleMuted]} numberOfLines={large ? undefined : 1}>', replace: '!hasMemo && styles.cardTitleMuted]} numberOfLines={1}>' },
];

runMutations({ root: ROOT, tests: TESTS, mutants: MUTANTS });
