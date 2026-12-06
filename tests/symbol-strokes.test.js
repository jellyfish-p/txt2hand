import test from "node:test";
import assert from "node:assert/strict";
import { createSymbolStrokes, isStrokeSymbol } from "../src/symbol-strokes.js";
import { layoutDocument } from "../src/handwriting.js";

const box = { x: 50, y: 20, width: 660, height: 600 };

test("each symbol owns independent strokes, stable seeds and an explicit zero mode", () => {
  for (const [character, count] of [
    ["<", 2],
    [">", 2],
    ["=", 2],
    ["≤", 3],
    ["≥", 3],
    ["≠", 3],
    ["≡", 3],
    ["≪", 4],
    ["≫", 4],
    ["∥", 2],
    ["∦", 3],
    ["+", 2],
    ["±", 3],
    ["∓", 3],
    ["×", 2],
    ["−", 1],
  ]) {
    const options = { variation: 0.75, seed: 42 };
    const first = createSymbolStrokes(character, box, options);
    assert.equal(first.strokes.length, count);
    assert.deepEqual(first, createSymbolStrokes(character, box, options));
    assert.notDeepEqual(
      first,
      createSymbolStrokes(character, box, { ...options, seed: 43 }),
    );
    assert.equal(
      createSymbolStrokes(character, box, { ...options, variation: 0 }),
      null,
    );
    const plain = createSymbolStrokes(character, box, {
      ...options,
      variation: 0,
      renderPlain: true,
    });
    assert.ok(
      plain.strokes.every((s) => s.angleDeg === 0 && !s.path.includes("C")),
    );
    assert.ok(
      first.strokes.every((s) => s.path.includes("C") && s.opacity > 0),
    );
  }
  assert.equal(createSymbolStrokes("α", box, { variation: 1 }), null);
});

test("parallel strokes stay separated at maximum controls while becoming nonparallel", () => {
  for (let seed = 0; seed < 120; seed++)
    for (const character of ["=", "≡", "∥"]) {
      const symbol = createSymbolStrokes(character, box, {
        variation: 1,
        seed,
        strokeAmplitude: 8,
        strokeAngleMin: -15,
        strokeAngleMax: 15,
      });
      const axis = character === "∥" ? "x" : "y";
      const ranges = symbol.strokes.map((s) => ({
        min: Math.min(...s.points.map((p) => p[axis] - p.width / 2)),
        max: Math.max(...s.points.map((p) => p[axis] + p.width / 2)),
      }));
      for (let i = 1; i < ranges.length; i++)
        assert.ok(
          ranges[i - 1].max < ranges[i].min,
          "Separate bars must never cross or merge.",
        );
    }
  const equal = createSymbolStrokes("=", box, { variation: 0.75, seed: 42 });
  assert.notEqual(equal.strokes[0].angleDeg, equal.strokes[1].angleDeg);
});

test("vertical coordinate conversion keeps comparison bars below the chevron and preserves minus thickness", () => {
  for (const yUp of [false, true]) {
    const symbol = createSymbolStrokes("≤", box, {
      variation: 1,
      seed: 4,
      yUp,
    });
    const arms = symbol.strokes
      .slice(0, 2)
      .flatMap((s) => s.points.map((p) => p.y));
    const bar = symbol.strokes[2].points.map((p) => p.y);
    assert.ok(
      yUp
        ? Math.max(...bar) < Math.min(...arms)
        : Math.min(...bar) > Math.max(...arms),
    );
  }
  const minus = createSymbolStrokes(
    "−",
    { x: 0, y: 0, width: 700, height: 40 },
    { variation: 0.75 },
  );
  assert.ok(minus.strokes[0].points.every((p) => p.width > 24));
});

test("compact Long Cang operators retain visible body weight at ordinary preview size", () => {
  // Actual 24 px Long Cang ink boxes measured with Canvas TextMetrics.
  for (const [character, width, height] of [["=", 7, 6], ["<", 9, 11], ["+", 10, 9]]) {
    const bounds = { x: 0, y: 0, width, height };
    for (const seed of [0, 11, 42, 73]) {
      const { strokes } = createSymbolStrokes(character, bounds, { seed, variation: 0.55 });
      for (const stroke of strokes) {
        const middle = stroke.points.filter((p) => p.t > 0.2 && p.t < 0.8);
        assert.ok(middle.every((p) => p.width > 0.88), character);
      }
      if (character === "=") {
        const upper = Math.max(...strokes[0].points.map((p) => p.y + p.width / 2));
        const lower = Math.min(...strokes[1].points.map((p) => p.y - p.width / 2));
        assert.ok(lower - upper > 1, "Leave visible white space between both bars.");
      }
    }
  }
});

