import { useEffect, useRef } from "react";
import { Form, Link, useSubmit } from "react-router";
import { Messages } from "~/components/messages";
import { StateBadge } from "~/components/public-state";
import { hasRole, PUBLIC_STATE_LABELS, PUBLIC_STATES, type PublicState } from "~/lib/model";
import { getDb } from "~/server/db.server";
import { countEntries, listEntries } from "~/server/entries.server";
import { formatDate, requireUser, withFlash } from "~/server/http.server";
import type { Route } from "./+types/entries";

export { ErrorScreen as ErrorBoundary } from "~/components/messages";

export const meta = () => [{ title: "エントリ一覧 - JSON CMS" }];

export async function loader({ request }: Route.LoaderArgs) {
  const user = await requireUser(request);
  const params = new URL(request.url).searchParams;
  const query = params.get("q") ?? "";
  const requested = params.get("state");
  const state: PublicState | "all" = PUBLIC_STATES.find((value) => value === requested) ?? "all";
  const mine = params.has("mine");
  const db = getDb();
  return withFlash(request, {
    canEdit: hasRole(user, "editor"),
    query,
    state,
    mine,
    total: countEntries(db),
    entries: listEntries(db, { query, state, owner: mine ? user.username : undefined }).map(
      (entry) => ({
        ...entry,
        updated: formatDate(entry.updatedAt),
      }),
    ),
  });
}

export default function Entries({ loaderData }: Route.ComponentProps) {
  const { canEdit, query, state, mine, total, entries, success } = loaderData;
  return (
    <main className="page">
      <div className="title">
        <h1>エントリ</h1>
        {canEdit && (
          <Link to="/entries/new" className="button primary" data-testid="entry-new">
            新規作成
          </Link>
        )}
      </div>
      <Messages success={success} />
      <Filters query={query} state={state} mine={mine} />
      <p className="hint" role="status">
        {total} 件中 {entries.length} 件を表示（更新日時の新しい順）
      </p>
      <div data-testid="entry-list" className="table-scroll">
        {entries.length === 0 ? (
          <p className="empty">
            {total === 0 ? "エントリはまだありません。" : "条件に一致するエントリはありません。"}
          </p>
        ) : (
          <table>
            <thead>
              <tr>
                <th scope="col">名前</th>
                <th scope="col">slug</th>
                <th scope="col">公開状態</th>
                <th scope="col">担当者</th>
                <th scope="col">更新日時</th>
                <th scope="col">更新者</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr
                  key={entry.id}
                  data-testid="entry-row"
                  data-slug={entry.slug}
                  data-state={entry.state}
                  data-owner={entry.owner}
                >
                  <td>
                    <Link to={`/entries/${entry.id}`}>{entry.name}</Link>
                  </td>
                  <td>
                    <code>{entry.slug}</code>
                  </td>
                  <td>
                    <StateBadge state={entry.state} />
                  </td>
                  <td>{entry.owner}</td>
                  <td>
                    <time dateTime={entry.updatedAt}>{entry.updated}</time>
                  </td>
                  <td>{entry.updatedBy}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </main>
  );
}

function Filters(props: { query: string; state: PublicState | "all"; mine: boolean }) {
  const { query, state, mine } = props;
  const submit = useSubmit();
  const form = useRef<HTMLFormElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const select = useRef<HTMLSelectElement>(null);
  const checkbox = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const apply = (delay: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => submit(form.current, { replace: true }), delay);
  };

  const started = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: 条件が変わったときだけ動かす
  useEffect(() => {
    if (!search.current || !select.current || !checkbox.current) return;
    if (!started.current) {
      started.current = true;
      // スクリプトが動き出す前に入力されていたら、その条件で絞り込む
      const untouched =
        search.current.value === query &&
        select.current.value === state &&
        checkbox.current.checked === mine;
      if (!untouched) apply(0);
      return;
    }
    // 「戻る」などで条件が変わったら入力欄を合わせる。入力中の文字は上書きしない
    if (document.activeElement !== search.current) search.current.value = query;
    select.current.value = state;
    checkbox.current.checked = mine;
  }, [query, state, mine]);

  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <Form role="search" className="filters" ref={form} onSubmit={() => clearTimeout(timer.current)}>
      <label>
        検索（名前・slug）
        <input
          type="search"
          name="q"
          ref={search}
          defaultValue={query}
          onChange={() => apply(200)}
          data-testid="entry-search"
          autoComplete="off"
        />
      </label>
      <label>
        公開状態
        <select
          name="state"
          ref={select}
          defaultValue={state}
          onChange={() => apply(0)}
          data-testid="entry-state-filter"
        >
          <option value="all">すべて</option>
          {PUBLIC_STATES.map((state) => (
            <option key={state} value={state}>
              {PUBLIC_STATE_LABELS[state]}
            </option>
          ))}
        </select>
      </label>
      <label className="check">
        <input
          type="checkbox"
          name="mine"
          ref={checkbox}
          defaultChecked={mine}
          onChange={() => apply(0)}
          data-testid="entry-mine"
        />
        自分の担当のみ
      </label>
      <button type="submit">絞り込む</button>
    </Form>
  );
}
