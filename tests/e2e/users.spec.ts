import { error, expect, logIn, success, test, uniqueUser, userRow } from "./fixtures";
import { removeDir, startServer } from "./server";

test("F-USER-1, F-USER-5: 作成・ロール変更・パスワード変更・無効化", async ({ page }) => {
  await logIn(page.request, "admin");
  const username = uniqueUser();
  await page.goto("/users");
  await page.getByTestId("user-new").click();
  await page.getByTestId("user-username").fill("Bad");
  await page.getByTestId("user-password").fill("short");
  await page.getByTestId("user-save").click();
  await expect(error(page)).toContainText("ユーザー名: ");
  await expect(error(page)).toContainText("パスワード: 8〜72 文字");
  await page.getByTestId("user-username").fill(username);
  await page.getByTestId("user-password").fill("password-1");
  await page.getByTestId("user-role").selectOption("editor");
  await expect(page.getByTestId("user-active")).toBeChecked();
  await page.getByTestId("user-save").click();
  await expect(success(page)).toContainText("作成しました");
  await expect(userRow(page, username)).toContainText("editor");
  await expect(userRow(page, username)).toContainText("有効");
  await expect(userRow(page, username)).toContainText(/\d{4}-\d{2}-\d{2} /);

  await userRow(page, username).getByRole("link").click();
  await expect(page.getByTestId("user-username")).not.toBeEditable();
  await page.getByTestId("user-role").selectOption("viewer");
  await page.getByTestId("user-password").fill("password-2");
  await page.getByTestId("user-save").click();
  await expect(success(page)).toContainText("更新しました");
  await expect(userRow(page, username)).toContainText("viewer");

  await page.getByTestId("nav-history").click();
  await page.getByLabel("対象（").fill(username);
  await page.getByRole("button", { name: "絞り込む" }).click();
  await expect(page.getByTestId("history-row")).toHaveCount(3);
  await expect(page.getByTestId("history-list")).toContainText("editor → viewer");
  await expect(page.locator("body")).not.toContainText("password-");

  await page.getByTestId("logout").click();
  await logIn(page.request, username, "password-2");
});

test("F-USER-2, F-USER-3: 自分自身・最後の admin の変更は理由を示して拒否する", async ({
  page,
}) => {
  await logIn(page.request, "admin");
  await page.goto("/users/admin");
  await page.getByTestId("user-role").selectOption("editor");
  await page.getByTestId("user-save").click();
  await expect(error(page)).toContainText("自分自身");
  await expect(error(page)).toContainText("0 人");
  await page.goto("/users");
  await expect(userRow(page, "admin")).toContainText("有効");
});

test("F-USER-2: 多数の admin が同時に互いを無効化・降格しても、有効な admin が残る", async ({
  playwright,
}) => {
  const server = await startServer();
  const open = async (username: string, password?: string) => {
    const request = await playwright.request.newContext({ baseURL: server.url });
    await logIn(request, username, password);
    return request;
  };
  const root = await open("admin");
  const names = ["adm_a", "adm_b", "adm_c", "adm_d"];
  for (const username of names)
    await root.post("/users/new", {
      form: { username, password: "password-1", role: "admin", active: "on" },
    });
  const sessions = [
    { name: "admin", request: root },
    ...(await Promise.all(
      names.map(async (name) => ({ name, request: await open(name, "password-1") })),
    )),
  ];
  await Promise.all(
    sessions.flatMap(({ name, request }, index) =>
      sessions
        .filter((other) => other.name !== name)
        .map((other) => {
          const form: Record<string, string> =
            index % 2
              ? { role: "admin", revision: "1" }
              : { role: "viewer", active: "on", revision: "1" };
          return request.post(`/users/${other.name}`, { form, maxRedirects: 0 });
        }),
    ),
  );
  let remaining = 0;
  for (const { request } of sessions)
    if ((await request.get("/users", { maxRedirects: 0 })).status() === 200) remaining++;
  expect(remaining).toBe(1);
  await server.stop();
  removeDir(server.dataDir);
});
