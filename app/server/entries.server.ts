import type { DatabaseSync } from "node:sqlite";
import {
  type Entry,
  type EntryContent,
  type OutputFormat,
  type PublicState,
  publicState,
} from "~/lib/model";
import { type RawForm, validateEntry } from "~/lib/validate";
import { transaction } from "./db.server";
import { Rejected } from "./errors.server";
import { diff, getHistory, record, valueAt } from "./history.server";
import { authorize } from "./users.server";

export type EntrySummary = Omit<
  Entry,
  "description" | "body" | "outputFormat" | "outputEnvelope" | "createdAt"
>;

const FROM = "FROM entries e LEFT JOIN publications p ON p.entry_id = e.id";
const SUMMARY = `e.id, e.name, e.slug, e.owner, e.version, p.version AS publishedVersion,
  e.updated_at AS updatedAt, e.updated_by AS updatedBy`;
const FULL = `${SUMMARY}, e.description, e.body, e.output_format AS outputFormat,
  e.output_envelope AS outputEnvelope, e.created_at AS createdAt`;

export function listEntries(db: DatabaseSync, query = "", state: PublicState | "all" = "all") {
  const needle = query.trim().toLowerCase();
  // SQLite の LIKE は ASCII しか大文字小文字を同一視しないので、名前の照合は JS で行う
  return (
    db
      .prepare(`SELECT ${SUMMARY} ${FROM} ORDER BY e.updated_at DESC, e.id DESC`)
      .all() as EntrySummary[]
  )
    .map((entry) => ({ ...entry, state: publicState(entry) }))
    .filter(
      (entry) =>
        (state === "all" || entry.state === state) &&
        (entry.name.toLowerCase().includes(needle) || entry.slug.includes(needle)),
    );
}

export function countEntries(db: DatabaseSync): number {
  return db.prepare("SELECT count(*) AS n FROM entries").get()?.n as number;
}

export function getEntry(db: DatabaseSync, id: number): Entry | null {
  const row = db.prepare(`SELECT ${FULL} ${FROM} WHERE e.id = ?`).get(id);
  return row ? ({ ...row, outputEnvelope: row.outputEnvelope === 1 } as Entry) : null;
}

export type Publication = Pick<
  EntryContent,
  "slug" | "body" | "outputFormat" | "outputEnvelope"
> & {
  version: number;
  savedAt: string;
};

/** 公開エンドポイントが返すもの。本文と版は公開した時点、slug と出力設定は現在の値。 */
export function getPublication(db: DatabaseSync, slug: string): Publication | null {
  const row = db
    .prepare(
      `SELECT e.slug, e.output_format AS outputFormat, e.output_envelope AS outputEnvelope,
         p.version, p.body, p.saved_at AS savedAt
       FROM entries e JOIN publications p ON p.entry_id = e.id WHERE e.slug = ?`,
    )
    .get(slug);
  return row ? ({ ...row, outputEnvelope: row.outputEnvelope === 1 } as Publication) : null;
}

type Recorded = EntryContent & Pick<Entry, "owner" | "publishedVersion">;

/** 履歴に残す文字列表現。 */
const encode = (entry: Recorded) => ({
  name: entry.name,
  slug: entry.slug,
  description: entry.description,
  body: entry.body,
  outputFormat: entry.outputFormat,
  outputEnvelope: String(entry.outputEnvelope),
  publishedVersion: entry.publishedVersion === null ? null : String(entry.publishedVersion),
  owner: entry.owner,
});

function assertSlugFree(db: DatabaseSync, slug: string, exceptId: number) {
  const other = db.prepare("SELECT 1 FROM entries WHERE slug = ? AND id <> ?").get(slug, exceptId);
  if (other)
    throw new Rejected(409, [
      { field: "slug", message: `「${slug}」は他のエントリで使われています` },
    ]);
}

function validated(raw: RawForm): EntryContent {
  const { value, issues } = validateEntry(raw);
  if (issues) throw new Rejected(400, issues);
  return value;
}

