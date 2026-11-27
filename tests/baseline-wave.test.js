import test from "node:test";
import assert from "node:assert/strict";
import { createBaselineWave } from "../src/baseline-wave.js";

const samples = (wave, step = 1) =>
  Array.from({ length: Math.floor(wave.width / step) + 1 }, (_, index) =>
    wave.sample(index * step),
  );

test("baseline fields are bounded, repeat by seed, and leave zero amplitude exactly flat", () => {
  const options = {
    seed: "page:2:line:7",
    fontSize: 22,
    width: 660,
    amplitude: 4,
  };
  const wave = createBaselineWave(options);
  const values = samples(wave, 0.5);
  assert.ok(
    values.every((value) => Number.isFinite(value) && Math.abs(value) <= 4),
  );
  assert.ok(Math.min(...values) < -1 && Math.max(...values) > 1);
  assert.deepEqual(values, samples(createBaselineWave(options), 0.5));
  assert.notDeepEqual(
    values,
    samples(createBaselineWave({ ...options, seed: "page:2:line:8" }), 0.5),
    "Adjacent lines must not repeat the same periodic pattern.",
  );
  const flat = createBaselineWave({ ...options, amplitude: 0 });
  assert.ok([-10, 0, 20, 660, 1000].every((x) => flat.sample(x) === 0));
  assert.equal(wave.sample(-100), wave.sample(0));
  assert.equal(wave.sample(1000), wave.sample(660));
});

test("baseline motion is locally continuous and neighboring characters move together", () => {
  let neighboringMotion = 0;
  let distantMotion = 0;
  for (let seed = 0; seed < 16; seed++) {
    const wave = createBaselineWave({
      seed,
      fontSize: 22,
      width: 660,
      amplitude: 4,
    });
    const dense = samples(wave);
    const largestStep = Math.max(
      ...dense.slice(1).map((value, index) => Math.abs(value - dense[index])),
    );
    assert.ok(largestStep < 0.3, `An abrupt baseline jump at seed ${seed}.`);
    const letters = samples(wave, 22);
    const distance = (span) =>
      letters
        .slice(span)
        .reduce(
          (sum, value, index) => sum + Math.abs(value - letters[index]),
          0,
        ) /
      (letters.length - span);
    neighboringMotion += distance(1);
    distantMotion += distance(4);
  }
  assert.ok(
    neighboringMotion < distantMotion * 0.7,
    "Across seeds, neighboring characters must move together instead of independent white noise.",
  );
});

test("baseline geometry uses page units and scales without introducing new randomness", () => {
  const small = createBaselineWave({
    seed: 42,
    fontSize: 22,
    width: 660,
    amplitude: 3,
  });
  const large = createBaselineWave({
    seed: 42,
    fontSize: 44,
    width: 1320,
    amplitude: 6,
  });
  for (let x = 0; x <= 660; x += 3)
    assert.equal(large.sample(x * 2), small.sample(x) * 2);
  const invalid = createBaselineWave({
    width: NaN,
    amplitude: -1,
    fontSize: 0,
  });
  assert.equal(invalid.sample(Infinity), 0);
});
