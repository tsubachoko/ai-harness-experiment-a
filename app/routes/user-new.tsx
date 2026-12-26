import { Messages } from "~/components/messages";
import { UserForm } from "~/components/user-form";
import { getDb } from "~/server/db.server";
import { attempt, readForm, redirectWith, requireUser } from "~/server/http.server";
import { createUser } from "~/server/users.server";
import type { Route } from "./+types/user-new";

export { ErrorScreen as ErrorBoundary } from "~/components/messages";

export const meta = () => [{ title: "ユーザーの作成 - JSON CMS" }];

export async function loader({ request }: Route.LoaderArgs) {
  await requireUser(request, "admin");
  return null;
}

export async function action({ request }: Route.ActionArgs) {
  const user = await requireUser(request, "admin");
  const form = await readForm(request);
  const { password: _, ...values } = form;
  return attempt(
    request,
    () => {
      const username = createUser(getDb(), user.id, form);
      return redirectWith("/users", `ユーザー「${username}」を作成しました`);
    },
    values,
  );
}

export default function UserNew({ actionData }: Route.ComponentProps) {
  return (
    <main className="page narrow">
      <h1>ユーザーの作成</h1>
      <Messages issues={actionData?.issues} />
      <UserForm values={actionData?.values} issues={actionData?.issues} />
    </main>
  );
}
