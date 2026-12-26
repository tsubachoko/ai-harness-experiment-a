import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { hashPassword } from "./password.server";

/**
 * 版を 1 つずつ上げる手順。user_version が、適用済みの数を表す。
 * 新規作成も同じ順に通す。一度出荷したものは書き換えず、後ろに足す。
 */
const MIGRATIONS = [
  `
CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'editor', 'viewer')),
  active INTEGER NOT NULL CHECK (active IN (0, 1)),
  created_at TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1
) STRICT;

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users (id),
  created_at TEXT NOT NULL
) STRICT;

-- AUTOINCREMENT: 削除済みエントリの履歴と混ざらないよう id を再利用しない
CREATE TABLE entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL,
  body TEXT NOT NULL,
  published INTEGER NOT NULL CHECK (published IN (0, 1)),
  output_format TEXT NOT NULL CHECK (output_format IN ('pretty', 'minified')),
  output_envelope INTEGER NOT NULL CHECK (output_envelope IN (0, 1)),
  version INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
) STRICT;

CREATE TABLE history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  actor TEXT NOT NULL,
  target_type TEXT NOT NULL CHECK (target_type IN ('entry', 'user')),
  target_id INTEGER NOT NULL,
  target TEXT NOT NULL,
  operation TEXT NOT NULL,
  version INTEGER
) STRICT;
CREATE INDEX history_target ON history (target_type, target_id, id);

-- 値は文字列表現で持つ。NULL は「値がない」（作成前・削除後）
CREATE TABLE history_changes (
  history_id INTEGER NOT NULL REFERENCES history (id),
  field TEXT NOT NULL,
  before TEXT,
  after TEXT,
  PRIMARY KEY (history_id, field)
) STRICT;

CREATE TRIGGER history_no_update BEFORE UPDATE ON history
  BEGIN SELECT RAISE(ABORT, 'history is append-only'); END;
CREATE TRIGGER history_no_delete BEFORE DELETE ON history
  BEGIN SELECT RAISE(ABORT, 'history is append-only'); END;
CREATE TRIGGER history_changes_no_update BEFORE UPDATE ON history_changes
  BEGIN SELECT RAISE(ABORT, 'history is append-only'); END;
CREATE TRIGGER history_changes_no_delete BEFORE DELETE ON history_changes
  BEGIN SELECT RAISE(ABORT, 'history is append-only'); END;
`,
  // 公開版の分離と担当者。published を、公開版の写しを持つ表に置き換える
  `
-- 行があれば公開中。slug と出力設定は写さず、常に entries の現在の値を使う
CREATE TABLE publications (
  entry_id INTEGER PRIMARY KEY REFERENCES entries (id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  body TEXT NOT NULL,
  saved_at TEXT NOT NULL,
  -- 公開した操作の履歴。公開し直すたびに変わる
  history_id INTEGER NOT NULL REFERENCES history (id)
) STRICT;

-- 既定値は既存の行のため。作成時は必ず値を入れる
ALTER TABLE entries ADD COLUMN owner TEXT NOT NULL DEFAULT 'admin';

INSERT INTO history (at, actor, target_type, target_id, target, operation, version)
  SELECT strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), '(システム)', 'entry', id, slug, 'migrate', version
  FROM entries ORDER BY id;
INSERT INTO history_changes (history_id, field, before, after)
  SELECT h.id, 'published', iif(e.published, 'true', 'false'), NULL
  FROM history h JOIN entries e ON e.id = h.target_id WHERE h.operation = 'migrate';
INSERT INTO history_changes (history_id, field, before, after)
  SELECT h.id, 'publishedVersion', NULL, CAST(e.version AS TEXT)
  FROM history h JOIN entries e ON e.id = h.target_id WHERE h.operation = 'migrate' AND e.published;
INSERT INTO history_changes (history_id, field, before, after)
  SELECT h.id, 'owner', NULL, e.owner
  FROM history h JOIN entries e ON e.id = h.target_id WHERE h.operation = 'migrate';

INSERT INTO publications (entry_id, version, body, saved_at, history_id)
  SELECT e.id, e.version, e.body, e.updated_at, h.id
  FROM history h JOIN entries e ON e.id = h.target_id WHERE h.operation = 'migrate' AND e.published;
ALTER TABLE entries DROP COLUMN published;
`,
];

const INITIAL_USERS = [
  { username: "admin", password: "admin1234", role: "admin" },
  { username: "editor", password: "editor1234", role: "editor" },
  { username: "viewer", password: "viewer1234", role: "viewer" },
];

export function openDatabase(dataDir: string): DatabaseSync {
  mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(join(dataDir, "cms.sqlite"));
  db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 5000;");
  // 初期化や移行の途中で落ちても、次回の起動で最初からやり直せるよう 1 トランザクションで行う
  transaction(db, () => {
    const applied = db.prepare("PRAGMA user_version").get()?.user_version as number;
    for (const migration of MIGRATIONS.slice(applied)) db.exec(migration);
    if (applied < MIGRATIONS.length) db.exec(`PRAGMA user_version = ${MIGRATIONS.length}`);
    if (applied > 0) return;
    const insert = db.prepare(
      "INSERT INTO users (username, password_hash, role, active, created_at) VALUES (?, ?, ?, 1, ?)",
    );
    const now = new Date().toISOString();
    for (const user of INITIAL_USERS)
      insert.run(user.username, hashPassword(user.password), user.role, now);
  });
  return db;
}

export function transaction<T>(db: DatabaseSync, run: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = run();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}

const shared = globalThis as { cmsDatabase?: DatabaseSync };

/** 開発時の再読み込みでも接続を 1 つに保つ。 */
export function getDb(): DatabaseSync {
  shared.cmsDatabase ??= openDatabase(process.env.DATA_DIR || "./data");
  return shared.cmsDatabase;
}
