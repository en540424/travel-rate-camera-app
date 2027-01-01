import type { SQLiteDatabase } from 'expo-sqlite';

import { isDuplicateColumnError, planTripsV3 } from '@/db/schema-migration-core';

/**
 * `ALTER TABLE ... ADD COLUMN`を冪等に実行する。
 * 「列が既に存在する」失敗だけを無視し、それ以外（I/O・破損・ロック等）は投げ直す
 * （以前は全例外を握り潰していたため、列が無いままversionだけ進む不整合が固定され得た）。
 */
async function addColumnIfMissing(db: SQLiteDatabase, sql: string): Promise<void> {
  try {
    await db.runAsync(sql);
  } catch (error) {
    if (isDuplicateColumnError(error)) return;
    throw error;
  }
}

async function tableExists(db: SQLiteDatabase, name: string): Promise<boolean> {
  const row = await db.getFirstAsync<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?",
    name,
  );
  return row != null;
}

async function tableColumns(db: SQLiteDatabase, name: string): Promise<string[] | null> {
  if (!(await tableExists(db, name))) return null;
  const rows = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${name})`);
  return rows.map((r) => r.name);
}

const TRIPS_V3_CREATE_SQL = `
  CREATE TABLE trips (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    name            TEXT    NOT NULL,
    base_currency   TEXT    NOT NULL DEFAULT 'USD',
    target_currency TEXT    NOT NULL DEFAULT 'JPY',
    manual_rate     REAL    NOT NULL DEFAULT 0,
    budget_jpy      REAL    NOT NULL DEFAULT 0,
    started_at      TEXT,
    ended_at        TEXT,
    is_active       INTEGER NOT NULL DEFAULT 0,
    created_at      TEXT    NOT NULL DEFAULT (datetime('now')),
    updated_at      TEXT    NOT NULL DEFAULT (datetime('now')),
    archived_at     TEXT
  );
