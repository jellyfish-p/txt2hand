import { mathjax } from "@mathjax/src/js/mathjax.js";
import { TeX } from "@mathjax/src/js/input/tex.js";
import { SVG } from "@mathjax/src/js/output/svg.js";
import { liteAdaptor } from "@mathjax/src/js/adaptors/liteAdaptor.js";
import { RegisterHTMLHandler } from "@mathjax/src/js/handlers/html.js";
import { MathJaxTexFont } from "@mathjax/mathjax-tex-font/js/svg.js";
import { createPenStroke, normalizeStrokeOptions } from "./pen-stroke.js";
import { createRandom } from "./random.js";
import { mathOutlineBounds, varyMathOutline } from "./math-outline.js";
import { createSymbolStrokes, isStrokeSymbol } from "./symbol-strokes.js";
import "@mathjax/src/js/input/tex/ams/AmsConfiguration.js";
import "@mathjax/src/js/input/tex/newcommand/NewcommandConfiguration.js";

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const allowedElements = new Set([
  "svg",
  "g",
  "path",
  "rect",
  "line",
  "polyline",
  "polygon",
  "circle",
  "ellipse",
  "text",
  "tspan",
  "defs",
  "clipPath",
]);
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const PNG_DATA_URL = /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/;
const handwritingVariants = new Set([
  "normal",
  "italic",
  "bold",
  "bold-italic",
  "-tex-mathit",
]);
const handwritingCodepoints = Array.from(
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789",
  (character) => character.codePointAt(0),
);
for (let point = 0x0370; point <= 0x03ff; point++) {
  if (/\p{L}/u.test(String.fromCodePoint(point)))
    handwritingCodepoints.push(point);
}

function validHandwritingGlyph(glyph) {
  return (
    glyph &&
    PNG_DATA_URL.test(glyph.png || "") &&
    ["ascentEm", "descentEm", "advanceEm", "x", "y", "width", "height"].every(
      (key) => Number.isFinite(glyph[key]),
    ) &&
    glyph.ascentEm >= 0 &&
    glyph.descentEm >= 0 &&
    glyph.advanceEm > 0 &&
    glyph.width > 0 &&
    glyph.height > 0
  );
}

function makeHandwritingFont(glyphProvider) {
  const markers = new Map();
  const metrics = new Map();
  const remappings = new Map();
  if (typeof glyphProvider !== "function")
    return { Font: MathJaxTexFont, markers };

  class HandwritingFont extends MathJaxTexFont {
    getChar(variant, point) {
      if (!handwritingVariants.has(variant))
        return super.getChar(variant, point);
      if (!remappings.has(variant)) {
        const characters = this.getVariant(variant).chars;
        const reverse = new Map();
        for (const base of handwritingCodepoints) {
          const mapped = characters[base]?.[3]?.smp || base;
          if (!reverse.has(mapped)) reverse.set(mapped, base);
        }
        remappings.set(variant, reverse);
      }
      const base = remappings.get(variant).get(point);
      if (base === undefined) return super.getChar(variant, point);
      const key = `${variant}:${point}`;
      if (!metrics.has(key)) {
        // MathJax supplies remapped SMP points here. Reverse its exact mapping
        // rather than normalizing Unicode, which merges distinct Greek forms.
        const glyph = glyphProvider(variant, base);
        if (validHandwritingGlyph(glyph)) {
          const p = `0 0M-987654321 -${markers.size + 1}`;
          const data = [
            glyph.ascentEm,
            glyph.descentEm,
            glyph.advanceEm,
            { p, ic: 0, sk: 0 },
          ];
          metrics.set(key, data);
          markers.set(`M${p}Z`, { glyph, base });
        } else metrics.set(key, null);
      }
      return metrics.get(key) || super.getChar(variant, point);
    }
  }
  return { Font: HandwritingFont, markers };
}

