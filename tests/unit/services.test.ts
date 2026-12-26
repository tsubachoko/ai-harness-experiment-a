import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase } from "~/server/db.server";
import {
  createEntry,
  deleteEntry,
  getEntry,
  getPublication,
  listEntries,
  publishEntry,
  restoreEntry,
  unpublishEntry,
  updateEntry,
} from "~/server/entries.server";
import { Rejected } from "~/server/errors.server";
import { listHistory } from "~/server/history.server";
import { findSessionUser, logIn, logOut } from "~/server/sessions.server";
import { createUser, getUser, listUsers, updateUser } from "~/server/users.server";
import { integrityProblems } from "../integrity";

let dir: string;
let db: DatabaseSync;
let admin: number;
let editor: number;
let viewer: number;

const idOf = (username: string) => getUser(db, username)?.id as number;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cms-unit-"));
  db = openDatabase(join(dir, "nested", "data"));
  [admin, editor, viewer] = [idOf("admin"), idOf("editor"), idOf("viewer")];
});
afterEach(() => {
  // どのテストのあとでも、履歴と本体は一致していなければならない（F-HIST-6）
  const problems = integrityProblems(db);
  db.close();
  rmSync(dir, { recursive: true });
  expect(problems).toEqual([]);
});

const form = (override = {}) => ({
  name: "Name",
  slug: "first",
  description: "",
  body: '{"a":1}',
  outputFormat: "pretty",
  ...override,
});

const rejection = (run: () => unknown): { status: number; text: string } => {
  try {
    run();
  } catch (error) {
    if (error instanceof Rejected) return { status: error.status, text: error.message };
    throw error;
  }
  throw new Error("拒否されるはずの操作が成功した");
};

const versionOf = (id: number) => String(getEntry(db, id)?.version);
const update = (id: number, override = {}) =>
  updateEntry(db, editor, id, form({ version: versionOf(id), ...override }));
const publish = (id: number) => publishEntry(db, editor, id, versionOf(id));
const lastHistory = () => listHistory(db, {}, 1).rows[0];

describe("エントリ", () => {
  it("F-OWN-1: 作成すると版 1・非公開・担当者は作成者で保存する", () => {
    const id = createEntry(db, editor, form());
    expect(getEntry(db, id)).toMatchObject({
      version: 1,
      publishedVersion: null,
      owner: "editor",
      outputFormat: "pretty",
      outputEnvelope: false,
      updatedBy: "editor",
    });
    expect(getPublication(db, "first")).toBeNull();
  });

  it("slug の重複を作成・更新の両方で拒否する", () => {
    createEntry(db, editor, form());
    const second = createEntry(db, editor, form({ slug: "second" }));
    expect(rejection(() => createEntry(db, editor, form())).text).toContain("使われています");
    expect(rejection(() => update(second, { slug: "first" })).text).toContain("使われています");
    expect(getEntry(db, second)?.version).toBe(1);
  });

  it("古い版からの保存を拒否し、内容を変えない", () => {
    const id = createEntry(db, editor, form());
    updateEntry(db, admin, id, form({ name: "先", version: "1" }));
    const { status, text } = rejection(() =>
      updateEntry(db, editor, id, form({ name: "後", version: "1" })),
    );
    expect(status).toBe(409);
    expect(text).toContain("競合");
    expect(rejection(() => updateEntry(db, editor, id, form())).status).toBe(409);
    expect(getEntry(db, id)).toMatchObject({ name: "先", version: 2, updatedBy: "admin" });
  });

  it("変更がなければ版も履歴も増やさない", () => {
    const id = createEntry(db, editor, form());
    expect(update(id)).toBe(false);
    expect(getEntry(db, id)?.version).toBe(1);
    expect(listHistory(db, {}, 1).total).toBe(1);
  });

  it("削除した slug は再利用でき、削除済みへの保存は拒否する", () => {
    const id = createEntry(db, editor, form());
    deleteEntry(db, editor, id);
    expect(listEntries(db)).toEqual([]);
    expect(createEntry(db, editor, form())).not.toBe(id);
    expect(rejection(() => updateEntry(db, editor, id, form({ version: "1" }))).status).toBe(409);
    expect(rejection(() => deleteEntry(db, editor, id)).status).toBe(409);
  });

  it("名前と slug を大文字小文字の区別なく検索し、記号は文字どおり扱う", () => {
    createEntry(db, editor, form({ name: "Éclair 100%", slug: "one" }));
    createEntry(db, editor, form({ name: "other", slug: "two-x" }));
    const slugs = (query: string) => listEntries(db, query).map((entry) => entry.slug);
    expect(slugs("éCLAIR")).toEqual(["one"]);
    expect(slugs("TWO")).toEqual(["two-x"]);
    expect(slugs("%")).toEqual(["one"]);
    expect(slugs("_")).toEqual([]);
  });

  it("F-LIST-3: 公開状態の 3 区分で絞り込む", () => {
    const [published, stale] = ["published", "stale", "unpublished"].map((slug) =>
      createEntry(db, editor, form({ slug })),
    ) as [number, number, number];
    publish(published);
    publish(stale);
    update(stale, { slug: "stale", body: "[2]" });
    for (const state of ["published", "stale", "unpublished"] as const)
      expect(listEntries(db, "", state).map((entry) => entry.slug)).toEqual([state]);
    expect(listEntries(db)).toHaveLength(3);
  });

  it("更新日時の新しい順に並べる", async () => {
    const id = createEntry(db, editor, form());
    createEntry(db, editor, form({ slug: "second" }));
    await new Promise((resolve) => setTimeout(resolve, 5));
    update(id, { name: "changed" });
    expect(listEntries(db).map((entry) => entry.slug)).toEqual(["first", "second"]);
  });
});

