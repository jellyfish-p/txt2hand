import { normalizeStrokeOptions, STROKE_DEFAULTS } from "./pen-stroke.js";
import { DEFAULT_FONT_FAMILY, FALLBACK_FONT_FAMILY } from "./fonts.js";

/** Dimensions and font sizes are CSS pixels; scale only changes raster resolution. */
export const DEFAULT_OPTIONS = Object.freeze({
  ...STROKE_DEFAULTS,
  fontFamily: DEFAULT_FONT_FAMILY,
  fontSize: 24,
  lineHeight: 1.8,
  margin: 64,
  paper: "ruled",
  inkColor: "#29456b",
  variation: 0.55,
  baselineWave: 0.65,
  seed: 42,
  scale: 1.5,
});

export const PAGE_WIDTH = 794;
export const PAGE_HEIGHT = 1123;
export const MAX_PAGES = 100;
export const MAX_DOCUMENT_PIXELS = 120_000_000;
const segmenter =
  typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter("zh", { granularity: "grapheme" })
    : null;

export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const finite = (value, fallback) =>
  Number.isFinite(Number(value)) ? Number(value) : fallback;
export const graphemes = (text) =>
  segmenter
    ? Array.from(segmenter.segment(text), ({ segment }) => segment)
    : Array.from(text);
const normalizedOptions = new WeakSet();

export function normalizeOptions(options = {}) {
  const input = options && typeof options === "object" ? options : {};
  if (normalizedOptions.has(input)) return input;
  const settings = {
    ...normalizeStrokeOptions(input),
    fontFamily:
      typeof input.fontFamily === "string" && input.fontFamily.trim()
        ? input.fontFamily.trim().slice(0, 120)
        : DEFAULT_OPTIONS.fontFamily,
    fontSize: clamp(finite(input.fontSize, DEFAULT_OPTIONS.fontSize), 10, 48),
    lineHeight: clamp(
      finite(input.lineHeight, DEFAULT_OPTIONS.lineHeight),
      1.25,
      3,
    ),
    margin: clamp(finite(input.margin, DEFAULT_OPTIONS.margin), 28, 160),
    paper: ["ruled", "grid", "blank"].includes(input.paper)
      ? input.paper
      : DEFAULT_OPTIONS.paper,
    inkColor:
      typeof input.inkColor === "string" &&
      /^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i.test(input.inkColor)
        ? input.inkColor
        : DEFAULT_OPTIONS.inkColor,
    variation: clamp(finite(input.variation, DEFAULT_OPTIONS.variation), 0, 1),
    baselineWave: clamp(
      finite(input.baselineWave, DEFAULT_OPTIONS.baselineWave),
      0,
      1,
    ),
    seed:
      typeof input.seed === "number" || typeof input.seed === "string"
        ? input.seed
        : DEFAULT_OPTIONS.seed,
    scale: clamp(finite(input.scale, DEFAULT_OPTIONS.scale), 1, 3),
  };
  // A reused normalized object must keep the same validated values even when
  // exposed as layout.options to callers.
  Object.freeze(settings);
  normalizedOptions.add(settings);
  return settings;
}

function approximateMeasure(text, style) {
  let width = 0;
  for (const character of text) {
    if (/\s/u.test(character)) width += 0.34;
    else if (style.code) width += /[\u0000-\u00ff]/u.test(character) ? 0.62 : 1;
    else if (/[ilIjtfr.,:;'!|]/u.test(character)) width += 0.31;
    else if (/[MW@%&]/u.test(character)) width += 0.84;
    else if (/[\u0000-\u024f]/u.test(character)) width += 0.55;
    else width += 1;
  }
  return width * style.fontSize * (style.bold ? 1.025 : 1);
}

export function fontString(style) {
  // Keep Canvas font declarations on a fixed 0.1 px grid. Near-identical sizes
  // can otherwise acquire slightly different advances as font caches warm up.
  const pixelSize = Math.round(style.fontSize * 10) / 10;
  const family = style.code
    ? '"Cascadia Code", "Consolas", monospace'
    : `"${style.fontFamily.replace(/["\\\r\n]/g, "")}", "${FALLBACK_FONT_FAMILY}", "KaiTi", "STKaiti", serif`;
  return `${style.italic ? "italic " : ""}${style.bold ? "600 " : ""}${pixelSize}px ${family}`;
}

/** Cache advances and ink metrics together, using one browser font context. */
export function createTextMeasurer(measureText) {
  if (typeof measureText !== "function" && typeof document !== "undefined") {
    const context = document.createElement("canvas").getContext("2d");
    if (context) measureText = (text, style) => {
      context.font = fontString(style);
      return context.measureText(text);
    };
  }
  const cache = new Map();
  const inkBounds = new Map();
  function measure(text, style) {
    const key = `${fontString(style)}\0${text}`;
    if (!cache.has(key)) {
      const measured =
        typeof measureText === "function"
          ? measureText(text, style)
          : approximateMeasure(text, style);
      const value = typeof measured === "number" ? measured : measured?.width;
      if (
        typeof measured === "object" &&
        measured &&
        [
          measured.actualBoundingBoxLeft,
          measured.actualBoundingBoxRight,
          measured.actualBoundingBoxAscent,
          measured.actualBoundingBoxDescent,
        ].every(Number.isFinite)
      ) {
        inkBounds.set(key, {
          x: -measured.actualBoundingBoxLeft,
          y: -measured.actualBoundingBoxAscent,
          width:
            measured.actualBoundingBoxLeft + measured.actualBoundingBoxRight,
          height:
            measured.actualBoundingBoxAscent +
            measured.actualBoundingBoxDescent,
        });
      }
      cache.set(
        key,
        Number.isFinite(value) && value >= 0
          ? value
          : approximateMeasure(text, style),
      );
    }
    return cache.get(key);
  }

  return {
    measure,
    inkBounds: (text, style) => inkBounds.get(`${fontString(style)}\0${text}`),
  };
}
