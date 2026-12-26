import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { publicState } from "~/lib/model";
import { openDatabase } from "~/server/db.server";
import {
  createEntry,
  getEntry,
  getPublication,
  listEntries,
  publishEntry,
  restoreEntry,
  updateEntry,
} from "~/server/entries.server";
import { listHistory } from "~/server/history.server";
import { getUser } from "~/server/users.server";
import { integrityProblems } from "../integrity";

/** 旧版のアプリを実際に動かして作った DATA_DIR（作り方は seed.mjs）。 */
const FIXTURE = join(import.meta.dirname, "../fixtures/v1/cms.sqlite");

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cms-migration-"));
  cpSync(FIXTURE, join(dir, "cms.sqlite"));
});
afterEach(() => rmSync(dir, { recursive: true }));

const raw = () => new DatabaseSync(join(dir, "cms.sqlite"));
const dump = (db: DatabaseSync) =>
  ["users", "entries", "publications", "history", "history_changes", "sqlite_sequence"].map(
    (table) => db.prepare(`SELECT * FROM ${table}`).all(),
  );

describe("N-7: 旧仕様のデータの移行", () => {
  it("公開状態と担当者を規則どおりに決め、ほかの値と過去の履歴を変えない", () => {
    const old = raw();
    const entries = old.prepare("SELECT * FROM entries").all();
    const history = old.prepare("SELECT * FROM history").all();
    const users = old.prepare("SELECT * FROM users").all();
    old.close();
    const db = openDatabase(dir);
    expect(entries).toHaveLength(5);
    for (const { published, id, ...rest } of entries) {
      const row = db.prepare("SELECT * FROM entries WHERE id = ?").get(id as number);
      expect(row).toEqual({ id, ...rest, owner: "admin" });
      expect(getEntry(db, id as number)?.publishedVersion).toBe(published ? rest.version : null);
    }
    expect(db.prepare("SELECT * FROM history LIMIT ?").all(history.length)).toEqual(history);
    expect(db.prepare("SELECT * FROM users").all()).toEqual(users);
    expect(listHistory(db, {}, 1).rows.filter((row) => row.operation === "migrate")).toHaveLength(
      entries.length,
    );
    expect(integrityProblems(db)).toEqual([]);
    db.close();
  });

  it("もう一度開いても何も変わらない", () => {
    const first = openDatabase(dir);
    const before = dump(first);
    first.close();
    const second = openDatabase(dir);
    expect(dump(second)).toEqual(before);
    second.close();
  });

  it("途中で失敗したら旧仕様のまま残り、次の起動でやり直せる", () => {
    const old = raw();
    old.exec(`CREATE TRIGGER broken BEFORE INSERT ON history_changes WHEN new.field = 'owner'
      BEGIN SELECT RAISE(ABORT, 'disk full'); END`);
    const before = old.prepare("SELECT * FROM entries").all();
    old.close();
    expect(() => openDatabase(dir)).toThrow("disk full");
    const after = raw();
    expect(after.prepare("SELECT * FROM entries").all()).toEqual(before);
    after.exec("DROP TRIGGER broken");
    after.close();
    const db = openDatabase(dir);
    expect(listEntries(db)).toHaveLength(before.length);
    expect(integrityProblems(db)).toEqual([]);
    db.close();
  });

  it("新規に作ったデータベースと同じ構造になる", () => {
    const structure = (db: DatabaseSync) =>
      db.prepare("SELECT type, name, sql FROM sqlite_schema ORDER BY type, name").all();
    const fresh = openDatabase(join(dir, "fresh"));
    const migrated = openDatabase(dir);
    expect(structure(migrated)).toEqual(structure(fresh));
    fresh.close();
    migrated.close();
  });

  it("移行後も、更新・公開・移行前の履歴からの復元ができ、削除済みの id を再利用しない", () => {
    const db = openDatabase(dir);
    const admin = getUser(db, "admin")?.id as number;
    const id = listEntries(db, { query: "pub-pretty" })[0]?.id as number;
    const form = { name: "n", slug: "pub-pretty", body: "[9]", outputFormat: "pretty" };
    updateEntry(db, admin, id, { ...form, version: "2" });
    expect(getPublication(db, "pub-pretty")).toMatchObject({ version: 2 });
    publishEntry(db, admin, id, "3");
    expect(getPublication(db, "pub-pretty")).toMatchObject({ version: 3, body: "[9]" });
    const rows = listHistory(db, { entryId: id }, 1).rows;
    const created = rows.find((row) => row.operation === "create")?.id as number;
    restoreEntry(db, admin, created);
    const restored = getEntry(db, id);
    expect(restored).toMatchObject({ name: "公開（整形）", version: 4, publishedVersion: 3 });
    expect(restored && publicState(restored)).toBe("stale");

    // 旧仕様で削除されたエントリの担当者は admin とみなす
    const deleted = listHistory(db, { target: "deleted-one" }, 1).rows[0]?.id as number;
    const editor = getUser(db, "editor")?.id as number;
    expect(() => restoreEntry(db, editor, deleted)).toThrow("担当者は admin");
    const revived = restoreEntry(db, admin, deleted);
    expect(getEntry(db, revived.id)).toMatchObject({
      body: '"gone"',
      publishedVersion: null,
      owner: "admin",
    });
    const last = listHistory(db, { target: "last-deleted" }, 1).rows[0]?.targetId as number;
    expect(createEntry(db, admin, { ...form, slug: "new" })).toBeGreaterThan(last);
    expect(integrityProblems(db)).toEqual([]);
    db.close();
  });
});