describe("公開版", () => {
  it("F-PUB-1, F-PUB-3: 公開したあとの更新は、次に公開するまで配信内容に影響しない", () => {
    const id = createEntry(db, editor, form());
    const savedAt = getEntry(db, id)?.updatedAt;
    expect(publish(id)).toEqual({ version: 1, changed: true });
    expect(lastHistory()).toMatchObject({ operation: "publish", version: 1, actor: "editor" });
    expect(lastHistory()?.changes).toEqual([
      { field: "publishedVersion", before: null, after: "1" },
    ]);
    expect(getEntry(db, id)).toMatchObject({ version: 1, updatedAt: savedAt });

    update(id, { body: "[2]", outputFormat: "minified", outputEnvelope: "on" });
    // F-ENTRY-6: 出力設定だけは、公開を待たずに反映する
    expect(getPublication(db, "first")).toEqual({
      slug: "first",
      version: 1,
      body: '{"a":1}',
      savedAt,
      outputFormat: "minified",
      outputEnvelope: true,
    });
    publish(id);
    expect(getPublication(db, "first")).toMatchObject({ version: 2, body: "[2]" });
  });

  it("F-PUB-2: 非公開にすると取得できず、続けて操作しても履歴を増やさない", () => {
    const id = createEntry(db, editor, form());
    publish(id);
    expect(publish(id).changed).toBe(false);
    expect(unpublishEntry(db, editor, id)).toBe(true);
    expect(getPublication(db, "first")).toBeNull();
    expect(lastHistory()?.operation).toBe("unpublish");
    expect(unpublishEntry(db, editor, id)).toBe(false);
    expect(listHistory(db, {}, 1).total).toBe(3);
  });

  it("F-PUB-4: 見ていないバージョンの公開を、競合として拒否する", () => {
    const id = createEntry(db, editor, form());
    update(id, { body: "[2]" });
    for (const seen of ["1", "3", "", undefined]) {
      const { status, text } = rejection(() => publishEntry(db, editor, id, seen));
      expect(status).toBe(409);
      expect(text).toContain("競合");
    }
    expect(getEntry(db, id)?.publishedVersion).toBeNull();
  });

  it("F-PUB-5: 公開中のエントリを削除すると、削除だけを記録する", () => {
    const id = createEntry(db, editor, form());
    publish(id);
    deleteEntry(db, editor, id);
    expect(getPublication(db, "first")).toBeNull();
    expect(listHistory(db, {}, 1).rows.map((row) => row.operation)).toEqual([
      "delete",
      "publish",
      "create",
    ]);
    // 同じ slug で作り直しても、前の公開版は現れない
    createEntry(db, editor, form());
    expect(getPublication(db, "first")).toBeNull();
    for (const run of [() => publish(id), () => unpublishEntry(db, editor, id)])
      expect(rejection(run).status).toBe(409);
  });
});

