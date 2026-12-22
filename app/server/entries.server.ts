import type { DatabaseSync } from "node:sqlite";
import type { Entry, EntryContent, OutputFormat } from "~/lib/model";
import { type RawForm, validateEntry } from "~/lib/validate";
import { transaction } from "./db.server";
import { Rejected } from "./errors.server";
import { diff, getHistory, record, valueAt } from "./history.server";
import { authorize } from "./users.server";

export type EntrySummary = Omit<
  Entry,
  "description" | "body" | "outputFormat" | "outputEnvelope" | "createdAt"
>;

const SUMMARY =
  "id, name, slug, published, version, updated_at AS updatedAt, updated_by AS updatedBy";
const FULL = `${SUMMARY}, description, body, output_format AS outputFormat,
  output_envelope AS outputEnvelope, created_at AS createdAt`;

function toEntry(row: Record<string, unknown>): Entry {
  return {
    ...row,
    published: row.published === 1,
    outputEnvelope: row.outputEnvelope === 1,
  } as Entry;
}

export type Visibility = "all" | "published" | "unpublished";

export function listEntries(db: DatabaseSync, query = "", visibility: Visibility = "all") {
  const needle = query.trim().toLowerCase();
  // SQLite の LIKE は ASCII しか大文字小文字を同一視しないので、名前の照合は JS で行う
  return db
    .prepare(`SELECT ${SUMMARY} FROM entries ORDER BY updated_at DESC, id DESC`)
    .all()
    .map((row) => ({ ...row, published: row.published === 1 }) as EntrySummary)
    .filter(
      (entry) =>
        (visibility === "all" || entry.published === (visibility === "published")) &&
        (entry.name.toLowerCase().includes(needle) || entry.slug.includes(needle)),
    );
}

export function countEntries(db: DatabaseSync): number {
  return db.prepare("SELECT count(*) AS n FROM entries").get()?.n as number;
}

export function getEntry(db: DatabaseSync, id: number): Entry | null {
  const row = db.prepare(`SELECT ${FULL} FROM entries WHERE id = ?`).get(id);
  return row ? toEntry(row) : null;
}

export function getPublishedEntry(db: DatabaseSync, slug: string): Entry | null {
  const row = db.prepare(`SELECT ${FULL} FROM entries WHERE slug = ? AND published = 1`).get(slug);
  return row ? toEntry(row) : null;
}

/** 履歴に残す文字列表現。 */
const encode = (content: EntryContent) => ({
  name: content.name,
  slug: content.slug,
  description: content.description,
  body: content.body,
  published: String(content.published),
  outputFormat: content.outputFormat,
  outputEnvelope: String(content.outputEnvelope),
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

function insert(db: DatabaseSync, entry: Omit<Entry, "id"> & { id: number | null }): number {
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO entries (id, name, slug, description, body, published, output_format,
         output_envelope, version, created_at, updated_at, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      entry.id,
      entry.name,
      entry.slug,
      entry.description,
      entry.body,
      Number(entry.published),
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
    `UPDATE entries SET name = ?, slug = ?, description = ?, body = ?, published = ?,
       output_format = ?, output_envelope = ?, version = ?, updated_at = ?, updated_by = ?
     WHERE id = ?`,
  ).run(
    next.name,
    next.slug,
    next.description,
    next.body,
    Number(next.published),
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
    diff(encode(current), encode(next)),
  );
  return version;
}

export function createEntry(db: DatabaseSync, actorId: number, raw: RawForm): number {
  return transaction(db, () => {
    const actor = authorize(db, actorId, "editor").username;
    const content = validated(raw);
    assertSlugFree(db, content.slug, 0);
    const at = new Date().toISOString();
    const system = { version: 1, createdAt: at, updatedAt: at, updatedBy: actor };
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
      diff(null, encode(content)),
    );
    return id;
  });
}

const GONE = "このエントリは既に削除されています。変更履歴から復元できます";

/** 変更があったかどうかを返す。raw.version は編集を始めた時点のバージョン。 */
export function updateEntry(db: DatabaseSync, actorId: number, id: number, raw: RawForm): boolean {
  return transaction(db, () => {
    const actor = authorize(db, actorId, "editor").username;
    const current = getEntry(db, id);
    if (!current) throw new Rejected(409, GONE);
    if (raw.version !== String(current.version))
      throw new Rejected(
        409,
        `競合: 編集中に ${current.updatedBy} が先に更新したため、保存しませんでした（編集開始時はバージョン ${raw.version || "不明"}、現在はバージョン ${current.version}）。入力内容を控えてから、最新の内容を読み込んでやり直してください`,
      );
    const next = validated(raw);
    assertSlugFree(db, next.slug, id);
    if (diff(encode(current), encode(next)).length === 0) return false;
    replace(db, current, next, actor, "update");
    return true;
  });
}

export function deleteEntry(db: DatabaseSync, actorId: number, id: number): string {
  return transaction(db, () => {
    const actor = authorize(db, actorId, "editor").username;
    const current = getEntry(db, id);
    if (!current) throw new Rejected(409, GONE);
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
    const revived = { ...content, slug, published: false };
    insert(db, { id, ...revived, version, createdAt: first.at, updatedAt: at, updatedBy: actor });
    record(
      db,
      { at, actor, targetType: "entry", targetId: id, target: slug, operation: "restore", version },
      diff(null, encode(revived)),
    );
    return { id, version, revived: true };
  });
}
