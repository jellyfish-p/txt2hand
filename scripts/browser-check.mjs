import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { chromium } from "@playwright/test";
import { unzipSync } from "fflate";
import { BUNDLED_FONTS, DEFAULT_FONT_FAMILY, FALLBACK_FONT_FAMILY } from "../src/fonts.js";

const output = resolve(".artifacts");
await mkdir(output, { recursive: true });
const baseURL = process.env.TXT2HAND_URL || "http://127.0.0.1:5180";
let server;
let browser;
const errors = [];
const hash = (value) => createHash("sha256").update(value).digest("hex");
try {
  if (!process.env.TXT2HAND_URL) {
    server = spawn(
      process.execPath,
      [
        "node_modules/vite/bin/vite.js",
        "--host",
        "127.0.0.1",
        "--port",
        "5180",
        "--strictPort",
        "--bypass-lock",
      ],
      { stdio: "pipe" },
    );
    let logs = "";
    server.stdout.on("data", (data) => {
      logs += data;
    });
    server.stderr.on("data", (data) => {
      logs += data;
    });
    for (let attempt = 0; attempt < 80; attempt++) {
      if (server.exitCode !== null)
        throw new Error(`Preview server exited: ${logs}`);
      if (
        await fetch(baseURL)
          .then((response) => response.ok)
          .catch(() => false)
      )
        break;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  }
  browser = await chromium.launch({
    channel:
      process.env.BROWSER_CHANNEL ||
      (process.platform === "win32" ? "msedge" : "chromium"),
    headless: true,
  });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1080 },
    deviceScaleFactor: 1,
  });
  page.on("pageerror", (error) => errors.push(error.message));
  const response = await page.goto(baseURL);
  assert.equal(response.status(), 200);
  const settled = () =>
    page.waitForFunction(
      () =>
        document.querySelector("#preview-status")?.textContent === "预览已更新",
    );
  await settled();
  await page.screenshot({
    path: resolve(output, "desktop.png"),
    fullPage: true,
  });
  const sample = await page.locator("#markdown").inputValue();
  const canvasData = () =>
    page
      .locator("#paper-mount canvas")
      .evaluate((canvas) => canvas.toDataURL());
  const initial = await canvasData();
  await writeFile(
    resolve(output, "handwriting-sample.png"),
    Buffer.from(initial.split(",")[1], "base64"),
  );
  const sampleDownload = page.waitForEvent("download");
  await page.locator("#export-pdf").click();
  await (
    await sampleDownload
  ).saveAs(resolve(output, "handwriting-sample.pdf"));

  await page.locator("#rewrite").click();
  await settled();
  assert.notEqual(
    hash(await canvasData()),
    hash(initial),
    "A new seed must visibly change the handwriting.",
  );
  await page.locator("summary").click();
  await page.locator("#seed").fill("42");
  await page.locator("#seed").dispatchEvent("change");
  await settled();
  assert.equal(
    hash(await canvasData()),
    hash(initial),
    "Returning to the same seed must reproduce the preview exactly.",
  );

  const fontImages = new Set([hash(initial)]);
  assert.equal(await page.locator("#font-family").inputValue(), DEFAULT_FONT_FAMILY);
  assert.equal(await page.locator('#font-family option[value="LXGW WenKai"]').count(), 0,
    "The removed font must not remain selectable.");
  for (const font of BUNDLED_FONTS.filter((font) => font.family !== DEFAULT_FONT_FAMILY)) {
    await page.locator("#font-family").selectOption(font.family);
    await settled();
    assert.equal(await page.locator("#font-family").inputValue(), font.family);
    assert.ok(
      await page.evaluate(
        (family) => document.fonts.check(`22px "${family}"`),
        font.family,
      ),
    );
    fontImages.add(hash(await canvasData()));
  }
  assert.equal(
    fontImages.size,
    BUNDLED_FONTS.length,
    "Every bundled font must visibly change the rendered handwriting.",
  );
  await page.reload();
  await settled();
  assert.equal(
    await page.locator("#font-family").inputValue(),
    BUNDLED_FONTS.at(-1).family,
    "Bundled font selection must survive reload.",
  );
  await page.locator("#font-family").selectOption(FALLBACK_FONT_FAMILY);
  await settled();

  for (const paper of ["grid", "blank", "ruled"]) {
    await page.locator(`[data-paper="${paper}"]`).click();
    await settled();
    assert.equal(
      await page
        .locator(`[data-paper="${paper}"]`)
        .getAttribute("aria-pressed"),
      "true",
    );
  }
  await page.locator("#markdown-file").setInputFiles({
    name: "notes.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(
      "# 中文导入\n\n中英文混排 Hello, handwriting.\n\n- [x] 保留任务列表\n- [ ] 写下新的计划",
    ),
  });
  await settled();
  assert.match(await page.locator("#markdown").inputValue(), /中文导入/);
  const pngDownload = page.waitForEvent("download");
  await page.locator("#export-menu-toggle").click();
  await page.locator("#export-png").click();
  const png = await pngDownload;
  assert.match(png.suggestedFilename(), /\.png$/);
  await png.saveAs(resolve(output, "single-page.png"));
  const pngBytes = await readFile(resolve(output, "single-page.png"));
  assert.equal(pngBytes.readUInt32BE(16), 2382);
  assert.equal(pngBytes.readUInt32BE(20), 3369);

  await page
    .locator("#font-file")
    .setInputFiles(resolve("public/fonts/Xiaolai-Regular.ttf"));
  await page.waitForFunction(() =>
    document.querySelector("#font-family").value.startsWith("UserHandwriting"),
  );
  await settled();
  await page.locator("#reset-settings").click();
  await settled();
  await page.locator("#font-file").setInputFiles({
    name: "invalid.ttf",
    mimeType: "font/ttf",
    buffer: Buffer.from("not a font"),
  });
  await page.waitForFunction(() =>
    document.querySelector("#toast").textContent.includes("字体载入失败"),
  );
  assert.equal(await page.locator("#font-family").inputValue(), DEFAULT_FONT_FAMILY);

  await page
    .locator("#markdown")
    .fill(
      "# 安全测试\n\n<script>window.untrustedExecuted = true</script>\n\n![示意图](https://invalid.example/never-fetch.png)\n\n普通文字仍保留。",
    );
  await settled();
  assert.equal(await page.evaluate(() => window.untrustedExecuted), undefined);
  assert.match(await page.locator("#warnings").textContent(), /HTML/);
  assert.match(await page.locator("#warnings").textContent(), /图片/);

  const longDocument =
    "# 多页导出测试\n\n" +
    Array.from(
      { length: 24 },
      (_, i) =>
        `第 ${i + 1} 段：字距、倾角、基线和墨色轻微变化，每一页都保留原文。Mixed English words should stay readable.\n\n`,
    ).join("");
  await page.locator("#markdown").fill(longDocument);
  await settled();
  const count = Number(
    (await page.locator("#page-indicator").textContent()).match(/\/ (\d+)/)[1],
  );
  assert.ok(count >= 2);
  await page.locator("#next-page").click();
  assert.match(await page.locator("#page-indicator").textContent(), /第 2/);
  if (!(await page.locator("#quality").isVisible())) {
    await page.locator("summary").click();
  }
  await page.locator("#quality").selectOption("2");
  const pdfDownload = page.waitForEvent("download");
  await page.locator("#export-pdf").click();
  await (await pdfDownload).saveAs(resolve(output, "multipage.pdf"));
  const pdfText = (await readFile(resolve(output, "multipage.pdf"))).toString(
    "latin1",
  );
  assert.ok(pdfText.startsWith("%PDF"));
  assert.equal(
    (pdfText.match(/\/Type \/Page\b/g) || []).length,
    count,
    "PDF must contain every page.",
  );
  const zipDownload = page.waitForEvent("download");
  await page.locator("#export-menu-toggle").click();
  await page.locator("#export-png").click();
  const zip = await zipDownload;
  assert.match(zip.suggestedFilename(), /\.zip$/);
  await zip.saveAs(resolve(output, "multipage.zip"));
  const files = Object.values(
    unzipSync(new Uint8Array(await readFile(resolve(output, "multipage.zip")))),
  );
  assert.equal(files.length, count, "ZIP must contain a PNG for every page.");
  for (const bytes of files) {
    const buffer = Buffer.from(bytes);
    assert.equal(buffer.readUInt32BE(16), 1588);
    assert.equal(buffer.readUInt32BE(20), 2246);
  }

  await page.reload();
  await settled();
  assert.equal(
    await page.locator("#markdown").inputValue(),
    longDocument,
    "Draft should survive reload.",
  );
  await page.locator("#clear-source").click();
  await page.waitForFunction(
    () => !document.querySelector("#empty-state").hidden,
  );
  assert.ok(await page.locator("#export-pdf").isDisabled());
  assert.ok(await page.locator("#export-png").isDisabled());
  const tooLong = "字".repeat(20001);
  await page.locator("#markdown").fill(tooLong);
  await page.waitForFunction(
    () =>
      document.querySelector("#preview-status").textContent === "排版未完成",
  );
  assert.equal(
    await page.locator("#markdown").inputValue(),
    tooLong,
    "Oversized paste must never be silently truncated.",
  );
  assert.ok(await page.locator("#export-pdf").isDisabled());
  await page.reload();
  await page.waitForFunction(
    () =>
      document.querySelector("#preview-status").textContent === "排版未完成",
  );
  assert.equal(
    await page.locator("#markdown").inputValue(),
    tooLong,
    "Even an oversized draft must survive reload.",
  );
  await page.locator("#clear-source").click();
  await page.waitForFunction(
    () => !document.querySelector("#empty-state").hidden,
  );
  await page.locator("#empty-sample").click();
  await settled();
  assert.equal(await page.locator("#markdown").inputValue(), sample);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: resolve(output, "mobile.png"),
    fullPage: true,
  });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    "Mobile must not overflow horizontally.",
  );
  assert.deepEqual(errors, [], "No unhandled browser exceptions.");
  const unavailableFont = await browser.newPage();
  await unavailableFont.route("**/fonts/LongCang-Regular.ttf", (route) => route.abort());
  await unavailableFont.goto(baseURL);
  await unavailableFont.waitForFunction(() =>
    document.querySelector("#preview-status")?.textContent === "预览已更新");
  assert.equal(await unavailableFont.locator("#font-family").inputValue(), FALLBACK_FONT_FAMILY,
    "An unavailable default font must recover to the bundled fallback.");
  assert.equal(await unavailableFont.locator("#export-pdf").isEnabled(), true);
  await unavailableFont.close();
  const legacyDraft = await browser.newPage();
  const legacyRequests = [];
  legacyDraft.on("request", request => legacyRequests.push(request.url()));
  await legacyDraft.addInitScript(() => localStorage.setItem("txt2hand.draft.v1", JSON.stringify({
    markdown: "原有文稿不能丢失。π 与生僻字仍需显示。",
    options: { fontFamily: "LXGW WenKai", fontSize: 26, variation: 0.7 },
  })));
  await legacyDraft.goto(baseURL);
  await legacyDraft.waitForFunction(() => document.querySelector("#preview-status")?.textContent === "预览已更新");
  assert.equal(await legacyDraft.locator("#font-family").inputValue(), DEFAULT_FONT_FAMILY);
  assert.equal(await legacyDraft.locator("#markdown").inputValue(), "原有文稿不能丢失。π 与生僻字仍需显示。");
  assert.equal(await legacyDraft.locator("#font-size").inputValue(), "26");
  assert.equal(await legacyDraft.locator("#variation").inputValue(), "70");
  assert.ok(await legacyDraft.locator("#export-png").isEnabled());
  assert.ok(!legacyRequests.some(url => /LXGWWenKai/i.test(url)), "Old drafts must not request the removed font file.");
  await legacyDraft.close();
  console.log(
    `Browser checks passed: seeded output, all paper types, file/font import, HTML safety, persistence, empty state, mobile layout, PNG dimensions, ${count}-page PDF/ZIP. Artifacts: ${output}`,
  );
} finally {
  await browser?.close();
  server?.kill();
}
