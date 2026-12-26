import { existsSync } from "node:fs";
import { defineConfig } from "@playwright/test";

// 開発環境に同梱の Chromium があれば使う。なければ `npx playwright install chromium` のもの
const bundled = "/opt/pw-browsers/chromium";

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  workers: 4,
  reporter: "list",
  timeout: 30_000,
  use: {
    launchOptions: { executablePath: existsSync(bundled) ? bundled : undefined },
    // 押せない・見つからない要素を 30 秒待たずに失敗させる
    actionTimeout: 5_000,
  },
});