describe("履歴と復元", () => {
  it("更新は変わった属性だけの前後を記録する", () => {
    const id = createEntry(db, editor, form());
    update(id, { name: "New", outputEnvelope: "on" });
    expect(lastHistory()).toMatchObject({ actor: "editor", operation: "update", version: 2 });
    expect(lastHistory()?.changes).toEqual([
      { field: "name", before: "Name", after: "New" },
      { field: "outputEnvelope", before: "false", after: "true" },
    ]);
  });

  it("F-PUB-6: 任意の時点に復元しても slug と公開版は変えない", () => {
    const id = createEntry(db, editor, form({ description: "d1", outputEnvelope: "on" }));
    const created = lastHistory()?.id as number;
    update(id, { slug: "renamed", body: "[2]", outputFormat: "minified" });
    publish(id);
    expect(restoreEntry(db, editor, created)).toEqual({ id, version: 3, revived: false });
    expect(getEntry(db, id)).toMatchObject({
      slug: "renamed",
      publishedVersion: 2,
      description: "d1",
      body: '{"a":1}',
      outputFormat: "pretty",
      outputEnvelope: true,
    });
    expect(getPublication(db, "renamed")).toMatchObject({ version: 2, body: "[2]" });
    expect(lastHistory()?.operation).toBe("restore");
  });

  it("削除済みエントリを、続きの版・非公開で復元する", () => {
    const id = createEntry(db, editor, form());
    const createdAt = getEntry(db, id)?.createdAt;
    update(id, { body: "[2]" });
    publish(id);
    deleteEntry(db, editor, id);
    const deleted = lastHistory()?.id as number;
    expect(restoreEntry(db, admin, deleted)).toEqual({ id, version: 3, revived: true });
    expect(getEntry(db, id)).toMatchObject({
      slug: "first",
      body: "[2]",
      publishedVersion: null,
      owner: "admin",
      createdAt,
      updatedBy: "admin",
    });
  });

  it("slug が再利用されていれば削除済みエントリの復元を拒否する", () => {
    const id = createEntry(db, editor, form());
    deleteEntry(db, editor, id);
    const deleted = lastHistory()?.id as number;
    createEntry(db, editor, form());
    expect(rejection(() => restoreEntry(db, editor, deleted))).toMatchObject({ status: 409 });
  });

  it("ユーザーの履歴や存在しない履歴からは復元できない", () => {
    createUser(db, admin, { username: "newbie", password: "12345678", role: "viewer" });
    const userRow = lastHistory()?.id as number;
    expect(rejection(() => restoreEntry(db, editor, userRow)).status).toBe(404);
    expect(rejection(() => restoreEntry(db, editor, 9999)).status).toBe(404);
  });

  it("履歴は更新も削除もできない", () => {
    createEntry(db, editor, form());
    for (const sql of [
      "UPDATE history SET actor = 'x'",
      "DELETE FROM history",
      "UPDATE history_changes SET after = 'x'",
      "DELETE FROM history_changes",
    ])
      expect(() => db.exec(sql)).toThrow("append-only");
  });

  it("種別・対象・操作者・エントリで絞り込める", () => {
    const id = createEntry(db, editor, form());
    createEntry(db, admin, form({ slug: "second" }));
    createUser(db, admin, { username: "firstborn", password: "12345678", role: "viewer" });
    const total = (filter: object) => listHistory(db, filter, 1).total;
    expect(total({})).toBe(3);
    expect(total({ targetType: "user" })).toBe(1);
    expect(total({ target: "FIRST" })).toBe(2);
    expect(total({ target: "first", targetType: "entry" })).toBe(1);
    expect(total({ actor: "admin" })).toBe(2);
    expect(total({ entryId: id })).toBe(1);
  });

  it("でたらめな操作列のあとも、履歴の再生結果が現在の状態と一致する", () => {
    // 再現できるよう、乱数は固定の種から作る
    let seed = 20261222;
    const random = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return Math.floor((seed / 2147483648) * n);
    };
    const ids = new Set<number>();
    const done: Record<string, number> = {};
    const tryRun = (label: string, run: () => unknown) => {
      try {
        run();
        done[label] = (done[label] ?? 0) + 1;
      } catch (error) {
        if (!(error instanceof Rejected)) throw error;
      }
    };
    const input = () => ({
      name: `n${random(5)}`,
      slug: `s${random(9)}`,
      description: "d".repeat(random(3)),
      body: JSON.stringify([random(9)]),
      outputFormat: random(2) ? "pretty" : "minified",
      outputEnvelope: random(2) ? "on" : undefined,
    });
    for (let step = 0; step < 700; step++) {
      const id = [...ids][random(ids.size)] ?? 0;
      const kind = random(13);
      if (kind < 2) tryRun("create", () => ids.add(createEntry(db, editor, input())));
      else if (kind < 6)
        tryRun("update", () => updateEntry(db, admin, id, { ...input(), version: versionOf(id) }));
      else if (kind < 7) tryRun("delete", () => deleteEntry(db, editor, id));
      else if (kind < 9)
        tryRun("publish", () => {
          if (!publish(id).changed) throw new Rejected(409, "変更なし");
        });
      else if (kind < 10)
        tryRun("unpublish", () => {
          if (!unpublishEntry(db, editor, id)) throw new Rejected(409, "変更なし");
        });
      else
        tryRun("restore", () => restoreEntry(db, editor, 1 + random(listHistory(db, {}, 1).total)));
    }
    for (const label of ["create", "update", "delete", "restore", "publish", "unpublish"])
      expect(done[label], label).toBeGreaterThan(10);
    expect(integrityProblems(db)).toEqual([]);
  });
});

