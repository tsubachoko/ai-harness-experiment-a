import { Messages } from "~/components/messages";
import { UserForm } from "~/components/user-form";
import { getDb } from "~/server/db.server";
import {
  attempt,
  denied,
  readForm,
  redirectWith,
  requireUser,
  sessionHash,
} from "~/server/http.server";
import { getUser, updateUser } from "~/server/users.server";
import type { Route } from "./+types/user-edit";

export { ErrorScreen as ErrorBoundary } from "~/components/messages";

export const meta = ({ params }: Route.MetaArgs) => [{ title: `${params.username} - JSON CMS` }];

export async function loader({ request, params }: Route.LoaderArgs) {
  const actor = await requireUser(request, "admin");
  const user = getUser(getDb(), params.username);
  if (!user) throw denied(404, "ユーザーが見つかりません");
  return { user, isSelf: user.id === actor.id };
}

export async function action({ request, params }: Route.ActionArgs) {
  const actor = await requireUser(request, "admin");
  const form = await readForm(request);
  const session = await sessionHash(request);
  const { password: _, ...values } = form;
  return attempt(
    request,
    () => {
      const changed = updateUser(getDb(), actor.id, params.username, form, session);
      return redirectWith(
        "/users",
        changed
          ? `ユーザー「${params.username}」を更新しました`
          : `ユーザー「${params.username}」に変更はありませんでした`,
      );
    },
    values,
  );
}

export default function UserEdit({ loaderData, actionData }: Route.ComponentProps) {
  const { user, isSelf } = loaderData;
  return (
    <main className="page narrow">
      <h1>ユーザー: {user.username}</h1>
      <Messages issues={actionData?.issues} />
      {actionData?.values && (
        <p>
          <a href={`/users/${user.username}`}>入力内容を破棄して、最新の内容を読み込む</a>
        </p>
      )}
      <UserForm
        user={user}
        isSelf={isSelf}
        values={actionData?.values}
        issues={actionData?.issues}
      />
    </main>
  );
}
