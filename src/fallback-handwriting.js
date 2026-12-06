import { createRandom } from "./random.js";
import { FALLBACK_FONT_FAMILY } from "./fonts.js";

const metrics = ["width", "actualBoundingBoxLeft", "actualBoundingBoxRight",
  "actualBoundingBoxAscent", "actualBoundingBoxDescent"];
const sameMetrics = (a, b) => metrics.every(key => Math.abs(a[key] - b[key]) < 0.01);
const safeFamily = family => family.replace(/["\\\r\n]/g, "");

/** A missing CJK glyph may use the same system font for every generic family.
 * Compare against the generic face itself too, then resolve equal metrics by ink.
 * Keep the cache local to one render/provider so a later font load is observable.
 */
export function createFontSupportChecker() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 192;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const cache = new Map();
  return (family, character, { bold = false, italic = false } = {}) => {
    if (!ctx || !character.trim()) return true;
    const key = JSON.stringify([family, character, bold, italic]);
    if (cache.has(key)) return cache.get(key);
    const prefix = `${italic ? "italic " : ""}${bold ? "600 " : ""}96px `;
    const declaration = `${prefix}"${safeFamily(family)}", `;
    ctx.font = declaration + "serif";
    const serif = ctx.measureText(character);
    ctx.font = declaration + "monospace";
    let supported = sameMetrics(serif, ctx.measureText(character));
    if (supported) {
      ctx.font = prefix + "serif";
      if (sameMetrics(serif, ctx.measureText(character))) {
        const ink = font => {
          ctx.clearRect(0, 0, 192, 192);
          ctx.font = font;
          ctx.fillText(character, 24, 128);
          return ctx.getImageData(0, 0, 192, 192).data;
        };
        const candidate = ink(declaration + "serif");
        const fallback = ink(prefix + "serif");
        supported = candidate.some((value, index) => value !== fallback[index]);
      }
    }
    cache.set(key, supported);
    return supported;
  };
}

/** Smooth inverse sampling of raster ink; dimensions and baseline stay fixed. */
export function varyFallbackPixels(pixels, width, height, options = {}) {
  const variation = Math.max(0, Math.min(1, Number(options.variation) || 0));
  if (!variation) return new Uint8ClampedArray(pixels);
  const random = createRandom(`${options.seed ?? 42}|fallback-ink`);
  const phaseX = random() * Math.PI * 2, phaseY = random() * Math.PI * 2;
  const amplitude = Math.min(width, height, 256) * 0.025 * variation;
  const result = new Uint8ClampedArray(pixels.length);
  for (let y = 0; y < height; y++) {
    const v = height > 1 ? y / (height - 1) : 0;
    for (let x = 0; x < width; x++) {
      const u = width > 1 ? x / (width - 1) : 0;
      const edge = Math.sin(Math.PI * u) * Math.sin(Math.PI * v);
      const sx = Math.max(0, Math.min(width - 1, x + amplitude * edge * Math.sin(2 * Math.PI * v + phaseX)));
      const sy = Math.max(0, Math.min(height - 1, y + amplitude * edge * Math.sin(2 * Math.PI * u + phaseY) * 0.7));
      const x0 = Math.floor(sx), y0 = Math.floor(sy);
      const dx = sx - x0, dy = sy - y0;
      const samples = [
        [(y0 * width + x0) * 4, (1 - dx) * (1 - dy)],
        [(y0 * width + Math.min(x0 + 1, width - 1)) * 4, dx * (1 - dy)],
        [(Math.min(y0 + 1, height - 1) * width + x0) * 4, (1 - dx) * dy],
        [(Math.min(y0 + 1, height - 1) * width + Math.min(x0 + 1, width - 1)) * 4, dx * dy],
      ];
      const index = (y * width + x) * 4;
      const alpha = samples.reduce((sum, [offset, weight]) => sum + pixels[offset + 3] * weight, 0);
      if (!alpha) continue;
      // Interpolate premultiplied color to avoid dark fringes on transparent ink.
      for (let channel = 0; channel < 3; channel++)
        result[index + channel] = samples.reduce((sum, [offset, weight]) =>
          sum + pixels[offset + channel] * pixels[offset + 3] * weight, 0) / alpha;
      result[index + 3] = alpha * (1 - variation * 0.12 * (0.5 + 0.5 * Math.sin(3 * Math.PI * v + phaseX)));
    }
  }
  return result;
}

export function varyFallbackCanvas(canvas, context, options) {
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  image.data.set(varyFallbackPixels(image.data, canvas.width, canvas.height, options));
  context.putImageData(image, 0, 0);
}

/** The layout still owns metrics; only system-fallback ink gets raster variation. */
export function createFallbackTextPainter(settings) {
  if (!settings.variation) return () => false;
  const supports = createFontSupportChecker();
  const cache = new Map();
  return (context, item) => {
    if (item.code || !item.text.trim() || supports(item.fontFamily, item.text, item) ||
      supports(FALLBACK_FONT_FAMILY, item.text, item)) return false;
    const key = JSON.stringify([context.font, item.text, context.fillStyle]);
    if (!cache.has(key)) {
      const measure = context.measureText(item.text);
      const { actualBoundingBoxLeft: left, actualBoundingBoxRight: right,
        actualBoundingBoxAscent: ascent, actualBoundingBoxDescent: descent } = measure;
      const width = left + right, height = ascent + descent;
      if (![left, right, ascent, descent].every(Number.isFinite) || !(width > 0 && height > 0)) return false;
      const scale = Math.min(8, 256 / Math.max(width, height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(width * scale) + 4;
      canvas.height = Math.ceil(height * scale) + 4;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return false;
      ctx.scale(scale, scale);
      ctx.font = context.font;
      ctx.fillStyle = context.fillStyle;
      ctx.fillText(item.text, left + 2 / scale, ascent + 2 / scale);
      varyFallbackCanvas(canvas, ctx, { ...settings, seed: `${settings.seed}|${item.text}` });
      cache.set(key, { canvas, x: -left - 2 / scale, y: -ascent - 2 / scale, scale });
      if (cache.size > 256) cache.delete(cache.keys().next().value);
    }
    const glyph = cache.get(key);
    context.drawImage(glyph.canvas, glyph.x, glyph.y, glyph.canvas.width / glyph.scale, glyph.canvas.height / glyph.scale);
    return true;
  };
}
