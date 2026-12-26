import {
  createEntry,
  entryForm,
  error,
  expect,
  logIn,
  publicState,
  publish,
  row,
  success,
  test,
  uniqueSlug,
} from "./fixtures";

test.beforeEach(({ page }) => logIn(page.request, "editor"));

test("F-ENTRY-1, F-ENTRY-6, F-PUB-1〜3: 作成・公開し、本文は公開するまで、出力設定はすぐに反映される", async ({
  page,
  request,
}) => {
  const slug = uniqueSlug();
  const url = `/api/public/${slug}`;
  const text = async () => (await request.get(url)).text();
  await page.goto("/entries");
  await page.getByTestId("entry-new").click();
  await page.getByTestId("entry-name").fill("設定データ");
  await page.getByTestId("entry-slug").fill(slug);
  await page.getByTestId("entry-body").fill('{"b": [1, 2.0],\n "2": 12345678901234567890}');
  await page.getByTestId("entry-save").click();
  await expect(success(page)).toContainText("作成しました");
  await expect(publicState(page)).toHaveAttribute("data-state", "unpublished");
  expect((await request.get(url)).status()).toBe(404);

  await page.getByTestId("entry-publish").click();
  await expect(success(page)).toContainText("バージョン 1 を公開しました");
  await expect(publicState(page)).toHaveAttribute("data-state", "published");
  const pretty = await request.get(url);
  expect(pretty.status()).toBe(200);
  expect(pretty.headers()["content-type"]).toMatch(/^application\/json/);
  const body = '{\n  "b": [\n    1,\n    2.0\n  ],\n  "2": 12345678901234567890\n}';
  expect(await pretty.text()).toBe(body);

  await page.getByTestId("entry-body").fill("[3]");
  await page.getByTestId("entry-save").click();
  await expect(publicState(page)).toHaveAttribute("data-state", "stale");
  expect(await text()).toBe(body);

  await page.getByTestId("output-format").selectOption("minified");
  await page.getByTestId("output-envelope").check();
  await page.getByTestId("entry-save").click();
  await expect(page.getByTestId("entry-publish")).toHaveText("バージョン 3 を公開");
  const envelope = (version: number, data: string) =>
    new RegExp(`^{"slug":"${slug}","version":${version},"updatedAt":"[^"]+Z","data":${data}}$`);
  expect(await text()).toMatch(envelope(1, '{"b":\\[1,2.0\\],"2":12345678901234567890}'));

  await page.getByTestId("entry-publish").click();
  await expect(publicState(page)).toHaveAttribute("data-state", "published");
  expect(await text()).toMatch(envelope(3, "\\[3\\]"));

  await page.getByTestId("entry-unpublish").click();
  await expect(success(page)).toContainText("非公開にしました");
  await expect(publicState(page)).toHaveAttribute("data-state", "unpublished");
  const missing = await request.get("/api/public/no-such-slug");
  const hidden = await request.get(url);
  expect(hidden.status()).toBe(404);
  expect(await hidden.text()).toBe(await missing.text());
  await page.getByTestId("entry-history").click();
  await expect(page.getByTestId("history-row").first()).toContainText("非公開");
  await expect(page.getByTestId("history-row").nth(1)).toContainText("公開版のバージョン 1 → 3");
});

test("F-PUB-4: 見ていない内容は公開させず、保存していない入力は残す", async ({ page, request }) => {
  const slug = uniqueSlug();
  const path = await createEntry(page.request, slug);
  await page.goto(path);
  await page.request.post(path, {
    form: { ...entryForm(slug, { body: '"unseen"' }), intent: "save", version: "1" },
  });
  await page.getByTestId("entry-name").fill("編集中");
  // 保存を断られたあとや、2 回目の操作でも、見ていないバージョン 2 を公開しない
  for (const button of ["entry-publish", "entry-save", "entry-publish", "entry-publish"]) {
    await page.getByTestId(button).click();
    await expect(error(page)).toContainText(
      button === "entry-save" ? "保存しません" : "公開しません",
    );
    expect((await request.get(`/api/public/${slug}`)).status()).toBe(404);
  }
  await expect(page.getByTestId("entry-name")).toHaveValue("編集中");
  await page.getByRole("link", { name: "最新の内容を読み込む" }).click();
  await expect(page.getByTestId("entry-body")).toHaveValue('"unseen"');
  await page.getByTestId("entry-name").fill("編集中");
  await page.getByTestId("entry-publish").click();
  await expect(success(page)).toContainText("バージョン 2 を公開しました");
  await expect(page.getByTestId("entry-name")).toHaveValue("編集中");
});

