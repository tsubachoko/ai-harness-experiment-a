import { createHash, randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { User } from "~/lib/model";
import { transaction } from "./db.server";
import { Rejected } from "./errors.server";
import { verifyPassword } from "./password.server";

const LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const oldest = () => new Date(Date.now() - LIFETIME_MS).toISOString();

/** 認証に成功したらセッションのトークンを返す。 */
export function logIn(db: DatabaseSync, username: string, password: string): string {
  if (username === "" || password === "")
    throw new Rejected(400, "ユーザー名とパスワードを入力してください");
  return transaction(db, () => {
    const user = db
      .prepare("SELECT id, password_hash AS hash, active FROM users WHERE username = ?")
      .get(username) as { id: number; hash: string; active: number } | undefined;
    if (!user || !verifyPassword(password, user.hash))
      throw new Rejected(401, "ユーザー名またはパスワードが正しくありません");
    if (!user.active)
      throw new Rejected(403, "このユーザーは無効化されているため、ログインできません");
    const token = randomBytes(32).toString("base64url");
    db.prepare("DELETE FROM sessions WHERE created_at < ?").run(oldest());
    db.prepare("INSERT INTO sessions (token_hash, user_id, created_at) VALUES (?, ?, ?)").run(
      hashToken(token),
      user.id,
      new Date().toISOString(),
    );
    return token;
  });
}

export function logOut(db: DatabaseSync, token: string): void {
  db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(token));
}

export function findSessionUser(db: DatabaseSync, token: string): User | null {
  const row = db
    .prepare(
      `SELECT u.id, u.username, u.role FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.created_at >= ? AND u.active = 1`,
    )
    .get(hashToken(token), oldest());
  return row ? ({ ...row, active: true } as User) : null;
}