test("prose uses the same stroke engine while code and zero variation keep their original font", () => {
  const source = "a < b > c = d ≤ e ≥ f ≠ g ≡ h ∥ i\n\n`a < b = c`";
  const glyphs = (options) =>
    layoutDocument(source, options)
      .pages.flatMap((p) => p.items)
      .filter((i) => i.kind === "glyph");
  const first = glyphs({ scale: 1, seed: 42 });
  assert.equal(first.filter((g) => g.symbolStrokes).length, 8);
  assert.ok(first.filter((g) => g.code).every((g) => !g.symbolStrokes));
  assert.deepEqual(first, glyphs({ scale: 3, seed: 42 }));
  assert.ok(glyphs({ variation: 0 }).every((g) => !g.symbolStrokes));
  assert.notDeepEqual(
    first.filter((g) => g.symbolStrokes),
    glyphs({ seed: 43 }).filter((g) => g.symbolStrokes),
  );
});

test("common punctuation, arrows, checkboxes and mathematical operators have pen geometry", () => {
  const characters = "()[]{}（）【】/\\|÷·•○☐☑☒✓✕→←↔↑↓↕⇒⇐⇔.,:;!?*#%~≈∑∏∫∬∭∮∞π";
  for (const character of characters) {
    assert.ok(isStrokeSymbol(character), character);
    const first = createSymbolStrokes(character, box, { variation: 1, seed: 42 });
    assert.ok(first.strokes.length, character);
    assert.equal(first.character, character);
    assert.deepEqual(first, createSymbolStrokes(character, box, { variation: 1, seed: 42 }));
    assert.notDeepEqual(first, createSymbolStrokes(character, box, { variation: 1, seed: 73 }));
    assert.equal(createSymbolStrokes(character, box, { variation: 0 }), null);
  }
  const roles = (character) => createSymbolStrokes(character, box, { variation: 1 }).strokes.map(({ role }) => role);
  assert.deepEqual(roles("☐"), ["box"]);
  assert.deepEqual(roles("☑"), ["box", "check"]);
  assert.deepEqual(roles("☒"), ["box", "cross-first", "cross-second"]);
  assert.ok(roles("÷").includes("division-dot-1") && roles("÷").includes("division-dot-2"));
  assert.deepEqual(roles("∑"), ["summation"]);
  assert.deepEqual(roles("∫"), ["integral-1"]);
  assert.equal(roles("∏").length, 3);
  assert.equal(roles("∬").length, roles("∫").length * 2);
  assert.equal(roles("∭").length, roles("∫").length * 3);
  assert.ok(roles("∮").some((role) => role.startsWith("contour-ring")));
});

test("new symbol control hulls stay within the original ink bounds for extreme controls and proportions", () => {
  const characters = "()[]{}（）【】/\\|÷·•○☐☑☒✓✕→←↔↑↓↕⇒⇐⇔.,:;!?*#%~≈∑∏∫∬∭∮∞π";
  for (const [width, height] of [[100, 100], [18, 100], [100, 18]])
    for (const seed of [0, 1, 9, 42, 73, 991])
      for (const character of characters) {
        const bounds = { x: -40, y: 20, width, height };
        const result = createSymbolStrokes(character, bounds, {
          variation: 1, seed, strokeAmplitude: 8,
          strokeAngleMin: -15, strokeAngleMax: 15,
        });
        for (const stroke of result.strokes) {
          const values = stroke.path.match(/[+-]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][+-]?\d+)?/g).map(Number);
          assert.ok(values.every(Number.isFinite), character);
          for (let index = 0; index < values.length; index += 2) {
            assert.ok(values[index] >= bounds.x - 0.0001 && values[index] <= bounds.x + width + 0.0001, `${character} x escaped its font bounds`);
            assert.ok(values[index + 1] >= bounds.y - 0.0001 && values[index + 1] <= bounds.y + height + 0.0001, `${character} y escaped its font bounds`);
          }
        }
      }
});

