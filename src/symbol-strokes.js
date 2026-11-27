import { createPenStroke, normalizeStrokeOptions } from "./pen-stroke.js";
import { createRandom } from "./random.js";

const ALIASES = Object.freeze({ "（": "(", "）": ")", "［": "[", "］": "]", "｛": "{", "｝": "}", "【": "[", "】": "]" });
const SYMBOLS = new Set(Array.from("<>=≤≥≠≡≪≫∥∦+−-–—_±∓×÷/\\|()[]{}·⋅•●○◦☐☑☒✓✔✕→←↔↑↓↕⇒⇐⇔.,:;!?*#%~≈∼∑∏∫∬∭∮∞" + Object.keys(ALIASES).join("")));
export const isStrokeSymbol = (character) => SYMBOLS.has(character);

function fitInkBounds(strokes, bounds) {
  const numbers = /[+-]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][+-]?\d+)?/g;
  const all = strokes.flatMap((stroke) => (stroke.path.match(numbers) || []).map(Number));
  const xs = all.filter((_, index) => index % 2 === 0);
  const ys = all.filter((_, index) => index % 2 === 1);
  const left = Math.min(...xs), right = Math.max(...xs);
  const top = Math.min(...ys), bottom = Math.max(...ys);
  const { x, y, width, height } = bounds;
  if (left >= x && right <= x + width && top >= y && bottom <= y + height) return strokes;
  // At extreme pressure or unusual font proportions, fit the complete symbol
  // uniformly. Its topology and angles survive, and every filled control hull
  // remains inside the font's original ink bounds without changing advance.
  const scale = Math.min(1, width / (right - left), height / (bottom - top)) * 0.99999;
  const cx = (left + right) / 2, cy = (top + bottom) / 2;
  const targetX = Math.max(x + (right - left) * scale / 2, Math.min(x + width - (right - left) * scale / 2, cx));
  const targetY = Math.max(y + (bottom - top) * scale / 2, Math.min(y + height - (bottom - top) * scale / 2, cy));
  const transform = (value, axis) => Number(((value - (axis ? cy : cx)) * scale + (axis ? targetY : targetX)).toFixed(4));
  const path = (value) => { let index = 0; return value.replace(numbers, (number) => String(transform(Number(number), index++ % 2))); };
  return strokes.map((stroke) => ({
    ...stroke,
    path: path(stroke.path),
    centerline: path(stroke.centerline),
    maxDeviation: stroke.maxDeviation * scale,
    points: stroke.points.map((point) => ({ ...point, x: transform(point.x, 0), y: transform(point.y, 1), width: point.width * scale })),
  }));
}

/**
 * Rebuild a recognizable multi-stroke symbol inside its original ink bounds.
 * Coordinates in recipes are visual (y down); yUp adapts MathJax's y-up SVG.
 * The surrounding font still owns advance width, baseline and math spacing.
 */
