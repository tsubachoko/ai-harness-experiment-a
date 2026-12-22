import { Form, useNavigation } from "react-router";
import type { Entry, Issue } from "~/lib/model";
import type { RawForm } from "~/lib/validate";
import { Field } from "./fields";

/** values は、保存を断られたときに戻ってくる入力内容。 */
export function EntryForm(props: {
  entry?: Entry;
  values?: RawForm;
  issues?: Issue[];
  readOnly?: boolean;
}) {
  const { entry, values, issues, readOnly } = props;
  const saving = useNavigation().formData?.get("intent") === "save";
  const text = (name: "name" | "slug" | "description" | "body") =>
    values ? values[name] : entry?.[name];
  const checked = (name: "published" | "outputEnvelope") =>
    values ? values[name] !== undefined : entry?.[name];

  return (
    <Form method="post" className="form" id="entry-form">
      <input type="hidden" name="intent" value="save" />
      <input type="hidden" name="version" value={values?.version ?? entry?.version ?? ""} />
      <Field name="name" label="名前" hint="1〜100 文字" issues={issues}>
        {(field) => (
          <input
            {...field}
            data-testid="entry-name"
            defaultValue={text("name")}
            readOnly={readOnly}
            autoComplete="off"
          />
        )}
      </Field>
      <Field
        name="slug"
        label="slug"
        hint="公開 URL の一部。半角の英小文字・数字をハイフンでつなぐ（64 文字まで）"
        issues={issues}
      >
        {(field) => (
          <input
            {...field}
            data-testid="entry-slug"
            defaultValue={text("slug")}
            readOnly={readOnly}
            autoComplete="off"
            spellCheck={false}
          />
        )}
      </Field>
      <Field name="description" label="説明（任意）" hint="500 文字まで" issues={issues}>
        {(field) => (
          <textarea
            {...field}
            data-testid="entry-description"
            defaultValue={text("description")}
            readOnly={readOnly}
            rows={2}
          />
        )}
      </Field>
      <Field name="body" label="本文 (JSON)" hint="1 MB まで" issues={issues}>
        {(field) => (
          <textarea
            {...field}
            className="code"
            data-testid="entry-body"
            defaultValue={text("body")}
            readOnly={readOnly}
            rows={16}
            spellCheck={false}
          />
        )}
      </Field>
      <fieldset disabled={readOnly}>
        <legend>公開と出力</legend>
        <label className="check">
          <input
            type="checkbox"
            name="published"
            data-testid="entry-publish"
            defaultChecked={checked("published")}
          />
          公開する
        </label>
        <Field name="outputFormat" label="出力形式" issues={issues}>
          {(field) => (
            <select
              {...field}
              data-testid="output-format"
              defaultValue={values?.outputFormat ?? entry?.outputFormat ?? "pretty"}
            >
              <option value="pretty">pretty（2 スペースで整形）</option>
              <option value="minified">minified（空白なし）</option>
            </select>
          )}
        </Field>
        <label className="check">
          <input
            type="checkbox"
            name="outputEnvelope"
            data-testid="output-envelope"
            defaultChecked={checked("outputEnvelope")}
          />
          エンベロープ（slug・version・updatedAt）で包む
        </label>
        {!readOnly && <p className="hint">保存すると、すぐに公開 URL の応答へ反映されます。</p>}
      </fieldset>
      {!readOnly && (
        <button type="submit" className="primary" data-testid="entry-save" disabled={saving}>
          {saving ? "保存中…" : "保存"}
        </button>
      )}
    </Form>
  );
}
