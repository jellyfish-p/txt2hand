import test from "node:test";
import assert from "node:assert/strict";
import { createPenStroke, normalizeStrokeOptions } from "../src/pen-stroke.js";
import { layoutDocument } from "../src/handwriting.js";

const line = {
  x1: 10,
  y1: 20,
  x2: 610,
  y2: 20,
  width: 2,
  maxDeviation: 6,
  strokeAngleMin: 0,
  strokeAngleMax: 0,
};

test("pen strokes reproduce by seed, vary along their length, and scale smoothly with intensity", () => {
  const a = createPenStroke({ ...line, variation: 0.3, seed: 42 });
  const b = createPenStroke({ ...line, variation: 0.9, seed: 42 });
  assert.deepEqual(a, createPenStroke({ ...line, variation: 0.3, seed: 42 }));
  assert.notEqual(
    a.path,
    createPenStroke({ ...line, variation: 0.3, seed: 43 }).path,
  );
  assert.match(a.path, /C/);
  assert.ok(
    new Set(a.points.map((p) => p.width)).size > 10,
    "Pressure must vary through the stroke.",
  );
  assert.ok(
    a.points.some(
      (p) =>
        Math.abs(p.y - (a.points[0].y * (1 - p.t) + a.points.at(-1).y * p.t)) >
        0.1,
    ),
    "The centerline must curve rather than just tilt.",
  );
  for (let i = 0; i < a.points.length; i++) {
    assert.ok(Math.abs(b.points[i].y - 20 - (a.points[i].y - 20) * 3) < 1e-10);
  }
  const plain = createPenStroke({ ...line, variation: 0, seed: 42 });
  assert.deepEqual(
    plain,
    createPenStroke({ ...line, variation: 0, seed: 999 }),
  );
  assert.doesNotMatch(plain.path, /C|Q/);
  assert.equal(plain.points[0].y, plain.points[1].y);
});

test("long, short and rotated strokes stay inside their motion budget and keep pinned joins", () => {
  for (const length of [0.1, 5, 500, 30000])
    for (const angle of [0, 0.7, Math.PI / 2])
      for (let seed = 0; seed < 30; seed++) {
        const ux = Math.cos(angle),
          uy = Math.sin(angle);
        const options = {
          x1: 0,
          y1: 0,
          x2: length * ux,
          y2: length * uy,
          width: 2,
          variation: 1,
          seed,
          pinStart: true,
          pinEnd: true,
        };
        const stroke = createPenStroke(options);
        assert.ok(
          stroke.points.length <= 81,
          "Long strokes must have bounded geometry cost.",
        );
        assert.equal(stroke.points[0].x, 0);
        assert.equal(stroke.points[0].y, 0);
        assert.ok(
          Math.hypot(
            stroke.points.at(-1).x - options.x2,
            stroke.points.at(-1).y - options.y2,
          ) < 1e-9,
        );
        for (const p of stroke.points) {
          assert.ok(
            Math.abs(-uy * p.x + ux * p.y) <= stroke.maxDeviation + 1e-9,
          );
          assert.ok(p.width > 0 && p.width < options.width * 1.2);
        }
        assert.doesNotMatch(stroke.path, /NaN|Infinity/);
      }
  assert.equal(createPenStroke({ ...line, x2: 10, y2: 20 }).path, "");
});

test("a moving nib settles into the line and releases continuously toward a finer end", () => {
  for (let seed = 0; seed < 30; seed++) {
    const stroke = createPenStroke({ ...line, seed, variation: 1, pinStart: true, pinEnd: true });
    const start = stroke.points[0], end = stroke.points.at(-1);
    const middle = stroke.points[Math.floor(stroke.points.length / 2)];
    assert.ok(middle.width > start.width && start.width > end.width);
    for (let i = 1; i < stroke.points.length; i++) {
      const a = stroke.points[i - 1], b = stroke.points[i];
      assert.ok(Math.abs(b.width - a.width) < 4.6 * line.width * (b.t - a.t));
    }
    assert.deepEqual([start.x, start.y, end.x, end.y], [line.x1, line.y1, line.x2, line.y2]);
  }
});

test("document dividers and table strokes preserve their geometry across export scales", () => {
  const source =
    "文字\n\n---\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n> 引用\n\n~~删除~~与[链接](https://example.com)";
  const paths = (options) =>
    layoutDocument(source, options)
      .pages.flatMap((p) => p.items)
      .map((i) => i.penPath || i.decorationPath)
      .filter(Boolean);
  const first = paths({ seed: 42, scale: 1 });
  assert.ok(first.length >= 10);
  assert.deepEqual(first, paths({ seed: 42, scale: 3 }));
  assert.notDeepEqual(first, paths({ seed: 43, scale: 1 }));
  assert.deepEqual(paths({ seed: 42, variation: 0 }), []);
});

