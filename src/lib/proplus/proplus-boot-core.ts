/**
 * Pro+ の起動・設定の削除の行・画面を開いた時の読み直しの、**判定だけ**の純粋関数（React・expo に依らない。`hooks/use-proplus.ts` が呼ぶ）。
 * 設計書 §5-3（読み込みの順・掃除・PX-06）・§6-3・INV-23・INV-24。判定を関数に切り出すのは、全部の組を `node --test` で確かめ、
 * 呼び出し側が通っていることを静的テストで固定するため（`proplus-boot-core.test.mjs`）。
 */
import { canDeleteAllProPlusData } from './proplus-permissions-core';
import type { ProPlusAccess } from './proplus-access-core';
import type { ProPlusLoadStatus } from './proplus-v2-core';

/**
 * 起動の時に Pro+ のデータを読み込むか（`ProPlusBoot`）。**公開フラグが無効の Build では読まない**＝ファイルを読まない・作らない・フォルダーを作らない
 * （本番は `SHOW_PRO_PLUS=false`：Pro+ のコードは何も触れない）。画面から読み込む経路（`useProPlusData`）も同じ関数を通る
 */
export function shouldLoadProPlusOnBoot(input: { flagEnabled: boolean }): boolean {
  return input.flagEnabled === true;
}

/** 起動の時の添付の掃除を呼ぶか（`ProPlusBoot`）。**読み込みが `ok` で、出所が版 2 の本体の時だけ**（M-2。エンジンも同じ条件で守る） */
export function shouldRunCleanupOnBoot(input: { loadStatus: ProPlusLoadStatus['status']; source: 'v2' | 'v2_tmp' | 'v2_bak' | 'v1' | null }): boolean {
  return input.loadStatus === 'ok' && input.source === 'v2';
}

/**
 * Pro+ の画面を開いた時に読み直すか（S-5・N-2）。最初の読み込み（`idle`）と、`blocked(read_error)`（読み取りの失敗：読み直せば読めるかもしれない）と、保存の結果が分からない時（`saveUnknown`）。
 * `invalid`・`newer_version` は読み直しても変わらないので読み直さない。読み直しは起動の手順と同じ（`load`）：正しい印があれば削除の続きを流し、v1 だけなら移行の保存を書き、読めないままの間は何も書かない・消さない
 */
export function shouldLoadOnScreenOpen(input: {
  flagEnabled: boolean; status: 'idle' | 'loading' | 'ready' | 'blocked'; blockedReason: string | null;
  /** 保存の結果が分からない（メモリ＝前・ファイル＝新があり得る）。読み直せば、メモリ＝ファイルになって書けるようになる（N-2） */
  saveUnknown?: boolean;
}): boolean {
  if (!shouldLoadProPlusOnBoot(input)) return false;
  return input.status === 'idle' || (input.status === 'blocked' && input.blockedReason === 'read_error') || (input.saveUnknown === true && input.status === 'ready');
}

export type ProPlusDeleteRow = {
  /** 設定に「Pro+ のデータを削除」の行を出すか */
  visible: boolean;
  /** 押した時：`confirm`（確認の画面を出し、利用者が「削除する」を押した時だけ削除する）・`newer_version`（「アプリを最新にしてください」を出す）・`none` */
  press: 'confirm' | 'newer_version' | 'none';
};

/**
 * 全データの削除ができる組（設計書 §6-3 の 5）：`canDeleteAllProPlusData`（`full`・`read_only` × `ok`・`empty`・`blocked` の `invalid`・`read_error`）に加えて、
 * **`upsell`（Pro+ でなく、生きたデータが無い）でも、Pro+ のファイルか添付が残っていれば**（`residual`）同じ読み込みの状態で通す。個別に消した行は同期と復元のために
 * 論理削除で残り、本文もファイルに残るので、失効した人が消す手段を持つため。`hidden`（公開フラグ off）は常に不可。確認は呼び手が必須にする
 */
export function canDeleteProPlusDataNow(access: ProPlusAccess, loadStatus: ProPlusLoadStatus, residual: boolean): boolean {
  if (canDeleteAllProPlusData(access, loadStatus)) return true;
  return access === 'upsell' && residual && canDeleteAllProPlusData('read_only', loadStatus);
}

/**
 * 設定の「Pro+ のデータを削除」の行（設計書 §6-3 の 5・S-1）。アクセスが `full`・`read_only` で、削除できる組（または `newer_version`：
 * 押すと案内だけ）の時と、`upsell` でも Pro+ のファイルか添付が残っている時（`canDeleteProPlusDataNow`）。`hidden`・読み込み中は出さない。出す条件：
 * **生きた行がある・読み込めない（`blocked`）・削除の途中・Pro+ のファイル（6つのどれか）か添付のフォルダーの中身が残っている**のどれか
 * （全部が論理削除の人・読めない人・削除の途中の人も消せる）。削除の後は、ファイルが無いので行が消える
 */
export function proPlusDataDeleteRow(input: {
  access: ProPlusAccess;
  loadStatus: ProPlusLoadStatus;
  hasLiveData: boolean;
  filesPresent: boolean;
  deleteIncomplete: boolean;
}): ProPlusDeleteRow {
  const { access, loadStatus } = input;
  const newer = loadStatus.status === 'blocked' && loadStatus.reason === 'newer_version';
  const hasSomething = input.hasLiveData || loadStatus.status === 'blocked' || input.filesPresent || input.deleteIncomplete;
  const deletable = canDeleteProPlusDataNow(access, loadStatus, input.filesPresent || input.deleteIncomplete);
  const visible = hasSomething && (((access === 'full' || access === 'read_only') && (deletable || newer)) || (access === 'upsell' && deletable));
  return { visible, press: !visible ? 'none' : newer ? 'newer_version' : 'confirm' };
}

export type DeleteFailureReason = 'not_confirmed' | 'newer_version' | 'not_allowed' | 'marker_failed' | 'failed';

/** 削除の失敗の文のキー（S-2）：途中まで進んだ（開き直すと続きから削除する）／始められなかった（データはそのまま）／今は削除できない（読み込み中・新しい版） */
export function deleteFailureMessageKey(reason: DeleteFailureReason):
  | 'proplus.dataDelete.failed' | 'proplus.dataDelete.notStarted' | 'proplus.dataDelete.unavailable' | 'proplus.dataDelete.newerVersion' {
  switch (reason) {
    case 'failed':
      return 'proplus.dataDelete.failed';
    case 'marker_failed':
      return 'proplus.dataDelete.notStarted';
    case 'newer_version':
      return 'proplus.dataDelete.newerVersion';
    case 'not_allowed':
    case 'not_confirmed':
      return 'proplus.dataDelete.unavailable';
  }
}
