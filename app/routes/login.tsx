import { Form, redirect } from "react-router";
import { Field } from "~/components/fields";
import { Messages } from "~/components/messages";
import { getDb } from "~/server/db.server";
import {
  attempt,
  currentUser,
  readForm,
  safeNext,
  setToken,
  withFlash,
} from "~/server/http.server";
import { logIn } from "~/server/sessions.server";
import type { Route } from "./+types/login";

export const meta = () => [{ title: "ログイン - JSON CMS" }];

export async function loader({ request }: Route.LoaderArgs) {
  const params = new URL(request.url).searchParams;
  const next = safeNext(params.get("next"));
  if (await currentUser(request)) return redirect(next);
  return withFlash(request, { next, ended: params.has("ended") });
}

export async function action({ request }: Route.ActionArgs) {
  const { username = "", password = "", next } = await readForm(request);
  return attempt(
    request,
    async () => {
      const token = logIn(getDb(), username, password);
      return redirect(safeNext(next), { headers: { "Set-Cookie": await setToken(token) } });
    },
    { username },
  );
}

const ENDED = [
  {
    message:
      "ログインの有効期間が終わったか、ユーザーが無効化されたため、操作は行われませんでした。ログインし直してください",
  },
];

export default function Login({ loaderData, actionData }: Route.ComponentProps) {
  const issues = actionData?.issues ?? (loaderData.ended ? ENDED : undefined);
  return (
    <main className="page narrow">
      <h1>JSON CMS</h1>
      <Messages issues={issues} success={loaderData.success} />
      <Form method="post" className="form">
        <input type="hidden" name="next" value={loaderData.next} />
        <Field name="username" label="ユーザー名">
          {(field) => (
            <input
              {...field}
              data-testid="login-username"
              defaultValue={actionData?.values?.username}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
            />
          )}
        </Field>
        <Field name="password" label="パスワード">
          {(field) => (
            <input
              {...field}
              type="password"
              data-testid="login-password"
              autoComplete="current-password"
            />
          )}
        </Field>
        <button type="submit" className="primary" data-testid="login-submit">
          ログイン
        </button>
      </Form>
    </main>
  );
}
