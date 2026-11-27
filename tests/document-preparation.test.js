import test from "node:test";
import assert from "node:assert/strict";
import { prepareMathAssets } from "../src/math.js";
import { prepareDocument } from "../src/document-preparation.js";
import { createPreviewTask } from "../src/preview-task.js";

const turn = () => new Promise((resolve) => setTimeout(resolve, 0));
const abortError = (error) => error?.name === "AbortError";
const measureText = (text, style) => text.length * style.fontSize * 0.6;
const documentText = (layout) => layout.pages
  .flatMap((page) => page.items)
  .filter((item) => item.kind === "glyph" && item.role !== "page-number")
  .map((item) => item.text)
  .join("");

function restoreGlobal(t, name) {
  const value = globalThis[name];
  t.after(() => {
    if (value === undefined) delete globalThis[name];
    else globalThis[name] = value;
  });
}

test("cancelling preparation stops the remaining formula batch", async (t) => {
  const originalImage = globalThis.Image;
  t.after(() => {
    if (originalImage === undefined) delete globalThis.Image;
    else globalThis.Image = originalImage;
  });
  const controller = new AbortController();
  let decodes = 0;
  globalThis.Image = class {
    set src(value) {
      decodes++;
      queueMicrotask(() => {
        controller.abort();
        this.onload();
      });
    }
  };
  const blocks = Array.from({ length: 24 }, (_, index) => ({
    type: "math",
    tex: `x_{${index}}=${index + 1}`,
  }));
  await assert.rejects(
    prepareMathAssets(blocks, { seed: 71131 }, { signal: controller.signal }),
    abortError,
  );
  assert.equal(decodes, 1, "no formula after cancellation should be compiled");
});

test("a cancelled waiter leaves a shared pending asset usable", async (t) => {
  const originalImage = globalThis.Image;
  t.after(() => {
    if (originalImage === undefined) delete globalThis.Image;
    else globalThis.Image = originalImage;
  });
  const pendingImages = [];
  globalThis.Image = class {
    set src(value) {
      pendingImages.push(this);
    }
  };
  const blocks = [{ type: "math", tex: "x_{shared}=17" }];
  const options = { seed: 71132 };
  const controller = new AbortController();
  const cancelled = prepareMathAssets(blocks, options, {
    signal: controller.signal,
  });
  const remaining = prepareMathAssets(blocks, options);
  while (!pendingImages.length) await turn();
  controller.abort("a newer preview replaced this one");
  const cancelledResult = await Promise.race([
    cancelled.then(() => "resolved", (error) => error.name),
    new Promise((resolve) => setTimeout(() => resolve("still waiting"), 50)),
  ]);
  // Complete the shared work before assertions, including in the red run.
  pendingImages[0].onload();
  const assets = await remaining;
  await cancelled.catch(() => {});
  assert.equal(cancelledResult, "AbortError");
  assert.equal(pendingImages.length, 1);
  const asset = assets.get("display:x_{shared}=17");
  assert.ok(asset.svg);
  const cached = await prepareMathAssets(blocks, options);
  assert.equal(cached.get("display:x_{shared}=17"), asset);
  assert.equal(pendingImages.length, 1);
});

test("document preparation parses the source and reads input options once", async () => {
  let sourceReads = 0;
  let optionReads = 0;
  const source = {
    toString() {
      sourceReads++;
      return "只排版一次。";
    },
  };
  const options = {
    get fontSize() {
      optionReads++;
      return 24;
    },
  };
  const layout = await prepareDocument(source, options, { measureText });
  assert.equal(sourceReads, 1);
  assert.equal(optionReads, 1);
  assert.equal(layout.options.fontSize, 24);
  assert.equal(documentText(layout), "只排版一次。");
});

test("a cancelled font wait exits promptly without entering pagination", async (t) => {
  restoreGlobal(t, "document");
  let fontStarted;
  const started = new Promise((resolve) => { fontStarted = resolve; });
  globalThis.document = {
    fonts: {
      load() {
        fontStarted();
        return new Promise(() => {});
      },
    },
  };
  let measurements = 0;
  const controller = new AbortController();
  const pending = prepareDocument("字体等待期间取消", {}, {
    signal: controller.signal,
    measureText() { measurements++; return 10; },
  });
  await started;
  controller.abort("replaced");
  await assert.rejects(pending, abortError);
  assert.equal(measurements, 0);
});

test("cancellation wins immediately before pagination", async (t) => {
  restoreGlobal(t, "document");
  const controller = new AbortController();
  globalThis.document = {
    fonts: {
      load: async () => {
        controller.abort();
        return [];
      },
    },
  };
  let measurements = 0;
  await assert.rejects(prepareDocument("不要排版旧文稿", {}, {
    signal: controller.signal,
    measureText() { measurements++; return 10; },
  }), abortError);
  assert.equal(measurements, 0);
});

test("font and formula setup failures keep readable text and diagnostics", async (t) => {
  restoreGlobal(t, "document");
  globalThis.document = {
    fonts: { load: async () => { throw new Error("font unavailable"); } },
  };
  const tex = String.raw`\frac{a}{b}`;
  const layout = await prepareDocument(`前 $${tex}$ 后`, {}, { measureText });
  assert.equal(documentText(layout).replace(/\s/g, ""), `前${tex}后`);
  assert.ok(layout.warnings.some((warning) => warning.includes("字体载入失败")));
  assert.ok(layout.warnings.some((warning) => warning.includes("公式准备失败")));
  assert.ok(layout.warnings.some((warning) => warning.includes("LaTeX 原文")));
});

test("an AbortError is neither a readable formula fallback nor cached failure", async (t) => {
  restoreGlobal(t, "Image");
  let decodes = 0;
  globalThis.Image = class {
    set src(value) {
      decodes++;
      throw new DOMException("decode interrupted", "AbortError");
    }
  };
  const source = "$x_{retry}=3$";
  const options = { seed: 71133 };
  await assert.rejects(prepareDocument(source, options, { measureText }), abortError);
  globalThis.Image = class {
    set src(value) {
      decodes++;
      queueMicrotask(() => this.onload());
    }
  };
  const layout = await prepareDocument(source, options, { measureText });
  assert.equal(decodes, 2, "aborted assets must be retried");
  assert.equal(layout.warnings.length, 0);
  assert.ok(layout.pages[0].items.some((item) => item.kind === "math"));
});

test("cancelling a preview leaves an export sharing its formula able to finish", async (t) => {
  restoreGlobal(t, "Image");
  const images = [];
  globalThis.Image = class {
    set src(value) { images.push(this); }
  };
  const preview = createPreviewTask();
  const request = preview.start();
  const source = "$x_{export}=7$";
  const options = { seed: 71134 };
  const previewLayout = prepareDocument(source, options, {
    signal: request.signal,
    measureText,
  });
  const exportedLayout = prepareDocument(source, options, { measureText });
  while (!images.length) await turn();
  preview.cancel();
  await assert.rejects(previewLayout, abortError);
  images[0].onload();
  const layout = await exportedLayout;
  assert.equal(request.isCurrent(), false);
  assert.equal(images.length, 1);
  assert.ok(layout.pages[0].items.some((item) => item.kind === "math"));
});

test("pre-aborted preparation does not parse or load anything", async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(prepareDocument({
    toString() { throw new Error("cancelled source was parsed"); },
  }, {}, { signal: controller.signal }), abortError);
});