`;

/**
 * v3: tripsテーブルを新スキーマで再作成し、既存データを移行する。
 *
 * **1つのtransactionで実行する**（途中終了しても部分状態が残らない）。
 * さらに、このfix以前のBuildで中断した部分状態（`_trips_old`が残っている等）からも
 * `planTripsV3`の判定で再開できるようにし、**`_trips_old`を無条件にDROPしない**
 * （以前は冒頭の`DROP TABLE IF EXISTS _trips_old`が中断後の再起動でバックアップごと旅行データを消していた）。
 * `PRAGMA user_version`もtransaction内で更新し、成功時だけ進める。
 */
async function migrateToV3(db: SQLiteDatabase): Promise<void> {
  await db.withTransactionAsync(async () => {
    const plan = planTripsV3({
      tripsColumns: await tableColumns(db, 'trips'),
      hasTripsOld: await tableExists(db, '_trips_old'),
    });

    switch (plan) {
      case 'rename_and_copy':
        // データは旧スキーマの`trips`にある。残骸の`_trips_old`（通常は存在しない）はrenameの邪魔になるので先に除く
        await db.runAsync('DROP TABLE IF EXISTS _trips_old');
        await db.runAsync('ALTER TABLE trips RENAME TO _trips_old');
        await db.execAsync(TRIPS_V3_CREATE_SQL);
        break;
      case 'resume_copy':
        // 前回の中断で`_trips_old`が残っている。新`trips`が無ければ作り、あればそのまま使う
        if (!(await tableExists(db, 'trips'))) await db.execAsync(TRIPS_V3_CREATE_SQL);
        break;
      case 'fresh_create':
        await db.execAsync(TRIPS_V3_CREATE_SQL);
        break;
      case 'already_migrated':
        break;
    }

    if (plan === 'rename_and_copy' || plan === 'resume_copy') {
      // 旧テーブルのデータを移行（currency → base_currency）。再開時に既にコピー済みの行はidで重複させない
      await db.runAsync(`
        INSERT OR IGNORE INTO trips (id, name, base_currency, budget_jpy, created_at, archived_at)
        SELECT id, name, currency, budget_jpy, created_at, archived_at FROM _trips_old
      `);
      // 最新の未アーカイブ旅行を is_active = 1 に設定（既にactiveがあればそのまま）
      await db.runAsync(`
        UPDATE trips SET is_active = 1
        WHERE (SELECT COUNT(*) FROM trips WHERE is_active = 1) = 0
          AND id = (SELECT id FROM trips WHERE archived_at IS NULL ORDER BY created_at DESC LIMIT 1)
      `);
      await db.runAsync('DROP TABLE _trips_old');
    }

    // conversion_history に新カラムを追加（冪等：既存なら無視。それ以外の失敗はtransactionごと巻き戻す）
    for (const sql of [
      'ALTER TABLE conversion_history ADD COLUMN is_purchased INTEGER NOT NULL DEFAULT 0',
      'ALTER TABLE conversion_history ADD COLUMN purchased_at TEXT',
      'ALTER TABLE conversion_history ADD COLUMN updated_at   TEXT',
    ]) {
      await addColumnIfMissing(db, sql);
    }

    await db.runAsync('PRAGMA user_version = 3');
  });
}

/**
 * v8：為替の自動取得（GX-14・GX-15）の列と、保存した日時の現地の情報（H-X18）。設計書 `design/world-data-architecture-2026-12.md` §7-1 の表の18列が正本
 * （`trips` に12列：為替の7列・色の1列・表紙の4列・`conversion_history` に6列：出所の4列＋保存時の時差・時刻帯の名前の2列）。**足すのは列だけ**：NULL を許す・既定値なし・CHECK なし・表と索引は作らない・
 * 既存の行を書き換えない（UPDATE・INSERT・DELETE を含めない。INV-04）。
 *
 * **版 8 の DB でも、起動のたびにこの列が揃っているかを確かめ、欠けていれば足す**（`migrateToV8` の `fromVersion >= 8` の確認。守りが開いている時だけ。
 * 閉じていれば足されない）。したがって `V8_COLUMNS` に列を足すと、既に v8 の端末にも次の起動で足される（版は 8 のまま）。
 * **この性質を使ってよいのは、v8 を含む Build を公開する前だけ**（v8 の DB が開発専用アプリにしか無い間）。公開の後は `V8_COLUMNS` を変えず、
 * 列を足すなら v9 の別の移行と別の Human の確認にする（HX-1）。公開の前でも、列の名前や型を変えると DEV の DB に古い列が残る（消せない）ので、
 * その時は DEV のアプリを入れ直す。順序と名前と型は §7-1 の表と1対1（テスト M-8 が固定する）。
 */
export const V8_COLUMNS = [
  'ALTER TABLE trips ADD COLUMN rate_mode TEXT',
  'ALTER TABLE trips ADD COLUMN auto_rate REAL',
  'ALTER TABLE trips ADD COLUMN auto_rate_local TEXT',
  'ALTER TABLE trips ADD COLUMN auto_rate_home TEXT',
  'ALTER TABLE trips ADD COLUMN auto_rate_date TEXT',
  'ALTER TABLE trips ADD COLUMN auto_rate_provider TEXT',
  'ALTER TABLE trips ADD COLUMN auto_rate_fetched_at TEXT',
  'ALTER TABLE conversion_history ADD COLUMN rate_source TEXT',
  'ALTER TABLE conversion_history ADD COLUMN rate_date TEXT',
  'ALTER TABLE conversion_history ADD COLUMN rate_provider TEXT',
  'ALTER TABLE conversion_history ADD COLUMN rate_fetched_at TEXT',
  // H-X18（旅行中に保存した日時を現地のまま保つ）：保存した瞬間の端末の時刻帯の UTC との時差（分・東京 +540）と、時刻帯の名前（IANA・札）。
  // 旧い行は NULL のまま（推定しない・補わない）。書くのは `insertHistory` の v8 の INSERT だけ（`db/queries/history-local-time-core.ts`）
  'ALTER TABLE conversion_history ADD COLUMN created_utc_offset_min INTEGER',
  'ALTER TABLE conversion_history ADD COLUMN created_time_zone TEXT',
  // 旅行の色（`design/app-colors-design-2026-12.md` §3）：`config/trip-colors.ts` の id だけ。旧い行は移行では NULL のまま（割り当ては移行の後の `assignMissingTripColors`）
  'ALTER TABLE trips ADD COLUMN color TEXT',
  // 旅行の表紙（`design/trip-cover-design-2027-01.md` §1・H-X99）：`photos/` の中のファイル名と、写真の中の中心（割合）・大きさ。旧い行は NULL のまま（表紙なし）。書くのは `db/queries/trip-cover.ts` だけ
  'ALTER TABLE trips ADD COLUMN cover_photo TEXT',
  'ALTER TABLE trips ADD COLUMN cover_x REAL',
  'ALTER TABLE trips ADD COLUMN cover_y REAL',
  'ALTER TABLE trips ADD COLUMN cover_scale REAL',
] as const;

/**
 * v8 の18列のうち、まだ無い物の名前（`PRAGMA table_info`）。列の名前は**大文字小文字を区別せず**比べる
 * （SQLite の列の名前は大文字小文字を区別しない。`RATE_MODE` が先にある DB でも「ある」と読む）。
 */
async function missingV8Columns(db: SQLiteDatabase): Promise<string[]> {
  const present = new Map<string, Set<string>>();
  const missing: string[] = [];
  for (const sql of V8_COLUMNS) {
    const m = /^ALTER TABLE (\w+) ADD COLUMN (\w+) /.exec(sql);
    if (!m) throw new Error(`v8 migration: unexpected statement: ${sql}`);
    const [, table, column] = m;
    if (!present.has(table)) {
      const rows = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`);
      present.set(table, new Set(rows.map((r) => String(r.name).toLowerCase())));
    }
    if (!present.get(table)!.has(column.toLowerCase())) missing.push(`${table}.${column}`);
  }
  return missing;
}

