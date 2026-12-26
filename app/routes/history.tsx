import { Form, Link } from "react-router";
import { FieldName, HistoryFacts, RestoreButton } from "~/components/history";
import { Messages } from "~/components/messages";
import { getDb } from "~/server/db.server";
import { canRestore } from "~/server/entries.server";
import { listActors, listHistory } from "~/server/history.server";
import { formatDate, requireUser, withFlash } from "~/server/http.server";
import type { Route } from "./+types/history";

export { ErrorScreen as ErrorBoundary } from "~/components/messages";

export const meta = () => [{ title: "変更履歴 - JSON CMS" }];

const positive = (raw: string | null) =>
  raw && /^[1-9]\d{0,8}$/.test(raw) ? Number(raw) : undefined;

export async function loader({ request }: Route.LoaderArgs) {
  const user = await requireUser(request);
  const params = new URL(request.url).searchParams;
  const type = params.get("type") ?? "";
  const filter = {
    targetType: type === "entry" || type === "user" ? type : "",
    target: (params.get("target") ?? "").trim(),
    actor: params.get("actor") ?? "",
    entryId: positive(params.get("entry")),
  };
  const page = positive(params.get("page")) ?? 1;
  const db = getDb();
  const { rows, total, pages } = listHistory(db, filter, page);
  return withFlash(request, {
    filter,
    page,
    pages,
    total,
    actors: listActors(db),
    rows: rows.map((row) => ({
      ...row,
      date: formatDate(row.at),
      canRestore: row.targetType === "entry" && canRestore(db, user, row.targetId),
    })),
  });
}

export default function History({ loaderData }: Route.ComponentProps) {
  const { filter, page, pages, total, actors, rows, success } = loaderData;
  const pageLink = (to: number) => {
    const params = new URLSearchParams({ page: String(to) });
    if (filter.targetType) params.set("type", filter.targetType);
    if (filter.target) params.set("target", filter.target);
    if (filter.actor) params.set("actor", filter.actor);
    if (filter.entryId) params.set("entry", String(filter.entryId));
    return `?${params}`;
  };
  return (
    <main className="page">
      <h1>{filter.entryId ? "エントリの変更履歴" : "変更履歴"}</h1>
      <Messages success={success} />
      {filter.entryId && (
        <p>
          1 つのエントリの履歴だけを表示しています。
          <Link to={`/entries/${filter.entryId}`}>エントリへ戻る</Link>・
          <Link to="/history">すべての履歴を表示</Link>
        </p>
      )}
      {/* key: 「戻る」やリンクで条件が変わったとき、入力欄を作り直して合わせる */}
      <Form role="search" className="filters" key={JSON.stringify(filter)}>
        {filter.entryId && <input type="hidden" name="entry" value={filter.entryId} />}
        <label>
          対象の種別
          <select name="type" defaultValue={filter.targetType}>
            <option value="">すべて</option>
            <option value="entry">エントリ</option>
            <option value="user">ユーザー</option>
          </select>
        </label>
        <label>
          対象（slug・ユーザー名の一部）
          <input type="search" name="target" defaultValue={filter.target} autoComplete="off" />
        </label>
        <label>
          操作者
          <select name="actor" defaultValue={filter.actor}>
            <option value="">すべて</option>
            {actors.map((actor) => (
              <option key={actor}>{actor}</option>
            ))}
          </select>
        </label>
        <button type="submit">絞り込む</button>
      </Form>
      <p className="hint" role="status">
        {total} 件（新しい順）
      </p>
      <div data-testid="history-list">
        {rows.length === 0 ? (
          <p className="empty">該当する履歴はありません。</p>
        ) : (
          rows.map((row) => (
            <article key={row.id} className="card" data-testid="history-row">
              <HistoryFacts row={row} />
              <ul className="changes">
                {row.changes.map(({ field, before, after }) => (
                  <li key={field}>
                    <FieldName field={field} /> {before !== null && <del>{before || "（空）"}</del>}
                    {before !== null && after !== null && " → "}
                    {after !== null && <ins>{after || "（空）"}</ins>}
                  </li>
                ))}
              </ul>
              <div className="actions">
                <Link to={`/history/${row.id}`} aria-label={`履歴 ${row.id} の詳細`}>
                  詳細
                </Link>
                {row.canRestore && <RestoreButton row={row} />}
              </div>
            </article>
          ))
        )}
      </div>
      {pages > 1 && (
        <nav className="pager" aria-label="ページ">
          {page > 1 && <Link to={pageLink(page - 1)}>新しい履歴</Link>}
          <span>
            {page} / {pages} ページ
          </span>
          {page < pages && <Link to={pageLink(page + 1)}>古い履歴</Link>}
        </nav>
      )}
    </main>
  );
}