test("F-ENTRY-1: 違反した項目と理由を示し、入力を失わない", async ({ page }) => {
  const taken = uniqueSlug();
  await createEntry(page.request, taken);
  await page.goto("/entries/new");
  await page.getByTestId("entry-slug").fill("Bad Slug");
  await page.getByTestId("entry-body").fill('{"a":');
  await page.getByTestId("entry-save").click();
  await expect(error(page)).toContainText("名前: 必須です");
  await expect(error(page)).toContainText("slug: ");
  await expect(error(page)).toContainText("本文 (JSON): JSON が途中で終わっています");
  await expect(error(page)).toBeFocused();
  await expect(page.getByTestId("entry-body")).toHaveValue('{"a":');

  await page.getByTestId("entry-name").fill("n");
  await page.getByTestId("entry-slug").fill(taken);
  await page.getByTestId("entry-body").fill(`"${"a".repeat(1024 * 1024)}"`);
  await page.getByTestId("entry-save").click();
  await expect(error(page)).toContainText("1 MB");
  await page.getByTestId("entry-body").fill("{}");
  await page.getByTestId("entry-save").click();
  await expect(error(page)).toContainText("使われています");
});

test("F-ENTRY-1, N-5: 上限ちょうどの本文は保存でき、巨大な送信もエラーを表示する", async ({
  page,
  request,
}) => {
  const slug = uniqueSlug();
  const body = `"${"あ".repeat((1024 * 1024 - 4) / 3)}"`;
  await publish(page.request, await createEntry(page.request, slug, { body }));
  expect(await (await request.get(`/api/public/${slug}`)).text()).toBe(body);

  await page.goto("/entries/new");
  await page.getByTestId("entry-body").fill("a".repeat(8 * 1024 * 1024));
  await page.getByTestId("entry-save").click();
  await expect(error(page)).toContainText("大きすぎます");
});

test("F-ENTRY-2: slug を変えると公開 URL も移る", async ({ page, request }) => {
  const [from, to] = [uniqueSlug("from"), uniqueSlug("to")];
  const path = await createEntry(page.request, from);
  await publish(page.request, path);
  await page.goto(path);
  await page.getByTestId("entry-slug").fill(to);
  await page.getByTestId("entry-description").fill("説明\n2 行目");
  await page.getByTestId("entry-save").click();
  await expect(success(page)).toBeVisible();
  await expect(page.getByTestId("entry-description")).toHaveValue("説明\n2 行目");
  expect((await request.get(`/api/public/${from}`)).status()).toBe(404);
  expect((await request.get(`/api/public/${to}`)).status()).toBe(200);
});

test("F-ENTRY-3: 先に更新されていたら競合として断り、入力は残す", async ({ page, context }) => {
  const path = await createEntry(page.request, uniqueSlug());
  await page.goto(path);
  const other = await context.newPage();
  await other.goto(path);
  await other.getByTestId("entry-name").fill("先の更新");
  await other.getByTestId("entry-save").click();
  await expect(success(other)).toBeVisible();
  // 背面のタブは描画が間引かれ、操作のたびに 1〜2 秒待たされる
  await page.bringToFront();

  await page.getByTestId("entry-name").fill("後の更新");
  // 2 回押しても、競合を見落として上書きしない
  for (let i = 0; i < 2; i++) {
    await page.getByTestId("entry-save").click();
    await expect(error(page)).toContainText("競合");
  }
  await expect(page.getByTestId("entry-name")).toHaveValue("後の更新");
  await page.getByRole("link", { name: "最新の内容を読み込む" }).click();
  await expect(page.getByTestId("entry-name")).toHaveValue("先の更新");
  await page.getByTestId("entry-name").fill("後の更新");
  await page.getByTestId("entry-save").click();
  await expect(success(page)).toBeVisible();
});