/**
 * v8 の18列が全部あるか。欠けていれば投げる。
 * `PRAGMA user_version = 8` を書く直前と直後に呼ぶ：版 8 は「18列が全部ある」ことの印のはずだが、列が欠けたまま版 8 になる DB が
 * 残り得る（次の起動の「版 8 でも18列を確かめる」が足し直す。確かめる前に使うコードは列の欠けに当たる）。`withTransactionAsync` は排他でなく、同じ接続の別の処理の BEGIN／ROLLBACK で
 * 自分の transaction が途中で消え得る（expo-sqlite の注意）ため、transaction に頼らずここで確かめる。
 * 投げた時は版 7 のまま（重複列は `addColumnIfMissing` が無視するので、次の起動で完成する）。
 */
async function assertV8ColumnsPresent(db: SQLiteDatabase): Promise<void> {
  const missing = await missingV8Columns(db);
  if (missing.length > 0) {
    throw new Error(`v8 migration: column is missing before setting the version: ${missing.join(', ')}`);
  }
}

/**
 * v8：18列の追加と版の更新を**1つのtransaction**にする（v3と同じ流儀）。
 * 全部が成功した時だけ版を 8 にし、途中で落ちれば列も版も元のまま（「一部の列だけある v7」を残さない）。
 * それでも別の経路で一部の列だけが先にある状態（版は 7 のまま）になっていた場合は、`addColumnIfMissing` が
 * 重複列だけを無視するので、再実行で同じ結果になる（冪等）。
 * 版を書く直前に、①自分がまだ transaction の中にいること（`isInTransactionAsync`。同じ接続の別の処理の ROLLBACK で
 * transaction が消えていないこと）②18列が全部あること、を確かめ、違えば投げる（版 7 のまま）。書いた直後にも②をもう一度確かめる。
 *
 * **版 8 でも18列を確かめる**（`fromVersion >= 8`）：3者以上が同じ接続で重なると、上の確認でも「版 8 なのに列が欠けた」DB が
 * 残り得る（他人の transaction の中に入って ROLLBACK で消える順。版を 7 へ戻す前に落ちる場合も）。版 8 を「列が揃っている証拠」と
 * 信じず、揃っていれば何も書かず（`table_info` の読み取りだけ）、欠けていれば同じ手順で足し直す。**守りを外した後（merge の後）もこの確かめは残す**。
 * export しない：呼ぶのは `migrateDatabase` の守りの中だけ（守りの抜け道を作らない）。
 */
