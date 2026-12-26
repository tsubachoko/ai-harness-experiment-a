import type { DatabaseSync } from "node:sqlite";
import { hasRole, type Role, type User } from "~/lib/model";
import { type RawForm, validateUser } from "~/lib/validate";
import { transaction } from "./db.server";
import { Rejected } from "./errors.server";
import { diff, record } from "./history.server";
import { hashPassword } from "./password.server";

export type UserRecord = User & { createdAt: string; revision: number };

const COLUMNS = "id, username, role, active, created_at AS createdAt, revision";
const toUser = (row: Record<string, unknown>) =>
  ({ ...row, active: row.active === 1 }) as UserRecord;

export function listUsers(db: DatabaseSync): UserRecord[] {
  return db.prepare(`SELECT ${COLUMNS} FROM users ORDER BY username`).all().map(toUser);
}

/** エントリの担当者に指定できるユーザー名。 */
export function listAssignees(db: DatabaseSync): string[] {
  return db
    .prepare(
      "SELECT username FROM users WHERE active = 1 AND role IN ('admin', 'editor') ORDER BY username",
    )
    .all()
    .map((row) => row.username as string);
}

export function getUser(db: DatabaseSync, username: string): UserRecord | null {
  const row = db.prepare(`SELECT ${COLUMNS} FROM users WHERE username = ?`).get(username);
  return row ? toUser(row) : null;
}

/**
 * 操作者がいまも有効で、必要なロールを持つことを確かめる。
 * リクエストの受付から実行までの間に無効化・降格されることがあるので、
 * すべての変更操作がトランザクションの中で呼ぶ。
 */
export function authorize(db: DatabaseSync, actorId: number, required: Role): User {
  const row = db.prepare(`SELECT ${COLUMNS} FROM users WHERE id = ?`).get(actorId);
  const actor = row && toUser(row);
  if (!actor?.active) throw new Rejected(401, "ログインし直してください");
  if (!hasRole(actor, required)) throw new Rejected(403, "この操作を行う権限がありません");
  return actor;
}

export function createUser(db: DatabaseSync, actorId: number, raw: RawForm): string {
  return transaction(db, () => {
    const actor = authorize(db, actorId, "admin");
    const { value, issues } = validateUser(raw, "create");
    if (issues) throw new Rejected(400, issues);
    const { username, password, role, active } = value;
    if (getUser(db, username))
      throw new Rejected(409, [
        { field: "username", message: `「${username}」は既に使われています` },
      ]);
    const at = new Date().toISOString();
    const { lastInsertRowid } = db
      .prepare(
        "INSERT INTO users (username, password_hash, role, active, created_at) VALUES (?, ?, ?, ?, ?)",
      )
      .run(username, hashPassword(password), role, Number(active), at);
    record(
      db,
      {
        at,
        actor: actor.username,
        targetType: "user",
        targetId: Number(lastInsertRowid),
        target: username,
        operation: "create",
        version: null,
      },
      diff(null, { username, role, active: String(active) }),
    );
    return username;
  });
}

/** 変更があったかどうかを返す。 */
export function updateUser(
  db: DatabaseSync,
  actorId: number,
  username: string,
  raw: RawForm,
  sessionToKeep?: string,
): boolean {
  return transaction(db, () => {
    const actor = authorize(db, actorId, "admin");
    const { value, issues } = validateUser(raw, "update");
    if (issues) throw new Rejected(400, issues);
    const user = getUser(db, username);
    if (!user) throw new Rejected(404, "ユーザーが見つかりません");
    if (raw.revision !== String(user.revision))
      throw new Rejected(
        409,
        "他の管理者が先にこのユーザーを更新したため、保存しませんでした。最新の内容を読み込んでやり直してください",
      );

    const roleChanged = value.role !== user.role;
    const activeChanged = value.active !== user.active;
    const passwordChanged = value.password !== "";
    if (!roleChanged && !activeChanged && !passwordChanged) return false;

    const reasons: string[] = [];
    if (user.id === actor.id && (roleChanged || activeChanged))
      reasons.push("自分自身のロール変更と無効化はできません");
    const losesAdmin = user.active && user.role === "admin" && (roleChanged || activeChanged);
    if (losesAdmin && countActiveAdmins(db) === 1)
      reasons.push("有効な admin が 0 人になるため、最後の admin のロール変更と無効化はできません");
    if (reasons.length > 0)
      throw new Rejected(
        409,
        reasons.map((message) => ({ message })),
      );

    db.prepare("UPDATE users SET role = ?, active = ?, revision = revision + 1 WHERE id = ?").run(
      value.role,
      Number(value.active),
      user.id,
    );
    if (passwordChanged)
      db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(
        hashPassword(value.password),
        user.id,
      );
    if (passwordChanged || !value.active)
      db.prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?").run(
        user.id,
        sessionToKeep ?? "",
      );

    const row = {
      at: new Date().toISOString(),
      actor: actor.username,
      targetType: "user",
      targetId: user.id,
      target: username,
      version: null,
    } as const;
    if (roleChanged)
      record(db, { ...row, operation: "role" }, diff({ role: user.role }, { role: value.role }));
    if (activeChanged)
      record(
        db,
        { ...row, operation: "active" },
        diff({ active: String(user.active) }, { active: String(value.active) }),
      );
    if (passwordChanged) record(db, { ...row, operation: "password" }, []);
    return true;
  });
}

function countActiveAdmins(db: DatabaseSync): number {
  return db.prepare("SELECT count(*) AS n FROM users WHERE role = 'admin' AND active = 1").get()
    ?.n as number;
}