function insert(
  db: DatabaseSync,
  entry: Omit<Entry, "id" | "publishedVersion"> & { id: number | null },
): number {
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO entries (id, name, slug, description, body, owner, output_format,
         output_envelope, version, created_at, updated_at, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      entry.id,
      entry.name,
      entry.slug,
      entry.description,
      entry.body,
      entry.owner,
      entry.outputFormat,
      Number(entry.outputEnvelope),
      entry.version,
      entry.createdAt,
      entry.updatedAt,
      entry.updatedBy,
    );
  return Number(lastInsertRowid);
}

/** 現在の内容を置き換え、次のバージョンと履歴を書く。 */
function replace(
  db: DatabaseSync,
  current: Entry,
  next: EntryContent,
  actor: string,
  operation: "update" | "restore",
): number {
  const version = current.version + 1;
  const at = new Date().toISOString();
  db.prepare(
    `UPDATE entries SET name = ?, slug = ?, description = ?, body = ?, output_format = ?,
       output_envelope = ?, version = ?, updated_at = ?, updated_by = ? WHERE id = ?`,
  ).run(
    next.name,
    next.slug,
    next.description,
    next.body,
    next.outputFormat,
    Number(next.outputEnvelope),
    version,
    at,
    actor,
    current.id,
  );
  record(
    db,
    { at, actor, targetType: "entry", targetId: current.id, target: next.slug, operation, version },
    diff(encode(current), encode({ ...current, ...next })),
  );
  return version;
}

export function createEntry(db: DatabaseSync, actorId: number, raw: RawForm): number {
  return transaction(db, () => {
    const actor = authorize(db, actorId, "editor").username;
    const content = validated(raw);
    assertSlugFree(db, content.slug, 0);
    const at = new Date().toISOString();
    const system = { owner: actor, version: 1, createdAt: at, updatedAt: at, updatedBy: actor };
    const id = insert(db, { id: null, ...content, ...system });
    record(
      db,
      {
        at,
        actor,
        targetType: "entry",
        targetId: id,
        target: content.slug,
        operation: "create",
        version: 1,
      },
      diff(null, encode({ ...content, owner: actor, publishedVersion: null })),
    );
    return id;
  });
}

const GONE = "このエントリは既に削除されています。変更履歴から復元できます";

function existing(db: DatabaseSync, id: number): Entry {
  const entry = getEntry(db, id);
  if (!entry) throw new Rejected(409, GONE);
  return entry;
}

/** 画面を開いたあとに他者が保存していたら断る。seen は画面が読み込んだ時点のバージョン。 */
function assertSeen(current: Entry, seen: string | undefined, lost: string) {
  if (seen !== String(current.version))
    throw new Rejected(
      409,
      `競合: ${current.updatedBy} が先に更新したため、${lost}（画面を開いた時はバージョン ${seen || "不明"}、現在はバージョン ${current.version}）`,
    );
}

/** 変更があったかどうかを返す。raw.version は編集を始めた時点のバージョン。 */
export function updateEntry(db: DatabaseSync, actorId: number, id: number, raw: RawForm): boolean {
  return transaction(db, () => {
    const actor = authorize(db, actorId, "editor").username;
    const current = existing(db, id);
    assertSeen(
      current,
      raw.version,
      "保存しませんでした。入力内容を控えてから、最新の内容を読み込んでやり直してください",
    );
    const next = validated(raw);
    assertSlugFree(db, next.slug, id);
    if (diff(encode(current), encode({ ...current, ...next })).length === 0) return false;
    replace(db, current, next, actor, "update");
    return true;
  });
}

export function deleteEntry(db: DatabaseSync, actorId: number, id: number): string {
  return transaction(db, () => {
    const actor = authorize(db, actorId, "editor").username;
    const current = existing(db, id);
    // 公開版は外部キーの CASCADE で一緒に消える
    db.prepare("DELETE FROM entries WHERE id = ?").run(id);
    record(
      db,
      {
        at: new Date().toISOString(),
        actor,
        targetType: "entry",
        targetId: id,
        target: current.slug,
        operation: "delete",
        version: current.version,
      },
      diff(encode(current), null),
    );
    return current.slug;
  });
}

