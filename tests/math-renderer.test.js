import test from "node:test";
import assert from "node:assert/strict";
import { compileMath } from "../src/mathjax-renderer.js";
import { prepareMathAssets } from "../src/math.js";
import { liteAdaptor } from "@mathjax/src/js/adaptors/liteAdaptor.js";

const svgAdaptor = liteAdaptor();
function svgElements(svg, kind) {
  const root = svgAdaptor.body(svgAdaptor.parse(svg, "text/html"));
  const result = [];
  function visit(node, parent) {
    if (svgAdaptor.kind(node) === "#text") return;
    if (svgAdaptor.kind(node) === kind) result.push({ node, parent });
    for (const child of svgAdaptor.childNodes(node)) visit(child, node);
  }
  visit(root, null);
  return result;
}
const attribute = (node, name) => svgAdaptor.getAttribute(node, name);
const pathNumbers = (path) =>
  path.match(/[+-]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][+-]?\d+)?/g).map(Number);
const outlinePoints = (path) => {
  const values = pathNumbers(path);
  return Array.from({ length: values.length / 2 }, (_, index) =>
    values.slice(index * 2, index * 2 + 2),
  );
};
function assertSameGlyph(before, after) {
  assert.notEqual(after, before, "Fallback ink must receive local deformation.");
  assert.equal(after.replace(/[^MLCQZ]/g, ""), before.replace(/[^MLCQZ]/g, ""));
  const points = outlinePoints(before), changed = outlinePoints(after);
  assert.equal(changed.length, points.length);
  const xs = points.map(([x]) => x), ys = points.map(([, y]) => y);
  assert.ok(changed.every(([x, y], index) =>
    x >= Math.min(...xs) && x <= Math.max(...xs) && y >= Math.min(...ys) && y <= Math.max(...ys) &&
    Math.hypot(x - points[index][0], y - points[index][1]) < 25),
  "The original contours and counters stay within their original ink box.");
}
function outlineEnds(path) {
  const commands = path.match(/[MCQZ][^MCQZ]*/g);
  const firstCap = commands.findIndex((command) => command[0] === "Q");
  const lower = commands
    .slice(firstCap + 2)
    .filter((command) => command[0] === "C");
  return {
    startUpper: pathNumbers(commands[0]),
    endUpper: pathNumbers(commands[firstCap - 1]).slice(-2),
    startLower: pathNumbers(lower.at(-1)).slice(-2),
    endLower: pathNumbers(commands[firstCap + 1]).slice(-2),
    firstControl: pathNumbers(commands[1]).slice(0, 2),
  };
}
const symbolGroups = (svg, character) =>
  svgElements(svg, "g")
    .filter(
      ({ node }) =>
        attribute(node, "data-pen-symbol") &&
        (!character || attribute(node, "data-pen-symbol") === character),
    )
    .map(({ node }) => node);
const symbolParts = (group) => svgAdaptor.childNodes(group);
function centerChord(node) {
  const ends = outlineEnds(attribute(node, "d"));
  const start = ends.startUpper.map(
    (value, index) => (value + ends.startLower[index]) / 2,
  );
  const end = ends.endUpper.map(
    (value, index) => (value + ends.endLower[index]) / 2,
  );
  return end.map((value, index) => value - start[index]);
}
function includedAngle(group) {
  const [upper, lower] = symbolParts(group).map(centerChord);
  return Math.acos(
    Math.max(
      -1,
      Math.min(
        1,
        (upper[0] * lower[0] + upper[1] * lower[1]) /
          (Math.hypot(...upper) * Math.hypot(...lower)),
      ),
    ),
  );
}

