import { useEffect, useRef } from "react";
import { isRouteErrorResponse, Link, useRouteError } from "react-router";
import { FIELD_LABELS, type Issue } from "~/lib/model";

/** 操作の結果。失敗があれば、前の操作の成功メッセージは出さない。 */
export function Messages({ issues, success }: { issues?: Issue[]; success?: string | null }) {
  const error = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (issues) error.current?.focus();
  }, [issues]);

  if (issues)
    return (
      <div
        className="message error"
        role="alert"
        data-testid="message-error"
        tabIndex={-1}
        ref={error}
      >
        {issues.length === 1 ? (
          <p>{issueText(issues[0] as Issue)}</p>
        ) : (
          <ul>
            {issues.map((issue) => (
              <li key={issueText(issue)}>{issueText(issue)}</li>
            ))}
          </ul>
        )}
      </div>
    );
  if (success)
    return (
      <div className="message success" role="status" data-testid="message-success">
        <p>{success}</p>
      </div>
    );
  return null;
}

const issueText = ({ field, message }: Issue) =>
  field ? `${FIELD_LABELS[field] ?? field}: ${message}` : message;

export function ErrorScreen() {
  const error = useRouteError();
  let message = "予期しないエラーが発生しました。もう一度お試しください";
  if (isRouteErrorResponse(error)) {
    if (typeof error.data?.message === "string") message = error.data.message;
    else if (error.status === 404) message = "ページが見つかりません";
    else if (error.status === 405) message = "この操作は受け付けられません";
  }
  return (
    <main className="page">
      <h1>エラー</h1>
      <Messages issues={[{ message }]} />
      <p>
        <Link to="/entries">エントリ一覧へ</Link>
      </p>
    </main>
  );
}