export function createSymbolStrokes(character, bounds, options = {}) {
  const variation = Math.max(0, Math.min(1, Number(options.variation) || 0));
  if (!isStrokeSymbol(character) || (!variation && !options.renderPlain))
    return null;
  const sourceCharacter = character;
  character = ALIASES[character] || character;
  const { x, y, width, height } = bounds;
  if (
    ![x, y, width, height].every(Number.isFinite) ||
    width <= 0 ||
    height <= 0
  )
    return null;
  const settings = normalizeStrokeOptions(options);
  const seed = `${options.seed ?? 42}|symbol:${character}`;
  const random = createRandom(`${seed}|shape`);
  const signed = (size) => (random() * 2 - 1) * size * variation;
  const minSize = Math.min(width, height);
  const doubled = character === "≪" || character === "≫";
  const vertical = character === "∥" || character === "∦";
  const minus = "−-–—_".includes(character);
  const delimiter = "()[]{}|/\\".includes(character);
  const marker = "☐☑☒✓✔✕".includes(character);
  const dot = "·⋅•●.,:;".includes(character);
  const baseWidth =
    minus
      ? height * 0.85
      : dot
        ? ":;".includes(character) ? Math.min(width * 0.78, height * 0.2) : minSize * 0.65
      : character === "!"
        ? Math.min(width * 0.46, height * 0.08)
      : delimiter
        ? Math.min(width * 0.16, height * 0.052)
      : marker
        ? minSize * 0.075
      : vertical
        ? Math.min(width * 0.12, height * 0.055)
        : Math.min((width / (doubled ? 2 : 1)) * 0.06, height * 0.1);
  const recipes = [];
  const add = (role, x1, y1, x2, y2, pinStart = false, small = false, pinEnd = false, widthScale = 1) =>
    recipes.push({ role, x1, y1, x2, y2, pinStart, small, pinEnd, widthScale });
  // Curved symbols are continuous sequences of pinned pen segments. Shared
  // endpoints and round caps keep joins closed at every intensity and seed.
  const chain = (role, points, widthScale = 1) => {
    for (let i = 1; i < points.length; i++)
      add(`${role}-${i}`, ...points[i - 1], ...points[i], true, false, true, widthScale);
  };
  const ellipse = (role, cx, cy, rx, ry, widthScale = 1) => {
    chain(role, Array.from({ length: 17 }, (_, i) => {
      const angle = (i / 16) * Math.PI * 2;
      return [cx + Math.cos(angle) * rx, cy + Math.sin(angle) * ry];
    }), widthScale);
  };
  const tick = () => chain("check", [[0.23, 0.48], [0.43, 0.7], [0.8, 0.25]]);
  const horizontal = (role, level, left = 0.12, right = 0.88) => {
    const dy = signed(0.025);
    add(
      role,
      left + signed(0.018),
      level + dy,
      right + signed(0.022),
      level + dy,
    );
  };
  const chevron = (
    rightFacing,
    left = 0.1,
    right = 0.9,
    top = 0.1,
    bottom = 0.9,
    name = "chevron",
  ) => {
    const tipX = (rightFacing ? right : left) + signed(0.01);
    const outerX = rightFacing ? left : right;
    const middle = (top + bottom) / 2 + signed(0.025);
    // The two pen lifts can miss each other slightly. Their gap is bounded so
    // a comparison never breaks into unrelated slashes, even at full strength.
    const gap = (0.006 + random() * 0.032) * variation;
    add(
      `${name}-upper`,
      tipX + signed(0.008),
      middle - gap / 2,
      outerX + signed(0.02),
      top + signed(0.025),
      true,
      doubled,
    );
    add(
      `${name}-lower`,
      tipX + signed(0.008),
      middle + gap / 2,
      outerX + signed(0.02),
      bottom + signed(0.025),
      true,
      doubled,
    );
  };
  const plus = (top, bottom) => {
    const middle = (top + bottom) / 2;
    horizontal("plus-horizontal", middle);
    const cx = 0.5 + signed(0.018);
    add("plus-vertical", cx, top, cx, bottom);
  };
  if (character === "<" || character === ">") chevron(character === ">");
  else if (character === "≤" || character === "≥") {
    chevron(character === "≥", 0.11, 0.89, 0.08, 0.59);
    horizontal("comparison-bar", 0.87);
  } else if (doubled) {
    chevron(character === "≫", 0.09, 0.43, 0.1, 0.9, "first");
    chevron(character === "≫", 0.57, 0.91, 0.1, 0.9, "second");
  } else if (["=", "≠", "≡"].includes(character)) {
    const levels = character === "≡" ? [0.18, 0.5, 0.82] : [0.24, 0.76];
    levels.forEach((level, index) => horizontal(`bar-${index + 1}`, level));
    if (character === "≠") add("negation", 0.31, 0.93, 0.69, 0.07);
  } else if (vertical) {
    for (const [i, position] of [0.29, 0.71].entries()) {
      const dx = signed(0.025);
      add(
        `vertical-${i + 1}`,
        position + dx,
        0.1 + signed(0.015),
        position + dx,
        0.9 + signed(0.015),
      );
    }
    if (character === "∦") add("negation", 0.11, 0.88, 0.89, 0.12);
  } else if (character === "+") plus(0.12, 0.88);
  else if (minus) horizontal("minus", 0.5);
  else if (character === "±") {
    plus(0.09, 0.59);
    horizontal("minus", 0.86);
  } else if (character === "∓") {
    horizontal("minus", 0.14);
    plus(0.41, 0.91);
  } else if (character === "×") {
    add("diagonal-1", 0.16, 0.16, 0.84, 0.84);
    add("diagonal-2", 0.16, 0.84, 0.84, 0.16);
  } else if (character === "/" || character === "\\") {
    add("solidus", 0.16, character === "/" ? 0.9 : 0.1, 0.84, character === "/" ? 0.1 : 0.9, true, false, true);
  } else if (character === "|") {
    add("vertical", 0.5, 0.06, 0.5, 0.94, true, false, true);
  } else if (character === "(" || character === ")") {
    const right = character === ")";
    chain("parenthesis", Array.from({ length: 13 }, (_, i) => {
      const t = i / 12;
      const u = 0.82 - 0.64 * Math.sin(Math.PI * t);
      return [right ? 1 - u : u, 0.06 + 0.88 * t];
    }));
  } else if (character === "[" || character === "]") {
    const mirror = (u) => character === "]" ? 1 - u : u;
    chain("bracket", [[0.84, 0.06], [0.2, 0.06], [0.2, 0.94], [0.84, 0.94]].map(([u, v]) => [mirror(u), v]));
  } else if (character === "{" || character === "}") {
    const points = [[0.83, 0.06], [0.6, 0.07], [0.43, 0.13], [0.39, 0.27], [0.36, 0.39], [0.16, 0.5], [0.36, 0.61], [0.39, 0.73], [0.43, 0.87], [0.6, 0.93], [0.83, 0.94]];
    chain("brace", points.map(([u, v]) => [character === "}" ? 1 - u : u, v]));
  } else if (dot && !":;".includes(character)) {
    const level = character === "," ? 0.44 : 0.5;
    add("dot", 0.46, level, 0.54, level, true, false, true);
    if (character === ",") chain("comma-tail", [[0.56, 0.5], [0.5, 0.69], [0.26, 0.84]], 0.32);
  } else if (character === ":" || character === ";") {
    for (const [i, level] of [0.15, 0.76].entries())
      add(`punctuation-dot-${i + 1}`, 0.46, level, 0.54, level, true, false, true);
    if (character === ";") chain("semicolon-tail", [[0.56, 0.76], [0.45, 0.88], [0.25, 0.95]], 0.4);
  } else if (character === "○" || character === "◦") {
    ellipse("circle", 0.5, 0.5, 0.39, 0.39, 1.25);
  } else if (character === "÷") {
    horizontal("division-bar", 0.5);
    for (const [i, level] of [0.15, 0.85].entries())
      add(`division-dot-${i + 1}`, 0.49, level, 0.51, level, true, false, true, 1.75);
  } else if ("☐☑☒".includes(character)) {
    chain("box", [[0.1, 0.1], [0.9, 0.1], [0.9, 0.9], [0.1, 0.9], [0.1, 0.1]]);
    if (character === "☑") tick();
    if (character === "☒") {
      chain("cross-first", [[0.25, 0.25], [0.75, 0.75]]);
      chain("cross-second", [[0.25, 0.75], [0.75, 0.25]]);
    }
  } else if (character === "✓" || character === "✔") tick();
  else if (character === "✕") {
    chain("cross-first", [[0.16, 0.16], [0.84, 0.84]]);
    chain("cross-second", [[0.16, 0.84], [0.84, 0.16]]);
  } else if ("→←↔↑↓↕⇒⇐⇔".includes(character)) {
    const verticalArrow = "↑↓↕".includes(character);
    const double = "⇒⇐⇔".includes(character);
    const both = "↔↕⇔".includes(character);
    const reverse = "←↑⇐".includes(character);
    const adapt = ([u, v]) => verticalArrow ? [v, reverse ? 1 - u : u] : [reverse ? 1 - u : u, v];
    const arrowChain = (role, points) => chain(role, points.map(adapt));
    const head = (left) => {
      const flip = (u) => left ? 1 - u : u;
      arrowChain(left ? "start-head" : "end-head", [[flip(0.64), 0.17], [flip(0.92), 0.5], [flip(0.64), 0.83]]);
    };
    if (double) {
      for (const level of [0.4, 0.6]) arrowChain(`shaft-${level}`, [[both ? 0.165 : 0.08, level], [0.835, level]]);
    } else arrowChain("shaft", [[0.08, 0.5], [0.92, 0.5]]);
    head(false);
    if (both) head(true);
  } else if (character === "!") {
    chain("exclamation", [[0.5, 0.08], [0.48, 0.65]], 1.7);
    add("punctuation-dot", 0.48, 0.9, 0.52, 0.9, true, false, true, 2.4);
  } else if (character === "?") {
    chain("question", [[0.16, 0.24], [0.23, 0.13], [0.43, 0.08], [0.67, 0.1], [0.82, 0.2], [0.81, 0.36], [0.64, 0.49], [0.48, 0.59], [0.48, 0.68]]);
    add("punctuation-dot", 0.48, 0.9, 0.52, 0.9, true, false, true, 1.7);
  } else if (character === "*") {
    for (const [i, angle] of [0, Math.PI / 3, Math.PI * 2 / 3].entries())
      chain(`asterisk-${i + 1}`, [[0.5 - Math.cos(angle) * 0.36, 0.5 - Math.sin(angle) * 0.36], [0.5 + Math.cos(angle) * 0.36, 0.5 + Math.sin(angle) * 0.36]]);
  } else if (character === "#") {
    for (const [i, level] of [0.34, 0.67].entries()) horizontal(`hash-bar-${i + 1}`, level);
    for (const [i, position] of [0.34, 0.66].entries()) chain(`hash-stem-${i + 1}`, [[position + 0.06, 0.08], [position - 0.06, 0.92]]);
  } else if (character === "%") {
    chain("percent-solidus", [[0.15, 0.9], [0.85, 0.1]]);
    ellipse("percent-upper", 0.24, 0.24, 0.13, 0.13, 0.7);
    ellipse("percent-lower", 0.76, 0.76, 0.13, 0.13, 0.7);
  } else if ("~≈∼".includes(character)) {
    for (const [i, level] of (character === "≈" ? [0.3, 0.7] : [0.5]).entries())
      chain(`wave-${i + 1}`, Array.from({ length: 13 }, (_, j) => [0.1 + (j / 12) * 0.8, level - Math.sin(j / 12 * Math.PI * 2) * 0.1]));
  } else if (character === "∑") {
    chain("summation", [[0.88, 0.1], [0.13, 0.1], [0.52, 0.5], [0.13, 0.9], [0.9, 0.9]]);
  } else if (character === "∏") {
    chain("product-top", [[0.1, 0.1], [0.9, 0.1]]);
    for (const [i, position] of [0.23, 0.77].entries()) chain(`product-stem-${i + 1}`, [[position, 0.1], [position, 0.9]]);
  } else if ("∫∬∭∮".includes(character)) {
    const count = character === "∬" ? 2 : character === "∭" ? 3 : 1;
    for (let i = 0; i < count; i++) {
      const points = [[0.87, 0.13], [0.81, 0.07], [0.65, 0.06], [0.54, 0.12], [0.47, 0.28], [0.43, 0.5], [0.37, 0.73], [0.29, 0.9], [0.17, 0.94], [0.1, 0.88]];
      chain(`integral-${i + 1}`, points.map(([u, v]) => [(u + i) / count, v]), 1 / count);
    }
    if (character === "∮") ellipse("contour-ring", 0.48, 0.5, 0.27, Math.min(0.18, 0.27 * width / height));
  } else if (character === "∞") {
    chain("infinity", Array.from({ length: 33 }, (_, i) => {
      const angle = i / 32 * Math.PI * 2;
      return [0.5 + Math.sin(angle) * 0.4, 0.5 + Math.sin(2 * angle) * 0.32];
    }));
  }

  const point = (u, v) => ({
    x: x + u * width,
    y: y + (options.yUp ? 1 - v : v) * height,
  });
  const strokes = recipes.map((recipe, index) => {
    const start = point(recipe.x1, recipe.y1),
      end = point(recipe.x2, recipe.y2);
    const partWidth = baseWidth * recipe.widthScale * (1 + signed(0.1));
    // Reserve corridors between bars. The thickness and curve share this
    // budget, so large settings cannot turn '=' into a crossing or '≤' into '<'.
    const corridor =
      minSize *
      (minus
        ? 0.75
        : "≡≤≥±∓".includes(character)
          ? 0.055
          : recipe.small
            ? 0.04
            : 0.075);
    const result = createPenStroke({
      ...settings,
      x1: start.x,
      y1: start.y,
      x2: end.x,
      y2: end.y,
      width: partWidth,
      variation,
      seed: `${seed}|part:${index}:${recipe.role}`,
      angleDirection: options.yUp ? 1 : -1,
      maxDeviation: Math.min(
        Math.hypot(end.x - start.x, end.y - start.y) * 0.02,
        minSize * 0.025,
      ),
      maxDisplacement: corridor,
      pinStart: recipe.pinStart,
      pinEnd: recipe.pinEnd,
    });
    return {
      ...result,
      role: recipe.role,
      opacity: 1 - random() * 0.14 * variation,
    };
  });
  return { character: sourceCharacter, strokes: fitInkBounds(strokes, bounds) };
}