test("TeX produces self-contained colored SVG with fraction, matrix and aligned metrics", () => {
  for (const tex of [
    String.raw`x=\frac{-b\pm\sqrt{b^2-4ac}}{2a}`,
    String.raw`\begin{pmatrix}1&2\\3&4\end{pmatrix}`,
    String.raw`\begin{aligned}a&=b+c\\d&=e+f\end{aligned}`,
    String.raw`\int_0^1 x^2\,dx=\frac13`,
  ]) {
    const asset = compileMath(tex, true, "#38594f");
    assert.match(asset.svg, /<path/);
    assert.match(asset.svg, /#38594f/);
    assert.doesNotMatch(
      asset.svg,
      /(?:href=|<script|<foreignObject|currentColor)/,
    );
    assert.ok(asset.widthEm > 0 && asset.heightEm > 0);
    assert.ok(
      Math.abs(asset.ascentEm + asset.descentEm - asset.heightEm) < 1e-8,
    );
  }
});

test("bad TeX and external-resource commands fail without contaminating later expressions", () => {
  for (const tex of [
    String.raw`\frac{1`,
    String.raw`\includegraphics{https://example.com/a.png}`,
    String.raw`\href{javascript:alert(1)}{x}`,
    String.raw`\require{html}`,
    String.raw`\def\loop{\loop}\loop`,
  ]) {
    assert.throws(() => compileMath(tex));
  }
  compileMath(String.raw`\newcommand{\myvar}{x}\myvar`);
  assert.throws(() => compileMath(String.raw`\myvar`), /Undefined/);
  assert.match(compileMath("a<b").svg, /<path/);
  assert.throws(() => compileMath("x".repeat(4001)), /4,000/);
});

test("preparation deduplicates formulas and isolates malformed expressions", async () => {
  const blocks = [
    {
      type: "paragraph",
      runs: [
        { math: true, tex: "x^2" },
        { math: true, tex: "x^2" },
      ],
    },
    { type: "math", tex: String.raw`\frac{1}{2}` },
    { type: "math", tex: String.raw`\unknown` },
  ];
  const assets = await prepareMathAssets(blocks);
  assert.equal(assets.size, 3);
  assert.ok(assets.get("inline:x^2").svg);
  assert.ok(assets.get(String.raw`display:\frac{1}{2}`).heightEm > 1);
  assert.match(assets.get(String.raw`display:\unknown`).error, /Undefined/);
});

test("math ink varies each symbol reproducibly and disables all jitter at zero", () => {
  const tex = String.raw`x=\frac{-b\pm\sqrt{b^2-4ac}}{2a}`;
  const plain = compileMath(tex, true, "#29456b", { variation: 0, seed: 1 });
  const varied = compileMath(tex, true, "#29456b", {
    variation: 0.8,
    seed: 42,
  });
  assert.equal(
    plain.svg,
    compileMath(tex, true, "#29456b", { variation: 0, seed: 99 }).svg,
  );
  assert.equal(
    varied.svg,
    compileMath(tex, true, "#29456b", { variation: 0.8, seed: 42 }).svg,
  );
  assert.notEqual(
    varied.svg,
    compileMath(tex, true, "#29456b", { variation: 0.8, seed: 43 }).svg,
  );
  assert.ok(
    svgElements(varied.svg, "path").filter(
      ({ node }) =>
        attribute(node, "transform")?.includes("rotate(") ||
        attribute(node, "data-pen-outline") ||
        attribute(node, "data-pen-stroke") === "symbol-part",
    ).length >= 10,
    "Letters and independent symbol strokes must each vary.",
  );
  assert.equal(varied.widthEm, plain.widthEm);
  assert.equal(varied.heightEm, plain.heightEm);
  assert.notEqual(varied.svg, plain.svg);
});

test("handwriting metrics drive math layout while special alphabets and Greek variants stay distinct", () => {
  const png =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6z8AAAAASUVORK5CYII=";
  const requested = [];
  const provider = (variant, codepoint) => {
    requested.push([variant, codepoint]);
    return {
      png,
      ascentEm: 0.9,
      descentEm: 0.2,
      advanceEm: 1.1,
      x: 0,
      y: -900,
      width: 1000,
      height: 1100,
    };
  };
  const source = String.raw`x^2+\frac{a}{b}+\alpha+\epsilon+\varepsilon+\mathbb{R}+\mathcal{X}`;
  const original = compileMath(source);
  const handwritten = compileMath(source, false, "#29456b", {
    glyphProvider: provider,
    variation: 0.6,
    seed: 42,
  });
  assert.equal((handwritten.svg.match(/<image\b/g) || []).length, 7);
  assert.ok(
    handwritten.widthEm > original.widthEm,
    "Actual handwriting advance widths must affect layout.",
  );
  assert.ok(
    handwritten.heightEm > original.heightEm,
    "Actual handwriting ascenders/descenders must affect layout.",
  );
  const codes = requested.map(([, point]) => point);
  for (const character of "x2abαϵε")
    assert.ok(codes.includes(character.codePointAt(0)));
  assert.ok(
    !codes.includes(0x52) && !codes.includes(0x58),
    "Blackboard bold and calligraphic characters must keep their mathematical shape.",
  );
  assert.doesNotMatch(handwritten.svg, /987654321/);
  assert.match(handwritten.svg, /data-handwritten="x"/);
  assert.match(handwritten.svg, /rotate\(/);
  assert.match(handwritten.svg, /data-pen-stroke="fraction"/);
  const unsafe = compileMath("x", false, "#29456b", {
    glyphProvider: () => ({
      ...provider("normal", 120),
      png: "https://invalid.example/glyph.png",
    }),
  });
  assert.doesNotMatch(unsafe.svg, /invalid\.example|<image/);
});

test("fraction rules become bounded curved outlines, with zero-variation originals and seeded output", () => {
  const source = String.raw`\frac{a+b+c+d}{x+y+z}`;
  const plain = compileMath(source, true, "#29456b", { variation: 0, seed: 1 });
  assert.doesNotMatch(plain.svg, /data-pen-stroke/);
  const rectangle = svgElements(plain.svg, "rect")[0].node;
  const center =
    Number(attribute(rectangle, "y")) +
    Number(attribute(rectangle, "height")) / 2;
  const thickness = Number(attribute(rectangle, "height"));
  const varied = compileMath(source, true, "#29456b", {
    variation: 1,
    seed: 42,
  });
  const [rule] = svgElements(varied.svg, "path").filter(
    ({ node }) => attribute(node, "data-pen-stroke") === "fraction",
  );
  assert.ok(rule);
  assert.equal(svgElements(varied.svg, "rect").length, 0);
  const path = attribute(rule.node, "d");
  assert.ok(
    (path.match(/C/g) || []).length >= 24,
    "The rule needs fitted curves rather than one tilted rectangle.",
  );
  assert.match(path, /Q.*Z$/);
  assert.equal(attribute(rule.node, "transform"), undefined);
  const bounds = outlinePoints(path);
  const limit = 160 + thickness * 0.7;
  assert.ok(bounds.every(([, y]) => Math.abs(y - center) <= limit));
  assert.ok(new Set(bounds.map(([, y]) => y.toFixed(2))).size > 8);
  assert.equal(
    varied.svg,
    compileMath(source, true, "#29456b", { variation: 1, seed: 42 }).svg,
  );
  assert.notEqual(
    path,
    attribute(
      svgElements(
        compileMath(source, true, "#29456b", { variation: 1, seed: 43 }).svg,
        "path",
      ).find(({ node }) => attribute(node, "data-pen-stroke") === "fraction")
        .node,
      "d",
    ),
  );
  assert.equal(varied.widthEm, plain.widthEm);
  assert.equal(varied.heightEm, plain.heightEm);
});

test("root rules keep their hook join pinned and tall surd extensions keep both joins fixed", () => {
  for (const source of [
    String.raw`\sqrt{x+y}`,
    String.raw`\sqrt[3]{x}`,
    String.raw`\sqrt{\begin{matrix}a\\b\\c\\d\\e\\f\end{matrix}}`,
  ]) {
    const plain = compileMath(source, true, "#29456b", { variation: 0 });
    const varied = compileMath(source, true, "#29456b", {
      variation: 1,
      seed: 123,
    });
    const oldHook = svgElements(plain.svg, "path")[0].node;
    const newHook = svgElements(varied.svg, "path")[0];
    assert.ok(
      newHook,
      "The radical hook must remain present and attached.",
    );
    assert.equal(
      attribute(newHook.node, "transform"),
      attribute(oldHook, "transform"),
    );
    const originalPoints = outlinePoints(attribute(oldHook, "d"));
    const changedPoints = outlinePoints(attribute(newHook.node, "d"));
    assert.equal(originalPoints.length, changedPoints.length);
    const ys = originalPoints.map(([, y]) => y);
    const low = Math.min(...ys), high = Math.max(...ys);
    for (const [index, point] of originalPoints.entries()) {
      if (point[1] <= low + (high - low) * 0.18 || point[1] >= high - (high - low) * 0.18)
        assert.deepEqual(changedPoints[index], point, "Radical join bands must stay exactly registered.");
    }
    assert.ok(svgElements(varied.svg, "path").some(({ node }) => attribute(node, "data-pen-outline")), "At least one connected radical outline must receive actual pen deformation.");
    const rootRect = svgElements(plain.svg, "rect").at(-1).node;
    const bar = svgElements(varied.svg, "path").find(
      ({ node }) => attribute(node, "data-pen-stroke") === "root-bar",
    );
    assert.ok(bar);
    const ends = outlineEnds(attribute(bar.node, "d"));
    const start = ends.startUpper.map(
      (value, index) => (value + ends.startLower[index]) / 2,
    );
    assert.ok(Math.abs(start[0] - Number(attribute(rootRect, "x"))) < 0.0001);
    assert.ok(
      Math.abs(
        start[1] -
          Number(attribute(rootRect, "y")) -
          Number(attribute(rootRect, "height")) / 2,
      ) < 0.0001,
    );
    assert.ok(
      Math.abs(ends.firstControl[1] - ends.startUpper[1]) < 0.0001,
      "The pinned start tangent must remain horizontal.",
    );
    const stem = svgElements(varied.svg, "path").find(
      ({ node }) => attribute(node, "data-pen-stroke") === "root-stem",
    );
    if (source.includes("matrix")) {
      assert.ok(stem, "A tall root's extension also needs a curved stroke.");
      assert.equal(
        attribute(stem.node, "transform"),
        undefined,
        "Fit in visible coordinates rather than magnifying jitter with the old stretch.",
      );
      const viewBox = attribute(stem.parent, "viewBox")
        .split(/\s+/)
        .map(Number);
      const stemEnds = outlineEnds(attribute(stem.node, "d"));
      const startY = (stemEnds.startUpper[1] + stemEnds.startLower[1]) / 2;
      const endY = (stemEnds.endUpper[1] + stemEnds.endLower[1]) / 2;
      assert.ok(Math.abs(startY - viewBox[1]) < 0.0001);
      assert.ok(Math.abs(endY - viewBox[1] - viewBox[3]) < 0.0001);
      assert.ok(
        Math.abs(stemEnds.startUpper[0] - stemEnds.firstControl[0]) < 0.0001,
      );
    }
  }
});

test("stretched overlines and underlines curve at their visible size without viewport clipping", () => {
  const source = String.raw`\overline{abcdefghij}+\underline{x+y}`;
  const plain = compileMath(source, true, "#29456b", { variation: 0 });
  const varied = compileMath(source, true, "#29456b", {
    variation: 1,
    seed: 7,
  });
  const bars = svgElements(varied.svg, "path").filter(
    ({ node }) => attribute(node, "data-pen-stroke") === "stretch-bar",
  );
  assert.equal(bars.length, 2);
  for (const { node, parent } of bars) {
    assert.equal(svgAdaptor.kind(parent), "svg");
    assert.equal(attribute(node, "transform"), undefined);
    const [x, y, width, height] = attribute(parent, "viewBox")
      .split(/\s+/)
      .map(Number);
    const points = outlinePoints(attribute(node, "d"));
    assert.ok(
      points.every(
        ([px, py]) => px >= x && px <= x + width && py >= y && py <= y + height,
      ),
    );
    const xs = points.map(([px]) => px);
    assert.ok(
      Math.max(...xs) - Math.min(...xs) > width * 0.9,
      "Use the whole visible bar, not the tiny unscaled source glyph.",
    );
  }
  assert.equal(varied.widthEm, plain.widthEm);
  assert.equal(varied.heightEm, plain.heightEm);
});

test("formula caches separate curvature and signed angle settings, with honest geometry limits", async () => {
  const tex = String.raw`\frac{a+b+c+d}{x+y+z}`;
  const blocks = [{ type: "math", tex }];
  const options = {
    variation: 1,
    seed: 42,
    strokeAmplitude: 0,
    strokeAngleMin: -1,
    strokeAngleMax: -1,
  };
  const original = (await prepareMathAssets(blocks, options)).get(
    `display:${tex}`,
  );
  const tilted = (
    await prepareMathAssets(blocks, {
      ...options,
      strokeAngleMin: 1,
      strokeAngleMax: 1,
    })
  ).get(`display:${tex}`);
  const curved = (
    await prepareMathAssets(blocks, { ...options, strokeAmplitude: 8 })
  ).get(`display:${tex}`);
  assert.notEqual(original.svg, tilted.svg);
  assert.notEqual(original.svg, curved.svg);
  assert.equal(
    original.svg,
    (await prepareMathAssets(blocks, options)).get(`display:${tex}`).svg,
  );
  const rule = (asset) =>
    svgElements(asset.svg, "path").find(
      ({ node }) => attribute(node, "data-pen-stroke") === "fraction",
    ).node;
  assert.equal(Number(attribute(rule(original), "data-pen-angle")), -1);
  assert.equal(Number(attribute(rule(tilted), "data-pen-angle")), 1);
  const extreme = compileMath(tex, true, "#29456b", {
    ...options,
    strokeAngleMin: 15,
    strokeAngleMax: 15,
  });
  assert.equal(
    Number(attribute(rule(extreme), "data-pen-requested-angle")),
    15,
  );
  assert.ok(Number(attribute(rule(extreme), "data-pen-angle")) < 15);
});

test("equals signs have independent nonintersecting pen lifts and occurrence-specific seeded geometry", () => {
  const source = String.raw`x=x\quad y=y`;
  const settings = { variation: 1, seed: 42, strokeAmplitude: 8 };
  const plain = compileMath(source, false, "#29456b", { variation: 0 });
  const varied = compileMath(source, false, "#29456b", settings);
  const groups = symbolGroups(varied.svg, "=");
  assert.equal(groups.length, 2);
  for (const group of groups) {
    const [upper, lower] = symbolParts(group);
    assert.equal(symbolParts(group).length, 2);
    assert.notEqual(
      attribute(upper, "data-pen-angle"),
      attribute(lower, "data-pen-angle"),
      "The two bars need independent angles rather than one rigid rotation.",
    );
    const upperYs = outlinePoints(attribute(upper, "d")).map(([, y]) => y);
    const lowerYs = outlinePoints(attribute(lower, "d")).map(([, y]) => y);
    assert.ok(
      Math.min(...upperYs) > Math.max(...lowerYs),
      "The full Bezier control hulls must keep the parallel bars separated.",
    );
    assert.equal(attribute(group, "transform"), undefined);
    for (const node of [upper, lower]) {
      assert.equal(attribute(node, "data-pen-stroke"), "symbol-part");
      assert.equal(attribute(node, "transform"), undefined);
      assert.match(attribute(node, "d"), /C.*Q.*Z$/);
    }
  }
  assert.notEqual(
    attribute(symbolParts(groups[0])[0], "d"),
    attribute(symbolParts(groups[1])[0], "d"),
    "Repeated glyphs need separate random samples in their local coordinates.",
  );
  assert.equal(varied.svg, compileMath(source, false, "#29456b", settings).svg);
  const changed = compileMath(source, false, "#29456b", {
    ...settings,
    seed: 43,
  });
  assert.notEqual(
    attribute(symbolParts(groups[0])[0], "d"),
    attribute(symbolParts(symbolGroups(changed.svg, "=")[0])[0], "d"),
  );
  assert.equal(plain.widthEm, varied.widthEm);
  assert.equal(plain.heightEm, varied.heightEm);
  assert.doesNotMatch(plain.svg, /data-pen-symbol|data-pen-part/);
  assert.equal(
    plain.svg,
    compileMath(source, false, "#29456b", {
      variation: 0,
      seed: 99,
      strokeAmplitude: 8,
      strokeAngleMin: -15,
      strokeAngleMax: 15,
    }).svg,
  );
});

test("comparison arms vary their included angle and keep lower bars below in SVG math coordinates", () => {
  const source = String.raw`a<b>c\leq d\geq e`;
  const options = { variation: 1, seed: 42 };
  const varied = compileMath(source, false, "#29456b", options);
  const other = compileMath(source, false, "#29456b", {
    ...options,
    seed: 77,
  });
  for (const character of ["<", ">"])
    assert.ok(
      Math.abs(
        includedAngle(symbolGroups(varied.svg, character)[0]) -
          includedAngle(symbolGroups(other.svg, character)[0]),
      ) > 0.001,
      `${character} must change its internal angle, not only its overall orientation.`,
    );
  for (const character of ["≤", "≥"]) {
    const group = symbolGroups(varied.svg, character)[0];
    const parts = symbolParts(group);
    const bar = parts.find(
      (node) => attribute(node, "data-pen-part") === "comparison-bar",
    );
    const arms = parts.filter((node) => node !== bar);
    assert.equal(arms.length, 2);
    assert.ok(
      Math.max(...outlinePoints(attribute(bar, "d")).map(([, y]) => y)) <
        Math.min(
          ...arms.flatMap((node) =>
            outlinePoints(attribute(node, "d")).map(([, y]) => y),
          ),
        ),
      "The y-up adaptation must keep the comparison bar visually below the arms.",
    );
  }
});

test("MathJax Unicode relations retain negations, special alphabets and delimiter topology", () => {
  const source = String.raw`\mathbb{R}=\mathcal{X}\leq a\geq b\ne c\not= d\equiv e\ll f\gg g\parallel h\nparallel i+j-k\pm l\mp m\times n`;
  const plain = compileMath(source, false, "#29456b", { variation: 0 });
  const varied = compileMath(source, false, "#29456b", {
    variation: 0.8,
    seed: 42,
  });
  const groups = symbolGroups(varied.svg);
  const characters = groups.map((node) => attribute(node, "data-pen-symbol"));
  for (const character of "=≤≥≠≡≪≫∥∦+−±∓×")
    assert.ok(
      characters.includes(character),
      `${character} must use real data-c.`,
    );
  const negated = groups.filter(
    (node) => attribute(node, "data-pen-symbol") === "≠",
  );
  assert.equal(
    negated.length,
    2,
    "Both \\ne and \\not= must retain their slash.",
  );
  for (const group of negated)
    assert.ok(
      symbolParts(group).some(
        (node) => attribute(node, "data-pen-part") === "negation",
      ),
    );
  for (const alphabet of [String.raw`\mathbb{R}`, String.raw`\mathcal{X}`]) {
    const originalPath = attribute(
      svgElements(compileMath(alphabet).svg, "path")[0].node,
      "d",
    );
    const written = compileMath(alphabet, false, "#29456b", { variation: 0.8, seed: 42 });
    assertSameGlyph(originalPath, attribute(svgElements(written.svg, "path")[0].node, "d"));
  }
  const overlay = String.raw`\not\mathrel{=}`;
  const oldSlash = svgElements(compileMath(overlay).svg, "path")[0].node;
  const overlayPaths = svgElements(
    compileMath(overlay, false, "#29456b", { variation: 1, seed: 99 }).svg,
    "path",
  );
  const keptSlash = overlayPaths.find(
    ({ node }) => attribute(node, "data-pen-outline") === "⧸",
  );
  assert.ok(keptSlash, "A separate negation overlay must not disappear.");
  assertSameGlyph(attribute(oldSlash, "d"), attribute(keptSlash.node, "d"));
  assert.equal(
    attribute(keptSlash.node, "transform"),
    attribute(oldSlash, "transform"),
  );
  assert.equal(
    overlayPaths.filter(
      ({ node }) => attribute(node, "data-pen-stroke") === "symbol-part",
    ).length,
    2,
  );
  const delimiters = String.raw`\left<\frac{x}{y}\right>`;
  const oldDelimiters = svgElements(compileMath(delimiters).svg, "path");
  const newDelimiters = svgElements(
    compileMath(delimiters, false, "#29456b", { variation: 1 }).svg,
    "path",
  );
  for (const [oldItem, newItem] of [[oldDelimiters[0], newDelimiters[0]], [oldDelimiters.at(-1), newDelimiters.at(-1)]]) {
    const before = attribute(oldItem.node, "d"), after = attribute(newItem.node, "d");
    assert.notEqual(after, before, "Stretchy angle delimiters need actual contour variation.");
    assert.equal(before.replace(/[^MLCQZ]/g, ""), after.replace(/[^MLCQZ]/g, ""), "Contour commands and their winding must stay intact.");
    assert.ok(attribute(newItem.node, "data-pen-outline"));
    assert.equal(attribute(newItem.node, "transform"), attribute(oldItem.node, "transform"));
    const points = outlinePoints(before), changed = outlinePoints(after);
    const xs = points.map(([x]) => x), ys = points.map(([, y]) => y);
    assert.ok(changed.every(([x,y]) => x >= Math.min(...xs) && x <= Math.max(...xs) && y >= Math.min(...ys) && y <= Math.max(...ys)));
  }
  assert.equal(plain.widthEm, varied.widthEm);
  assert.equal(plain.heightEm, varied.heightEm);
});

test("large mathematical operators use connected pen strokes with stable layout and correct multiplicity", async () => {
  const tex = String.raw`\sum_{i=1}^{n} x_i+\prod_{j=1}^{n} y_j+\int_0^1 f(x)dx+\iint_D g+\iiint_V h+\oint_C z+\infty`;
  const plain = compileMath(tex, true, "#29456b", { variation: 0 });
  const writing = { variation: 1, seed: 42, strokeAmplitude: 8, strokeAngleMin: -15, strokeAngleMax: 15 };
  const varied = compileMath(tex, true, "#29456b", writing);
  for (const character of "∑∏∫∬∭∮∞") {
    const group = symbolGroups(varied.svg, character)[0];
    assert.ok(group, `${character} should be rebuilt as pen strokes`);
    assert.ok(symbolParts(group).every((node) => attribute(node, "data-pen-stroke") === "symbol-part"));
  }
  const integralParts = (character) => symbolParts(symbolGroups(varied.svg, character)[0]).length;
  assert.equal(integralParts("∬"), integralParts("∫") * 2);
  assert.equal(integralParts("∭"), integralParts("∫") * 3);
  assert.ok(symbolParts(symbolGroups(varied.svg, "∮")[0]).some((node) => attribute(node, "data-pen-part").startsWith("contour-ring")));
  for (const key of ["widthEm", "heightEm", "ascentEm", "descentEm"]) assert.equal(varied[key], plain[key]);
  assert.equal(varied.svg, compileMath(tex, true, "#29456b", writing).svg);
  assert.notEqual(varied.svg, compileMath(tex, true, "#29456b", { ...writing, seed: 73 }).svg);
  assert.doesNotMatch(plain.svg, /data-pen-/);
  const prepared = (await prepareMathAssets([{ type: "math", tex }], writing)).get(`display:${tex}`);
  assert.equal(prepared.svg, varied.svg, "Preview and all exports must consume the same compiled geometry.");
});

test("tall assembled braces keep their joins while fallback alphabets preserve their contours", () => {
  const tex = String.raw`\left\{\begin{matrix}a\\b\\c\\d\\e\\f\end{matrix}\right\}`;
  const original = svgElements(compileMath(tex, true).svg, "path");
  for (const seed of [0, 1, 42, 991]) {
    const varied = svgElements(compileMath(tex, true, "#29456b", { variation: 1, seed, strokeAmplitude: 8 }).svg, "path");
    assert.equal(varied.length, original.length);
    assert.ok(varied.some(({ node }) => attribute(node, "data-pen-outline")));
    for (let index = 0; index < original.length; index++) {
      const before = attribute(original[index].node, "d"), after = attribute(varied[index].node, "d");
      if (!attribute(varied[index].node, "data-pen-outline")) continue;
      assert.equal(attribute(varied[index].node, "transform"), attribute(original[index].node, "transform"));
      assert.equal(before.replace(/[^MLCQZ]/g, ""), after.replace(/[^MLCQZ]/g, ""));
      const oldPoints = outlinePoints(before), newPoints = outlinePoints(after);
      const xs = oldPoints.map(([x]) => x), ys = oldPoints.map(([, y]) => y);
      const left = Math.min(...xs), right = Math.max(...xs), low = Math.min(...ys), high = Math.max(...ys);
      assert.ok(newPoints.every(([x, y]) => x >= left && x <= right && y >= low && y <= high));
      const codepoint = attribute(varied[index].node, "data-pen-outline").codePointAt(0);
      if (codepoint >= 0x239b && codepoint <= 0x23ad)
        for (const [part, point] of oldPoints.entries())
          if (point[1] <= low + (high - low) * 0.18 || point[1] >= high - (high - low) * 0.18)
            assert.deepEqual(newPoints[part], point);
    }
  }
  const complex = String.raw`\bigcup A_i\bigcap B_i\mathbb{R}\mathcal{X}\epsilon\varepsilon`;
  const varied = compileMath(complex, true, "#29456b", { variation: 1, seed: 42 });
  for (const character of "⋃⋂")
    assert.ok(svgElements(varied.svg, "path").some(({ node }) => attribute(node, "data-pen-outline") === character));
  for (const alphabet of [String.raw`\mathbb{R}`, String.raw`\mathcal{X}`]) {
    const outline = attribute(svgElements(compileMath(alphabet).svg, "path")[0].node, "d");
    const handwritten = compileMath(alphabet, true, "#29456b", { variation: 1, seed: 42 });
    assertSameGlyph(outline, attribute(svgElements(handwritten.svg, "path")[0].node, "d"));
  }
});

test("all unprovided math ink has a handwriting fallback, including text and special alphabets", () => {
  const tex = String.raw`\text{当且仅当}x+\alpha+\mathbb{R}+\mathcal{X}+\mathfrak{g}+\mathsf{A}+\mathtt{2}+\not\subset+\sqrt{y}`;
  const writing = { variation: 0.7, seed: 41, glyphProvider: () => null };
  const plain = compileMath(tex);
  const written = compileMath(tex, false, "#29456b", writing);
  assert.equal(written.svg, compileMath(tex, false, "#29456b", writing).svg);
  assert.notEqual(written.svg, compileMath(tex, false, "#29456b", { ...writing, seed: 42 }).svg);
  for (const { node } of [...svgElements(written.svg, "path"), ...svgElements(written.svg, "text")])
    assert.ok(attribute(node, "data-pen-outline") || attribute(node, "data-pen-stroke") ||
      attribute(node, "data-pen-fallback"), "Every non-font mark needs actual ink treatment.");
  assert.match(written.svg, /feDisplacementMap/);
  assert.doesNotMatch(plain.svg, /data-pen-|feDisplacementMap/);
  for (const key of ["widthEm", "heightEm", "ascentEm", "descentEm"])
    assert.equal(written[key], plain[key]);
});
