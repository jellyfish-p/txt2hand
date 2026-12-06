import test from "node:test";
import assert from "node:assert/strict";
import { render } from "../src/node/core.js";
import { unzipSync } from "fflate";
import { loadImage, createCanvas } from "@napi-rs/canvas";
import { resolve } from "node:path";

const environment = { fontsDirectory: resolve("public/fonts") };
const markdown = String.raw`中文公式：$\int_0^1 x^2\,dx=\frac13$，$c=\sqrt{a^2+b^2}$。`;

test("Node renderer draws Chinese and math with deterministic native Canvas and restores globals", async () => {
  const before = Object.getOwnPropertyDescriptor(globalThis, "document");
  const result = await render({ markdown }, environment);
  assert.equal(result.pageCount, 1);
  assert.equal(result.pageNumbers, false);
  assert.equal(Buffer.from(result.bytes).readUInt32BE(16), 2382);
  assert.equal(Buffer.from(result.bytes).readUInt32BE(20), 3369);
  assert.deepEqual(result.warnings, []);
  const again = await render({ markdown }, environment);
  assert.deepEqual(result.bytes, again.bytes);
  assert.deepEqual(Object.getOwnPropertyDescriptor(globalThis, "document"), before);
  const image = await loadImage(result.bytes);
  const canvas = createCanvas(image.width, image.height);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(image, 0, 0);
  const countInk = data => {
    let count = 0;
    for (let index = 0; index < data.length; index += 4) if (data[index + 2] - data[index] > 20) count++;
    return count;
  };
  assert.ok(countInk(ctx.getImageData(0, 0, image.width, 600).data) > 1000);
  assert.equal(countInk(ctx.getImageData(0, image.height - 90, image.width, 90).data), 0, "No page-number ink.");
});

test("section boundaries produce complete ordered ZIP and PDF pages without a browser", async () => {
  const request = { sections: [markdown, "第二道题的解答。"], filename: "答案", options: { scale: 1 } };
  const zip = await render(request, environment);
  assert.equal(zip.format, "zip");
  assert.equal(zip.pageCount, 2);
  const files = unzipSync(zip.bytes);
  assert.deepEqual(Object.keys(files), ["答案-001.png", "答案-002.png"]);
  for (const bytes of Object.values(files)) assert.equal(Buffer.from(bytes).readUInt32BE(16), 794);
  const pdf = await render({ ...request, format: "pdf" }, environment);
  const text = Buffer.from(pdf.bytes).toString("latin1");
  assert.ok(text.startsWith("%PDF"));
  assert.equal((text.match(/\/Type \/Page\b/g) || []).length, 2);
});

test("errors reject safely and subsequent queued requests still render", async () => {
  await assert.rejects(render({ markdown: String.raw`$\unknowncommand{x}$` }, environment));
  assert.equal(typeof document, "undefined");
  await assert.rejects(render({ markdown: "a", sections: ["b"] }, environment), /其中一个/);
  await assert.rejects(render({ markdown: "a", options: { typo: 1 } }, environment), /未知/);
  await assert.rejects(render({ markdown: "a", format: "html" }, environment), /format/);
  const request = { markdown: "中文", options: { scale: 1 } };
  const pending = render(request, environment);
  request.markdown = "";
  const [first, second] = await Promise.all([pending, render({ markdown: "恢复后仍可生成。", options: { scale: 1 } }, environment)]);
  assert.equal(first.pageCount, 1);
  assert.equal(second.pageCount, 1);
  assert.equal(typeof document, "undefined");
});
