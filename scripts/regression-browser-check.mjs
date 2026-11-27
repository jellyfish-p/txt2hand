import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "@playwright/test";

const output = resolve(".artifacts");
await mkdir(output, { recursive: true });
const baseURL = process.env.TXT2HAND_URL || "http://127.0.0.1:5184";
let server;
let browser;
try {
  if (!process.env.TXT2HAND_URL) {
    server = spawn(process.execPath, [
      "node_modules/vite/bin/vite.js", "--host", "127.0.0.1",
      "--port", "5184", "--strictPort", "--bypass-lock",
    ], { stdio: "pipe", windowsHide: true });
    let logs = "";
    server.stdout.on("data", (chunk) => { logs += chunk; });
    server.stderr.on("data", (chunk) => { logs += chunk; });
    let ready = false;
    for (let i = 0; i < 100; i++) {
      if (server.exitCode !== null) throw new Error(logs);
      if (await fetch(baseURL).then((r) => r.ok).catch(() => false)) {
        ready = true;
        break;
      }
      await new Promise((done) => setTimeout(done, 100));
    }
    assert.ok(ready, `Server did not start: ${logs}`);
  }
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL ||
      (process.platform === "win32" ? "msedge" : "chromium"),
    headless: true,
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1080 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(baseURL);
  const settled = () => page.waitForFunction(() =>
    document.querySelector("#preview-status")?.textContent === "预览已更新");
  await settled();

  const table = await page.evaluate(async () => {
    const { layoutDocument, parseMarkdown, renderPage } = await import("/src/handwriting.js");
    const { prepareMathAssets } = await import("/src/math.js");
    const row = (cells) => "| " + cells.join(" | ") + " |";
    const source = [row(["短", ...Array(6).fill("长".repeat(30))]),
      row(Array(7).fill("---")), row(Array(7).fill("中"))].join("\n");
    const layout = layoutDocument(source, { fontFamily: "LXGW WenKai", fontSize: 32, margin: 96, variation: 0 });
    const items = layout.pages[0].items;
    const edges = [...new Set(items.filter((item) =>
      item.kind === "line" && item.x1 === item.x2).map((item) => item.x1))].sort((a,b) => a-b);
    const glyph = items.find((item) => item.kind === "glyph");
    const ctx = document.createElement("canvas").getContext("2d");
    ctx.font = `600 ${Math.round(glyph.fontSize * 10) / 10}px "LXGW WenKai"`;
    const actualInkRight = glyph.x + ctx.measureText(glyph.text).actualBoundingBoxRight;
    const canvas = renderPage(layout.pages[0], { scale: 1 });
    const image = canvas.toDataURL();
    canvas.width = canvas.height = 1;
    const tex = "\\frac{a}{b}";
    const wide = [row(["$" + tex + "$", ...Array(8).fill("名称")]),
      row(Array(9).fill("---")), row(Array(9).fill("数据"))].join("\n");
    const assets = await prepareMathAssets(parseMarkdown(wide), { variation: 0 });
    const wideLayout = layoutDocument(wide, { variation: 0 }, undefined, assets);
    return {
      cellRight: edges[1], actualInkRight, warnings: layout.warnings, image,
      headerFormulas: wideLayout.pages.flatMap((p) => p.items)
        .filter((item) => item.kind === "math" && item.tex === tex).length,
    };
  });
  assert.ok(table.cellRight && table.actualInkRight <= table.cellRight,
    `A short column must contain its actual ink: ${JSON.stringify({cellRight: table.cellRight, actualInkRight: table.actualInkRight})}`);
  assert.equal(table.headerFormulas, 1, "Expanded table headers retain their formulas.");
  await writeFile(resolve(output, "review-table-fixed.png"), Buffer.from(table.image.split(",")[1], "base64"));
  delete table.image;

  const rhythm = await page.evaluate(async () => {
    const { BUNDLED_FONTS } = await import("/src/fonts.js");
    const { layoutDocument } = await import("/src/handwriting.js");
    const result = [];
    for (const font of BUNDLED_FONTS) {
      const face = new FontFace(font.family, `url("/fonts/${font.filename}")`);
      document.fonts.add(await face.load());
      const layout = layoutDocument("- [x] 读完一章，记下一个有意思的想法。\n- [ ] 明天继续，不着急。", {
        fontFamily: font.family, fontSize: 24, lineHeight: 1.8,
        variation: 0.55, baselineWave: 0.65,
      });
      const markers = layout.pages.flatMap((p) => p.items)
        .filter((item) => item.kind === "glyph" && item.decoration);
      result.push({ font: font.family, rows: markers.map((item) => item.nominalBaseline) });
    }
    return result;
  });
  for (const sample of rhythm) {
    assert.equal(sample.rows.length, 2);
    assert.ok(Math.abs(sample.rows[1] - sample.rows[0] - 24 * 1.8) < 1e-6,
      `Adjacent ordinary tasks should occupy consecutive ruled rows in ${sample.font}.`);
  }

  // Clear at the actual image decode boundary, avoiding timing-dependent typing.
  await page.evaluate(() => {
    window.regressionImageLoads = 0;
    window.regressionLoadsAtCancel = 0;
    const descriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");
    Object.defineProperty(HTMLImageElement.prototype, "src", { ...descriptor, set(value) {
      if (String(value).startsWith("data:image/svg+xml")) {
        window.regressionImageLoads++;
        if (window.regressionImageLoads === 16) {
          window.regressionLoadsAtCancel = window.regressionImageLoads;
          const editor = document.querySelector("#markdown");
          editor.value = "";
          editor.dispatchEvent(new Event("input", { bubbles: true }));
        }
      }
      descriptor.set.call(this, value);
    }});
  });
  await page.locator("#markdown").fill(Array.from({ length: 240 }, (_, i) =>
    `$q_{${i}}=${i}+7$`).join(" "));
  await page.waitForFunction(() => window.regressionLoadsAtCancel === 16 &&
    document.querySelector("#preview-status").textContent === "等待原文");
  await page.waitForTimeout(350);
  const cancellation = await page.evaluate(() => ({
    atCancel: window.regressionLoadsAtCancel, final: window.regressionImageLoads,
  }));
  assert.equal(cancellation.final, cancellation.atCancel,
    "Clearing a document must stop preparing its remaining formulas.");

  const sample = await readFile(resolve("examples/handwriting.md"), "utf8");
  await page.locator("#variation").evaluate((input) => {
    input.value = "75";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await page.locator("#markdown").fill(sample);
  await settled();
  const coverage = await page.evaluate(async () => {
    const { layoutDocument, parseMarkdown, renderPage } = await import("/src/handwriting.js");
    const { prepareMathAssets } = await import("/src/math.js");
    const { isStrokeSymbol } = await import("/src/symbol-strokes.js");
    const source = document.querySelector("#markdown").value;
    const options = JSON.parse(localStorage.getItem("txt2hand.draft.v1")).options;
    const assets = await prepareMathAssets(parseMarkdown(source), options);
    const layout = layoutDocument(source, options, undefined, assets);
    const items = layout.pages.flatMap((p) => p.items);
    const markers = items.filter((item) => item.kind === "glyph" && item.decoration &&
      ["•", "☑", "☐"].includes(item.text));
    const symbols = items.filter((item) => item.kind === "glyph" && !item.code &&
      isStrokeSymbol(item.text));
    const lines = items.filter((item) => item.kind === "line");
    const preview = renderPage(layout.pages[0], { scale: 1.5 });
    const previewMatches = preview.toDataURL() ===
      document.querySelector("#paper-mount canvas").toDataURL();
    preview.width = preview.height = 1;
    const formulaSymbols = new Set([...assets.values()].flatMap((asset) => {
      const svg = new DOMParser().parseFromString(asset.svg, "image/svg+xml");
      return [...svg.querySelectorAll("[data-pen-symbol]")]
        .map((element) => element.getAttribute("data-pen-symbol"));
    }));
    const snapshots = [];
    for (const page of layout.pages) {
      const canvas = renderPage(page, { scale: 2 });
      snapshots.push(canvas.toDataURL());
      canvas.width = canvas.height = 1;
    }
    const plainOptions = { ...options, variation: 0 };
    const plainAssets = await prepareMathAssets(parseMarkdown(source), plainOptions);
    const plain = layoutDocument(source, plainOptions, undefined, plainAssets);
    const plainItems = plain.pages.flatMap((p) => p.items);
    return {
      pages: layout.pageCount, warnings: layout.warnings,
      markers: markers.map((item) => ({ text: item.text, strokes: item.symbolStrokes?.length || 0 })),
      symbolCount: symbols.length,
      unmodeledSymbols: symbols.filter((item) => !item.symbolStrokes?.length).map((item) => item.text),
      lineCount: lines.length,
      modeledLines: lines.filter((item) => item.penPath).length,
      plainHasPaths: plainItems.some((item) => item.symbolStrokes || item.penPath),
      codeHasPaths: items.some((item) => item.code && item.symbolStrokes),
      previewMatches,
      formulaSymbols: [...formulaSymbols],
      footerUsesSelectedFont: layout.pages.every((p) => p.footer?.length &&
        p.footer.every((item) => item.fontFamily === options.fontFamily)),
      snapshots,
    };
  });
  assert.deepEqual(coverage.warnings, []);
  assert.equal(coverage.markers.length, 3);
  assert.ok(coverage.markers.every((marker) => marker.strokes > 0));
  assert.ok(coverage.symbolCount > 20);
  assert.deepEqual(coverage.unmodeledSymbols, []);
  assert.ok(coverage.lineCount > 5);
  assert.equal(coverage.modeledLines, coverage.lineCount);
  assert.equal(coverage.plainHasPaths, false);
  assert.equal(coverage.codeHasPaths, false);
  assert.equal(coverage.previewMatches, true, "Displayed preview and exported geometry must match.");
  assert.equal(coverage.footerUsesSelectedFont, true);
  assert.ok(coverage.formulaSymbols.includes("∫") && coverage.formulaSymbols.includes("∑"),
    "Integrals and sums must use pen strokes rather than only jittering a typeset glyph.");
  for (const [index, image] of coverage.snapshots.entries())
    await writeFile(resolve(output, `handwriting-coverage-${index + 1}.png`),
      Buffer.from(image.split(",")[1], "base64"));
  delete coverage.snapshots;
  const download = page.waitForEvent("download");
  await page.locator("#export-pdf").click();
  await (await download).saveAs(resolve(output, "handwriting-coverage.pdf"));
  assert.deepEqual(errors, []);
  await writeFile(resolve(output, "review-fixes.json"), JSON.stringify({ table, rhythm, cancellation, coverage }, null, 2));
  console.log(`Regression browser checks passed: real table ink bounds, header formulas, cancelled preview (${cancellation.atCancel} → ${cancellation.final}), ${coverage.symbolCount} symbols, ${coverage.lineCount} drawn lines, markers, zero mode, code, and PDF export.`);
} finally {
  await browser?.close();
  server?.kill();
}