test("signed angle bounds produce the actual chord angle, including fixed and one-sided intervals", () => {
  for (const [min, max] of [
    [-5, 3],
    [2, 6],
    [-8, -2],
    [4, 4],
    [0, 0],
  ]) {
    const angles = [];
    for (let seed = 0; seed < 100; seed++) {
      const options = {
        ...line,
        strokeAngleMin: min,
        strokeAngleMax: max,
        seed,
        variation: 0.55,
      };
      const stroke = createPenStroke(options);
      assert.ok(
        stroke.angleDeg >= min - 1e-10 && stroke.angleDeg <= max + 1e-10,
      );
      assert.equal(stroke.limited, false);
      const first = stroke.points[0],
        last = stroke.points.at(-1);
      const measured =
        (Math.atan2(first.y - last.y, last.x - first.x) * 180) / Math.PI;
      assert.ok(
        Math.abs(measured - stroke.angleDeg) < 1e-10,
        "Positive angles must visibly rise to the right.",
      );
      assert.equal(
        stroke.angleDeg,
        createPenStroke({ ...options, strokeAmplitude: 8, variation: 0.1 })
          .angleDeg,
        "Changing curvature must not silently change the sampled angle.",
      );
      angles.push(stroke.angleDeg);
    }
    if (min < max)
      assert.ok(Math.max(...angles) - Math.min(...angles) > (max - min) * 0.9);
  }
  assert.deepEqual(
    normalizeStrokeOptions({
      strokeAmplitude: 100,
      strokeAngleMin: 12,
      strokeAngleMax: -30,
    }),
    { strokeAmplitude: 8, strokeAngleMin: -15, strokeAngleMax: 12 },
  );
});

test("larger curvature remains independent from inclination, with explicit constraints at connected geometry", () => {
  const weak = createPenStroke({ ...line, strokeAmplitude: 1, variation: 0.7 });
  const strong = createPenStroke({
    ...line,
    strokeAmplitude: 6,
    variation: 0.7,
  });
  for (let i = 0; i < weak.points.length; i++)
    assert.ok(
      Math.abs(strong.points[i].y - 20 - (weak.points[i].y - 20) * 6) < 1e-10,
    );
  const straightTilt = createPenStroke({
    ...line,
    strokeAmplitude: 0,
    strokeAngleMin: 5,
    strokeAngleMax: 5,
  });
  const start = straightTilt.points[0],
    end = straightTilt.points.at(-1);
  assert.ok(
    straightTilt.points.every(
      (p) => Math.abs(p.y - start.y * (1 - p.t) - end.y * p.t) < 1e-10,
    ),
  );
  const limited = createPenStroke({
    ...line,
    strokeAmplitude: 8,
    strokeAngleMin: 15,
    strokeAngleMax: 15,
    maxDisplacement: 4,
    pinStart: true,
  });
  assert.equal(limited.requestedAngleDeg, 15);
  assert.equal(limited.limited, true);
  assert.ok(limited.angleDeg < 15);
  assert.ok(limited.points.every((p) => Math.abs(p.y - 20) <= 4 + 1e-9));
  const off = createPenStroke({
    ...line,
    variation: 0,
    strokeAngleMin: 15,
    strokeAngleMax: 15,
  });
  assert.equal(off.angleDeg, 0);
});

test("steep dividers reserve enough page space and keep their paths inside page margins", () => {
  const layout = layoutDocument(
    "前面的文字。\n\n---\n\n后面的文字。\n\n".repeat(12),
    {
      variation: 1,
      strokeAmplitude: 8,
      strokeAngleMin: -15,
      strokeAngleMax: 15,
      fontSize: 32,
    },
  );
  for (const page of layout.pages)
    for (const item of page.items.filter((i) => i.penStyle === "divider")) {
      const values = item.penPath.match(/-?\d+(?:\.\d+)?/g).map(Number);
      const ys = values.filter((_, i) => i % 2);
      assert.ok(Math.min(...ys) >= layout.options.margin);
      assert.ok(Math.max(...ys) <= page.height - layout.options.margin);
    }
  const dividerAngles = (strokeAmplitude) =>
    layoutDocument("第一段\n\n---\n\n第二段\n\n---", { strokeAmplitude })
      .pages.flatMap((page) => page.items)
      .filter((item) => item.penStyle === "divider")
      .map((item) => item.penAngle);
  assert.deepEqual(
    dividerAngles(0),
    dividerAngles(8),
    "Changing reserved layout height must not resample divider angles.",
  );
});
