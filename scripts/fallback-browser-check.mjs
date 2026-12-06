import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "@playwright/test";

const output = resolve(".artifacts/fallback-handwriting");
await mkdir(output, { recursive: true });
const baseURL = process.env.TXT2HAND_URL || "http://127.0.0.1:5186";
let server, browser;
try {
  if (!process.env.TXT2HAND_URL) {
    server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--host", "127.0.0.1",
      "--port", "5186", "--strictPort", "--bypass-lock"], { stdio: "pipe", windowsHide: true });
    let logs = "", ready = false;
    server.stdout.on("data", chunk => { logs += chunk; });
    server.stderr.on("data", chunk => { logs += chunk; });
    for (let attempt = 0; attempt < 100; attempt++) {
      if (server.exitCode !== null) throw new Error(logs);
      if (await fetch(baseURL).then(r => r.ok).catch(() => false)) { ready = true; break; }
      await new Promise(done => setTimeout(done, 100));
    }
    assert.ok(ready, logs);
  }
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || (process.platform === "win32" ? "msedge" : "chromium"),
    headless: true,
  });
  const page = await browser.newPage();
  await page.goto(baseURL);
  await page.waitForFunction(() => document.querySelector("#preview-status")?.textContent === "预览已更新");
  const loaded = await page.evaluate(async () => {
    const { createFontSupportChecker, createFallbackTextPainter } = await import("/src/fallback-handwriting.js");
    const { fontString } = await import("/src/handwriting-options.js");
    const { compileMath } = await import("/src/mathjax-renderer.js");
    const { createHandwritingGlyphProvider } = await import("/src/math-handwriting.js");
    await document.fonts.load('32px "Xiaolai"', "手写α");
    const supports = createFontSupportChecker();
    const result = {
      missingLatin: supports("No such handwriting font", "A"),
      missingCJK: supports("No such handwriting font", "当"),
      loadedCJK: supports("Xiaolai", "当"),
    };
    const canvas = document.createElement("canvas");
    canvas.width = 1200; canvas.height = 610;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "white"; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#29456b"; ctx.font = '24px "Microsoft YaHei", sans-serif';
    ctx.fillText("字体外回退：原始字形 / 模拟手写（放大对照）", 28, 40);
    const examples = [String.raw`\mathbb{R}+\mathcal{X}+\mathfrak{g}+\mathsf{A}`,
      String.raw`\text{当且仅当}x\in\mathbb{R}`, String.raw`\not\subset+\sqrt{\frac{x+1}{y}}`];
    const decode = async svg => {
      const image = new Image();
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
      await image.decode(); return image;
    };
    const raster = async svg => {
      const image = await decode(svg);
      const sample = document.createElement("canvas");
      sample.width = image.width; sample.height = image.height;
      sample.getContext("2d").drawImage(image, 0, 0);
      return sample.toDataURL();
    };
    for (const [row, tex] of examples.entries()) {
      for (const [column, variation] of [0, 0.85].entries()) {
        const asset = compileMath(tex, false, "#29456b", { variation, seed: 42 });
        ctx.drawImage(await decode(asset.svg), 28 + column * 590, 75 + row * 170,
          asset.widthEm * 43, asset.heightEm * 43);
      }
    }
    const text = compileMath(String.raw`\text{当且仅当}`, false, "#29456b", { variation: 1, seed: 17 });
    result.textInkChanged = await raster(text.svg) !== await raster(text.svg.replace(/ filter="[^"]*"/g, ""));
    result.textRepeat = await raster(text.svg) === await raster(text.svg);
    const provider = await createHandwritingGlyphProvider("Xiaolai", "#29456b", { variation: 0.8 });
    const glyph = provider("normal", 0x78);
    result.loadedMath = glyph?.family === "Xiaolai";
    result.painterBypass = [];
    const painter = createFallbackTextPainter({ variation: 1, seed: 42 });
    for (const item of [{ text: "当", fontFamily: "Xiaolai", fontSize: 32 },
      { text: "当", fontFamily: "No such handwriting font", fontSize: 32 },
      { text: "x", fontFamily: "No such handwriting font", fontSize: 32, code: true }]) {
      ctx.font = fontString(item);
      result.painterBypass.push(painter(ctx, item));
    }
    result.image = canvas.toDataURL();
    return result;
  });
  assert.equal(loaded.missingLatin, false);
  assert.equal(loaded.missingCJK, false, "Generic CJK fallback must not masquerade as a loaded face.");
  assert.equal(loaded.loadedCJK, true);
  assert.equal(loaded.loadedMath, true);
  assert.deepEqual(loaded.painterBypass, [false, false, false], "Real handwriting and code should bypass raster fallback.");
  assert.equal(loaded.textInkChanged, true, "SVG text needs local ink changes beyond its outer transform.");
  assert.equal(loaded.textRepeat, true);
  await writeFile(resolve(output, "math-fallback-comparison.png"), Buffer.from(loaded.image.split(",")[1], "base64"));

  // An independent browser context forces both handwriting faces to fail.
  const failedPage = await browser.newPage();
  await failedPage.route("**/fonts/**", route =>
    route.request().url().endsWith("?recovery") ? route.continue() : route.abort());
  await failedPage.goto(baseURL);
  await failedPage.waitForFunction(() => document.querySelector("#preview-status")?.textContent === "预览已更新");
  assert.equal(await failedPage.locator("#export-png").isEnabled(), true);
  assert.equal(await failedPage.locator("#export-pdf").isEnabled(), true);
  const failed = await failedPage.evaluate(async () => {
    const { createFallbackTextPainter, createFontSupportChecker } = await import("/src/fallback-handwriting.js");
    const { fontString } = await import("/src/handwriting-options.js");
    const { prepareMathAssets } = await import("/src/math.js");
    const { layoutDocument, renderPage, renderDocument } = await import("/src/handwriting.js");
    const { createHandwritingGlyphProvider } = await import("/src/math-handwriting.js");
    const supports = createFontSupportChecker();
    const options = { fontFamily: "Long Cang", variation: 0.85, seed: 42, paper: "blank", scale: 1 };
    const tex = String.raw`\text{当}x\in\mathbb{R},\quad \frac{\alpha+1}{x}+\sqrt{y}`;
    const getAsset = async () => (await prepareMathAssets([{ type: "math", tex }], options)).get(`display:${tex}`);
    const asset = await getAsset();
    const provider = await createHandwritingGlyphProvider(options.fontFamily, "#29456b", options);
    const result = {
      missing: !supports("Long Cang", "当") && !supports("Xiaolai", "当"),
      missingGlyph: provider("normal", 0x78) === null,
      mathSurvives: Boolean(asset.svg && asset.image && !asset.error),
      mathFallback: asset.svg?.includes("data-pen-outline"),
    };
    const paint = (variation, seed) => {
      const canvas = document.createElement("canvas");
      canvas.width = 420; canvas.height = 160;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.fillStyle = "#29456b";
      const painter = createFallbackTextPainter({ ...options, variation, seed });
      const used = [];
      for (const [index, text] of [..."缺字Aα"].entries()) {
        const item = { text, fontFamily: "Long Cang", fontSize: 64 };
        ctx.font = fontString(item); ctx.save(); ctx.translate(20 + index * 95, 110);
        used.push(painter(ctx, item));
        if (!used.at(-1)) ctx.fillText(text, 0, 0);
        ctx.restore();
      }
      return { image: canvas.toDataURL(), used };
    };
    const plain = paint(0, 42), written = paint(1, 42);
    result.used = written.used;
    result.zeroBypass = plain.used;
    result.changed = written.image !== plain.image;
    result.repeat = written.image === paint(1, 42).image;
    result.seed = written.image !== paint(1, 43).image;
    const source = "缺字回退也应有笔墨变化。Aα中文";
    const layout = layoutDocument(source, options);
    const canvas = renderPage(layout.pages[0]);
    result.exportSame = canvas.toDataURL() === (await renderDocument(source, options)).pages[0].toDataURL();
    const comparison = document.createElement("canvas");
    comparison.width = 1000; comparison.height = 450;
    const ctx = comparison.getContext("2d");
    ctx.fillStyle = "white"; ctx.fillRect(0, 0, 1000, 450);
    ctx.fillStyle = "#29456b"; ctx.font = '24px "Microsoft YaHei", sans-serif';
    ctx.fillText("字体加载失败：原始系统字形 / 模拟手写", 28, 40);
    for (const [index, image] of [plain.image, written.image].entries()) {
      const decoded = new Image(); decoded.src = image; await decoded.decode();
      ctx.drawImage(decoded, 28 + index * 490, 80);
    }
    ctx.drawImage(asset.image, 28, 300, asset.widthEm * 38, asset.heightEm * 38);
    result.image = comparison.toDataURL();
    // Recover the same face name and verify cached failed-font formulas refresh.
    const bytes = await (await fetch("/fonts/Xiaolai-Regular.ttf?recovery")).arrayBuffer();
    const recovered = new FontFace("Xiaolai", bytes);
    document.fonts.add(await recovered.load());
    const refreshed = await getAsset();
    result.recovered = refreshed.svg?.includes("data-handwritten") && refreshed.svg !== asset.svg;
    return result;
  });
  for (const key of ["missing", "missingGlyph", "mathSurvives", "mathFallback", "changed", "repeat", "seed", "exportSame", "recovered"])
    assert.equal(failed[key], true, key);
  assert.ok(failed.used.every(Boolean));
  assert.ok(failed.zeroBypass.every(value => !value));
  await writeFile(resolve(output, "system-fallback-comparison.png"), Buffer.from(failed.image.split(",")[1], "base64"));
  console.log("Fallback browser checks passed: CJK coverage, loaded font bypass, SVG ink, failed fonts, seeded raster ink, export parity, and font recovery.");
} finally {
  await browser?.close();
  server?.kill();
}
