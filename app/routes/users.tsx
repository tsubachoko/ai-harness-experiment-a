import { Link } from "react-router";
import { Messages } from "~/components/messages";
import { getDb } from "~/server/db.server";
import { formatDate, requireUser, withFlash } from "~/server/http.server";
import { listUsers } from "~/server/users.server";
import type { Route } from "./+types/users";

export { ErrorScreen as ErrorBoundary } from "~/components/messages";

export const meta = () => [{ title: "ユーザー管理 - JSON CMS" }];

export async function loader({ request }: Route.LoaderArgs) {
  await requireUser(request, "admin");
  const users = listUsers(getDb()).map((user) => ({
    ...user,
    created: formatDate(user.createdAt),
  }));
  return withFlash(request, { users });
}

export default function Users({ loaderData: { users, success } }: Route.ComponentProps) {
  return (
    <main className="page">
      <div className="title">
        <h1>ユーザー管理</h1>
        <Link to="/users/new" className="button primary" data-testid="user-new">
          新規作成
        </Link>
      </div>
      <Messages success={success} />
      <div className="table-scroll">
        <table data-testid="user-list">
          <thead>
            <tr>
              <th scope="col">ユーザー名</th>
              <th scope="col">ロール</th>
              <th scope="col">状態</th>
              <th scope="col">作成日時</th>
            </tr>
          </thead>
          <tbody>
            {users.map((user) => (
              <tr key={user.id} data-testid="user-row" data-username={user.username}>
                <td>
                  <Link to={`/users/${user.username}`}>{user.username}</Link>
                </td>
                <td>{user.role}</td>
                <td>
                  <span className={user.active ? "badge on" : "badge"}>
                    {user.active ? "有効" : "無効"}
                  </span>
                </td>
                <td>
                  <time dateTime={user.createdAt}>{user.created}</time>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