describe("トランザクション", () => {
  it("N-1: 履歴を書けなければ、本体の変更も残さない", () => {
    const id = createEntry(db, editor, form());
    db.exec(`CREATE TRIGGER broken BEFORE INSERT ON history_changes
      BEGIN SELECT RAISE(ABORT, 'disk full'); END`);
    expect(() => createEntry(db, editor, form({ slug: "second" }))).toThrow("disk full");
    expect(() => update(id, { name: "changed" })).toThrow("disk full");
    expect(() => deleteEntry(db, editor, id)).toThrow("disk full");
    expect(() => publish(id)).toThrow("disk full");
    expect(listEntries(db).map((entry) => [entry.name, entry.version])).toEqual([["Name", 1]]);
    expect(listHistory(db, {}, 1).total).toBe(1);
  });
});

describe("権限", () => {
  it("viewer のエントリ操作と、editor のユーザー操作を拒否する", () => {
    const id = createEntry(db, editor, form());
    const row = lastHistory()?.id as number;
    const denied = [
      () => createEntry(db, viewer, form({ slug: "x" })),
      () => updateEntry(db, viewer, id, form({ version: "1", name: "x" })),
      () => deleteEntry(db, viewer, id),
      () => publishEntry(db, viewer, id, "1"),
      () => unpublishEntry(db, viewer, id),
      () => restoreEntry(db, viewer, row),
      () => createUser(db, editor, { username: "abc", password: "12345678", role: "admin" }),
      () => updateUser(db, editor, "viewer", { role: "admin", active: "on", revision: "1" }),
    ];
    for (const run of denied) expect(rejection(run).status).toBe(403);
    expect(listHistory(db, {}, 1).total).toBe(1);
  });

  it("無効化された操作者を拒否する", () => {
    updateUser(db, admin, "editor", { role: "editor", revision: "1" });
    expect(rejection(() => createEntry(db, editor, form())).status).toBe(401);
  });
});

