import { build } from "esbuild";
import { cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { resolve, join, relative } from "node:path";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { zipSync } from "fflate";

const output = resolve("dist/node");
await mkdir(output, { recursive: true });
const built = await build({
  entryPoints: ["src/node/core.js"], outfile: join(output, "core.mjs"),
  bundle: true, platform: "node", format: "esm", target: "node22",
  external: ["@napi-rs/canvas"], legalComments: "external", metafile: true,
  banner: { js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);' },
});
await cp("src/node/cli.mjs", join(output, "cli.mjs"));
await cp("public/fonts", join(output, "fonts"), { recursive: true });
const rootPackage = JSON.parse(await readFile("package.json", "utf8"));
const releaseHash = createHash("sha256").update(await readFile(join(output, "core.mjs")))
  .update(await readFile("src/node/cli.mjs")).update(await readFile("package-lock.json"));
for (const font of (await readdir("public/fonts")).filter(file => file.endsWith(".ttf")).sort()) {
  releaseHash.update(await readFile(join("public/fonts", font)));
}
const coreHash = releaseHash.digest("hex").slice(0, 12);
const version = `${rootPackage.version}-${coreHash}`;
await writeFile(join(output, "package.json"), JSON.stringify({
  name: "txt2hand-node", version, private: true, type: "module",
  description: "Downloadable local txt2hand renderer; no browser or network required.",
  exports: "./core.mjs", bin: { txt2hand: "./cli.mjs" },
  scripts: { render: "node cli.mjs" }, engines: { node: ">=22.12.0" },
  dependencies: { "@napi-rs/canvas": rootPackage.devDependencies["@napi-rs/canvas"] },
}, null, 2));
await writeFile(join(output, "README.md"), `# txt2hand Node core\n\n解压后运行 npm install --omit=dev，再运行 node cli.mjs --input answers.md --output ./handwritten。\n此包包含核心 JS、字体及授权文件，不需要浏览器、computer use、Playwright 或网络渲染服务。npm 首次安装需要网络；依赖安装完毕后可离线生成。\n\n模块调用：\n\n\`\`\`js\nimport { render } from './core.mjs';\nimport { writeFile } from 'node:fs/promises';\nconst { bytes, filename, ...metadata } = await render({ markdown: '中文手写文稿', format: 'png' });\nawait writeFile(filename, bytes);\n\`\`\`\n\nNode 与浏览器共用排版和公式引擎；不同 Canvas 实现的字体栅格化和测量可能产生细微差异。\n参数与回退路径：https://jellyfish-p.github.io/txt2hand/agent.md\n`);
const dependencies = new Set(Object.keys(built.metafile.inputs).flatMap(path => {
  const match = path.replaceAll("\\", "/").match(/node_modules\/((?:@[^/]+\/)?[^/]+)/);
  return match ? [match[1]] : [];
}));
for (const name of dependencies) {
  const directory = resolve("node_modules", name);
  for (const file of await readdir(directory)) {
    if (!/^(license|copying|notice)(\.|$)/i.test(file)) continue;
    const licenseOutput = join(output, "licenses", name.replaceAll("/", "-"));
    await mkdir(licenseOutput, { recursive: true });
    await cp(join(directory, file), join(licenseOutput, file), { recursive: true });
  }
}
const files = {};
async function collect(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) await collect(path);
    else files[`txt2hand-node/${relative(output, path).replaceAll("\\", "/")}`] = new Uint8Array(await readFile(path));
  }
}
await collect(output);
const archive = zipSync(files, { level: 6 });
const downloads = resolve("dist/downloads");
await mkdir(downloads, { recursive: true });
await writeFile(join(downloads, "txt2hand-node.zip"), archive);
const sha256 = createHash("sha256").update(archive).digest("hex");
await writeFile(join(downloads, "txt2hand-node.zip.sha256"), `${sha256}  txt2hand-node.zip\n`);
console.log(JSON.stringify({ core: join(output, "core.mjs"), files: Object.keys(files).length, archiveBytes: archive.length, sha256 }));
const execute = promisify(execFile);
const packCommand = "npm pack --ignore-scripts --json --pack-destination ../downloads";
const packed = process.platform === "win32"
  ? await execute(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", packCommand], { cwd: output, windowsHide: true })
  : await execute("npm", ["pack", "--ignore-scripts", "--json", "--pack-destination", downloads], { cwd: output });
const packageFilename = JSON.parse(packed.stdout)[0].filename;
await cp(join(downloads, packageFilename), join(downloads, "txt2hand-node.tgz"));
await writeFile(join(downloads, "node-release.json"), JSON.stringify({
  version,
  packageUrl: `https://jellyfish-p.github.io/txt2hand/downloads/${packageFilename}`,
  archiveUrl: "https://jellyfish-p.github.io/txt2hand/downloads/txt2hand-node.zip",
  sha256: createHash("sha256").update(await readFile(join(downloads, packageFilename))).digest("hex"),
}, null, 2));
console.log(`npm package ready: ${packageFilename}`);
