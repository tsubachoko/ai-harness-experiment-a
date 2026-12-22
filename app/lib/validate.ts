import { jsonSyntaxError } from "./json";
import {
  type EntryContent,
  type Issue,
  OUTPUT_FORMATS,
  type OutputFormat,
  ROLES,
  type Role,
} from "./model";

/** フォームから届いた、まだ信用できない値。 */
export type RawForm = Record<string, string | undefined>;
export type Result<T> = { value: T; issues?: never } | { value?: never; issues: Issue[] };

export const MAX_BODY_BYTES = 1024 * 1024;

const length = (text: string) => [...text].length;
// biome-ignore lint/suspicious/noControlCharactersInRegex: 制御文字を拒否するための正規表現
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
/** フォーム送信は改行を CRLF に変えるので、入力された形に戻す。 */
const text = (raw: string | undefined) => (raw ?? "").replaceAll("\r\n", "\n");

export function validateEntry(raw: RawForm): Result<EntryContent> {
  const issues: Issue[] = [];
  const reject = (field: string, message: string) => issues.push({ field, message });

  const name = text(raw.name).trim();
  if (name === "") reject("name", "必須です");
  else if (length(name) > 100)
    reject("name", `100 文字以内にしてください（現在 ${length(name)} 文字）`);
  else if (CONTROL.test(name) || /[\n\t]/.test(name)) reject("name", "改行や制御文字は使えません");

  const slug = raw.slug ?? "";
  const slugIssue = checkSlug(slug);
  if (slugIssue) reject("slug", slugIssue);

  const description = text(raw.description);
  if (length(description) > 500)
    reject("description", `500 文字以内にしてください（現在 ${length(description)} 文字）`);
  else if (CONTROL.test(description)) reject("description", "制御文字は使えません");

  const body = text(raw.body);
  const bytes = new TextEncoder().encode(body).length;
  if (body.trim() === "") reject("body", "必須です");
  else if (bytes > MAX_BODY_BYTES)
    reject("body", `1 MB（${MAX_BODY_BYTES} バイト）以下にしてください（現在 ${bytes} バイト）`);
  else {
    const syntax = jsonSyntaxError(body);
    if (syntax) reject("body", syntax);
  }

  const outputFormat = raw.outputFormat as OutputFormat;
  if (!OUTPUT_FORMATS.includes(outputFormat))
    reject("outputFormat", "pretty または minified を選んでください");
  const published = checkbox(raw.published);
  if (published === null) reject("published", "値が正しくありません");
  const outputEnvelope = checkbox(raw.outputEnvelope);
  if (outputEnvelope === null) reject("outputEnvelope", "値が正しくありません");

  if (issues.length > 0 || published === null || outputEnvelope === null) return { issues };
  return { value: { name, slug, description, body, published, outputFormat, outputEnvelope } };
}

function checkSlug(slug: string): string | null {
  if (slug === "") return "必須です";
  if (slug.length > 64) return `64 文字以内にしてください（現在 ${length(slug)} 文字）`;
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug))
    return "半角の英小文字・数字と、それらをつなぐハイフンだけが使えます（例: my-data-1）";
  return null;
}

/** チェックボックスは、OFF のとき値が送られない。 */
function checkbox(raw: string | undefined): boolean | null {
  if (raw === undefined || raw === "false") return false;
  return raw === "on" || raw === "true" ? true : null;
}

export type UserInput = { username: string; password: string; role: Role; active: boolean };

/** 更新時は username を変更できず、password は空なら変更しない。 */
export function validateUser(raw: RawForm, mode: "create" | "update"): Result<UserInput> {
  const issues: Issue[] = [];
  const username = raw.username ?? "";
  if (mode === "create" && !/^[a-z0-9_]{3,32}$/.test(username))
    issues.push({
      field: "username",
      message: "半角の英小文字・数字・アンダースコアで 3〜32 文字にしてください",
    });
  const password = raw.password ?? "";
  const unchanged = mode === "update" && password === "";
  if (!unchanged && (length(password) < 8 || length(password) > 72))
    issues.push({ field: "password", message: "8〜72 文字にしてください" });
  const role = raw.role as Role;
  if (!ROLES.includes(role))
    issues.push({ field: "role", message: "admin / editor / viewer から選んでください" });
  const active = checkbox(raw.active);
  if (active === null) issues.push({ field: "active", message: "値が正しくありません" });
  if (issues.length > 0 || active === null) return { issues };
  return { value: { username, password, role, active } };
}
