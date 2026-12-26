import { Form, useNavigation } from "react-router";
import { type Entry, PUBLIC_STATE_LABELS, type PublicState, publicState } from "~/lib/model";

export function StateBadge({ state, testId }: { state: PublicState; testId?: string }) {
  return (
    <span className={`badge ${state}`} data-testid={testId} data-state={state}>
      {PUBLIC_STATE_LABELS[state]}
    </span>
  );
}

/** 公開状態と、公開・非公開の操作。seen は画面に見えている内容のバージョン。 */
export function PublicationPanel(props: { entry: Entry; seen: string; readOnly: boolean }) {
  const { entry, seen, readOnly } = props;
  const state = publicState(entry);
  const url = `/api/public/${entry.slug}`;
  const busy = useNavigation().state !== "idle";
  return (
    <section className="publication" aria-label="公開状態">
      <p>
        <StateBadge state={state} testId="entry-public-state" />{" "}
        {state === "unpublished" ? (
          "公開 URL からは取得できません。"
        ) : (
          <>
            バージョン {entry.publishedVersion} の内容を <a href={url}>{url}</a> で公開しています。
            {state === "stale" && `最新のバージョン ${entry.version} はまだ公開していません。`}
          </>
        )}
      </p>
      {!readOnly && (
        <>
          <Form method="post" className="actions" preventScrollReset>
            <input type="hidden" name="version" value={seen} />
            <button
              type="submit"
              name="intent"
              value="publish"
              className={state === "published" ? undefined : "primary"}
              data-testid="entry-publish"
              disabled={busy || state === "published"}
            >
              バージョン {seen} を公開
            </button>
            <button
              type="submit"
              name="intent"
              value="unpublish"
              data-testid="entry-unpublish"
              disabled={busy || state === "unpublished"}
            >
              非公開にする
            </button>
          </Form>
          <p className="hint">公開するのは保存済みの内容です。保存していない入力は含みません。</p>
        </>
      )}
    </section>
  );
}
