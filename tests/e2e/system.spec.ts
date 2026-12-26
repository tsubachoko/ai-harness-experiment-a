import { cpSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { openDatabase } from "../../app/server/db.server";
import { createEntry as create, updateEntry } from "../../app/server/entries.server";
import { getUser } from "../../app/server/users.server";
import { integrityProblems } from "../integrity";
import {
  createEntry,
  entryForm,
  expect,
  logIn,
  publicState,
  publish,
  success,
  test,
  uniqueSlug,
} from "./fixtures";
import { tempDir } from "./server";

test("N-1, N-2: 書き込み中に強制終了しても、完了した操作は残り、不完全なデータはない", async ({
  playwright,
  launch,
}) => {
  const first = await launch();
  expect(first.startupMs).toBeLessThan(10_000);
  const request = await playwright.request.newContext({ baseURL: first.url });
  await logIn(request, "editor");

  const acknowledged: string[] = [];
  let next = 0;
  const writer = async () => {
    for (;;) {
      const slug = `crash-${next++}`;
      const body = JSON.stringify(slug.repeat(2000));
      const response = await request
        .post("/entries/new", {
          form: entryForm(slug, { body }),
          maxRedirects: 0,
        })
        .catch(() => null);
      if (response?.status() !== 302) return;
      const published = await publish(request, response.headers().location as string).then(
        () => true,
        () => false,
      );
      if (!published) return;
      acknowledged.push(slug);
    }
  };
  const writers = Promise.all([1, 2, 3, 4].map(writer));
  await expect.poll(() => acknowledged.length, { timeout: 15_000 }).toBeGreaterThan(50);
  await first.stop("SIGKILL");
  await writers;

  const second = await launch(first.dataDir);
  for (const slug of acknowledged) {
    const response = await fetch(`${second.url}/api/public/${slug}`);
    expect(await response.json(), slug).toBe(slug.repeat(2000));
  }
  await second.stop();
  const db = new DatabaseSync(join(first.dataDir, "cms.sqlite"));
  expect(db.prepare("PRAGMA integrity_check").get()).toEqual({ integrity_check: "ok" });
  expect(integrityProblems(db)).toEqual([]);
  db.close();
});

test("N-7: 旧版で作ったデータで起動しても、公開中の応答は 1 文字も変わらない", async ({
  launch,
}) => {
  const dataDir = tempDir();
  cpSync("tests/fixtures/v1/cms.sqlite", join(dataDir, "cms.sqlite"));
  const responses = Object.entries(
    JSON.parse(readFileSync("tests/fixtures/v1/public.json", "utf8")),
  );
  expect(responses).toHaveLength(9);
  // 2 回目の起動でも変わらない
  for (let i = 0; i < 2; i++) {
    const server = await launch(dataDir);
    for (const [slug, expected] of responses) {
      const response = await fetch(`${server.url}/api/public/${slug}`);
      expect({ status: response.status, body: await response.text() }, slug).toEqual(expected);
    }
    await server.stop();
  }
});

test("N-3: エントリ 500 件・履歴 5000 件で、一覧と検索が 2 秒以内に終わる", async ({
  browser,
  launch,
}) => {
  const dataDir = tempDir();
  const db = openDatabase(dataDir);
  db.exec("PRAGMA synchronous = OFF");
  const editor = getUser(db, "editor")?.id as number;
  const large = (n: number) =>
    JSON.stringify({ n, text: "x".repeat(n % 500 === 0 ? 1_000_000 : 2000) });
  const ids: number[] = [];
  for (let i = 0; i < 500; i++)
    ids.push(create(db, editor, entryForm(`item-${i}`, { body: large(i) })));
  for (let i = 500; i < 5000; i++) {
    const n = i % 500;
    const form = {
      ...entryForm(`item-${n}`, { body: large(i) }),
      version: String(Math.floor(i / 500)),
    };
    updateEntry(db, editor, ids[n] as number, form);
  }
  expect(db.prepare("SELECT count(*) AS n FROM history").get()).toEqual({ n: 5000 });
  db.close();

  const server = await launch(dataDir);
  const context = await browser.newContext({ baseURL: server.url });
  await logIn(context.request, "viewer");
  const page = await context.newPage();
  const measure = async (label: string, run: () => Promise<unknown>) => {
    const started = Date.now();
    await run();
    const elapsed = Date.now() - started;
    console.log(`  ${label}: ${elapsed} ms`);
    expect(elapsed, label).toBeLessThan(2000);
  };
  await measure("一覧表示", async () => {
    await page.goto("/entries");
    await expect(page.getByTestId("entry-row")).toHaveCount(500);
  });
  await measure("一覧の検索", async () => {
    await page.getByTestId("entry-search").fill("ITEM-499");
    await expect(page.getByTestId("entry-row")).toHaveCount(1);
  });
  await measure("履歴の表示", async () => {
    await page.goto("/history");
    await expect(page.getByTestId("history-row")).toHaveCount(50);
  });
  await measure("履歴の検索", async () => {
    await page.getByLabel("対象（").fill("item-499");
    await page.keyboard.press("Enter");
    await expect(page.getByText("10 件（新しい順）")).toBeVisible();
  });
});

test("N-6: 作成から削除まで、キーボードだけで操作できる", async ({ page }) => {
  const press = async (key: string) => page.keyboard.press(key);
  const tabTo = async (testId: string) => {
    for (let i = 0; i < 40; i++) {
      await press("Tab");
      if (
        (await page.evaluate(() => document.activeElement?.getAttribute("data-testid"))) === testId
      )
        return;
    }
    throw new Error(`${testId} にフォーカスを移せない`);
  };
  const slug = uniqueSlug("kbd");
  await page.goto("/login");
  await tabTo("login-username");
  await page.keyboard.type("editor");
  await press("Tab");
  await page.keyboard.type("editor1234");
  await press("Enter");
  await expect(page.getByTestId("entry-list")).toBeVisible();
  await tabTo("entry-new");
  await press("Enter");
  await expect(page.getByTestId("entry-name")).toBeVisible();
  for (const [testId, text] of [
    ["entry-name", "Keyboard"],
    ["entry-slug", slug],
    ["entry-body", "[1]"],
  ] as const) {
    await tabTo(testId);
    await page.keyboard.type(text);
  }
  await tabTo("entry-save");
  await press("Enter");
  await expect(success(page)).toContainText("作成しました");
  for (const [button, state] of [
    ["entry-publish", "published"],
    ["entry-unpublish", "unpublished"],
  ] as const) {
    await tabTo(button);
    await press("Enter");
    await expect(publicState(page)).toHaveAttribute("data-state", state);
  }
  page.once("dialog", (dialog) => dialog.accept());
  await tabTo("entry-delete");
  await press("Enter");
  await expect(success(page)).toContainText("削除しました");
});

test("N-6: すべての入力欄にラベルがある", async ({ page }) => {
  await logIn(page.request, "admin");
  const entry = await createEntry(page.request, uniqueSlug());
  for (const path of [
    "/entries",
    "/entries/new",
    entry,
    "/history",
    "/users/new",
    "/users/viewer",
  ]) {
    await page.goto(path);
    const unlabeled = await page
      .locator("input:not([type=hidden]), select, textarea")
      .evaluateAll((elements) =>
        elements
          .filter((element) => !(element as HTMLInputElement).labels?.length)
          .map((element) => element.outerHTML),
      );
    expect(unlabeled, path).toEqual([]);
  }
});

test("F-LIST-5: エントリが 1 件もないときはその旨を表示する", async ({ browser, launch }) => {
  const server = await launch();
  const context = await browser.newContext({ baseURL: server.url });
  await logIn(context.request, "viewer");
  const page = await context.newPage();
  await page.goto("/entries");
  await expect(page.getByTestId("entry-list")).toContainText("エントリはまだありません");
});

test("狭い画面でも、どの画面も横にはみ出さない", async ({ page }) => {
  await logIn(page.request, "admin");
  const slug = `long-${"a".repeat(59)}`;
  const entry = await createEntry(page.request, slug, {
    name: "W".repeat(100),
    body: JSON.stringify("x".repeat(500)),
  });
  // 無効化された担当者は、選択欄に補足つきで出る
  const owner = "w".repeat(32);
  const user = { username: owner, password: "password-1", role: "editor", active: "on" };
  await page.request.post("/users/new", { form: user });
  const save = entryForm(slug, { name: "W".repeat(100), body: JSON.stringify("x".repeat(500)) });
  await page.request.post(entry, { form: { ...save, intent: "save", version: "1", owner } });
  await page.request.post(`/users/${owner}`, { form: { role: "editor", revision: "1" } });
  await publish(page.request, entry);
  const history = `/history?entry=${entry.split("/").pop()}`;
  await page.setViewportSize({ width: 390, height: 800 });
  for (const path of ["/login", "/entries", entry, history, "/history/1", "/users", "/users/new"]) {
    await page.goto(path);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, path).toBe(0);
  }
});
