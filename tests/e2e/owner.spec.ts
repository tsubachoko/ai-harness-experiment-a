import type { Browser } from "@playwright/test";
import {
  createEntry,
  entryForm,
  error,
  expect,
  logIn,
  publish,
  row,
  success,
  test,
  uniqueSlug,
  uniqueUser,
} from "./fixtures";

/** 新しい editor を作り、その人でログインした画面を返す。 */
async function newEditor(browser: Browser, url: string) {
  const username = uniqueUser();
  const admin = await browser.newContext({ baseURL: url });
  await logIn(admin.request, "admin");
  const form = { username, password: "password-1", role: "editor", active: "on" };
  await admin.request.post("/users/new", { form });
  const context = await browser.newContext({ baseURL: url });
  await logIn(context.request, username, "password-1");
  return { username, admin: await admin.newPage(), page: await context.newPage() };
}

test("F-OWN-2〜5: 担当でない editor は閲覧だけ。admin が担当者を変えると編集できる", async ({
  browser,
  server,
}) => {
  const { username, admin, page } = await newEditor(browser, server.url);
  const slug = uniqueSlug();
  const path = await createEntry(admin.request, slug);
  const history = `/history?entry=${path.split("/").pop()}`;

  await page.goto(path);
  await expect(page.getByTestId("entry-body")).toHaveValue('{"a":1}');
  await expect(page.getByTestId("entry-body")).not.toBeEditable();
  await expect(page.locator(".notice")).toContainText(
    "担当者は admin です。変更できるのは担当者と admin だけ",
  );
  for (const id of [
    "entry-save",
    "entry-delete",
    "entry-publish",
    "entry-unpublish",
    "entry-owner",
  ])
    await expect(page.getByTestId(id)).toHaveCount(0);
  await page.goto(history);
  await expect(page.getByTestId("history-row")).toHaveCount(1);
  await expect(page.getByTestId("history-restore")).toHaveCount(0);

  await admin.goto(path);
  const owner = admin.getByTestId("entry-owner");
  const currentOwner = admin.locator("dt:text-is('担当者') + dd");
  await expect(owner).toHaveValue("admin");
  await expect(owner.locator("option", { hasText: /^viewer$/ })).toHaveCount(0);
  await owner.selectOption(username);
  await admin.getByTestId("entry-save").click();
  await expect(success(admin)).toContainText("保存しました");
  await expect(admin.getByTestId("entry-publish")).toHaveText("バージョン 1 を公開");
  await admin.getByTestId("entry-history").click();
  await expect(admin.getByTestId("history-row").first()).toContainText("担当者変更");
  await expect(admin.getByTestId("history-row").first()).toContainText(`admin → ${username}`);

  await page.goto(path);
  await expect(page.getByTestId("entry-owner")).toHaveCount(0);
  await page.getByTestId("entry-name").fill("担当になった");
  await page.getByTestId("entry-save").click();
  await expect(success(page)).toContainText("保存しました");

  // 編集中に担当を外されたら、理由を示して断り、入力は残す
  await page.getByTestId("entry-name").fill("書きかけ");
  await admin.goto(path);
  await owner.selectOption("editor");
  await admin.getByTestId("entry-save").click();
  await expect(success(admin)).toBeVisible();
  await page.getByTestId("entry-save").click();
  await expect(error(page)).toContainText("担当者は editor です");
  await expect(page.getByTestId("entry-name")).toHaveValue("書きかけ");
  await page.getByTestId("entry-publish").click();
  await expect(error(page)).toContainText("担当者は editor です");

  // 無効化された担当者は選択欄に残り、付け替えられる
  await owner.selectOption(username);
  await admin.getByTestId("entry-save").click();
  await expect(currentOwner).toHaveText(username);
  await admin.request.post(`/users/${username}`, { form: { role: "editor", revision: "1" } });
  await admin.goto(path);
  await expect(owner).toHaveValue(username);
  await expect(owner.locator("option:checked")).toContainText("無効");
  await owner.selectOption("editor");
  await admin.getByTestId("entry-save").click();
  await expect(currentOwner).toHaveText("editor");
});

test("F-OWN-3: 他の admin が変えた担当者を、開いたままの画面からの保存で戻さない", async ({
  browser,
  server,
}) => {
  const { username, admin } = await newEditor(browser, server.url);
  const slug = uniqueSlug();
  const path = await createEntry(admin.request, slug);
  await admin.goto(path);
  const form = { ...entryForm(slug), intent: "save", version: "1", owner: username };
  await admin.request.post(path, { form });

  // 公開すると画面のデータだけが新しくなる。選択欄もそれに合っていなければならない
  await admin.getByTestId("entry-publish").click();
  await expect(success(admin)).toContainText("公開しました");
  await expect(admin.getByTestId("entry-owner")).toHaveValue(username);
  await admin.getByTestId("entry-name").fill("名前だけ変更");
  await admin.getByTestId("entry-save").click();
  await expect(success(admin)).toContainText("保存しました");
  await expect(admin.locator("dt:text-is('担当者') + dd")).toHaveText(username);
});

test("F-OWN-6: 自分の担当のみに絞り込み、検索・公開状態と同時に使える", async ({
  browser,
  server,
}) => {
  const { username, admin, page } = await newEditor(browser, server.url);
  const group = uniqueSlug("mine");
  await createEntry(admin.request, `${group}-theirs`);
  await createEntry(page.request, `${group}-draft`);
  await publish(page.request, await createEntry(page.request, `${group}-public`));
  await createEntry(page.request, uniqueSlug("unrelated"));

  await page.goto("/entries");
  const rows = page.getByTestId("entry-row");
  await page.getByTestId("entry-mine").check();
  await expect(rows).toHaveCount(3);
  for (const each of await rows.all()) await expect(each).toHaveAttribute("data-owner", username);
  await page.getByTestId("entry-search").fill(group);
  await expect(rows).toHaveCount(2);
  await page.getByTestId("entry-state-filter").selectOption("published");
  await expect(rows).toHaveCount(1);
  await expect(row(page, `${group}-public`)).toBeVisible();
  await page.getByTestId("entry-mine").uncheck();
  await page.getByTestId("entry-state-filter").selectOption("unpublished");
  await expect(rows).toHaveCount(2);
  await expect(row(page, `${group}-theirs`)).toHaveAttribute("data-owner", "admin");
});