/** 公開状態だけの変更。version・updatedAt・updatedBy は変えない。 */
function recordPublication(
  db: DatabaseSync,
  current: Entry,
  actor: string,
  publishedVersion: number | null,
): number {
  return record(
    db,
    {
      at: new Date().toISOString(),
      actor,
      targetType: "entry",
      targetId: current.id,
      target: current.slug,
      operation: publishedVersion === null ? "unpublish" : "publish",
      version: current.version,
    },
    diff(encode(current), encode({ ...current, publishedVersion })),
  );
}

/** 保存済みの最新の内容を公開版にする。seen は画面が読み込んだ時点のバージョン。 */
export function publishEntry(
  db: DatabaseSync,
  actorId: number,
  id: number,
  seen: string | undefined,
): { version: number; changed: boolean } {
  return transaction(db, () => {
    const actor = authorize(db, actorId, "editor").username;
    const current = existing(db, id);
    assertSeen(
      current,
      seen,
      "公開しませんでした。最新の内容を読み込み、確かめてから公開してください",
    );
    const { version } = current;
    if (current.publishedVersion === version) return { version, changed: false };
    const historyId = recordPublication(db, current, actor, version);
    db.prepare(
      `INSERT OR REPLACE INTO publications (entry_id, version, body, saved_at, history_id)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(id, version, current.body, current.updatedAt, historyId);
    return { version, changed: true };
  });
}

/** 変更があったかどうかを返す。 */
export function unpublishEntry(db: DatabaseSync, actorId: number, id: number): boolean {
  return transaction(db, () => {
    const actor = authorize(db, actorId, "editor").username;
    const current = existing(db, id);
    if (current.publishedVersion === null) return false;
    recordPublication(db, current, actor, null);
    db.prepare("DELETE FROM publications WHERE entry_id = ?").run(id);
    return true;
  });
}

/** 履歴の 1 行が示す時点の内容を、新しいバージョンとして保存する。 */
export function restoreEntry(db: DatabaseSync, actorId: number, historyId: number) {
  return transaction(db, () => {
    const actor = authorize(db, actorId, "editor").username;
    const row = getHistory(db, historyId);
    if (row?.targetType !== "entry") throw new Rejected(404, "復元できる履歴が見つかりません");
    const id = row.targetId;
    const content = {
      name: valueAt(db, row, "name"),
      description: valueAt(db, row, "description"),
      body: valueAt(db, row, "body"),
      outputFormat: valueAt(db, row, "outputFormat") as OutputFormat,
      outputEnvelope: valueAt(db, row, "outputEnvelope") === "true",
    };

    const current = getEntry(db, id);
    if (current) {
      const version = replace(db, current, { ...current, ...content }, actor, "restore");
      return { id, version, revived: false };
    }

    // 削除済み: 最後の行は必ず削除の記録で、そのときの slug とバージョンを引き継ぐ
    const ends = db
      .prepare(
        `SELECT min(id) AS first, max(id) AS last FROM history
         WHERE target_type = 'entry' AND target_id = ?`,
      )
      .get(id) as { first: number; last: number };
    const first = getHistory(db, ends.first);
    const last = getHistory(db, ends.last);
    if (!first || last?.operation !== "delete" || last.version === null)
      throw new Error(`エントリ ${id} の履歴が不完全です`);
    const slug = last.target;
    if (db.prepare("SELECT 1 FROM entries WHERE slug = ?").get(slug))
      throw new Rejected(
        409,
        `slug「${slug}」は別のエントリで再利用されているため、削除済みのエントリを復元できません`,
      );
    const at = new Date().toISOString();
    const version = last.version + 1;
    const revived = { ...content, slug, owner: actor };
    insert(db, { id, ...revived, version, createdAt: first.at, updatedAt: at, updatedBy: actor });
    record(
      db,
      { at, actor, targetType: "entry", targetId: id, target: slug, operation: "restore", version },
      diff(null, encode({ ...revived, publishedVersion: null })),
    );
    return { id, version, revived: true };
  });
}
