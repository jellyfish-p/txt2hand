import { layoutBlocks } from "./document-layout.js";
import { parseMarkdown } from "./markdown-parser.js";
import { fontString, normalizeOptions } from "./handwriting-options.js";
import { awaitWithSignal, isAbortError, throwIfAborted } from "./abort.js";

/**
 * Prepare one immutable source/settings snapshot for preview or export.
 * Only asynchronous work belongs here; pagination consumes the parsed blocks.
 */
export async function prepareDocument(
  source,
  options = {},
  { signal, measureText } = {},
) {
  throwIfAborted(signal);
  const settings = normalizeOptions(options);
  const blocks = parseMarkdown(source);
  const warnings = [];
  if (typeof document !== "undefined" && document.fonts?.load) {
    try {
      await awaitWithSignal(document.fonts.load(fontString(settings)), signal);
    } catch (error) {
      if (isAbortError(error)) throw error;
      warnings.push("字体载入失败，正文将使用浏览器可用的回退字体。");
    }
  }
  throwIfAborted(signal);

  let mathAssets = new Map();
  try {
    const { prepareMathAssets } = await awaitWithSignal(import("./math.js"), signal);
    mathAssets = await prepareMathAssets(blocks, settings, { signal });
  } catch (error) {
    if (isAbortError(error)) throw error;
    warnings.push("公式准备失败，已显示可读的 LaTeX 原文。");
  }
  // Cancellation must win over readable fallbacks, and stale work must never
  // enter synchronous pagination after its asynchronous preparation finishes.
  throwIfAborted(signal);
  const layout = layoutBlocks(blocks, settings, measureText, mathAssets);
  layout.warnings = [...new Set([...warnings, ...layout.warnings])];
  return layout;
}