test("single pen gestures preserve their corners and close their loops without nib caps", () => {
  const opts = { variation: 1, seed: 11, strokeAmplitude: 8 };
  const gestures = (character) => createSymbolStrokes(character, box, opts).strokes;
  const one = (character) => {
    const strokes = gestures(character);
    assert.equal(strokes.length, 1, character);
    return strokes[0];
  };
  const near = (actual, x, y) => Math.hypot(actual.x - x, actual.y - y) < 0.0001;
  const hasVertex = (points, u, v) =>
    points.some((p) => near(p, box.x + u * box.width, box.y + v * box.height));
  for (const [character, vertices] of [
    ["∑", [[0.88, 0.1], [0.13, 0.1], [0.52, 0.5], [0.13, 0.9], [0.9, 0.9]]],
    ["☐", [[0.1, 0.1], [0.9, 0.1], [0.9, 0.9], [0.1, 0.9]]],
    ["✓", [[0.23, 0.48], [0.43, 0.7], [0.8, 0.25]]],
    ["{", [[0.83, 0.06], [0.16, 0.5], [0.83, 0.94]]],
    ["∫", [[0.87, 0.13], [0.1, 0.88]]],
  ]) {
    const stroke = one(character);
    for (const [u, v] of vertices) assert.ok(hasVertex(stroke.points, u, v), character);
  }
  for (const character of "○☐∞") {
    const stroke = one(character);
    assert.equal(stroke.path.match(/Z/g).length, 2, "Both edges form complete loops.");
    const first = stroke.points[0], last = stroke.points.at(-1);
    assert.equal(first.x, last.x);
    assert.equal(first.y, last.y);
    assert.equal(first.width, last.width);
    assert.match(stroke.centerline, /Z$/);
  }
  for (const character of "({✓∑∫") assert.equal(one(character).path.match(/Z/g).length, 1);
});

test("arrow shafts meet the precise point on each head at extreme settings", () => {
  for (const yUp of [false, true])
    for (const character of "→←↔↑↓↕⇒⇐⇔") {
      const strokes = createSymbolStrokes(character, box, { yUp, seed: 11, variation: 1,
        strokeAmplitude: 8, strokeAngleMin: 15, strokeAngleMax: 15 }).strokes;
      const shafts = strokes.filter(({ role }) => role.startsWith("shaft"));
      const heads = strokes.filter(({ role }) => role.endsWith("head"));
      for (const head of heads) {
        for (const shaft of shafts) {
          const end = head.role === "end-head" ? shaft.points.at(-1) : shaft.points[0];
          assert.ok(head.points.some((p) => Math.hypot(p.x - end.x, p.y - end.y) < 1e-9), character);
        }
      }
    }
});

test("curved gestures carry uninterrupted tangents and pressure through their hooks", () => {
  for (const [character, width, height] of [["∫", 23, 67], ["(", 16, 54], ["?", 30, 50], ["∞", 54, 33]]) {
    const bounds = { x: 0, y: 0, width, height };
    const opts = { variation: 1, seed: 42, strokeAmplitude: 8 };
    const down = createSymbolStrokes(character, bounds, opts).strokes[0];
    const up = createSymbolStrokes(character, bounds, { ...opts, yUp: true }).strokes[0];
    const curves = Array.from(down.centerline.matchAll(/Q([^MLQCZ]+)/g), (match) => match[1].trim().split(/\s+/).map(Number));
    assert.ok(curves.length > 8, character);
    for (let i = 1; i < curves.length; i++) {
      const [cx, cy, x, y] = curves[i - 1], [nextX, nextY] = curves[i];
      assert.ok(Math.hypot(nextX - x - (x - cx), nextY - y - (y - cy)) < 0.0004,
        `${character} must have equal incoming and outgoing tangents at each curve join.`);
    }
    for (let i = 0; i < down.points.length; i++) {
      const p = down.points[i], mirror = up.points[i];
      assert.ok(Math.abs(p.x - mirror.x) < 1e-9 && Math.abs(p.y + mirror.y - height) < 1e-9);
      assert.ok(Math.abs(p.width - mirror.width) < 1e-9);
      if (i) assert.ok(Math.abs(p.width - down.points[i - 1].width) < p.width * 0.2, character);
    }
    const plain = createSymbolStrokes(character, bounds, { variation: 0, renderPlain: true });
    assert.deepEqual(plain, createSymbolStrokes(character, bounds, { variation: 0, renderPlain: true, seed: 999 }));
    assert.equal(new Set(plain.strokes[0].points.map((p) => p.width)).size, 1);
  }
});
