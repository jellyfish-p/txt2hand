import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "@playwright/test";
import { createHash } from "node:crypto";

const output = resolve(".artifacts");
const baseURL = process.env.TXT2HAND_URL || "http://127.0.0.1:5183";
await mkdir(output, { recursive: true });
let server, browser;
try {
  if (!process.env.TXT2HAND_URL) {
    server = spawn(
      process.execPath,
      [
        "node_modules/vite/bin/vite.js",
        "--host",
        "127.0.0.1",
        "--port",
        "5183",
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
      if (server.exitCode !== null) throw new Error(logs);
      if (
        await fetch(baseURL)
          .then((r) => r.ok)
          .catch(() => false)
      )
        break;
      await new Promise((done) => setTimeout(done, 150));
    }
  }
  browser = await chromium.launch({
    channel:
      process.env.BROWSER_CHANNEL ||
      (process.platform === "win32" ? "msedge" : "chromium"),
    headless: true,
  });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1440 },
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const settled = () =>
    page.waitForFunction(
      () =>
        document.querySelector("#preview-status")?.textContent === "预览已更新",
    );
  const frames = () =>
    page.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done)),
        ),
    );
  const range = async (id, value) => {
    await page.locator(`#${id}`).evaluate((input, value) => {
      input.value = String(value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }, value);
    await settled();
    await frames();
  };
  const fingerprint = async () =>
    createHash("sha256")
      .update(
        await page
          .locator("#paper-mount canvas")
          .evaluate((canvas) => canvas.toDataURL()),
      )
      .digest("hex");
  await page.goto(baseURL);
  await settled();
  const source = await readFile(resolve("examples/text-wave.md"), "utf8");
  await page.locator("#markdown").fill(source);
  await settled();
  await page.locator('[data-paper="blank"]').click();
  await settled();
  await range("variation", 75);
  await range("baseline-wave", 0);
  const flat = await fingerprint();
  await range("baseline-wave", 65);
  const varied = await fingerprint();
  assert.notEqual(
    flat,
    varied,
    "The setting must change the actual document canvas.",
  );
  await page.reload();
  await settled();
  assert.equal(await page.locator("#baseline-wave").inputValue(), "65");
  assert.equal(
    await fingerprint(),
    varied,
    "Reload must restore the same seeded layout.",
  );
  const geometry = await page.evaluate(async () => {
    const { parseMarkdown, layoutDocument, renderPage, renderDocument } =
      await import("/src/handwriting.js");
    const { prepareMathAssets } = await import("/src/math.js");
    const { markdown, options } = JSON.parse(
      localStorage.getItem("txt2hand.draft.v1"),
    );
    const assets = await prepareMathAssets(parseMarkdown(markdown), options);
    const items = (layout) => layout.pages.flatMap((p) => p.items);
    const on = layoutDocument(markdown, options, undefined, assets);
    const off = layoutDocument(
      markdown,
      { ...options, baselineWave: 0 },
      undefined,
      assets,
    );
    const noVariation = layoutDocument(
      markdown,
      { ...options, baselineWave: 1, variation: 0 },
      undefined,
      assets,
    );
    const glyphs = (layout) =>
      items(layout).filter((i) => i.kind === "glyph" && !i.decoration);
    const snapshot = (layout) =>
      glyphs(layout).map((i) => [
        i.text,
        i.x,
        i.width,
        i.fontSize,
        i.rotation,
        i.opacity,
        i.stretchX,
        i.stretchY,
      ]);
    const direct = await renderDocument(markdown, { ...options, scale: 1 });
    return {
      sameGlyphs:
        JSON.stringify(snapshot(on)) === JSON.stringify(snapshot(off)),
      moved: glyphs(on).some((i) => Math.abs(i.baselineOffsetY) > 0.5),
      flat: glyphs(off).every(
        (i) => i.baselineOffsetY === 0 && i.y === i.nominalBaseline,
      ),
      noVariation: glyphs(noVariation).every((i) => i.baselineOffsetY === 0),
      math: items(on)
        .filter((i) => i.kind === "math" && !i.display)
        .every(
          (i) =>
            Number.isFinite(i.nominalBaseline) &&
            Math.abs(i.baseline - i.nominalBaseline - i.baselineOffsetY) < 1e-8,
        ),
      sameExport:
        direct.pages[0].toDataURL() ===
        renderPage(on.pages[0], { scale: 1 }).toDataURL(),
      image: renderPage(on.pages[0], { scale: 2 }).toDataURL(),
      count: on.pageCount,
    };
  });
  assert.ok(
    geometry.sameGlyphs &&
      geometry.moved &&
      geometry.flat &&
      geometry.noVariation &&
      geometry.math &&
      geometry.sameExport,
    JSON.stringify({ ...geometry, image: undefined }),
  );
  await writeFile(
    resolve(output, "baseline-wave-page.png"),
    Buffer.from(geometry.image.split(",")[1], "base64"),
  );
  const download = page.waitForEvent("download");
  await page.locator("#export-pdf").click();
  await (await download).saveAs(resolve(output, "baseline-wave.pdf"));
  const pdf = (await readFile(resolve(output, "baseline-wave.pdf"))).toString(
    "latin1",
  );
  assert.equal((pdf.match(/\/Type \/Page\b/g) || []).length, geometry.count);
  await page.locator("#open-text-wave").click();
  await page.waitForSelector("#stroke-demo[open]");
  await frames();
  assert.equal(await page.locator("#demo-sample-set").inputValue(), "text");
  assert.equal(await page.locator('[data-text-wave="true"]').count(), 8);
  assert.ok(
    await page
      .locator(".demo-sample-angle")
      .evaluateAll((nodes) =>
        nodes.some(
          (n) => Number(n.dataset.maxOffset) - Number(n.dataset.minOffset) > 1,
        ),
      ),
  );
  await range("demo-baseline-wave", 0);
  assert.equal(await page.locator("#baseline-wave").inputValue(), "0");
  assert.ok(
    await page
      .locator(".demo-sample-angle")
      .evaluateAll((nodes) =>
        nodes.every(
          (n) =>
            Number(n.dataset.maxOffset) === 0 &&
            Number(n.dataset.minOffset) === 0,
        ),
      ),
  );
  await range("demo-baseline-wave", 100);
  await range("demo-variation", 0);
  assert.ok(
    await page
      .locator(".demo-sample-angle")
      .evaluateAll((nodes) =>
        nodes.every(
          (n) =>
            Number(n.dataset.maxOffset) === 0 &&
            Number(n.dataset.minOffset) === 0,
        ),
      ),
  );
  await range("demo-variation", 75);
  await page.screenshot({
    path: resolve(output, "baseline-wave-demo.png"),
    fullPage: true,
  });
  const before = await page
    .locator(".demo-text-canvas")
    .evaluateAll((nodes) => nodes.map((n) => n.toDataURL()));
  await page.locator("#demo-resample").click();
  await settled();
  await frames();
  assert.notDeepEqual(
    await page
      .locator(".demo-text-canvas")
      .evaluateAll((nodes) => nodes.map((n) => n.toDataURL())),
    before,
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await frames();
  assert.ok(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <= innerWidth &&
        document.querySelector("#stroke-demo").scrollWidth <=
          document.querySelector("#stroke-demo").clientWidth,
    ),
  );
  await page.screenshot({
    path: resolve(output, "baseline-wave-mobile.png"),
    fullPage: true,
  });
  await page.locator("#demo-sample-set").selectOption("symbols");
  await frames();
  assert.equal(await page.locator(".demo-text-canvas:visible").count(), 0);
  assert.equal(await page.locator(".stroke-demo-card[data-symbol]").count(), 8);
  await page.keyboard.press("Escape");
  assert.deepEqual(errors, []);
  console.log(
    "Baseline browser checks passed: real preview changes, stable glyph geometry, zero modes, inline math, persistence, export parity/PDF, 8 live samples, seed refresh, mode switching and mobile.",
  );
} finally {
  await browser?.close();
  server?.kill();
}
