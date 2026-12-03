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
 * Pro+ の画面を開いた時に読み直すか（S-5）。最初の読み込み（`idle`）と、`blocked(read_error)`（読み取りの失敗：読み直せば読めるかもしれない）の時。
 * `invalid`・`newer_version` は読み直しても変わらないので読み直さない。読み直しは読み取りだけ（`blocked` の間は何も書かない・消さない）
 */
export function shouldLoadOnScreenOpen(input: {
  flagEnabled: boolean; status: 'idle' | 'loading' | 'ready' | 'blocked'; blockedReason: string | null;
}): boolean {
  if (!shouldLoadProPlusOnBoot(input)) return false;
  return input.status === 'idle' || (input.status === 'blocked' && input.blockedReason === 'read_error');
}

export type ProPlusDeleteRow = {
  /** 設定に「Pro+ のデータを削除」の行を出すか */
  visible: boolean;
  /** 押した時：`confirm`（確認の画面を出し、利用者が「削除する」を押した時だけ削除する）・`newer_version`（「アプリを最新にしてください」を出す）・`none` */
  press: 'confirm' | 'newer_version' | 'none';
};

/**
 * 設定の「Pro+ のデータを削除」の行（設計書 §6-3 の 5・S-1）。アクセスが `full`・`read_only` で、`canDeleteAllProPlusData` の組（または `newer_version`：
 * 押すと案内だけ）の時だけ。`upsell`・`hidden`・読み込み中は出さない。出す条件：**生きた行がある・読み込めない（`blocked`）・削除の途中・
 * Pro+ のファイル（6つのどれか）か添付のフォルダーの中身が残っている**のどれか（全部が論理削除の人・読めない人・削除の途中の人も消せる）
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
  const allowed = canDeleteAllProPlusData(access, loadStatus);
  const hasSomething = input.hasLiveData || loadStatus.status === 'blocked' || input.filesPresent || input.deleteIncomplete;
  const visible = (access === 'full' || access === 'read_only') && hasSomething && (allowed || newer);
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
