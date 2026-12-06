import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "@playwright/test";
import { preview } from "vite";
import { BUNDLED_FONTS } from "../src/fonts.js";
import { unzipSync } from "fflate";

const target = new URL(process.env.TXT2HAND_URL || "http://127.0.0.1:5187/txt2hand/");
assert.ok(target.pathname.endsWith("/"), "The site URL must include its trailing slash.");
const output = resolve(".artifacts/pages", process.env.TXT2HAND_URL ? "live" : "local");
await mkdir(output, { recursive: true });
let server, browser;
try {
  if (!process.env.TXT2HAND_URL) {
    const html = await readFile(resolve("dist/index.html"), "utf8");
    assert.match(html, /["']\/txt2hand\/assets\//, "Run npm run build:pages first.");
    server = await preview({
      mode: "pages",
      preview: { host: "127.0.0.1", port: 5187, strictPort: true },
    });
  }
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || (process.platform === "win32" ? "msedge" : "chromium"),
    headless: true,
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [], failures = [], requests = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", request => {
    if (/^https?:/.test(request.url())) requests.push(request.url());
  });
  page.on("requestfailed", request => failures.push(`${request.url()}: ${request.failure()?.errorText}`));
  page.on("response", response => {
    if (response.status() >= 400) failures.push(`${response.status()} ${response.url()}`);
  });
  const response = await page.goto(target.href);
  assert.equal(response.status(), 200);
  const settled = () => page.waitForFunction(
    () => document.querySelector("#preview-status")?.textContent === "预览已更新",
    null, { timeout: 120000 },
  );
  await settled();
  for (const font of BUNDLED_FONTS) {
    await page.locator("#font-family").selectOption(font.family);
    await settled();
    assert.ok(await page.evaluate(family => document.fonts.check(`22px "${family}"`, "手写文字"), font.family));
  }
  await page.locator("#font-family").selectOption("Zhi Mang Xing");
  await settled();
  const markdown = String.raw`中文与公式预览：$\int_0^1 x^2\,dx=\frac13$。

勾股定理：$c=\sqrt{a^2+b^2}$。`;
  await page.locator("#markdown").fill(markdown);
  await settled();
  assert.ok(await page.locator("#warnings").isHidden(), await page.locator("#warnings").textContent());
  await page.screenshot({ path: resolve(output, "desktop.png"), fullPage: true });

  const pngDownload = page.waitForEvent("download");
  await page.locator("#export-menu-toggle").click();
  await page.locator("#export-png").click();
  await (await pngDownload).saveAs(resolve(output, "sample.png"));
  const png = await readFile(resolve(output, "sample.png"));
  assert.equal(png.readUInt32BE(16), 2382);
  assert.equal(png.readUInt32BE(20), 3369);
  const pdfDownload = page.waitForEvent("download");
  await page.locator("#export-pdf").click();
  await (await pdfDownload).saveAs(resolve(output, "sample.pdf"));
  const pdf = (await readFile(resolve(output, "sample.pdf"))).toString("latin1");
  assert.ok(pdf.startsWith("%PDF"));
  assert.equal((pdf.match(/\/Type \/Page\b/g) || []).length, 1);

  // Callers can export without relying on UI selectors or mutating the draft.
  await page.waitForFunction(() => window.txt2hand?.version === 1);
  const apiRequest = { sections: [markdown, "第二段中文解答。"], filename: "api-answers", options: { scale: 1 } };
  const [apiDownload, metadata] = await Promise.all([
    page.waitForEvent("download"),
    page.evaluate(request => window.txt2hand.export(request), apiRequest),
  ]);
  await apiDownload.saveAs(resolve(output, metadata.filename));
  assert.equal(metadata.pageCount, 2);
  assert.equal(metadata.pageNumbers, false);
  assert.equal(metadata.format, "zip");
  assert.equal(Object.keys(unzipSync(await readFile(resolve(output, metadata.filename)))).length, 2);
  assert.equal(await page.locator("#markdown").inputValue(), markdown);
  const invalid = await page.evaluate(async () => {
    try { await window.txt2hand.export({ markdown: "a", sections: ["b"] }); }
    catch (error) { return error.message; }
  });
  assert.match(invalid, /其中一个/);

  // The guide and downloaded skill must work from a clean static deployment.
  await page.locator("#open-prompt-modal").click();
  await page.locator("#prompt-modal").waitFor({ state: "visible" });
  await page.waitForFunction(() => /txt2hand-node-\d/.test(document.querySelector("#prompt-quickstart-code").textContent));
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: target.origin });
  await page.locator('[data-copy-key="quickstart"]').click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  assert.ok(copied.includes("npm exec") && copied.includes("computer use") && copied.includes("Playwright"));
  await page.locator("#tab-skill").click();
  const skillDownload = page.waitForEvent("download");
  await page.locator("#download-skill-md").click();
  await (await skillDownload).saveAs(resolve(output, "SKILL.md"));
  const skill = await readFile(resolve(output, "SKILL.md"), "utf8");
  const publishedSkill = await page.request.get(new URL("skills/txt2hand-online/SKILL.md", target).href);
  assert.equal(skill.trim(), (await publishedSkill.text()).trim());
  await page.screenshot({ path: resolve(output, "ai-guide.png"), fullPage: true });
  await page.locator("#close-prompt-modal").click();

  await page.reload();
  await settled();
  assert.equal(await page.locator("#markdown").inputValue(), markdown);
  assert.equal(await page.locator("#font-family").inputValue(), "Zhi Mang Xing");
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: resolve(output, "mobile.png"), fullPage: true });

  for (const font of BUNDLED_FONTS) {
    assert.ok(requests.some(url => new URL(url).pathname === `${target.pathname}fonts/${font.filename}`),
      `The font must load from the repository subpath: ${font.filename}`);
  }
  assert.ok(requests.some(url => /\/assets\/mathjax-renderer-/.test(new URL(url).pathname)),
    "The production math chunk must load.");
  assert.ok(requests.every(url => {
    const resource = new URL(url);
    return resource.origin === target.origin && resource.pathname.startsWith(target.pathname);
  }), `All resources must stay under ${target.href}: ${JSON.stringify(requests)}`);
  assert.deepEqual(failures, [], "No missing or failed production assets.");
  assert.deepEqual(errors, [], "No browser exceptions.");
  console.log(`Pages checks passed at ${target.href}: fonts, math, downloads, browser interface, AI guide, public Skill, persistence, and mobile layout.`);
} finally {
  await browser?.close();
  if (server) await new Promise((resolve, reject) => server.httpServer.close(error => error ? reject(error) : resolve()));
}
