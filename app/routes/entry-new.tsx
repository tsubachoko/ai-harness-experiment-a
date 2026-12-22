import { EntryForm } from "~/components/entry-form";
import { Messages } from "~/components/messages";
import { getDb } from "~/server/db.server";
import { createEntry } from "~/server/entries.server";
import { attempt, readForm, redirectWith, requireUser } from "~/server/http.server";
import type { Route } from "./+types/entry-new";

export { ErrorScreen as ErrorBoundary } from "~/components/messages";

export const meta = () => [{ title: "エントリの作成 - JSON CMS" }];

export async function loader({ request }: Route.LoaderArgs) {
  await requireUser(request, "editor");
  return null;
}

export async function action({ request }: Route.ActionArgs) {
  const user = await requireUser(request, "editor");
  const form = await readForm(request);
  return attempt(
    request,
    () => {
      const id = createEntry(getDb(), user.id, form);
      return redirectWith(`/entries/${id}`, `「${form.slug}」を作成しました`);
    },
    form,
  );
}

export default function EntryNew({ actionData }: Route.ComponentProps) {
  return (
    <main className="page">
      <h1>エントリの作成</h1>
      <Messages issues={actionData?.issues} />
      <EntryForm values={actionData?.values} issues={actionData?.issues} />
    </main>
  );
}