function replaceHandwritingPaths(
  svg,
  markers,
  registeredImages,
  registeredGroups,
) {
  function visit(node) {
    if (adaptor.kind(node) === "#text") return;
    const replacement =
      adaptor.kind(node) === "path"
        ? markers.get(adaptor.getAttribute(node, "d"))
        : null;
    if (replacement) {
      const { glyph, base } = replacement;
      const attributes = {};
      for (const { name, value } of adaptor.allAttributes(node))
        if (name !== "d") attributes[name] = value;
      attributes["data-handwritten"] = String.fromCodePoint(base);
      const group = adaptor.node("g", attributes, [], SVG_NAMESPACE);
      const image = adaptor.node(
        "image",
        {
          x: glyph.x,
          y: glyph.y,
          width: glyph.width,
          height: glyph.height,
          transform: "scale(1,-1)",
          preserveAspectRatio: "none",
          href: glyph.png,
        },
        [],
        SVG_NAMESPACE,
      );
      registeredGroups.add(group);
      registeredImages.set(image, glyph.png);
      adaptor.append(group, image);
      adaptor.replace(group, node);
      return;
    }
    for (const child of [...adaptor.childNodes(node)]) visit(child);
  }
  visit(svg);
}

const controlPointBounds = mathOutlineBounds;

