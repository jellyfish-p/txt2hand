import { DEFAULT_FONT_FAMILY, FALLBACK_FONT_FAMILY } from "./fonts.js";

const glyphCache = new Map();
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

function supportsCharacter(context, family, bold, character) {
  const metrics = [
    "width",
    "actualBoundingBoxLeft",
    "actualBoundingBoxRight",
    "actualBoundingBoxAscent",
    "actualBoundingBoxDescent",
  ];
  context.font = fontDeclaration(family, bold, "serif");
  const serif = context.measureText(character);
  context.font = fontDeclaration(family, bold, "monospace");
  const mono = context.measureText(character);
  // A missing glyph changes when the fallback family changes. This works for
  // imported WOFF2/variable fonts without parsing or re-uploading their files.
  return metrics.every((key) => Math.abs(serif[key] - mono[key]) < 0.01);
}

function rasterizeGlyph(family, bold, character, color) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  let actualFamily = family;
  if (!supportsCharacter(ctx, actualFamily, bold, character)) {
    actualFamily = FALLBACK_FONT_FAMILY;
    if (!supportsCharacter(ctx, actualFamily, bold, character)) return null;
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
  ctx.fillText(character, padding + left, padding + ascent);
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
) {
  if (typeof document === "undefined") return undefined;
  const safeFamily = family.replace(/["\\\r\n]/g, "");
  if (document.fonts?.load)
    await Promise.all([
      document.fonts.load(`256px "${safeFamily}"`, "abc0123α"),
      document.fonts.load(`256px "${FALLBACK_FONT_FAMILY}"`, "abc0123α"),
    ]);
  return (variant, codepoint) => {
    const match = handwritingCharacter(variant, codepoint);
    if (!match) return null;
    const key = JSON.stringify([family, match.bold, match.character, inkColor]);
    if (glyphCache.has(key)) return glyphCache.get(key);
    const glyph = rasterizeGlyph(family, match.bold, match.character, inkColor);
    glyphCache.set(key, glyph);
    if (glyphCache.size > MAX_GLYPHS)
      glyphCache.delete(glyphCache.keys().next().value);
    return glyph;
  };
}
