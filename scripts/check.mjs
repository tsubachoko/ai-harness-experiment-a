// すべての検証をまとめて行う。互いに依存しないものは同時に走らせ、失敗したものだけ出力を見せる。
import { spawn } from "node:child_process";

function run(label, command, args) {
  const started = Date.now();
  return new Promise((resolve) => {
    let output = "";
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    for (const stream of [child.stdout, child.stderr])
      stream.on("data", (chunk) => {
        output += chunk;
      });
    child.on("close", (code) => {
      const seconds = ((Date.now() - started) / 1000).toFixed(1);
      console.log(`${code === 0 ? "ok  " : "FAIL"} ${label} (${seconds}s)`);
      if (code !== 0) console.log(output);
      resolve(code === 0);
    });
  });
}

const npm = (script) => run(script, "npm", ["run", "--silent", script]);

const results = await Promise.all([
  npm("lint"),
  npm("typecheck"),
  npm("test"),
  npm("build").then((built) => built && npm("e2e")),
]);
process.exit(results.every(Boolean) ? 0 : 1);
