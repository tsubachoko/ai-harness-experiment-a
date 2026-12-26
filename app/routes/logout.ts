import { redirect } from "react-router";
import { getDb } from "~/server/db.server";
import { clearToken, readToken, redirectWith } from "~/server/http.server";
import { logOut } from "~/server/sessions.server";
import type { Route } from "./+types/logout";

export const loader = () => redirect("/entries");

export async function action({ request }: Route.ActionArgs) {
  const token = await readToken(request);
  if (token) logOut(getDb(), token);
  const headers = new Headers({ "Set-Cookie": await clearToken() });
  return redirectWith("/login", "ログアウトしました", headers);
}
