import { Form, useNavigation } from "react-router";
import { type Issue, ROLES, type Role } from "~/lib/model";
import type { RawForm } from "~/lib/validate";
import { Field } from "./fields";

export function UserForm(props: {
  user?: { username: string; role: Role; active: boolean; revision: number };
  isSelf?: boolean;
  values?: RawForm;
  issues?: Issue[];
}) {
  const { user, isSelf, values, issues } = props;
  const saving = useNavigation().state === "submitting";
  return (
    <Form method="post" className="form">
      {user && (
        <input type="hidden" name="revision" value={values?.revision ?? String(user.revision)} />
      )}
      <Field
        name="username"
        label="ユーザー名"
        hint={user ? "作成後は変更できません" : "半角の英小文字・数字・アンダースコアで 3〜32 文字"}
        issues={issues}
      >
        {(field) => (
          <input
            {...field}
            data-testid="user-username"
            defaultValue={user?.username ?? values?.username}
            readOnly={user !== undefined}
            autoComplete="off"
            spellCheck={false}
          />
        )}
      </Field>
      <Field
        name="password"
        label={user ? "新しいパスワード" : "パスワード"}
        hint={user ? "8〜72 文字。空欄なら変更しません" : "8〜72 文字"}
        issues={issues}
      >
        {(field) => (
          <input
            {...field}
            type="password"
            data-testid="user-password"
            autoComplete="new-password"
          />
        )}
      </Field>
      {isSelf && <p className="hint">自分自身のロール変更と無効化はできません。</p>}
      <Field name="role" label="ロール" issues={issues}>
        {(field) => (
          <select
            {...field}
            data-testid="user-role"
            defaultValue={values?.role ?? user?.role ?? "viewer"}
          >
            {ROLES.map((role) => (
              <option key={role}>{role}</option>
            ))}
          </select>
        )}
      </Field>
      <label className="check">
        <input
          type="checkbox"
          name="active"
          data-testid="user-active"
          defaultChecked={values ? values.active !== undefined : (user?.active ?? true)}
        />
        有効（ログインできる）
      </label>
      <button type="submit" className="primary" data-testid="user-save" disabled={saving}>
        {saving ? "保存中…" : "保存"}
      </button>
    </Form>
  );
}
