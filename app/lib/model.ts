export const ROLES = ["admin", "editor", "viewer"] as const;
export type Role = (typeof ROLES)[number];

export const OUTPUT_FORMATS = ["pretty", "minified"] as const;
export type OutputFormat = (typeof OUTPUT_FORMATS)[number];

export type EntryContent = {
  name: string;
  slug: string;
  description: string;
  body: string;
  outputFormat: OutputFormat;
  outputEnvelope: boolean;
};

export type Entry = EntryContent & {
  id: number;
  version: number;
  /** 公開版のバージョン。null は非公開。 */
  publishedVersion: number | null;
  /** 担当者のユーザー名。 */
  owner: string;
  createdAt: string;
  /** version を保存した日時と人。公開・非公開・担当者変更では変わらない。 */
  updatedAt: string;
  updatedBy: string;
};

export const PUBLIC_STATES = ["published", "unpublished", "stale"] as const;
export type PublicState = (typeof PUBLIC_STATES)[number];

export const PUBLIC_STATE_LABELS: Record<PublicState, string> = {
  published: "公開中",
  unpublished: "非公開",
  stale: "未公開の変更あり",
};

export function publicState(entry: Pick<Entry, "version" | "publishedVersion">): PublicState {
  if (entry.publishedVersion === null) return "unpublished";
  return entry.publishedVersion === entry.version ? "published" : "stale";
}

export type User = { id: number; username: string; role: Role; active: boolean };
export type Actor = Pick<User, "username" | "role">;

export type TargetType = "entry" | "user";
export type Operation =
  | "create"
  | "update"
  | "delete"
  | "restore"
  | "publish"
  | "unpublish"
  | "owner"
  | "migrate"
  | "role"
  | "active"
  | "password";

export const TARGET_LABELS: Record<TargetType, string> = { entry: "エントリ", user: "ユーザー" };

export const OPERATION_LABELS: Record<Operation, string> = {
  create: "作成",
  update: "更新",
  delete: "削除",
  restore: "復元",
  publish: "公開",
  unpublish: "非公開",
  owner: "担当者変更",
  migrate: "新仕様への移行",
  role: "ロール変更",
  active: "有効/無効の切り替え",
  password: "パスワード変更",
};

export const FIELD_LABELS: Record<string, string> = {
  name: "名前",
  slug: "slug",
  description: "説明",
  body: "本文 (JSON)",
  published: "公開（旧仕様）",
  publishedVersion: "公開版のバージョン",
  owner: "担当者",
  outputFormat: "出力形式",
  outputEnvelope: "エンベロープ",
  version: "バージョン",
  username: "ユーザー名",
  password: "パスワード",
  role: "ロール",
  active: "有効",
};

const RANK: Record<Role, number> = { viewer: 0, editor: 1, admin: 2 };
export const hasRole = (user: { role: Role }, required: Role) => RANK[user.role] >= RANK[required];

/** エントリを変更できるのは、担当者である editor と admin だけ。 */
export const canChange = (user: Actor, owner: string) =>
  user.role === "admin" || (user.role === "editor" && user.username === owner);

/** 操作が受け付けられなかった理由。field があれば、その入力項目の問題。 */
export type Issue = { field?: string; message: string };