describe("ユーザー", () => {
  it("作成・重複の拒否・初期ユーザー", () => {
    expect(listUsers(db).map((user) => user.username)).toEqual(["admin", "editor", "viewer"]);
    const input = { username: "abc", password: "12345678", role: "editor", active: "on" };
    createUser(db, admin, input);
    expect(rejection(() => createUser(db, admin, input)).status).toBe(409);
    expect(JSON.stringify(listHistory(db, {}, 1))).not.toContain("12345678");
  });

  it("1 回の保存で変えた項目を、それぞれ記録する。パスワードの値は残さない", () => {
    updateUser(db, admin, "viewer", { role: "editor", password: "new-secret-1", revision: "1" });
    const rows = listHistory(db, {}, 1).rows;
    expect(rows.map((row) => row.operation).sort()).toEqual(["active", "password", "role"]);
    expect(JSON.stringify(rows)).not.toContain("new-secret-1");
  });

  it("自分自身と最後の admin の降格・無効化を、理由つきで拒否する", () => {
    for (const change of [{ role: "editor", active: "on" }, { role: "admin" }]) {
      const { text } = rejection(() =>
        updateUser(db, admin, "admin", { ...change, revision: "1" }),
      );
      expect(text).toContain("自分自身");
      expect(text).toContain("0 人");
    }
    expect(
      updateUser(db, admin, "admin", {
        role: "admin",
        active: "on",
        password: "changed-1",
        revision: "1",
      }),
    ).toBe(true);
  });

  it("admin 同士が互いを無効化・降格しても、有効な admin が残る", () => {
    createUser(db, admin, { username: "boss", password: "12345678", role: "admin", active: "on" });
    updateUser(db, admin, "boss", { role: "admin", revision: "1" });
    expect(
      rejection(() => updateUser(db, idOf("boss"), "admin", { role: "admin", revision: "1" }))
        .status,
    ).toBe(401);
    expect(listUsers(db).filter((user) => user.role === "admin" && user.active)).toHaveLength(1);
  });

  it("古い画面からの保存を拒否する", () => {
    updateUser(db, admin, "viewer", { role: "editor", active: "on", revision: "1" });
    expect(
      rejection(() =>
        updateUser(db, admin, "viewer", { role: "viewer", active: "on", revision: "1" }),
      ).text,
    ).toContain("先に");
  });
});

describe("セッション", () => {
  it("誤り・無効・未入力を拒否し、理由を分ける", () => {
    expect(rejection(() => logIn(db, "admin", "wrong")).status).toBe(401);
    expect(rejection(() => logIn(db, "nobody", "wrong")).status).toBe(401);
    expect(rejection(() => logIn(db, "", "")).status).toBe(400);
    updateUser(db, admin, "viewer", { role: "viewer", revision: "1" });
    expect(rejection(() => logIn(db, "viewer", "viewer1234")).text).toContain("無効化");
  });

  it("ログアウト・無効化・パスワード変更で使えなくなる", () => {
    const first = logIn(db, "viewer", "viewer1234");
    expect(findSessionUser(db, first)?.username).toBe("viewer");
    logOut(db, first);
    expect(findSessionUser(db, first)).toBeNull();

    const second = logIn(db, "viewer", "viewer1234");
    updateUser(db, admin, "viewer", {
      role: "viewer",
      active: "on",
      password: "changed-1",
      revision: "1",
    });
    expect(findSessionUser(db, second)).toBeNull();

    const third = logIn(db, "viewer", "changed-1");
    updateUser(db, admin, "viewer", { role: "viewer", revision: "2" });
    updateUser(db, admin, "viewer", { role: "viewer", active: "on", revision: "3" });
    expect(findSessionUser(db, third)).toBeNull();
  });
});
