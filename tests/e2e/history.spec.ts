import {
  createEntry,
  error,
  expect,
  logIn,
  publicState,
  publish,
  success,
  test,
  uniqueSlug,
} from "./fixtures";

test.beforeEach(({ page }) => logIn(page.request, "editor"));

test("F-HIST-1, F-HIST-3, F-HIST-4: 履歴を確認し、過去の内容に復元する", async ({ page }) => {
  await page.goto(await createEntry(page.request, uniqueSlug(), { body: "[1]" }));
  await page.getByTestId("entry-body").fill("[2]");
  await page.getByTestId("entry-save").click();
  await expect(success(page)).toBeVisible();
  await page.getByTestId("entry-history").click();
  const rows = page.getByTestId("history-row");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("更新");
  await expect(rows.nth(0)).toContainText("[1] → [2]");
  await expect(rows.nth(0)).toContainText("操作者: editor");
  await rows.nth(0).getByRole("link").click();
  await expect(page.getByRole("row", { name: "本文" })).toContainText("[1]");
  await page.goBack();

  await rows.nth(1).getByTestId("history-restore").click();
  await expect(success(page)).toContainText("バージョン 3 として復元");
  await expect(page.getByTestId("entry-body")).toHaveValue("[1]");
  await page.getByTestId("entry-history").click();
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText("復元");
});

test("F-HIST-4: 削除済みの復元は、slug が再利用されていない場合だけできる", async ({ page }) => {
  const slug = uniqueSlug();
  const path = await createEntry(page.request, slug);
  await publish(page.request, path);
  await page.request.post(path, { form: { intent: "delete" } });
  const blocker = await createEntry(page.request, slug);

  await page.goto(path);
  await expect(error(page)).toContainText("変更履歴");
  await page.goto(`/history?entry=${path.split("/").pop()}`);
  const restore = page.getByTestId("history-restore").first();
  await restore.click();
  await expect(error(page)).toContainText("再利用されている");

  await page.request.post(blocker, { form: { intent: "delete" } });
  await page.goto(`/history?entry=${path.split("/").pop()}`);
  await restore.click();
  await expect(success(page)).toContainText("非公開で、担当者はあなたです");
  await expect(publicState(page)).toHaveAttribute("data-state", "unpublished");
});

test("F-HIST-2: 種別・対象・操作者で絞り込み、ページを移っても条件を保つ", async ({
  page,
  playwright,
  server,
}) => {
  const admin = await playwright.request.newContext({ baseURL: server.url });
  await logIn(admin, "admin");
  const slug = uniqueSlug("page");
  for (let i = 0; i < 51; i++) await createEntry(page.request, `${slug}-${i}`);
  await createEntry(admin, `${slug}-admin`);

  await page.goto("/history");
  await page.getByLabel("対象の種別").selectOption("entry");
  await page.getByLabel("対象（").fill(slug);
  await page.getByLabel("操作者").selectOption("editor");
  await page.getByRole("button", { name: "絞り込む" }).click();
  await expect(page.getByText("51 件（新しい順）")).toBeVisible();
  const rows = page.getByTestId("history-row");
  await expect(rows).toHaveCount(50);
  await expect(rows.first()).toContainText(`${slug}-50`);
  await page.getByRole("link", { name: "古い履歴" }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(`${slug}-0`);
  await page.getByLabel("対象の種別").selectOption("user");
  await page.getByRole("button", { name: "絞り込む" }).click();
  await expect(page.getByTestId("history-list")).toContainText("該当する履歴はありません");
});