function prepareStructuralStrokes(svg, tex, display, writing, variation, markers) {
  const rootParts = new WeakSet();
  const rootBars = new WeakSet();
  const strokes = new WeakSet();
  let index = 0;
  function markRootPart(node) {
    if (adaptor.kind(node) === "#text") return;
    rootParts.add(node);
    for (const child of adaptor.childNodes(node)) markRootPart(child);
  }
  function findRoots(node) {
    if (adaptor.kind(node) === "#text") return;
    const type = adaptor.getAttribute(node, "data-mml-node");
    if (type === "msqrt" || type === "mroot") {
      const children = adaptor.childNodes(node);
      const surd = children.find(
        (child) =>
          adaptor.kind(child) === "g" &&
          adaptor.getAttribute(child, "data-mml-node") === "mo",
      );
      if (surd) markRootPart(surd);
      for (const child of children)
        if (adaptor.kind(child) === "rect") rootBars.add(child);
    }
    for (const child of adaptor.childNodes(node)) findRoots(child);
  }
  findRoots(svg);

  function replace(node, geometry, role, removeTransform = false) {
    const {
      x1,
      y1,
      x2,
      y2,
      width,
      maxDeviation,
      pinStart = false,
      pinEnd = false,
    } = geometry;
    const length = Math.hypot(x2 - x1, y2 - y1);
    if (!(length > 0 && width > 0)) return;
    const seed = `${writing.seed ?? 42}|${display}|${tex}|stroke:${index++}|${role}`;
    const result = createPenStroke({
      ...normalizeStrokeOptions(writing),
      x1,
      y1,
      x2,
      y2,
      width,
      variation,
      seed,
      angleDirection: 1,
      maxDeviation: Math.max(0, Math.min(length * 0.025, width * 1.5, 80)),
      maxDisplacement: Math.max(
        0,
        Math.min(role === "root-bar" ? 130 : 160, maxDeviation ?? Infinity),
      ),
      pinStart,
      pinEnd,
    });
    if (!result.path) return;
    const attributes = {};
    for (const { name, value } of adaptor.allAttributes(node))
      if (
        !["d", "x", "y", "width", "height", "rx", "ry", "data-c"].includes(
          name,
        ) &&
        !(removeTransform && name === "transform")
      )
        attributes[name] = value;
    attributes.d = result.path;
    attributes["data-pen-stroke"] = role;
    attributes["data-pen-angle"] = String(Number(result.angleDeg.toFixed(4)));
    attributes["data-pen-requested-angle"] = String(
      Number(result.requestedAngleDeg.toFixed(4)),
    );
    attributes.fill = "currentColor";
    attributes.stroke = "none";
    attributes.opacity = String(
      Number((1 - createRandom(`${seed}|ink`)() * 0.12 * variation).toFixed(4)),
    );
    const path = adaptor.node("path", attributes, [], SVG_NAMESPACE);
    strokes.add(path);
    adaptor.replace(path, node);
  }

  function replaceSymbol(node, character) {
    const bounds = controlPointBounds(adaptor.getAttribute(node, "d"));
    if (!bounds) return false;
    const seed = `${writing.seed ?? 42}|${display}|${tex}|stroke:${index++}|symbol:${character}`;
    const result = createSymbolStrokes(
      character,
      {
        x: bounds.left,
        y: bounds.bottom,
        width: bounds.right - bounds.left,
        height: bounds.top - bounds.bottom,
      },
      { ...writing, variation, seed, yUp: true },
    );
    if (!result?.strokes.length) return false;
    const attributes = {};
    for (const { name, value } of adaptor.allAttributes(node))
      if (name !== "d" && name !== "data-c") attributes[name] = value;
    attributes["data-pen-symbol"] = character;
    const group = adaptor.node("g", attributes, [], SVG_NAMESPACE);
    // Each pen lift already has its own angle, curve and opacity. Register the
    // group as well as its paths so the later glyph pass cannot rotate it again.
    strokes.add(group);
    for (const [part, stroke] of result.strokes.entries()) {
      const path = adaptor.node(
        "path",
        {
          d: stroke.path,
          fill: "currentColor",
          stroke: "none",
          opacity: String(Number(stroke.opacity.toFixed(4))),
          "data-pen-stroke": "symbol-part",
          "data-pen-part": stroke.role || String(part + 1),
          "data-pen-angle": String(Number(stroke.angleDeg.toFixed(4))),
          "data-pen-requested-angle": String(
            Number(stroke.requestedAngleDeg.toFixed(4)),
          ),
        },
        [],
        SVG_NAMESPACE,
      );
      strokes.add(path);
      adaptor.append(group, path);
    }
    adaptor.replace(group, node);
    return true;
  }

  function varyFallbackOutline(node, character, parent) {
    if (strokes.has(node) || !character)
      return false;
    // Private-use extension glyphs only carry meaning as part of MathJax's
    // assembled delimiter. Never reinterpret their code as a Unicode symbol.
    const point = character.codePointAt(0);
    const assembled = (point >= 0x239b && point <= 0x23ad) || rootParts.has(node);
    const original = adaptor.getAttribute(node, "d");
    const seed = `${writing.seed ?? 42}|${display}|${tex}|outline:${index++}|${point}`;
    const result = varyMathOutline(original, {
      ...writing,
      // Keep the distinguishing counters/stems of mathematical alphabets. They
      // retain their original glyph, with a lighter local handwriting treatment.
      variation: /[\p{L}\p{N}]/u.test(character) ? variation * 0.6 : variation,
      seed,
      pinYEdges: assembled ? 0.18 : 0,
      horizontalOnly: assembled || (parent && adaptor.kind(parent) === "svg"),
    });
    if (!result || result.path === original) return false;
    adaptor.setAttribute(node, "d", result.path);
    adaptor.setAttribute(node, "data-pen-outline", character);
    adaptor.setAttribute(node, "opacity", String(Number((1 - createRandom(`${seed}|ink`)() * 0.12 * variation).toFixed(4))));
    // Treat the whole outline as one connected piece. Subsequent per-glyph
    // jitter must not pull an assembled delimiter or radical away from its joins.
    strokes.add(node);
    return true;
  }

  const horizontalRules = new Set([
    "AF",
    "2013",
    "203E",
    "2212",
    "23AF",
    "2500",
    "5F",
  ]);
  function visit(node, parent = null) {
    const kind = adaptor.kind(node);
    if (kind === "#text") return;
    if (kind === "rect" && !rootParts.has(node)) {
      const x = Number(adaptor.getAttribute(node, "x") || 0);
      const y = Number(adaptor.getAttribute(node, "y") || 0);
      const width = Number(adaptor.getAttribute(node, "width"));
      const height = Number(adaptor.getAttribute(node, "height"));
      if (
        [x, y, width, height].every(Number.isFinite) &&
        width > 0 &&
        height > 0 &&
        (rootBars.has(node) || width > height * 4 || height > width * 4)
      ) {
        const horizontal = width >= height;
        const root = rootBars.has(node);
        const type = parent && adaptor.getAttribute(parent, "data-mml-node");
        replace(
          node,
          {
            x1: horizontal ? x : x + width / 2,
            y1: horizontal ? y + height / 2 : y,
            x2: horizontal ? x + width : x + width / 2,
            y2: horizontal ? y + height / 2 : y + height,
            width: horizontal ? height : width,
            pinStart: root,
          },
          root ? "root-bar" : type === "mfrac" ? "fraction" : "rule",
        );
        return;
      }
    }
    if (kind === "path") {
      // Provider markers are layout placeholders, not mathematical outlines.
      if (markers.has(adaptor.getAttribute(node, "d"))) return;
      const code = adaptor.getAttribute(node, "data-c");
      const point = /^[\da-f]+$/i.test(code || "")
        ? Number.parseInt(code, 16)
        : NaN;
      const character =
        point >= 0 && point <= 0x10ffff ? String.fromCodePoint(point) : "";
      // MathJax uses a separate big-solidus glyph for negations that cannot be
      // remapped to one Unicode glyph. Keep its original overlay registration.
      if (
        (code === "29F8" || code === "338") &&
        parent &&
        adaptor.getAttribute(parent, "data-mml-node") === "mtext"
      ) {
        const original = adaptor.getAttribute(node, "d");
        const varied = varyMathOutline(original, {
          ...writing, variation, seed: `${writing.seed ?? 42}|${tex}|negation:${index++}`,
        });
        if (varied) adaptor.setAttribute(node, "d", varied.path);
        adaptor.setAttribute(node, "data-pen-outline", character);
        adaptor.setAttribute(node, "opacity", String(1 - variation * 0.06));
        strokes.add(node);
      }
      if (
        !rootParts.has(node) &&
        (!parent || adaptor.kind(parent) !== "svg") &&
        isStrokeSymbol(character) &&
        replaceSymbol(node, character)
      )
        return;
      if (
        horizontalRules.has(code) ||
        (code === "E000" && rootParts.has(node))
      ) {
        const bounds = controlPointBounds(adaptor.getAttribute(node, "d"));
        const transform = adaptor.getAttribute(node, "transform") || "";
        const scale =
          /^scale\(\s*([+\-\d.eE]+)(?:\s*,\s*([+\-\d.eE]+))?\s*\)$/.exec(
            transform,
          );
        const viewport =
          parent && adaptor.kind(parent) === "svg"
            ? String(adaptor.getAttribute(parent, "viewBox") || "")
                .split(/\s+/)
                .map(Number)
            : null;
        if (
          bounds &&
          scale &&
          viewport?.length === 4 &&
          viewport.every(Number.isFinite)
        ) {
          const sx = Number(scale[1]);
          const sy = Number(scale[2] ?? scale[1]);
          const [left, bottom, viewWidth, viewHeight] = viewport;
          if (sx > 0 && sy > 0 && viewWidth > 0 && viewHeight > 0) {
            if (code === "E000") {
              const x = ((bounds.left + bounds.right) / 2) * sx;
              const width = (bounds.right - bounds.left) * sx;
              replace(
                node,
                {
                  x1: x,
                  y1: bottom,
                  x2: x,
                  y2: bottom + viewHeight,
                  width,
                  maxDeviation:
                    Math.min(x - left, left + viewWidth - x) - width * 0.65,
                  pinStart: true,
                  pinEnd: true,
                },
                "root-stem",
                true,
              );
              return;
            }
            const y = ((bounds.bottom + bounds.top) / 2) * sy;
            const width = (bounds.top - bounds.bottom) * sy;
            const margin = width * 0.55;
            if (viewWidth > width * 4) {
              // Expand the clipping viewport without changing its coordinate
              // scale or the formula's glyph positions. This gives stronger
              // over/underlines room to curve instead of cutting them flat.
              const extra = 120;
              adaptor.setAttribute(
                parent,
                "viewBox",
                [left, bottom - extra, viewWidth, viewHeight + extra * 2].join(
                  " ",
                ),
              );
              adaptor.setAttribute(
                parent,
                "y",
                String(Number(adaptor.getAttribute(parent, "y") || 0) - extra),
              );
              adaptor.setAttribute(
                parent,
                "height",
                String(
                  Number(adaptor.getAttribute(parent, "height")) + extra * 2,
                ),
              );
              replace(
                node,
                {
                  x1: left + margin,
                  y1: y,
                  x2: left + viewWidth - margin,
                  y2: y,
                  width,
                  maxDeviation:
                    Math.min(
                      y - bottom + extra,
                      bottom + viewHeight + extra - y,
                    ) -
                    width * 0.65,
                },
                "stretch-bar",
                true,
              );
              return;
            }
          }
        } else if (bounds && !rootParts.has(node)) {
          const width = bounds.top - bounds.bottom;
          if (bounds.right - bounds.left > width * 4 && width > 0) {
            replace(
              node,
              {
                x1: bounds.left + width * 0.5,
                y1: (bounds.bottom + bounds.top) / 2,
                x2: bounds.right - width * 0.5,
                y2: (bounds.bottom + bounds.top) / 2,
                width,
              },
              "rule",
            );
            return;
          }
        }
      }
      varyFallbackOutline(node, character, parent);
    }
    for (const child of [...adaptor.childNodes(node)]) visit(child, node);
  }
  visit(svg);
  return { rootParts, strokes };
}

