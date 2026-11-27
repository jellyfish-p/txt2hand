import test from "node:test";
import assert from "node:assert/strict";
import { mathOutlineBounds, varyMathOutline } from "../src/math-outline.js";

const path = "M0 0C20 10 80 10 100 0L100 100C80 90 20 90 0 100ZM20 35Q50 20 80 35L80 65Q50 80 20 65Z";
const points = (d) => {
  const values = d.match(/[+-]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][+-]?\d+)?/g).map(Number);
  return Array.from({ length: values.length / 2 }, (_, i) => values.slice(i * 2, i * 2 + 2));
};

test("outline deformation changes ink locally while preserving topology, counters and its control hull", () => {
  const bounds = mathOutlineBounds(path);
  assert.deepEqual(bounds, { left: 0, right: 100, bottom: 0, top: 100 });
  for (let seed = 0; seed < 80; seed++) {
    const options = { variation: 1, seed, strokeAmplitude: 8 };
    const result = varyMathOutline(path, options);
    assert.notEqual(result.path, path);
    assert.deepEqual(result, varyMathOutline(path, options));
    assert.notEqual(result.path, varyMathOutline(path, { ...options, seed: seed + 1 }).path);
    assert.equal(result.path.replace(/[^MLCQZ]/g, ""), path.replace(/[^MLCQZ]/g, ""));
    assert.ok(result.maxDisplacement > 0 && result.maxDisplacement < 4.5);
    const before = points(path), after = points(result.path);
    assert.equal(before.length, after.length);
    assert.ok(after.every(([x, y]) => x >= 0 && x <= 100 && y >= 0 && y <= 100));
    assert.ok(before.every(([x, y], index) => Math.hypot(after[index][0] - x, after[index][1] - y) < 4.5));
  }
  assert.equal(varyMathOutline(path, { variation: 0, seed: 99, strokeAmplitude: 8 }).path, path);
});

test("assembled delimiter and radical end bands stay fixed, including their original tangents", () => {
  const before = points(path);
  for (const seed of [0, 42, 991]) {
    const result = varyMathOutline(path, { variation: 1, seed, pinYEdges: 0.18, horizontalOnly: true, strokeAmplitude: 8 });
    const after = points(result.path);
    assert.ok(result.maxDisplacement > 0);
    for (const [index, point] of before.entries()) {
      assert.equal(after[index][1], point[1]);
      if (point[1] <= 18 || point[1] >= 82) assert.deepEqual(after[index], point);
    }
  }
});

test("unsupported path syntax and malformed coordinates cannot be misread as outline primitives", () => {
  for (const invalid of ["M0 0A10 10 0 0 0 20 20Z", "m0 0l20 20z", "M0 0C1 2 3", "M0 InfinityL1 1Z", "M0 0Z4 4"])
    assert.equal(varyMathOutline(invalid, { variation: 1 }), null);
});
