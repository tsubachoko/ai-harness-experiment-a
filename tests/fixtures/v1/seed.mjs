// 稼働中の旧版（コミット 5a58ada）に HTTP だけでデータを作り、公開エンドポイントの応答を出力する。
// 同じディレクトリの cms.sqlite と public.json はこれで作った。
//   node seed.mjs http://localhost:3000 > public.json
const url = process.argv[2];
const login = async (u) => {
  const r = await fetch(`${url}/login`, {
    method: "POST",
    redirect: "manual",
    body: new URLSearchParams({ username: u, password: `${u}1234` }),
  });
  if (r.status !== 302) throw new Error(`login ${r.status}`);
  return r.headers.get("set-cookie").split(";")[0];
};
const cookies = { admin: await login("admin"), editor: await login("editor") };
const post = async (who, path, form) => {
  const r = await fetch(url + path, {
    method: "POST",
    redirect: "manual",
    headers: { cookie: cookies[who] },
    body: new URLSearchParams(form),
  });
  if (r.status !== 302) throw new Error(`${path} ${r.status}${(await r.text()).slice(0, 300)}`);
  return r.headers.get("location");
};
const base = (slug, o = {}) => ({
  name: `Name ${slug}`,
  slug,
  description: "",
  body: '{"a":1}',
  outputFormat: "pretty",
  ...o,
});
const save = (who, path, version, form) =>
  post(who, path, { ...form, intent: "save", version: String(version) });
const restorePaths = async (path) => {
  const html = await (
    await fetch(`${url}/history?entry=${path.split("/").pop()}`, {
      headers: { cookie: cookies.admin },
    })
  ).text();
  return [...html.matchAll(/action="(\/history\/\d+)"/g)].map((m) => m[1]);
};
await post("admin", "/users/new", {
  username: "editor2",
  password: "editor21234",
  role: "editor",
  active: "on",
});
// 公開中。数値の字句・キー順・CRLF が保たれるべき本文
const p1 = await post(
  "editor",
  "/entries/new",
  base("pub-pretty", {
    name: "公開（整形）",
    description: "説明\n2 行目",
    body: '{"b": [1, 2.0],\n "2": 12345678901234567890, "e": {}}',
    published: "on",
  }),
);
await save(
  "editor",
  p1,
  1,
  base("pub-pretty", {
    name: "公開（整形）",
    description: "説明\n2 行目",
    body: '{"b": [1, 2.0, 3e2],\n "2": 12345678901234567890, "e": {}, "日本": "語"}',
    published: "on",
  }),
);
await post(
  "admin",
  "/entries/new",
  base("pub-minified", { outputFormat: "minified", body: "[ 1, 2 ]", published: "on" }),
);
const p3 = await post(
  "editor",
  "/entries/new",
  base("before-rename", { outputEnvelope: "on", body: "[1]", published: "on" }),
);
await save(
  "admin",
  p3,
  1,
  base("pub-envelope", { outputEnvelope: "on", body: "[1,2]", published: "on" }),
);
const p4 = await post("editor", "/entries/new", base("draft"));
await save("editor", p4, 1, base("draft", { published: "on" }));
await save("editor", p4, 2, base("draft", { body: "[]" }));
// 削除済み（公開中のまま削除）
const p5 = await post(
  "editor",
  "/entries/new",
  base("deleted-one", { published: "on", body: '"gone"' }),
);
await post("editor", p5, { intent: "delete" });
// 削除して復元し、また公開
const p6 = await post("editor", "/entries/new", base("revived", { published: "on", body: '"v1"' }));
await post("editor", p6, { intent: "delete" });
await post("editor", (await restorePaths(p6))[0], {});
await save(
  "editor",
  p6,
  2,
  base("revived", {
    published: "on",
    body: '"v3"',
    outputEnvelope: "on",
    outputFormat: "minified",
  }),
);
// 最後の id を削除しておく（id を再利用しないことの確認用）
const p7 = await post("admin", "/entries/new", base("last-deleted"));
await post("admin", p7, { intent: "delete" });
const out = {};
for (const slug of [
  "pub-pretty",
  "pub-minified",
  "pub-envelope",
  "revived",
  "draft",
  "deleted-one",
  "before-rename",
  "last-deleted",
  "nope",
]) {
  const r = await fetch(`${url}/api/public/${slug}`);
  out[slug] = { status: r.status, body: await r.text() };
}
console.log(JSON.stringify(out, null, 2));