function varyMathInk(svg, tex, display, writing, markers) {
  const variation = Math.max(0, Math.min(1, Number(writing.variation) || 0));
  if (!variation) return;
  const structural = prepareStructuralStrokes(
    svg,
    tex,
    display,
    writing,
    variation,
    markers,
  );
  const effects = new WeakSet();
  let fallbackIndex = 0;
  let defs;
  function fallbackInk(node, locked) {
    const id = `handwritten-fallback-${fallbackIndex++}`;
    const seed = createRandom(`${writing.seed ?? 42}|${display}|${tex}|${id}`);
    structural.strokes.add(node);
    adaptor.setAttribute(node, "data-pen-fallback", locked ? "pressure" : "ink");
    if (locked) {
      // Do not displace seams or clipped extension pieces that cannot be warped.
      adaptor.setAttribute(node, "opacity", String(1 - variation * (0.06 - seed() * 0.04)));
      return;
    }
    if (!defs) {
      defs = adaptor.node("defs", {}, [], SVG_NAMESPACE);
      adaptor.append(svg, defs);
    }
    const filter = adaptor.node("filter", {
      id, x: "-5%", y: "-5%", width: "110%", height: "110%",
      "color-interpolation-filters": "sRGB",
    }, [], SVG_NAMESPACE);
    const noise = adaptor.node("feTurbulence", {
      type: "fractalNoise", baseFrequency: "0.006 0.008", numOctaves: "2",
      seed: String(Math.floor(seed() * 65535)), result: "pen-noise",
    }, [], SVG_NAMESPACE);
    const warp = adaptor.node("feDisplacementMap", {
      in: "SourceGraphic", in2: "pen-noise", scale: String(10 * variation),
      xChannelSelector: "R", yChannelSelector: "G",
    }, [], SVG_NAMESPACE);
    for (const element of [filter, noise, warp]) effects.add(element);
    adaptor.append(filter, noise);
    adaptor.append(filter, warp);
    adaptor.append(defs, filter);
    adaptor.setAttribute(node, "filter", `url(#${id})`);
  }
  const random = createRandom(`${writing.seed ?? 42}|${display}|${tex}`);
  const signed = (amount) => (random() - 0.5) * 2 * amount * variation;
  const fixed = (value) => Number(value.toFixed(4));
  function visit(node, parent = null) {
    const kind = adaptor.kind(node);
    if (kind === "#text") return;
    if (structural.strokes.has(node)) return;
    if (kind === "defs") return;
    const placeholder = kind === "path" && markers.has(adaptor.getAttribute(node, "d"));
    if (!placeholder && ["path", "text", "rect", "line", "polyline", "polygon", "circle", "ellipse"].includes(kind)) {
      const locked = structural.rootParts.has(node) || (parent && adaptor.kind(parent) === "svg");
      fallbackInk(node, locked);
      if (locked) return;
    }
    const code = adaptor.getAttribute(node, "data-c");
    if (
      ((kind === "path" && code) || kind === "text") &&
      !structural.rootParts.has(node)
    ) {
      const point = Number.parseInt(code || "", 16);
      const character = Number.isFinite(point)
        ? String.fromCodePoint(point)
        : "";
      const structural =
        /[()\[\]{}|√∫∑]/u.test(character) ||
        (point >= 0x239b && point <= 0x23ad);
      const amplitude = structural ? 0.32 : 1;
      const transform = adaptor.getAttribute(node, "transform") || "";
      const dx = fixed(signed(18) * amplitude);
      const dy = fixed(signed(40) * amplitude);
      const angle = fixed(signed(3) * amplitude);
      const sx = fixed(1 + signed(0.045) * amplitude);
      const sy = fixed(1 + signed(0.045) * amplitude);
      adaptor.setAttribute(
        node,
        "transform",
        `${transform} translate(${dx},${dy}) rotate(${angle}) scale(${sx},${sy})`.trim(),
      );
      adaptor.setAttribute(
        node,
        "opacity",
        String(fixed(1 - random() * 0.17 * variation)),
      );
    }
    for (const child of [...adaptor.childNodes(node)]) visit(child, node);
  }
  visit(svg);
  return { strokes: structural.strokes, effects };
}

