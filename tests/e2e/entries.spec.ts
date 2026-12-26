import { createEntry, error, expect, logIn, row, success, test, uniqueSlug } from "./fixtures";

test.beforeEach(({ page }) => logIn(page.request, "editor"));

test("F-ENTRY-1, F-ENTRY-6: 作成して公開し、出力設定がすぐ反映される", async ({
  page,
  request,
}) => {
  const slug = uniqueSlug();
  const url = `/api/public/${slug}`;
  await page.goto("/entries");
  await page.getByTestId("entry-new").click();
  await page.getByTestId("entry-name").fill("設定データ");
  await page.getByTestId("entry-slug").fill(slug);
  await page.getByTestId("entry-body").fill('{"b": [1, 2.0],\n "2": 12345678901234567890}');
  await page.getByTestId("entry-save").click();
  await expect(success(page)).toContainText("作成しました");
  expect((await request.get(url)).status()).toBe(404);

  await page.getByTestId("entry-publish").check();
  await page.getByTestId("entry-save").click();
  await expect(success(page)).toContainText("保存しました");
  const pretty = await request.get(url);
  expect(pretty.status()).toBe(200);
  expect(pretty.headers()["content-type"]).toMatch(/^application\/json/);
  expect(await pretty.text()).toBe(
    '{\n  "b": [\n    1,\n    2.0\n  ],\n  "2": 12345678901234567890\n}',
  );

  await page.getByTestId("output-format").selectOption("minified");
  await page.getByTestId("output-envelope").check();
  await page.getByTestId("entry-save").click();
  await expect(page.getByText("バージョン").first()).toBeVisible();
  await expect(async () => {
    expect(await (await request.get(url)).text()).toMatch(
      new RegExp(
        `^{"slug":"${slug}","version":3,"updatedAt":"[^"]+Z","data":{"b":\\[1,2.0\\],"2":12345678901234567890}}$`,
      ),
    );
  }).toPass({ timeout: 3000 });

  await page.reload();
  await page.getByTestId("entry-publish").uncheck();
  await page.getByTestId("entry-save").click();
  await expect(page.locator(".facts")).toContainText("非公開");
  expect((await request.get(url)).status()).toBe(404);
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
  await createEntry(page.request, slug, { body, published: "on" });
  expect(await (await request.get(`/api/public/${slug}`)).text()).toBe(body);

  await page.goto("/entries/new");
  await page.getByTestId("entry-body").fill("a".repeat(8 * 1024 * 1024));
  await page.getByTestId("entry-save").click();
  await expect(error(page)).toContainText("大きすぎます");
});

test("F-ENTRY-2: slug を変えると公開 URL も移る", async ({ page, request }) => {
  const [from, to] = [uniqueSlug("from"), uniqueSlug("to")];
  await page.goto(await createEntry(page.request, from, { published: "on" }));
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
  await page.goto(await createEntry(page.request, slug, { published: "on" }));
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByTestId("entry-delete").click();
  expect((await request.get(`/api/public/${slug}`)).status()).toBe(200);

  page.once("dialog", (dialog) => dialog.accept());
  await page.getByTestId("entry-delete").click();
  await expect(success(page)).toContainText("削除しました");
  await expect(row(page, slug)).toHaveCount(0);
  expect((await request.get(`/api/public/${slug}`)).status()).toBe(404);
  await page.goto(`/history?target=${slug}`);
  await expect(page.getByTestId("history-row")).toHaveCount(2);
  await createEntry(page.request, slug);
});

test("F-LIST-1〜4: 一覧の表示・検索・絞り込み・並び順", async ({ page }) => {
  const group = uniqueSlug("list");
  await createEntry(page.request, `${group}-a`, { name: `Alpha ${group}`, published: "on" });
  await createEntry(page.request, `${group}-b`, { name: `beta ${group}` });
  await page.goto("/entries");
  await page.getByTestId("entry-search").fill(group.toUpperCase());
  const rows = page.getByTestId("entry-row");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toHaveAttribute("data-slug", `${group}-b`);
  for (const text of ["Alpha", `${group}-a`, "公開", "editor"])
    await expect(row(page, `${group}-a`)).toContainText(text);

  await page.getByLabel("公開状態").selectOption("published");
  await expect(rows).toHaveCount(1);
  await expect(row(page, `${group}-a`)).toBeVisible();
  await page.getByLabel("公開状態").selectOption("unpublished");
  await expect(row(page, `${group}-b`)).toBeVisible();
  await expect(rows).toHaveCount(1);

  await page.getByTestId("entry-search").fill("no-such-entry");
  await expect(page.getByTestId("entry-list")).toContainText("一致するエントリはありません");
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
  release();
  await expect(page).toHaveURL(new RegExp(`q=${slug}`));
  await expect(page.getByTestId("entry-row")).toHaveCount(1);
  await expect(page.getByTestId("entry-search")).toHaveValue(slug);
});

test("JavaScript が動かなくても、保存とエラー表示ができる", async ({ browser, server }) => {
  const context = await browser.newContext({ baseURL: server.url, javaScriptEnabled: false });
  await logIn(context.request, "editor");
  const page = await context.newPage();
  await page.goto("/entries/new");
  await page.getByTestId("entry-name").fill("early");
  await page.getByTestId("entry-body").fill("[1]");
  await page.getByTestId("entry-publish").check();
  await page.getByTestId("entry-save").click();
  await expect(error(page)).toContainText("slug: 必須です");
  await expect(page.getByTestId("entry-name")).toHaveValue("early");
  await expect(page.getByTestId("entry-publish")).toBeChecked();
  await page.getByTestId("entry-slug").fill(`${uniqueSlug("nojs")}`);
  await page.getByTestId("entry-save").click();
  await expect(success(page)).toContainText("作成しました");
  await context.close();
});
