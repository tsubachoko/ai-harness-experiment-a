import { Form, NavLink, Outlet, useNavigation } from "react-router";
import { requireUser } from "~/server/http.server";
import type { Route } from "./+types/layout";

export async function loader({ request }: Route.LoaderArgs) {
  const { username, role } = await requireUser(request);
  return { username, role };
}

/** ログアウト後に「戻る」で画面が見えないよう、ブラウザに残さない。 */
export const headers = () => ({ "Cache-Control": "no-store" });

export default function AppLayout({ loaderData: { username, role } }: Route.ComponentProps) {
  const busy = useNavigation().state !== "idle";
  return (
    <>
      <a className="skip" href="#content">
        本文へ移動
      </a>
      <header className="header">
        <strong>JSON CMS</strong>
        <nav aria-label="メイン">
          <NavLink to="/entries" data-testid="nav-entries">
            エントリ
          </NavLink>
          <NavLink to="/history" data-testid="nav-history">
            変更履歴
          </NavLink>
          {role === "admin" && (
            <NavLink to="/users" data-testid="nav-users">
              ユーザー管理
            </NavLink>
          )}
        </nav>
        <span className="who">
          {username}（{role}）
        </span>
        <Form method="post" action="/logout">
          <button type="submit" data-testid="logout">
            ログアウト
          </button>
        </Form>
      </header>
      <div id="content" tabIndex={-1} aria-busy={busy}>
        <Outlet />
      </div>
    </>
  );
}