test("F-ENTRY-4, F-ENTRY-5: 確認してから削除し、slug を再利用できる", async ({ page, request }) => {
  const slug = uniqueSlug();
  const path = await createEntry(page.request, slug);
  await publish(page.request, path);
  await page.goto(path);
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByTestId("entry-delete").click();
  expect((await request.get(`/api/public/${slug}`)).status()).toBe(200);

  page.once("dialog", (dialog) => dialog.accept());
  await page.getByTestId("entry-delete").click();
  await expect(success(page)).toContainText("削除しました");
  await expect(row(page, slug)).toHaveCount(0);
  expect((await request.get(`/api/public/${slug}`)).status()).toBe(404);
  await page.goto(`/history?target=${slug}`);
  // 作成・公開・削除。削除に伴う「非公開」は記録しない（F-PUB-5）
  await expect(page.getByTestId("history-row")).toHaveCount(3);
  await expect(page.getByTestId("history-row").first()).toContainText("削除");
  await createEntry(page.request, slug);
  expect((await request.get(`/api/public/${slug}`)).status()).toBe(404);
});

test("F-LIST-1〜4: 一覧の表示・検索・絞り込み・並び順", async ({ page }) => {
  const group = uniqueSlug("list");
  const stale = await createEntry(page.request, `${group}-c`, { name: `gamma ${group}` });
  await publish(page.request, stale);
  await page.request.post(stale, {
    form: { ...entryForm(`${group}-c`, { name: `gamma2 ${group}` }), intent: "save", version: "1" },
  });
  await publish(
    page.request,
    await createEntry(page.request, `${group}-a`, { name: `Alpha ${group}` }),
  );
  await createEntry(page.request, `${group}-b`, { name: `beta ${group}` });
  await page.goto("/entries");
  await page.getByTestId("entry-search").fill(group.toUpperCase());
  const rows = page.getByTestId("entry-row");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toHaveAttribute("data-slug", `${group}-b`);
  for (const text of ["Alpha", `${group}-a`, "公開中", "editor"])
    await expect(row(page, `${group}-a`)).toContainText(text);
  await expect(row(page, `${group}-c`)).toContainText("未公開の変更あり");

  for (const [label, state, slug] of [
    ["公開中", "published", `${group}-a`],
    ["非公開", "unpublished", `${group}-b`],
    ["未公開の変更あり", "stale", `${group}-c`],
  ] as const) {
    await page.getByTestId("entry-state-filter").selectOption({ label });
    await expect(row(page, slug)).toHaveAttribute("data-state", state);
    await expect(row(page, slug)).toHaveAttribute("data-owner", "editor");
    await expect(rows).toHaveCount(1);
  }

  await page.getByTestId("entry-search").fill("no-such-entry");
  await expect(page.getByTestId("entry-list")).toContainText("一致するエントリはありません");
});