async function migrateToV8(db: SQLiteDatabase, fromVersion: number): Promise<void> {
  if (fromVersion >= 8 && (await missingV8Columns(db)).length === 0) return;
  await db.withTransactionAsync(async () => {
    for (const sql of V8_COLUMNS) {
      await addColumnIfMissing(db, sql);
    }
    if (typeof db.isInTransactionAsync === 'function' && !(await db.isInTransactionAsync())) {
      throw new Error('v8 migration: the transaction was lost');
    }
    await assertV8ColumnsPresent(db);
    await db.runAsync('PRAGMA user_version = 8');
    // 確認と版の書き込みの間にも await があり、同じ接続の別の処理の ROLLBACK で transaction（＝列）が消え得る。
    // 版だけが自動 commit されて残ると「版 8 なのに列が無い」DB になる（戻せない）ので、書いた後にもう一度確かめ、
    // 欠けていれば版を 7 へ戻して投げる（版と列は、transaction が生きていれば同時に戻るので、この戻しが要るのは transaction が消えた時だけ）。
    // それでも戻す前に落ちた場合は、次の起動の「版 8 でも列を確かめる」が直す。
    try {
      await assertV8ColumnsPresent(db);
    } catch (error) {
      await db.runAsync('PRAGMA user_version = 7');
      throw error;
    }
  });
}

/**
 * DBマイグレーション
 * SQLiteProvider の onInit に渡す
 *
 * v1の`PRAGMA journal_mode = WAL`はtransaction内で実行できないため、全体は1つのtransactionで包まない。
 * transactionで保護するのはテーブル再作成を伴うv3（`migrateToV3`）と、18列を足すv8（`migrateToV8`）。
 * v4〜v7は列追加1つ＋version更新で、列追加の失敗（重複列以外）はversionを進めずに投げる。
 * 版が8より大きいDB（新しいBuildが作ったDB）は何も実行しない（`currentVersion < N` がどれも偽）。
 *
 * **同じ接続（同じ `db`）への同時の呼び出しは1本にまとめる**（進行中の Promise を使い回す）。`withTransactionAsync` は排他でなく、
 * 2本が同時に走ると片方の BEGIN の失敗の ROLLBACK がもう片方の transaction を消し得るため。終われば（成功でも失敗でも）外すので、
 * 次の呼び出しはもう一度走る。2本目に渡された `options` は無視される（1本目のものが使われる）。
 *
 * HX-1-GUARD: merge の時に外す。v8（戻せない）へ進むのは、呼び出し元が `options.allowV8 === true` を渡した時だけ
 * （アプリでは `db-provider.native.tsx` が、開発サーバーの値が `dev-isolated` で、かつ Build に埋め込まれた `ios.bundleIdentifier` が開発専用アプリのもの〈`com.estep.travelratecamera.dev`〉の時だけ渡す）。
 * 渡されない・false の時は v8 の段を走らせず、版は 7 のまま・何も書かない。`schema.ts` は expo の物を import しない。
 */
