import { createCookie, data, redirect } from "react-router";
import { hasRole, type Issue, type Role, type User } from "~/lib/model";
import type { RawForm } from "~/lib/validate";
import { getDb } from "./db.server";
import { Rejected } from "./errors.server";
import { findSessionUser, hashToken } from "./sessions.server";

const COOKIE = { path: "/", httpOnly: true, sameSite: "lax" } as const;
const sessionCookie = createCookie("cms_session", COOKIE);
const flashCookie = createCookie("cms_flash", { ...COOKIE, maxAge: 60 });

async function readToken(request: Request): Promise<string | null> {
  const token = await sessionCookie.parse(request.headers.get("Cookie"));
  return typeof token === "string" && token !== "" ? token : null;
}

export const setToken = (token: string) => sessionCookie.serialize(token);
export const clearToken = () => sessionCookie.serialize("", { maxAge: 0 });
export { readToken };

/** 変更操作でこのブラウザのセッションだけを残すために使う。 */
export async function sessionHash(request: Request): Promise<string | undefined> {
  const token = await readToken(request);
  return token ? hashToken(token) : undefined;
}

export async function currentUser(request: Request): Promise<User | null> {
  const token = await readToken(request);
  return token ? findSessionUser(getDb(), token) : null;
}

/** 未ログインならログイン画面へ、ロールが足りなければ 403 のエラー画面へ。 */
export async function requireUser(request: Request, role: Role = "viewer"): Promise<User> {
  const user = await currentUser(request);
  if (!user) throw await toLogin(request);
  if (!hasRole(user, role)) throw denied(403, "この画面や操作を利用する権限がありません");
  return user;
}

export const denied = (status: number, message: string) => data({ message }, { status });

async function toLogin(request: Request): Promise<Response> {
  const params = new URLSearchParams();
  if (request.method === "GET") {
    const { pathname, search } = new URL(request.url);
    if (pathname !== "/entries" || search !== "") params.set("next", pathname + search);
  }
  // Cookie があるのに無効 = 途中でセッションが終わった。理由を伝える
  if (await readToken(request)) params.set("ended", "1");
  const query = params.size > 0 ? `?${params}` : "";
  return redirect(`/login${query}`, { headers: { "Set-Cookie": await clearToken() } });
}

/** 外部サイトへの誘導に使われないよう、このアプリ内のパスだけを許す。 */
export function safeNext(next: string | null | undefined): string {
  return next && /^\/(?![/\\])[^\s\\]*$/.test(next) ? next : "/entries";
}

// 1 MB の本文は URL エンコードで最大 3 倍になる。少し超えた程度なら項目名つきのエラーを返したい
const MAX_REQUEST_BYTES = 16 * 1024 * 1024;

export async function readForm(request: Request): Promise<RawForm> {
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  // 途中で読むのをやめると接続が切れてエラーを表示できないので、超過分は捨てながら読み切る
  if (request.body)
    for await (const chunk of request.body as unknown as AsyncIterable<Uint8Array<ArrayBuffer>>) {
      size += chunk.byteLength;
      if (size <= MAX_REQUEST_BYTES) chunks.push(chunk);
    }
  if (size > MAX_REQUEST_BYTES)
    throw denied(413, "送信されたデータが大きすぎます（本文は 1 MB まで）");
  const type = request.headers.get("Content-Type") ?? "";
  const form = await new Response(new Blob(chunks), { headers: { "Content-Type": type } })
    .formData()
    .catch(() => {
      throw denied(400, "送信されたデータの形式が正しくありません");
    });
  return Object.fromEntries([...form].filter((pair) => typeof pair[1] === "string")) as RawForm;
}

export type Failure = { issues: Issue[]; values?: RawForm };

/**
 * 操作を実行し、断られたらその理由を画面に渡す形にする。
 * values を渡すと、入力し直さずに済むようフォームへ戻す。
 */
export async function attempt(
  request: Request,
  run: () => Response | Promise<Response>,
  values?: RawForm,
) {
  try {
    return await run();
  } catch (error) {
    if (!(error instanceof Rejected)) throw error;
    if (error.status === 401 && (await readToken(request))) {
      if (!(await currentUser(request))) return toLogin(request);
    }
    const failure: Failure = { issues: error.issues, values };
    return data(failure, { status: error.status });
  }
}

/** 成功メッセージを添えて移動する。メッセージは次の画面で 1 度だけ表示される。 */
export async function redirectWith(to: string, message: string, headers = new Headers()) {
  headers.append("Set-Cookie", await flashCookie.serialize(message));
  return redirect(to, { headers });
}

/** 画面のデータに、直前の操作の成功メッセージを添えて返す。 */
export async function withFlash<T extends object>(request: Request, payload: T) {
  const flash = await flashCookie.parse(request.headers.get("Cookie"));
  const headers = new Headers();
  if (flash) headers.append("Set-Cookie", await flashCookie.serialize("", { maxAge: 0 }));
  return data(
    { ...payload, success: typeof flash === "string" && flash ? flash : null },
    { headers },
  );
}

const dateFormat = new Intl.DateTimeFormat("sv-SE", {
  dateStyle: "short",
  timeStyle: "medium",
});
/** サーバーで整形する（ブラウザと時間帯や書式が違っても表示が食い違わないように）。 */
export const formatDate = (iso: string) => dateFormat.format(new Date(iso));

export function parseId(raw: string | undefined): number {
  if (!raw || !/^[1-9]\d{0,14}$/.test(raw)) throw denied(404, "ページが見つかりません");
  return Number(raw);
}
