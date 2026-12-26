import type { DatabaseSync } from "node:sqlite";
import type { Operation, TargetType } from "~/lib/model";

export type Change = { field: string; before: string | null; after: string | null };

export type HistoryRow = {
  id: number;
  at: string;
  actor: string;
  targetType: TargetType;
  targetId: number;
  target: string;
  operation: Operation;
  version: number | null;
};

export type HistoryFilter = {
  targetType?: string;
  target?: string;
  actor?: string;
  entryId?: number;
};

const COLUMNS = `h.id, h.at, h.actor, h.target_type AS targetType, h.target_id AS targetId,
  h.target, h.operation, h.version`;

/** 変更本体と同じトランザクションの中で呼ぶこと。 */
export function record(db: DatabaseSync, row: Omit<HistoryRow, "id">, changes: Change[]): number {
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO history (at, actor, target_type, target_id, target, operation, version)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(row.at, row.actor, row.targetType, row.targetId, row.target, row.operation, row.version);
  const insert = db.prepare(
    "INSERT INTO history_changes (history_id, field, before, after) VALUES (?, ?, ?, ?)",
  );
  for (const { field, before, after } of changes) insert.run(lastInsertRowid, field, before, after);
  return Number(lastInsertRowid);
}

type Values = Record<string, string | null>;

/** 値が変わった属性だけを返す。作成は before、削除は after を null にする。属性の null は「値がない」。 */
export function diff(before: Values | null, after: Values | null): Change[] {
  return Object.keys(after ?? before ?? {})
    .map((field) => ({ field, before: before?.[field] ?? null, after: after?.[field] ?? null }))
    .filter((change) => change.before !== change.after);
}

export const PAGE_SIZE = 50;
const PREVIEW = 80;

export function listHistory(db: DatabaseSync, filter: HistoryFilter, page: number) {
  const where: string[] = ["1"];
  const params: (string | number)[] = [];
  const add = (condition: string, value: string | number | undefined) => {
    if (value === undefined || value === "") return;
    where.push(condition);
    params.push(value);
  };
  add("h.target_type = ?", filter.targetType);
  add("instr(h.target, lower(?)) > 0", filter.target);
  add("h.actor = ?", filter.actor);
  add("h.target_type = 'entry' AND h.target_id = ?", filter.entryId);

  const condition = where.join(" AND ");
  const total = db.prepare(`SELECT count(*) AS n FROM history h WHERE ${condition}`).get(...params)
    ?.n as number;
  const rows = db
    .prepare(
      `SELECT ${COLUMNS} FROM history h WHERE ${condition} ORDER BY h.id DESC LIMIT ? OFFSET ?`,
    )
    .all(...params, PAGE_SIZE, (page - 1) * PAGE_SIZE) as HistoryRow[];
  // 本文は 1 件で最大 1 MB あるため、一覧には先頭だけを出す
  const preview = db.prepare(
    `SELECT field, substr(before, 1, ${PREVIEW + 1}) AS before, substr(after, 1, ${PREVIEW + 1}) AS after
     FROM history_changes WHERE history_id = ? ORDER BY rowid`,
  );
  const shorten = (value: string | null) =>
    value !== null && value.length > PREVIEW ? `${value.slice(0, PREVIEW)}…` : value;
  return {
    total,
    pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    rows: rows.map((row) => ({
      ...row,
      changes: (preview.all(row.id) as Change[]).map((change) => ({
        field: change.field,
        before: shorten(change.before),
        after: shorten(change.after),
      })),
    })),
  };
}

export function listActors(db: DatabaseSync): string[] {
  return db
    .prepare("SELECT DISTINCT actor FROM history ORDER BY actor")
    .all()
    .map((row) => row.actor as string);
}

export function getHistory(
  db: DatabaseSync,
  id: number,
): (HistoryRow & { changes: Change[] }) | null {
  const row = db.prepare(`SELECT ${COLUMNS} FROM history h WHERE h.id = ?`).get(id);
  if (!row) return null;
  const changes = db
    .prepare("SELECT field, before, after FROM history_changes WHERE history_id = ? ORDER BY rowid")
    .all(id) as Change[];
  return { ...(row as HistoryRow), changes };
}

/**
 * 履歴をその行まで古い順に適用した結果の、属性 1 つの値。
 * 全行を読むと本文の量だけ遅くなるので、最後にその属性を書いた行を直接引く。
 */
export function valueAt(db: DatabaseSync, row: HistoryRow, field: string): string {
  // 削除の行からは、削除される直前の内容を取り出す
  const limit = row.operation === "delete" ? row.id - 1 : row.id;
  const found = db
    .prepare(
      `SELECT c.after FROM history h JOIN history_changes c ON c.history_id = h.id AND c.field = ?
       WHERE h.target_type = ? AND h.target_id = ? AND h.id <= ? ORDER BY h.id DESC LIMIT 1`,
    )
    .get(field, row.targetType, row.targetId, limit);
  if (typeof found?.after !== "string")
    throw new Error(`履歴 ${row.id} から ${field} を再現できません`);
  return found.after;
}
