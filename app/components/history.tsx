import { Form } from "react-router";
import {
  FIELD_LABELS,
  OPERATION_LABELS,
  type Operation,
  TARGET_LABELS,
  type TargetType,
} from "~/lib/model";

type Row = {
  id: number;
  at: string;
  date: string;
  actor: string;
  targetType: TargetType;
  target: string;
  operation: Operation;
  version: number | null;
};

export const FieldName = ({ field }: { field: string }) => (
  <strong>{FIELD_LABELS[field] ?? field}</strong>
);

export function HistoryFacts({ row }: { row: Row }) {
  return (
    <p className="history-facts">
      <time dateTime={row.at}>{row.date}</time>
      <span className="badge">{OPERATION_LABELS[row.operation]}</span>
      <span>
        {TARGET_LABELS[row.targetType]} <code>{row.target}</code>
        {row.version !== null && ` バージョン ${row.version}`}
      </span>
      <span>操作者: {row.actor}</span>
    </p>
  );
}

/** 断られたときは、送信先である詳細画面が理由を表示する。 */
export function RestoreButton({ row }: { row: Row }) {
  const label = row.operation === "delete" ? "削除直前の内容に復元" : "この時点の内容に復元";
  return (
    <Form method="post" action={`/history/${row.id}`}>
      <button
        type="submit"
        data-testid="history-restore"
        aria-label={`${row.target} を${label}（バージョン ${row.version}）`}
      >
        {label}
      </button>
    </Form>
  );
}
