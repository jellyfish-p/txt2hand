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
  const characters = "()[]{}（）【】/\\|÷·•○☐☑☒✓✕→←↔↑↓↕⇒⇐⇔.,:;!?*#%~≈∑∏∫∬∭∮∞";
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
  assert.equal(roles("☐").length, 4);
  assert.equal(roles("☑").length, 6);
  assert.equal(roles("☒").length, 6);
  assert.ok(roles("÷").includes("division-dot-1") && roles("÷").includes("division-dot-2"));
  assert.equal(roles("∑").length, 4);
  assert.equal(roles("∏").length, 3);
  assert.equal(roles("∬").length, roles("∫").length * 2);
  assert.equal(roles("∭").length, roles("∫").length * 3);
  assert.ok(roles("∮").some((role) => role.startsWith("contour-ring")));
});

test("new symbol control hulls stay within the original ink bounds for extreme controls and proportions", () => {
  const characters = "()[]{}（）【】/\\|÷·•○☐☑☒✓✕→←↔↑↓↕⇒⇐⇔.,:;!?*#%~≈∑∏∫∬∭∮∞";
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

test("continuous pen chains keep matching endpoints for braces, checks, arrows and integrals", () => {
  for (const character of "({☑→∑∫∬∞") {
    const strokes = createSymbolStrokes(character, box, { variation: 1, seed: 11, strokeAmplitude: 8 }).strokes;
    for (let i = 1; i < strokes.length; i++) {
      const before = strokes[i - 1], after = strokes[i];
      const prefix = (role) => role.replace(/-\d+$/, "");
      if (prefix(before.role) === prefix(after.role)) {
        const a = before.points.at(-1), b = after.points[0];
        assert.equal(a.x, b.x, `${character} x join`);
        assert.equal(a.y, b.y, `${character} y join`);
      }
    }
  }
});
