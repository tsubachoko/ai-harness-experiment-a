import { describe, expect, it } from "vitest";
import { MAX_BODY_BYTES, type RawForm, validateEntry, validateUser } from "~/lib/validate";

const entry = { name: "n", slug: "s", description: "", body: "{}", outputFormat: "pretty" };
const user = { username: "abc", password: "12345678", role: "viewer", active: "on" };
const fields = (result: { issues?: { field?: string }[] }) =>
  result.issues?.map((i) => i.field) ?? [];

describe("validateEntry", () => {
  const cases: [string, RawForm, string[]][] = [
    ["最小の入力", {}, []],
    ["名前なし", { name: undefined }, ["name"]],
    ["空白だけの名前", { name: "  " }, ["name"]],
    ["名前 100 文字（絵文字も 1 文字）", { name: "😀".repeat(100) }, []],
    ["名前 101 文字", { name: "a".repeat(101) }, ["name"]],
    ["slug なし", { slug: "" }, ["slug"]],
    ["slug 64 文字", { slug: "a".repeat(64) }, []],
    ["slug 65 文字", { slug: "a".repeat(65) }, ["slug"]],
    ["slug 大文字", { slug: "Abc" }, ["slug"]],
    ["slug 先頭ハイフン", { slug: "-a" }, ["slug"]],
    ["slug 連続ハイフン", { slug: "a--b" }, ["slug"]],
    ["slug 末尾改行", { slug: "a\n" }, ["slug"]],
    ["説明 500 文字", { description: "あ".repeat(500) }, []],
    ["説明の改行は送信時に CRLF になっても 1 文字", { description: "\r\n".repeat(500) }, []],
    ["説明 501 文字", { description: "あ".repeat(501) }, ["description"]],
    ["本文なし", { body: "" }, ["body"]],
    ["本文が不正", { body: "{" }, ["body"]],
    ["本文ちょうど 1 MB", { body: `"${"a".repeat(MAX_BODY_BYTES - 2)}"` }, []],
    ["本文 1 MB + 1 バイト", { body: `"${"a".repeat(MAX_BODY_BYTES - 1)}"` }, ["body"]],
    ["バイト数で数える", { body: `"${"あ".repeat(MAX_BODY_BYTES / 3)}"` }, ["body"]],
    ["出力形式が範囲外", { outputFormat: "xml" }, ["outputFormat"]],
    ["チェックボックスの値が不正", { outputEnvelope: "maybe" }, ["outputEnvelope"]],
    ["複数の違反をまとめて返す", { name: "", slug: "A", body: "x" }, ["name", "slug", "body"]],
  ];
  it.each(cases)("%s", (_, override, expected) => {
    expect(fields(validateEntry({ ...entry, ...override }))).toEqual(expected);
  });
});

describe("validateUser", () => {
  const cases: [string, RawForm, string[]][] = [
    ["最小の入力", {}, []],
    ["ユーザー名 2 文字", { username: "ab" }, ["username"]],
    ["ユーザー名 33 文字", { username: "a".repeat(33) }, ["username"]],
    ["ユーザー名 大文字", { username: "Abc" }, ["username"]],
    ["パスワード 7 文字", { password: "1234567" }, ["password"]],
    ["パスワード 72 文字", { password: "a".repeat(72) }, []],
    ["パスワード 73 文字", { password: "a".repeat(73) }, ["password"]],
    ["ロールが範囲外", { role: "root" }, ["role"]],
  ];
  it.each(cases)("%s", (_, override, expected) => {
    expect(fields(validateUser({ ...user, ...override }, "create"))).toEqual(expected);
  });
  it("更新時は空のパスワードを「変更なし」として扱う", () => {
    expect(fields(validateUser({ ...user, password: "" }, "update"))).toEqual([]);
    expect(fields(validateUser({ ...user, password: "" }, "create"))).toEqual(["password"]);
  });
});
