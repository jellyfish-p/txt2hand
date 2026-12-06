import { DEFAULT_FONT_FAMILY, FALLBACK_FONT_FAMILY } from "./fonts.js";
import { createSymbolStrokes, isStrokeSymbol } from "./symbol-strokes.js";
import { normalizeStrokeOptions } from "./pen-stroke.js";
import { createFontSupportChecker } from "./fallback-handwriting.js";

const MAX_GLYPHS = 768;
const EM_PIXELS = 256;

// The renderer reverses MathJax's exact SMP mapping before calling this helper.
// Do not NFKD-normalize: epsilon variants and special alphabets are meaningful.
export function handwritingCharacter(variant, codepoint) {
  if (!Number.isInteger(codepoint) || codepoint < 0 || codepoint > 0x10ffff)
    return null;
  if (
    !["normal", "italic", "bold", "bold-italic", "-tex-mathit"].includes(
      variant,
    )
  )
    return null;
  const character = String.fromCodePoint(codepoint);
  if (
    !/^[A-Za-z0-9\u0370-\u03ff]$/u.test(character) ||
    !/[\p{L}\p{N}]/u.test(character)
  )
    return null;
  return { character, bold: variant.includes("bold") };
}

function fontDeclaration(family, bold, fallback = "serif") {
  const safeFamily = family.replace(/["\\\r\n]/g, "");
  return `${bold ? "600 " : ""}${EM_PIXELS}px "${safeFamily}", ${fallback}`;
}

function rasterizeGlyph(family, bold, character, color, strokeOptions, supports) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  let actualFamily = family;
  if (!supports(actualFamily, character, { bold })) {
    actualFamily = FALLBACK_FONT_FAMILY;
    if (!supports(actualFamily, character, { bold })) return null;
  }
  const font = fontDeclaration(actualFamily, bold);
  ctx.font = font;
  const measure = ctx.measureText(character);
  const left = measure.actualBoundingBoxLeft;
  const right = measure.actualBoundingBoxRight;
  const ascent = measure.actualBoundingBoxAscent;
  const descent = measure.actualBoundingBoxDescent;
  if (![left, right, ascent, descent, measure.width].every(Number.isFinite))
    return null;
  const padding = 3;
  canvas.width = Math.ceil(left + right) + 2 * padding;
  canvas.height = Math.ceil(ascent + descent) + 2 * padding;
  if (
    canvas.width <= 2 * padding ||
    canvas.height <= 2 * padding ||
    canvas.width > 2048 ||
    canvas.height > 2048
  )
    return null;
  ctx.font = font;
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = color;
  // Keep the loaded font's metrics, including fallback metrics, but draw pi
  // with the same pen recipe as prose. Many cursive CJK fonts lack Greek.
  const pen = strokeOptions && createSymbolStrokes(character, {
    x: padding, y: padding, width: left + right, height: ascent + descent,
  }, strokeOptions);
  if (pen?.strokes.length) {
    for (const stroke of pen.strokes) {
      ctx.globalAlpha = stroke.opacity;
      ctx.fill(new Path2D(stroke.path));
    }
  } else ctx.fillText(character, padding + left, padding + ascent);
  const shift = Math.max(0, left);
  const result = {
    character,
    family: actualFamily,
    ascentEm: Math.max(0, ascent) / EM_PIXELS,
    descentEm: Math.max(0, descent) / EM_PIXELS,
    advanceEm: (Math.max(measure.width, right) + shift) / EM_PIXELS,
    x: ((-left - padding + shift) / EM_PIXELS) * 1000,
    y: ((-ascent - padding) / EM_PIXELS) * 1000,
    width: (canvas.width / EM_PIXELS) * 1000,
    height: (canvas.height / EM_PIXELS) * 1000,
    png: canvas.toDataURL("image/png"),
  };
  canvas.width = canvas.height = 1;
  return result;
}

/** Uses browser-loaded fonts, including user imports, with no extra network I/O. */
export async function createHandwritingGlyphProvider(
  family = DEFAULT_FONT_FAMILY,
  inkColor = "#29456b",
  options = {},
) {
  if (typeof document === "undefined") return undefined;
  const safeFamily = family.replace(/["\\\r\n]/g, "");
  if (document.fonts?.load)
    await Promise.allSettled([
      document.fonts.load(`256px "${safeFamily}"`, "abc0123α"),
      document.fonts.load(`256px "${FALLBACK_FONT_FAMILY}"`, "abc0123α"),
    ]);
  // Failed faces still leave MathJax's outlines available. Do not cache missing
  // glyphs across providers: a font can finish loading before the next render.
  const glyphCache = new Map();
  const supports = createFontSupportChecker();
  const penOptions = {
    ...normalizeStrokeOptions(options),
    variation: options.variation ?? 0.55,
    seed: options.seed ?? 42,
  };
  const provider = (variant, codepoint) => {
    const match = handwritingCharacter(variant, codepoint);
    if (!match) return null;
    const strokeOptions = isStrokeSymbol(match.character) ? penOptions : undefined;
    const key = JSON.stringify([family, match.bold, match.character, inkColor, strokeOptions]);
    if (glyphCache.has(key)) return glyphCache.get(key);
    const glyph = rasterizeGlyph(family, match.bold, match.character, inkColor, strokeOptions, supports);
    glyphCache.set(key, glyph);
    if (glyphCache.size > MAX_GLYPHS)
      glyphCache.delete(glyphCache.keys().next().value);
    return glyph;
  };
  provider.cacheKey = JSON.stringify(typeof document.fonts?.[Symbol.iterator] === "function"
    ? [...document.fonts].map(face => [face.family, face.status, face.weight, face.style]) : []);
  return provider;
}