/** Hide MathJax's font mappings, data-c codes and SVG assembly conventions. */
export function createMathJaxFormula(tex, display, writing = {}) {
  // A fresh input processor keeps definitions and equation labels local to one
  // expression, so editing a previous formula cannot change a cached result.
  const input = new TeX({
    packages: ["base", "ams", "newcommand"],
    tags: "none",
    maxBuffer: 8192,
    maxMacros: 1000,
    maxTemplateSubtitutions: 1000,
    formatError: (_jax, error) => {
      throw new Error(error.message || "公式语法错误");
    },
  });
  const { Font, markers } = makeHandwritingFont(writing.glyphProvider);
  const output = new SVG({
    fontCache: "none",
    fontData: Font,
    linebreaks: { inline: false },
  });
  const mathDocument = mathjax.document("", {
    InputJax: input,
    OutputJax: output,
  });
  const wrapper = mathDocument.convert(tex, {
    display,
    em: 16,
    ex: 8,
    containerWidth: 16000,
  });
  const svg = adaptor.firstChild(wrapper);
  const viewBox = String(adaptor.getAttribute(svg, "viewBox") || "")
    .split(/\s+/)
    .map(Number);
  return {
    bounds: viewBox,
    render({ viewBox: viewport, pixelWidth, pixelHeight, inkColor: color }) {
      adaptor.setAttribute(svg, "viewBox", viewport.join(" "));
      adaptor.setAttribute(svg, "width", String(pixelWidth));
      adaptor.setAttribute(svg, "height", String(pixelHeight));
      adaptor.removeAttribute(svg, "style");
      const handwriting = varyMathInk(svg, tex, display, writing, markers);
      // Transfer each path's existing per-character jitter to the image wrapper.
      // The inner flip cancels MathJax's y-up coordinate system for raster glyphs.
      const registeredImages = new WeakMap();
      const registeredGroups = new WeakSet();
      replaceHandwritingPaths(svg, markers, registeredImages, registeredGroups);
      function clean(node) {
        const kind = adaptor.kind(node);
        if (kind === "#text") return;
        const registeredImage = kind === "image" && registeredImages.has(node);
        if (!allowedElements.has(kind) && !registeredImage && !handwriting?.effects.has(node))
          throw new Error("该公式包含不支持的嵌入内容");
        for (const { name, value } of adaptor.allAttributes(node)) {
          if (/^on|^src$/i.test(name))
            throw new Error("公式不支持外部链接或嵌入资源");
          if (/(?:^|:)href$/i.test(name)) {
            if (
              registeredImage &&
              name === "href" &&
              PNG_DATA_URL.test(value) &&
              value === registeredImages.get(node)
            )
              continue;
            throw new Error("公式不支持外部链接或嵌入资源");
          }
          if (
            registeredGroups.has(node) &&
            (name === "data-c" || name === "data-handwritten")
          )
            continue;
          if (
            handwriting?.strokes.has(node) &&
            [
              "data-pen-symbol",
              "data-pen-stroke",
              "data-pen-part",
              "data-pen-angle",
              "data-pen-requested-angle",
              "data-pen-outline",
              "data-pen-fallback",
            ].includes(name)
          )
            continue;
          if (
            name.startsWith("data-") ||
            name.startsWith("aria-") ||
            name === "role" ||
            name === "focusable"
          )
            adaptor.removeAttribute(node, name);
          else if (value.includes("currentColor"))
            adaptor.setAttribute(
              node,
              name,
              value.replaceAll("currentColor", color),
            );
        }
        // SVG image documents cannot reference the page's downloadable fonts.
        // Chinese \text uses installed CJK fonts, while math symbols are paths.
        if (kind === "text")
          adaptor.setAttribute(
            node,
            "font-family",
            "Microsoft YaHei, Noto Sans CJK SC, sans-serif",
          );
        for (const child of adaptor.childNodes(node)) clean(child);
      }
      clean(svg);
      return adaptor.serializeXML(svg);
    },
  };
}
