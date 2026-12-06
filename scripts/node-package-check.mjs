import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { mkdtemp, mkdir, readFile, readdir, writeFile, cp } from "node:fs/promises";
import { join, resolve, basename } from "node:path";
import { tmpdir } from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { unzipSync } from "fflate";

const execute = promisify(execFile);
const temp = await mkdtemp(join(tmpdir(), "txt2hand-package-"));
const workspace = join(temp, "workspace");
const cache = join(temp, "npm-cache");
await mkdir(workspace);
const release = JSON.parse(await readFile(resolve("dist/downloads/node-release.json"), "utf8"));
const packageName = basename(new URL(release.packageUrl).pathname);
let requests = 0;
const server = createServer((request, response) => {
  requests++;
  if (request.url !== `/${packageName}`) { response.writeHead(404).end(); return; }
  response.setHeader("Content-Type", "application/octet-stream");
  createReadStream(resolve("dist/downloads", packageName)).pipe(response);
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const url = `http://127.0.0.1:${server.address().port}/${packageName}`;
const request = { sections: [String.raw`中文公式 $c=\sqrt{a^2+b^2}$。`, "第二题的解答。"], filename: "clean", options: { scale: 1 } };
await writeFile(join(workspace, "job.json"), JSON.stringify(request));

async function npmRun(offline) {
  const args = ["exec", "--yes", ...(offline ? ["--offline"] : []), `--package=${url}`, "--", "txt2hand", "--request", "job.json", "--output", "out"];
  const env = { ...process.env, npm_config_cache: cache, npm_config_update_notifier: "false", npm_config_audit: "false", npm_config_fund: "false" };
  // All arguments are fixed except our loopback URL; no user input enters the shell.
  const result = process.platform === "win32"
    ? await execute(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", `npm ${args.join(" ")}`], { cwd: workspace, env, windowsHide: true, timeout: 180000 })
    : await execute("npm", args, { cwd: workspace, env, timeout: 180000 });
  return JSON.parse(result.stdout.trim());
}
try {
  const first = await npmRun(false);
  assert.equal(first.format, "zip");
  assert.equal(first.pageCount, 2);
  assert.ok(requests > 0);
  assert.deepEqual((await readdir(workspace)).sort(), ["job.json", "out"]);
  const bytes = await readFile(first.path);
  const before = requests;
  await new Promise(resolve => server.close(resolve));
  const second = await npmRun(true);
  assert.equal(second.filename, first.filename);
  assert.equal(requests, before, "Offline execution must not fetch the package.");
  assert.deepEqual(unzipSync(await readFile(second.path)), unzipSync(bytes), "Image content must match; ZIP timestamps may differ.");
  assert.deepEqual((await readdir(workspace)).sort(), ["job.json", "out"]);
  await mkdir(resolve(".artifacts/node-package"), { recursive: true });
  await cp(second.path, resolve(".artifacts/node-package/clean.zip"));
  console.log(JSON.stringify({ ok: true, mode: "npm exec + offline cache", workspaceFiles: ["job.json", "out"], temp }));
} finally {
  if (server.listening) await new Promise(resolve => server.close(resolve));
}
