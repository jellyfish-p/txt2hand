import { createHandwritingGlyphProvider } from "./math-handwriting.js";
import { normalizeStrokeOptions } from "./pen-stroke.js";
import { mathKey } from "./math-markdown.js";
import { awaitWithSignal, isAbortError, throwIfAborted } from "./abort.js";
import { DEFAULT_FONT_FAMILY } from "./fonts.js";

export { mathKey } from "./math-markdown.js";

const cachedAssets = new Map();
const MAX_CACHED_ASSETS = 96;

export function collectMath(blocks) {
  const formulas = new Map();
  const add = (tex, display) =>
    formulas.set(mathKey(tex, display), { tex, display });
  for (const block of blocks) {
    if (block.type === "math") add(block.tex, true);
    const runs =
      block.type === "table"
        ? [block.header, ...block.rows].flat().flatMap((cell) => cell.runs)
        : block.runs || [];
    for (const run of runs) if (run.math) add(run.tex, Boolean(run.display));
  }
  return formulas;
}

function decodeSvg(svg) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    // SVG contains paths and installed-font text only. A data URL keeps exports
    // origin-clean and avoids a blob URL lifecycle outliving a cached image.
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("公式图片解码失败"));
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}

/** Prepare formula metrics and decoded images before synchronous pagination. */
export async function prepareMathAssets(blocks, options = {}, { signal } = {}) {
  throwIfAborted(signal);
  const formulas = collectMath(blocks);
  const assets = new Map();
  if (!formulas.size) return assets;
  const { compileMath } = await awaitWithSignal(
    import("./mathjax-renderer.js"),
    signal,
  );
  throwIfAborted(signal);
  const inkColor = /^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i.test(
    options.inkColor,
  )
    ? options.inkColor
    : "#29456b";
  const fontFamily = options.fontFamily || DEFAULT_FONT_FAMILY;
  const writing = {
    ...normalizeStrokeOptions(options),
    variation: options.variation ?? 0.55,
    seed: options.seed ?? 42,
    glyphProvider: await awaitWithSignal(
      createHandwritingGlyphProvider(fontFamily, inkColor, options),
      signal,
    ),
  };
  throwIfAborted(signal);
  let index = 0;
  for (const [key, formula] of formulas) {
    throwIfAborted(signal);
    const cacheKey = JSON.stringify([
      inkColor,
      fontFamily,
      writing.glyphProvider?.cacheKey,
      writing.variation,
      writing.seed,
      writing.strokeAmplitude,
      writing.strokeAngleMin,
      writing.strokeAngleMax,
      key,
    ]);
    let pending = cachedAssets.get(cacheKey);
    if (!pending) {
      pending = (async () => {
        try {
          const asset = compileMath(
            formula.tex,
            formula.display,
            inkColor,
            writing,
          );
          if (typeof Image !== "undefined")
            asset.image = await decodeSvg(asset.svg);
          return asset;
        } catch (error) {
          if (isAbortError(error)) throw error;
          return {
            error: String(error?.message || "无法解析公式").slice(0, 180),
          };
        }
      })();
      cachedAssets.set(cacheKey, pending);
      // Cancellation is a control-flow result, never a cached broken formula.
      // The pending work itself has no caller signal, so cancelling a preview
      // cannot invalidate an export waiting for the same formula.
      pending.catch(() => {
        if (cachedAssets.get(cacheKey) === pending) cachedAssets.delete(cacheKey);
      });
    } else {
      cachedAssets.delete(cacheKey);
      cachedAssets.set(cacheKey, pending);
    }
    while (cachedAssets.size > MAX_CACHED_ASSETS)
      cachedAssets.delete(cachedAssets.keys().next().value);
    assets.set(key, await awaitWithSignal(pending, signal));
    throwIfAborted(signal);
    // Yield to editing and navigation between batches of complex equations.
    if (++index % 8 === 0)
      await awaitWithSignal(
        new Promise((resolve) => setTimeout(resolve, 0)),
        signal,
      );
  }
  throwIfAborted(signal);
  return assets;
}
