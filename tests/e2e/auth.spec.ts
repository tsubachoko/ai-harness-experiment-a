import {
  createEntry,
  entryForm,
  error,
  expect,
  logIn,
  test,
  uniqueSlug,
  uniqueUser,
  userRow,
} from "./fixtures";

test("F-AUTH-1: 未ログインはログイン画面へ誘導し、ログイン後に元の画面へ戻す", async ({ page }) => {
  for (const path of [
    "/",
    "/entries",
    "/entries/new",
    "/entries/1",
    "/history",
    "/users",
    "/nope",
  ]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login/);
  }
  await page.goto("/history?type=entry");
  await page.getByTestId("login-username").fill("viewer");
  await page.getByTestId("login-password").fill("viewer1234");
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/history\?type=entry$/);
});

test("F-AUTH-1: 外部サイトへは誘導しない", async ({ request }) => {
  for (const next of ["https://example.com", "//example.com", "/\\example.com"]) {
    const response = await request.post("/login", {
      form: { username: "viewer", password: "viewer1234", next },
      maxRedirects: 0,
    });
    expect(response.headers().location).toBe("/entries");
  }
});

test("F-AUTH-2, F-AUTH-4: 誤りは理由を示し、ログアウト後は古い Cookie も使えない", async ({
  page,
  context,
}) => {
  await page.goto("/login");
  await page.getByTestId("login-username").fill("editor");
  await page.getByTestId("login-password").fill("wrong");
  await page.getByTestId("login-submit").click();
  await expect(error(page)).toContainText("正しくありません");
  await expect(page.getByTestId("login-username")).toHaveValue("editor");

  await page.getByTestId("login-password").fill("editor1234");
  await page.getByTestId("login-submit").click();
  await expect(page.getByTestId("entry-list")).toBeVisible();

  const cookies = await context.cookies();
  await page.getByTestId("logout").click();
  await expect(page).toHaveURL(/\/login/);
  await context.addCookies(cookies);
  await page.goto("/entries");
  await expect(page).toHaveURL(/\/login/);
});

test("F-AUTH-3, F-AUTH-6: 無効化すると次の操作から未ログイン扱いになり、ログインもできない", async ({
  page,
  browser,
  server,
}) => {
  const username = uniqueUser();
  const admin = await browser.newContext({ baseURL: server.url });
  await logIn(admin.request, "admin");
  const form = { username, password: "password-1", role: "editor", active: "on" };
  await admin.request.post("/users/new", { form });

  await logIn(page.request, username, "password-1");
  const slug = uniqueSlug();
  await page.goto("/entries/new");
  await page.getByTestId("entry-name").fill("late");
  await page.getByTestId("entry-slug").fill(slug);
  await page.getByTestId("entry-body").fill("{}");

  const adminPage = await admin.newPage();
  await adminPage.goto("/users");
  await userRow(adminPage, username).getByRole("link").click();
  await adminPage.getByTestId("user-active").uncheck();
  await adminPage.getByTestId("user-save").click();
  await expect(userRow(adminPage, username)).toContainText("無効");

  await page.getByTestId("entry-save").click();
  await expect(page).toHaveURL(/\/login/);
  await expect(error(page)).toBeVisible();
  await adminPage.goto(`/entries?q=${slug}`);
  await expect(adminPage.getByTestId("entry-row")).toHaveCount(0);

  await page.getByTestId("login-username").fill(username);
  await page.getByTestId("login-password").fill("password-1");
  await page.getByTestId("login-submit").click();
  await expect(error(page)).toContainText("無効化されている");
  await admin.close();
});

test("F-AUTH-5, F-ENTRY-7, F-USER-4, F-OWN-2: 直接リクエストでも権限を確かめる", async ({
  page,
  playwright,
  server,
}) => {
  const as = async (username?: string, password?: string) => {
    const request = await playwright.request.newContext({ baseURL: server.url });
    if (username) await logIn(request, username, password);
    return request;
  };
  const editor = await as("editor");
  const slug = uniqueSlug();
  const path = await createEntry(editor, slug);
  const history = await (await editor.get(`/history?entry=${path.split("/").pop()}`)).text();
  const restorePath = /action="(\/history\/\d+)"/.exec(history)?.[1] as string;

  const writes: [string, Record<string, string>][] = [
    ["/entries/new", entryForm(uniqueSlug())],
    [path, { ...entryForm(slug, { name: "x" }), intent: "save", version: "1" }],
    [path, { intent: "delete" }],
    [path, { intent: "publish", version: "1" }],
    [path, { intent: "unpublish" }],
    [restorePath, {}],
  ];
  const userWrites: typeof writes = [
    ["/users/new", { username: uniqueUser(), password: "password-1", role: "admin", active: "on" }],
    ["/users/viewer", { role: "admin", active: "on", revision: "1" }],
  ];
  const expectAll = async (
    username: string | undefined,
    list: typeof writes,
    status: number,
    password?: string,
  ) => {
    const request = await as(username, password);
    for (const [url, form] of list)
      for (const target of [url, `${url}.data`]) {
        const response = await request.post(target, { form, maxRedirects: 0 });
        const code = response.status();
        // クライアント遷移用の .data は、リダイレクトを 202 の本文で伝える
        if (status === 302 && target.endsWith(".data")) expect(code, target).toBe(202);
        else expect(code, `${username} ${target}`).toBe(status);
      }
  };
  await expectAll(undefined, [...writes, ...userWrites], 302);
  await expectAll("viewer", [...writes, ...userWrites], 403);
  await expectAll("editor", userWrites, 403);
  // 担当でない editor と、担当者を変えようとする担当者（F-OWN-3）
  const other = uniqueUser();
  await (await as("admin")).post("/users/new", {
    form: { username: other, password: "password-1", role: "editor", active: "on" },
  });
  const entryWrites = writes.filter(([url]) => url !== "/entries/new");
  await expectAll(other, entryWrites, 403, "password-1");
  const reassign = { ...entryForm(slug), intent: "save", version: "1", owner: "admin" };
  await expectAll("editor", [[path, reassign]], 403);

  expect((await editor.get("/users")).status()).toBe(403);
  await editor.dispose();

  await logIn(page.request, "viewer");
  await page.goto("/users");
  await expect(error(page)).toContainText("権限がありません");
  await expect(page.getByTestId("nav-users")).toHaveCount(0);
  await page.goto("/entries");
  await expect(page.getByTestId("entry-new")).toHaveCount(0);
  await page.goto(path);
  await expect(page.getByTestId("entry-name")).toHaveValue(`Name ${slug}`);
  await expect(page.getByTestId("entry-body")).not.toBeEditable();
  await expect(page.getByTestId("entry-public-state")).toBeVisible();
  await expect(page.getByTestId("entry-publish")).toHaveCount(0);
  await expect(page.getByTestId("entry-unpublish")).toHaveCount(0);
  await expect(page.getByTestId("output-format")).toBeDisabled();
  await expect(page.getByTestId("entry-save")).toHaveCount(0);
  await expect(page.getByTestId("entry-delete")).toHaveCount(0);
  await page.getByTestId("entry-history").click();
  await expect(page.getByTestId("history-row")).toHaveCount(1);
  await expect(page.getByTestId("history-restore")).toHaveCount(0);
});
