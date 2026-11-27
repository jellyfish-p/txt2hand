import { prepareDocument } from "./document-preparation.js";
import { renderPage } from "./canvas-renderer.js";
import { throwIfAborted } from "./abort.js";
import { PAGE_WIDTH, PAGE_HEIGHT, MAX_DOCUMENT_PIXELS } from "./handwriting-options.js";

/** Convenience API. For long exports, renderPage lets callers release each canvas. */
export async function renderDocument(markdown, options = {}, { signal } = {}) {
  throwIfAborted(signal);
  if (typeof document === "undefined")
    throw new Error("手写图片需要在浏览器中生成。");
  const layout = await prepareDocument(markdown, options, { signal });
  throwIfAborted(signal);
  const settings = layout.options;
  if (
    layout.pageCount * PAGE_WIDTH * PAGE_HEIGHT * settings.scale ** 2 >
    MAX_DOCUMENT_PIXELS
  ) {
    throw new Error(
      "一次生成的图片分辨率过大，请降低清晰度、分批生成，或使用逐页导出。",
    );
  }
  const pages = [];
  for (const pageLayout of layout.pages) {
    throwIfAborted(signal);
    pages.push(renderPage(pageLayout, settings));
    // Let the browser paint the progress UI between pages.
    if (pages.length % 4 === 0)
      await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throwIfAborted(signal);
  return {
    pages,
    pageCount: layout.pageCount,
    characterCount: layout.characterCount,
    warnings: layout.warnings,
  };
}