export interface MigrateOptions {
  /** HX-1-GUARD: merge の時に外す。true の時だけ v8 の段を走らせる */
  allowV8?: boolean;
}

const migrationsInFlight = new WeakMap<object, Promise<void>>();

export function migrateDatabase(db: SQLiteDatabase, options?: MigrateOptions): Promise<void> {
  const running = migrationsInFlight.get(db);
  if (running) return running;
  const started = (async () => {
    try {
      await runMigrations(db, options);
    } finally {
      migrationsInFlight.delete(db);
    }
  })();
  migrationsInFlight.set(db, started);
  return started;
}

async function runMigrations(db: SQLiteDatabase, options?: MigrateOptions): Promise<void> {
  const result = await db.getFirstAsync<{ user_version: number }>(
    'PRAGMA user_version',
  );
  const currentVersion = result?.user_version ?? 0;

  if (currentVersion < 1) {
    await db.execAsync(`
      PRAGMA journal_mode = WAL;

      CREATE TABLE IF NOT EXISTS exchange_rates (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        currency    TEXT    NOT NULL UNIQUE,
        rate        REAL    NOT NULL DEFAULT 0,
        updated_at  TEXT    NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS conversion_history (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        currency        TEXT    NOT NULL,
        foreign_amount  REAL    NOT NULL,
        jpy_amount      REAL    NOT NULL,
        rate_used       REAL    NOT NULL,
        trip_id         INTEGER,
        created_at      TEXT    NOT NULL DEFAULT (datetime('now'))
      );

      PRAGMA user_version = 1;
    `);
  }

  if (currentVersion < 2) {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS trips (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        name        TEXT    NOT NULL,
        budget_jpy  REAL    NOT NULL DEFAULT 0,
        currency    TEXT    NOT NULL DEFAULT 'USD',
        created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
        archived_at TEXT
      );

      PRAGMA user_version = 2;
    `);
  }

  if (currentVersion < 3) {
    await migrateToV3(db);
  }

  // v4〜v7: 列追加。重複列以外の失敗はversionを進めずに投げる（列が無いままversionだけ進む不整合を作らない）。
  // 既にv7へ到達済みのDBはここを再実行しない。
  if (currentVersion < 4) {
    await addColumnIfMissing(db, 'ALTER TABLE conversion_history ADD COLUMN memo TEXT');
    await db.runAsync('PRAGMA user_version = 4');
  }

  if (currentVersion < 5) {
    await addColumnIfMissing(db, 'ALTER TABLE conversion_history ADD COLUMN image_uri TEXT');
    await db.runAsync('PRAGMA user_version = 5');
  }

  if (currentVersion < 6) {
    await addColumnIfMissing(db, 'ALTER TABLE conversion_history ADD COLUMN entry_date TEXT');
    await db.runAsync('PRAGMA user_version = 6');
  }

  // 買い物カテゴリー。既存recordを一切書き換えないため nullable・DEFAULT無しの追加のみ
  // （既存行は NULL ＝ 未分類。`config/categories.ts`のidだけを保存する）。
  if (currentVersion < 7) {
    await addColumnIfMissing(db, 'ALTER TABLE conversion_history ADD COLUMN category TEXT');
    await db.runAsync('PRAGMA user_version = 7');
  }

  // v8：為替の自動取得・旅行の色・旅行の表紙の列（18列）。足すのは列だけ（§7-1）。
  // HX-1-GUARD: merge の時に外す（`&& options?.allowV8 === true` と `options` の引数を外す。`currentVersion <= 8` と、版 8 でも列を確かめる処理は残す）。
  // 守りが閉じている時は版 7 のまま何も書かない（版 8 でも何もしない）。版 8 の時は18列が揃っているかを読むだけで、揃っていれば何も書かない
  if (currentVersion <= 8 && options?.allowV8 === true) {
    await migrateToV8(db, currentVersion);
  }
}
