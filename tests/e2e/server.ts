import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const tempDir = () => mkdtempSync(join(tmpdir(), "cms-e2e-"));

async function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const probe = createServer().listen(0, () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });
}

export type Server = {
  url: string;
  dataDir: string;
  startupMs: number;
  stop: (signal?: NodeJS.Signals) => Promise<void>;
};

/** 利用者と同じ `npm start` で起動する。ビルド済みであること。 */
export async function startServer(dataDir = tempDir()): Promise<Server> {
  const port = await freePort();
  const url = `http://localhost:${port}`;
  const started = Date.now();
  // npm の子プロセスまでまとめて止められるよう、プロセスグループを分ける
  const child = spawn("npm", ["start"], {
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, NODE_ENV: "production" },
    stdio: ["ignore", "ignore", "pipe"],
    detached: true,
  });
  let output = "";
  child.stderr.on("data", (chunk) => {
    output += chunk;
  });
  const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
  const stop = async (signal: NodeJS.Signals = "SIGKILL") => {
    if (child.pid && child.exitCode === null && child.signalCode === null)
      process.kill(-child.pid, signal);
    await exited;
  };
  while (Date.now() - started < 15_000) {
    const ready = await fetch(`${url}/healthz`).then(
      (response) => response.status === 200,
      () => false,
    );
    if (ready) return { url, dataDir, startupMs: Date.now() - started, stop };
    if (child.exitCode !== null) break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  await stop();
  throw new Error(`サーバーが起動しない:\n${output}`);
}

export const removeDir = (path: string) => rmSync(path, { recursive: true, force: true });
