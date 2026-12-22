import type { ReactNode } from "react";
import type { Issue } from "~/lib/model";

/** 入力欄とラベル・補足をつなぐ。children には入力欄に渡す属性を受け取る関数を書く。 */
export function Field(props: {
  name: string;
  label: string;
  hint?: string;
  issues?: Issue[];
  children: (attributes: {
    id: string;
    name: string;
    "aria-invalid"?: true;
    "aria-describedby"?: string;
  }) => ReactNode;
}) {
  const { name, label, hint, issues, children } = props;
  const invalid = issues?.some((issue) => issue.field === name);
  return (
    <div className="field">
      <label htmlFor={`field-${name}`}>{label}</label>
      {children({
        id: `field-${name}`,
        name,
        "aria-invalid": invalid || undefined,
        "aria-describedby": hint ? `hint-${name}` : undefined,
      })}
      {hint && (
        <p className="hint" id={`hint-${name}`}>
          {hint}
        </p>
      )}
    </div>
  );
}
