import { Link } from "react-router";
import { FieldName, HistoryFacts, RestoreButton } from "~/components/history";
import { Messages } from "~/components/messages";
import { getDb } from "~/server/db.server";
import { canRestore, restoreEntry } from "~/server/entries.server";
import { getHistory } from "~/server/history.server";
import {
  attempt,
  denied,
  formatDate,
  parseId,
  readForm,
  redirectWith,
  requireUser,
} from "~/server/http.server";
import type { Route } from "./+types/history-detail";

export { ErrorScreen as ErrorBoundary } from "~/components/messages";

export const meta = () => [{ title: "変更履歴の詳細 - JSON CMS" }];

export async function loader({ request, params }: Route.LoaderArgs) {
  const user = await requireUser(request);
  const row = getHistory(getDb(), parseId(params.id));
  if (!row) throw denied(404, "履歴が見つかりません");
  return {
    row: { ...row, date: formatDate(row.at) },
    canRestore: row.targetType === "entry" && canRestore(getDb(), user, row.targetId),
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const user = await requireUser(request, "editor");
  const id = parseId(params.id);
  await readForm(request);
  return attempt(request, () => {
    const entry = restoreEntry(getDb(), user.id, id);
    const note = entry.revived ? "。非公開で、担当者はあなたです" : "";
    return redirectWith(
      `/entries/${entry.id}`,
      `履歴の内容をバージョン ${entry.version} として復元しました${note}`,
    );
  });
}

export default function HistoryDetail({ loaderData, actionData }: Route.ComponentProps) {
  const { row, canRestore: restorable } = loaderData;
  return (
    <main className="page">
      <h1>変更履歴の詳細</h1>
      <Messages issues={actionData?.issues} />
      <HistoryFacts row={row} />
      <div className="actions">
        <Link to={row.targetType === "entry" ? `/history?entry=${row.targetId}` : "/history"}>
          履歴の一覧へ
        </Link>
        {restorable && <RestoreButton row={row} />}
      </div>
      {row.changes.length === 0 ? (
        <p className="empty">
          {row.operation === "password"
            ? "パスワードの値は記録していません。"
            : "内容に変更はありません（現在と同じ内容への復元）。"}
        </p>
      ) : (
        <div className="table-scroll">
          <table className="diff">
            <thead>
              <tr>
                <th scope="col">属性</th>
                <th scope="col">変更前</th>
                <th scope="col">変更後</th>
              </tr>
            </thead>
            <tbody>
              {row.changes.map(({ field, before, after }) => (
                <tr key={field}>
                  <th scope="row">
                    <FieldName field={field} />
                  </th>
                  <td>
                    <Value text={before} />
                  </td>
                  <td>
                    <Value text={after} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}

function Value({ text }: { text: string | null }) {
  if (text === null) return <span className="hint">（なし）</span>;
  if (text === "") return <span className="hint">（空）</span>;
  return <pre>{text}</pre>;
}
