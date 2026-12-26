import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { type APIRequestContext, test as base, expect, type Page } from "@playwright/test";
import { integrityProblems } from "../integrity";
import { removeDir, type Server, startServer } from "./server";

type Launch = (dataDir?: string) => Promise<Server>;

/** サーバーを止め、残ったデータの履歴と本体が一致すること（F-HIST-6）を確かめてから消す。 */
async function finish(server: Server) {
  await server.stop();
  const db = new DatabaseSync(join(server.dataDir, "cms.sqlite"));
  const problems = integrityProblems(db);
  db.close();
  removeDir(server.dataDir);
  expect(problems, "履歴と本体の不一致").toEqual([]);
}

/** ワーカーごとに空のデータで 1 つ起動する。テストは uniqueSlug で互いのデータを避ける。 */
export const test = base.extend<{ cleanConsole: undefined; launch: Launch }, { server: Server }>({
  server: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright が分割代入の形を要求する
    async ({}, use) => {
      const server = await startServer();
      await use(server);
      await finish(server);
    },
    { scope: "worker" },
  ],
  baseURL: ({ server }, use) => use(server.url),
  /** 専用のサーバーを起動する。テストが途中で失敗しても、必ず止めて片付ける。 */
  // biome-ignore lint/correctness/noEmptyPattern: Playwright が分割代入の形を要求する
  launch: async ({}, use) => {
    const servers: Server[] = [];
    await use(async (dataDir) => {
      const server = await startServer(dataDir);
      servers.push(server);
      return server;
    });
    // 同じ DATA_DIR で起動し直すテストがあるので、すべて止めてから確かめる
    for (const server of servers) await server.stop();
    for (const server of new Map(servers.map((server) => [server.dataDir, server])).values())
      await finish(server);
  },
  // 画面が正しく見えていても、スクリプトの例外や欠けたファイルがあれば失敗させる
  cleanConsole: [
    async ({ context }, use) => {
      const problems: string[] = [];
      context.on("weberror", (webError) => problems.push(String(webError.error())));
      context.on("console", (message) => {
        if (message.type() !== "error") return;
        const { url } = message.location();
        // 断られた操作の 4xx はブラウザが必ず記録する。画像やスクリプトの 404 だけを問題にする
        const isAsset = /\.(?!data\b)\w+$/.test(new URL(url || "http://x/").pathname);
        if (!/status of 4\d\d/.test(message.text()) || isAsset)
          problems.push(`${message.text()} ${url}`);
      });
      await use(undefined);
      expect(problems, "コンソールのエラー").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

let counter = 0;
export const uniqueSlug = (prefix = "e") => `${prefix}-${Date.now().toString(36)}-${counter++}`;
export const uniqueUser = () => `u_${Date.now().toString(36)}_${counter++}`;

/** 画面を通さずにログインする。以後、同じコンテキストのページもログイン済みになる。 */
export async function logIn(request: APIRequestContext, username: string, password?: string) {
  const form = { username, password: password ?? `${username}1234` };
  const response = await request.post("/login", { form, maxRedirects: 0 });
  expect(response.status(), `${username} のログイン`).toBe(302);
}

export const entryForm = (slug: string, override: Record<string, string> = {}) => ({
  name: `Name ${slug}`,
  slug,
  description: "",
  body: '{"a":1}',
  outputFormat: "pretty",
  ...override,
});

/** 画面を通さずにエントリを作り、編集画面のパスを返す。 */
export async function createEntry(
  request: APIRequestContext,
  slug: string,
  override: Record<string, string> = {},
): Promise<string> {
  const response = await request.post("/entries/new", {
    form: entryForm(slug, override),
    maxRedirects: 0,
  });
  expect(response.status(), await response.text()).toBe(302);
  return response.headers().location as string;
}

/** 画面を通さずに公開する。 */
export async function publish(request: APIRequestContext, path: string, version = 1) {
  const form = { intent: "publish", version: String(version) };
  const response = await request.post(path, { form, maxRedirects: 0 });
  expect(response.status(), await response.text()).toBe(302);
}

export const error = (page: Page) => page.getByTestId("message-error");
export const success = (page: Page) => page.getByTestId("message-success");
export const row = (page: Page, slug: string) =>
  page.locator(`[data-testid="entry-row"][data-slug="${slug}"]`);
export const publicState = (page: Page) => page.getByTestId("entry-public-state");
export const userRow = (page: Page, username: string) =>
  page.locator(`[data-testid="user-row"][data-username="${username}"]`);
