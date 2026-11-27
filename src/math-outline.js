import { createRandom } from "./random.js";

const NUMBER = /[+-]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][+-]?\d+)?/g;
const ARITY = { M: 2, L: 2, C: 6, Q: 4, Z: 0 };

function commands(path) {
  if (typeof path !== "string" || /[^MLCQZ\d\s.,+\-eE]/.test(path)) return null;
  const parts = path.match(/[MLCQZ][^MLCQZ]*/g);
  if (!parts || !path.startsWith("M")) return null;
  const parsed = parts.map((part) => ({
    command: part[0],
    values: (part.slice(1).match(NUMBER) || []).map(Number),
  }));
  return parsed.every(({ command, values }) =>
    values.every(Number.isFinite) &&
    (ARITY[command] ? values.length > 0 && values.length % ARITY[command] === 0 : !values.length),
  ) ? parsed : null;
}

/** Conservative control hull for the absolute outline commands MathJax emits. */
export function mathOutlineBounds(path) {
  const parsed = commands(path);
  if (!parsed) return null;
  const points = parsed.flatMap(({ values }) =>
    Array.from({ length: values.length / 2 }, (_, index) => values.slice(index * 2, index * 2 + 2)),
  );
  if (!points.length) return null;
  return {
    left: Math.min(...points.map(([x]) => x)),
    right: Math.max(...points.map(([x]) => x)),
    bottom: Math.min(...points.map(([, y]) => y)),
    top: Math.max(...points.map(([, y]) => y)),
  };
}

const smoothstep = (value) => {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
};

/**
 * Apply a smooth, bounded ink field to a complete filled outline. Identical
 * coordinates always receive identical motion, preserving closed contours and
 * counters. The field fixes the control hull edges; a reserved band at either
 * vertical end also keeps assembled delimiters and radical joins registered.
 * No path command, contour order or fill rule changes. Unsupported SVG syntax
 * is kept intact. The small derivative budget protects thin negations/stems.
 */
export function varyMathOutline(path, options = {}) {
  const variation = Number.isFinite(options.variation)
    ? Math.max(0, Math.min(1, options.variation)) : 0;
  const parsed = commands(path);
  const bounds = mathOutlineBounds(path);
  if (!parsed || !bounds) return null;
  if (!variation) return { path, bounds, maxDisplacement: 0 };
  const width = bounds.right - bounds.left;
  const height = bounds.top - bounds.bottom;
  if (!(width > 0 && height > 0)) return null;
  const random = createRandom(`${options.seed ?? 42}|outline`);
  const phaseX = random() * Math.PI * 2;
  const phaseY = random() * Math.PI * 2;
  const amplitude = Math.min(width, height, 700) * 0.024 * variation;
  const reserve = Math.max(0, Math.min(0.4, Number(options.pinYEdges) || 0));
  const scale = Number.isFinite(options.strokeAmplitude)
    ? Math.max(0, Math.min(8, options.strokeAmplitude)) / 3 : 1;
  // Pressure and broad curvature remain present when strokeAmplitude is 0,
  // matching the pen engine's independent pressure/angle controls.
  const strength = Math.min(1.5, 0.5 + scale * 0.5);
  let maxDisplacement = 0;
  const warp = (x, y) => {
    const u = (x - bounds.left) / width;
    const v = (y - bounds.bottom) / height;
    const edge = Math.sin(Math.PI * u) * Math.sin(Math.PI * v);
    const pinned = reserve
      ? smoothstep((v - reserve) / 0.16) * smoothstep((1 - reserve - v) / 0.16)
      : 1;
    const dx = amplitude * strength * edge * pinned * Math.sin(2 * Math.PI * v + phaseX);
    const dy = options.horizontalOnly ? 0 : amplitude * strength * edge * pinned * Math.sin(2 * Math.PI * u + phaseY) * 0.7;
    // Clamp rounding to the original hull too. This means even the control
    // polygon remains within the original glyph's ink area at maximum settings.
    const changed = [
      Math.max(bounds.left, Math.min(bounds.right, Number((x + dx).toFixed(4)))),
      Math.max(bounds.bottom, Math.min(bounds.top, Number((y + dy).toFixed(4)))),
    ];
    maxDisplacement = Math.max(maxDisplacement, Math.hypot(changed[0] - x, changed[1] - y));
    return changed;
  };
  const result = parsed.map(({ command, values }) => command +
    Array.from({ length: values.length / 2 }, (_, index) => warp(values[index * 2], values[index * 2 + 1]).join(" ")).join(" "),
  ).join("");
  return { path: maxDisplacement ? result : path, bounds, maxDisplacement };
}
