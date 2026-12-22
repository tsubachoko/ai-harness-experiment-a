import { type APIRequestContext, test as base, expect, type Page } from "@playwright/test";
import { removeDir, type Server, startServer } from "./server";

/** ワーカーごとに空のデータで 1 つ起動する。テストは uniqueSlug で互いのデータを避ける。 */
export const test = base.extend<object, { server: Server }>({
  server: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright が分割代入の形を要求する
    async ({}, use) => {
      const server = await startServer();
      await use(server);
      await server.stop();
      removeDir(server.dataDir);
    },
    { scope: "worker" },
  ],
  baseURL: ({ server }, use) => use(server.url),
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

export const error = (page: Page) => page.getByTestId("message-error");
export const success = (page: Page) => page.getByTestId("message-success");
export const row = (page: Page, slug: string) =>
  page.locator(`[data-testid="entry-row"][data-slug="${slug}"]`);
export const userRow = (page: Page, username: string) =>
  page.locator(`[data-testid="user-row"][data-username="${username}"]`);
