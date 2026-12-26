import { useEffect, useState } from "react";
import { Form, Link } from "react-router";
import { EntryForm } from "~/components/entry-form";
import { Messages } from "~/components/messages";
import { PublicationPanel } from "~/components/public-state";
import { canChange, hasRole } from "~/lib/model";
import { getDb } from "~/server/db.server";
import {
  deleteEntry,
  getEntry,
  publishEntry,
  unpublishEntry,
  updateEntry,
} from "~/server/entries.server";
import {
  attempt,
  denied,
  formatDate,
  parseId,
  readForm,
  redirectWith,
  requireUser,
  withFlash,
} from "~/server/http.server";
import { listAssignees } from "~/server/users.server";
import type { Route } from "./+types/entry-edit";

export { ErrorScreen as ErrorBoundary } from "~/components/messages";

export const meta = ({ loaderData }: Route.MetaArgs) => [
  { title: `${loaderData?.entry.name ?? "エントリ"} - JSON CMS` },
];

export async function loader({ request, params }: Route.LoaderArgs) {
  const user = await requireUser(request);
  const entry = getEntry(getDb(), parseId(params.id));
  if (!entry)
    throw denied(
      404,
      "エントリが見つかりません。削除された場合は、変更履歴から内容の確認と復元ができます",
    );
  return withFlash(request, {
    entry,
    canEdit: canChange(user, entry.owner),
    isEditor: hasRole(user, "editor"),
    assignees: hasRole(user, "admin") ? listAssignees(getDb()) : undefined,
    created: formatDate(entry.createdAt),
    updated: formatDate(entry.updatedAt),
  });
}

export async function action({ request, params }: Route.ActionArgs) {
  const user = await requireUser(request, "editor");
  const id = parseId(params.id);
  const form = await readForm(request);
  if (form.intent === "delete")
    return attempt(request, () => {
      const slug = deleteEntry(getDb(), user.id, id);
      return redirectWith("/entries", `「${slug}」を削除しました（変更履歴から復元できます）`);
    });
  if (form.intent === "publish")
    return attempt(request, () => {
      const { version, changed } = publishEntry(getDb(), user.id, id, form.version);
      return redirectWith(
        `/entries/${id}`,
        `バージョン ${version} ${changed ? "を公開しました" : "は既に公開しています"}`,
      );
    });
  if (form.intent === "unpublish")
    return attempt(request, () => {
      const changed = unpublishEntry(getDb(), user.id, id);
      return redirectWith(`/entries/${id}`, changed ? "非公開にしました" : "既に非公開です");
    });
  if (form.intent !== "save") throw denied(400, "操作の指定が正しくありません");
  return attempt(
    request,
    () => {
      const changed = updateEntry(getDb(), user.id, id, form);
      return redirectWith(
        `/entries/${id}`,
        changed ? "保存しました" : "変更がないため、新しいバージョンは作成していません",
      );
    },
    form,
  );
}

export default function EntryEdit({ loaderData, actionData }: Route.ComponentProps) {
  const { entry, canEdit, isEditor, assignees, created, updated, success } = loaderData;
  return (
    <main className="page">
      <div className="title">
        <h1>{entry.name}</h1>
        <Link to={`/history?entry=${entry.id}`} className="button" data-testid="entry-history">
          このエントリの履歴
        </Link>
        {canEdit && <DeleteButton slug={entry.slug} />}
      </div>
      <Messages issues={actionData?.issues} success={success} />
      {actionData && (
        <p>
          <a href={`/entries/${entry.id}`}>入力内容を破棄して、最新の内容を読み込む</a>
        </p>
      )}
      <dl className="facts">
        <dt>バージョン</dt>
        <dd>{entry.version}</dd>
        <dt>更新</dt>
        <dd>
          {updated}（{entry.updatedBy}）
        </dd>
        <dt>作成</dt>
        <dd>{created}</dd>
        <dt>担当者</dt>
        <dd>{entry.owner}</dd>
      </dl>
      {isEditor && !canEdit && (
        <p className="notice">
          担当者は {entry.owner} です。変更できるのは担当者と admin だけです。
        </p>
      )}
      <PublicationPanel
        entry={entry}
        // 保存を断られた画面に見えているのは最新の内容ではないので、最新を公開させない
        seen={actionData?.values?.version ?? String(entry.version)}
        readOnly={!canEdit}
      />
      <EntryForm
        key={entry.version}
        entry={entry}
        values={actionData?.values}
        issues={actionData?.issues}
        assignees={assignees}
        readOnly={!canEdit}
      />
    </main>
  );
}

function DeleteButton({ slug }: { slug: string }) {
  // 確認ダイアログは JavaScript が動き始めてからでないと出せない
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return (
    <Form
      method="post"
      onSubmit={(event) => {
        if (!confirm(`「${slug}」を削除しますか？公開中の場合、公開 URL からも消えます。`))
          event.preventDefault();
      }}
    >
      <input type="hidden" name="intent" value="delete" />
      <button type="submit" className="danger" data-testid="entry-delete" disabled={!ready}>
        削除
      </button>
    </Form>
  );
}
