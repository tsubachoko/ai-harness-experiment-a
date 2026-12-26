export const ROLES = ["admin", "editor", "viewer"] as const;
export type Role = (typeof ROLES)[number];

export const OUTPUT_FORMATS = ["pretty", "minified"] as const;
export type OutputFormat = (typeof OUTPUT_FORMATS)[number];

export type EntryContent = {
  name: string;
  slug: string;
  description: string;
  body: string;
  published: boolean;
  outputFormat: OutputFormat;
  outputEnvelope: boolean;
};

export type Entry = EntryContent & {
  id: number;
  version: number;
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
};

export type User = { id: number; username: string; role: Role; active: boolean };

export type TargetType = "entry" | "user";
export type Operation = "create" | "update" | "delete" | "restore" | "role" | "active" | "password";

export const TARGET_LABELS: Record<TargetType, string> = { entry: "エントリ", user: "ユーザー" };

export const OPERATION_LABELS: Record<Operation, string> = {
  create: "作成",
  update: "更新",
  delete: "削除",
  restore: "復元",
  role: "ロール変更",
  active: "有効/無効の切り替え",
  password: "パスワード変更",
};

export const FIELD_LABELS: Record<string, string> = {
  name: "名前",
  slug: "slug",
  description: "説明",
  body: "本文 (JSON)",
  published: "公開",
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

/** 操作が受け付けられなかった理由。field があれば、その入力項目の問題。 */
export type Issue = { field?: string; message: string };
