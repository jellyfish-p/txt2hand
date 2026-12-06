import test from "node:test";
import assert from "node:assert/strict";
import { varyFallbackPixels } from "../src/fallback-handwriting.js";

test("raster fallback preserves its frame, color and counters while varying reproducibly", () => {
  const width = 64, height = 64;
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 8; y < 56; y++)
    for (let x = 8; x < 56; x++) {
      if (x > 17 && x < 47 && y > 17 && y < 47) continue;
      pixels.set([41, 69, 107, 255], (y * width + x) * 4);
    }
  const options = { variation: 1, seed: 42 };
  const result = varyFallbackPixels(pixels, width, height, options);
  assert.notDeepEqual(result, pixels);
  assert.deepEqual(result, varyFallbackPixels(pixels, width, height, options));
  assert.notDeepEqual(result, varyFallbackPixels(pixels, width, height, { ...options, seed: 43 }));
  assert.deepEqual(pixels, varyFallbackPixels(pixels, width, height, { variation: 0 }));
  assert.equal(result[(32 * width + 32) * 4 + 3], 0, "The counter remains open.");
  assert.equal(result.length, pixels.length);
  for (let index = 0; index < result.length; index += 4) {
    if (result[index + 3]) assert.deepEqual([...result.slice(index, index + 3)], [41, 69, 107]);
    const x = index / 4 % width, y = Math.floor(index / 4 / width);
    if (!x || !y || x === width - 1 || y === height - 1) assert.equal(result[index + 3], 0);
  }
});