test("F-API-1〜4: 応答が変わるまでは 304、変わったら古い ETag に 200、公開中でなければ 404 を返す", async ({
  request,
  page,
}) => {
  const slug = uniqueSlug("etag");
  const url = `/api/public/${slug}`;
  const get = (etag?: string, target = url) =>
    request.get(target, { headers: etag ? { "If-None-Match": etag } : {} });
  const path = await createEntry(page.request, slug, { body: "[1]" });
  let version = 1;
  const save = async (override: Record<string, string>) => {
    const form = { ...entryForm(slug, override), intent: "save", version: String(version++) };
    expect((await page.request.post(path, { form, maxRedirects: 0 })).status()).toBe(302);
  };
  expect((await get('W/"x"')).status()).toBe(404);
  expect((await get("*")).status()).toBe(404);

  const seen = new Map<string, string>();
  /** いまの ETag が過去のどれとも違い、過去の ETag には 200 で本文を返すことを確かめる。 */
  const expectChanged = async (label: string) => {
    const fresh = await get();
    const { etag } = fresh.headers();
    expect(fresh.status(), label).toBe(200);
    expect(etag, label).toMatch(/^W\/"[\w-]+"$/);
    for (const [old, when] of seen) {
      const response = await get(old);
      expect(response.status(), `${when} の ETag を ${label} のあとに使う`).toBe(200);
      expect(await response.text()).toBe(await fresh.text());
    }
    seen.set(etag as string, label);
    const same = await get(etag);
    expect(same.status(), label).toBe(304);
    expect(same.headers().etag).toBe(etag);
    expect((await same.body()).length).toBe(0);
    return etag as string;
  };
  await publish(page.request, path, version);
  const first = await expectChanged("公開");
  await save({ body: "[2]" });
  expect((await get(first)).status(), "公開していない変更").toBe(304);
  await publish(page.request, path, version);
  await expectChanged("公開版の更新");
  await save({ body: "[2]", outputFormat: "minified" });
  await expectChanged("出力形式");
  await save({ body: "[2]", outputFormat: "minified", outputEnvelope: "on" });
  await expectChanged("エンベロープ");
  await save({ body: "[1]" });
  await publish(page.request, path, version);
  await expectChanged("最初と同じ内容の公開");

  await page.request.post(path, { form: { intent: "unpublish" } });
  for (const etag of [...seen.keys(), "*"]) {
    const hidden = await get(etag);
    const missing = await get(etag, "/api/public/no-such-slug");
    expect([hidden.status(), await hidden.text()]).toEqual([404, await missing.text()]);
    expect(hidden.headers().etag).toBeUndefined();
  }
  await publish(page.request, path, version);
  await expectChanged("非公開にしたあとの再公開");
});

test("公開エンドポイントは GET 以外を受け付けない", async ({ request }) => {
  expect((await request.post("/api/public/x")).status()).toBe(405);
});

test("スクリプトが動き出す前の入力も失わない", async ({ page }) => {
  const slug = uniqueSlug("early");
  await createEntry(page.request, slug);
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/assets/*.js", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/entries", { waitUntil: "commit" });
  await page.getByTestId("entry-search").fill(slug);
  await page.getByTestId("entry-state-filter").selectOption("unpublished");
  await page.getByTestId("entry-mine").check();
  release();
  await expect(page).toHaveURL(new RegExp(`q=${slug}&state=unpublished&mine=on`));
  await expect(page.getByTestId("entry-row")).toHaveCount(1);
  await expect(page.getByTestId("entry-search")).toHaveValue(slug);
});

test("JavaScript が動かなくても、保存・公開とエラー表示ができる", async ({ browser, server }) => {
  const context = await browser.newContext({ baseURL: server.url, javaScriptEnabled: false });
  await logIn(context.request, "editor");
  const page = await context.newPage();
  await page.goto("/entries/new");
  await page.getByTestId("entry-name").fill("early");
  await page.getByTestId("entry-body").fill("[1]");
  await page.getByTestId("output-envelope").check();
  await page.getByTestId("entry-save").click();
  await expect(error(page)).toContainText("slug: 必須です");
  await expect(page.getByTestId("entry-name")).toHaveValue("early");
  await expect(page.getByTestId("output-envelope")).toBeChecked();
  await page.getByTestId("entry-slug").fill(`${uniqueSlug("nojs")}`);
  await page.getByTestId("entry-save").click();
  await expect(success(page)).toContainText("作成しました");
  await page.getByTestId("entry-publish").click();
  await expect(success(page)).toContainText("バージョン 1 を公開しました");

  // 競合で断られた画面には自分の入力が見えている。見ていないバージョン 2 を公開させない（F-PUB-4）
  const other = await context.newPage();
  await other.goto(page.url());
  await other.getByTestId("entry-body").fill("[2]");
  await other.getByTestId("entry-save").click();
  await page.getByTestId("entry-body").fill("[3]");
  for (const [button, message] of [
    ["entry-save", "保存しませんでした"],
    ["entry-publish", "公開しませんでした"],
  ] as const) {
    await page.getByTestId(button).click();
    await expect(error(page)).toContainText(message);
  }
  await context.close();
});
