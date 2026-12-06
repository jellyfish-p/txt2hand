#!/usr/bin/env node
import { parseArgs } from "node:util";
import { readFile, mkdir } from "node:fs/promises";
import { resolve, join, delimiter } from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

function playwright() {
  const locations = [import.meta.url, pathToFileURL(join(process.cwd(), "package.json"))];
  for (const directory of (process.env.PATH || "").split(delimiter).filter(Boolean)) {
    locations.push(pathToFileURL(join(directory, "txt2hand-resolver.cjs")));
  }
  for (const location of locations) {
    try { return createRequire(location)("playwright"); } catch (error) {
      if (error.code !== "MODULE_NOT_FOUND") throw error;
    }
  }
  throw new Error("Playwright is unavailable. Run: npm exec --yes --package=playwright -- node txt2hand.mjs --input answers.md");
}

let browser;
try {
  const { values } = parseArgs({ options: {
    input: { type: "string", short: "i" }, request: { type: "string", short: "j" },
    output: { type: "string", short: "o", default: "handwritten" },
    format: { type: "string" }, name: { type: "string" },
    browser: { type: "string", default: "chromium" },
    url: { type: "string", default: "https://jellyfish-p.github.io/txt2hand/" },
    timeout: { type: "string", default: "120000" }, help: { type: "boolean", short: "h" },
  } });
  if (values.help) {
    console.log("txt2hand Playwright fallback CLI\n--input file.md | --request job.json; --input - reads stdin\n--output dir --format png|pdf --name filename --browser chromium|msedge|chrome\n--url https://jellyfish-p.github.io/txt2hand/ --timeout 120000\nPrefer the downloadable Node core package when native Canvas is available.");
  } else {
    if ((values.input !== undefined) === (values.request !== undefined)) throw new Error("Provide exactly one of --input or --request.");
    if (!["chromium", "msedge", "chrome"].includes(values.browser)) throw new Error("Unsupported --browser.");
    const timeout = Number(values.timeout);
    if (!Number.isFinite(timeout) || timeout <= 0) throw new Error("--timeout must be a positive number of milliseconds.");
    const target = new URL(values.url);
    if (!["http:", "https:"].includes(target.protocol)) throw new Error("--url must use HTTP or HTTPS.");
    if (!target.pathname.endsWith("/")) target.pathname += "/";
    const input = values.input ?? values.request;
    let text;
    if (input === "-") {
      const chunks = [];
      for await (const chunk of process.stdin) chunks.push(chunk);
      text = Buffer.concat(chunks).toString("utf8");
    } else text = await readFile(resolve(input), "utf8");
    text = text.replace(/^\uFEFF/, "");
    const request = values.request !== undefined ? JSON.parse(text) : { markdown: text };
    if (values.format !== undefined) request.format = values.format;
    if (values.name !== undefined) request.filename = values.name;
    const { chromium } = playwright();
    browser = await chromium.launch({ headless: true, timeout,
      ...(values.browser === "chromium" ? {} : { channel: values.browser }) });
    const context = await browser.newContext({ acceptDownloads: true });
    const page = await context.newPage();
    page.setDefaultTimeout(timeout);
    await page.goto(target.href, { timeout });
    await page.waitForFunction(() => window.txt2hand?.version === 1);
    let timeoutId;
    try {
      const [download, result] = await Promise.race([
        Promise.all([page.waitForEvent("download"), page.evaluate(job => window.txt2hand.export(job), request)]),
        new Promise((_, reject) => { timeoutId = setTimeout(() => reject(new Error("Export timed out.")), timeout); }),
      ]);
      const directory = resolve(values.output);
      await mkdir(directory, { recursive: true });
      const outputPath = join(directory, result.filename);
      await download.saveAs(outputPath);
      console.log(JSON.stringify({ ...result, path: outputPath }));
    } finally { clearTimeout(timeoutId); }
  }
} catch (error) {
  console.error(`txt2hand: ${error.message}`);
  process.exitCode = 1;
} finally { await browser?.close(); }
