import { createRandom as randomGenerator } from "./random.js";

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const finite = (value, fallback) =>
  Number.isFinite(Number(value)) ? Number(value) : fallback;

function field(random, intervals) {
  const values = Array.from({ length: intervals + 1 }, () => random() * 2 - 1);
  return (t) => {
    const index = Math.min(intervals - 1, Math.floor(t * intervals));
    const u = t * intervals - index;
    // Quintic interpolation keeps position, slope and curvature continuous at
    // each knot. Mixing several spans avoids a repeating sinusoidal baseline.
    const blend = u * u * u * (u * (u * 6 - 15) + 10);
    return values[index] * (1 - blend) + values[index + 1] * blend;
  };
}

/**
 * A deterministic baseline in CSS/page units. sample(x) returns a signed y
 * offset, bounded by amplitude, for x in [0, width]. No renderer or DPI input.
 * Slow line motion, roughly 3–7-character waves and a small smooth fine field
 * share one envelope. Callers reserve that envelope before placing any ink.
 */
export function createBaselineWave({
  seed = 42,
  fontSize = 22,
  width = 660,
  amplitude = 0,
} = {}) {
  fontSize = Math.max(1, finite(fontSize, 22));
  width = Math.max(1, finite(width, 660));
  amplitude = Math.max(0, finite(amplitude, 0));
  if (!amplitude) return { width, amplitude: 0, sample: () => 0 };
  const random = randomGenerator(seed);
  const count = (span) => clamp(Math.round(width / (fontSize * span)), 1, 256);
  const slow = field(random, 2 + Math.floor(random() * 2));
  const middle = field(random, count(2 + random() * 1.5));
  const fine = field(random, count(0.75 + random() * 0.5));
  const raw = (t) => slow(t) * 0.46 + middle(t) * 0.42 + fine(t) * 0.12;
  const probes = Array.from({ length: 513 }, (_, index) => raw(index / 512));
  const mean = probes.reduce((sum, value) => sum + value, 0) / probes.length;
  const peak = Math.max(
    0.0001,
    ...probes.map((value) => Math.abs(value - mean)),
  );
  return {
    width,
    amplitude,
    sample(x) {
      const t = clamp(finite(x, 0) / width, 0, 1);
      return clamp((raw(t) - mean) / peak, -1, 1) * amplitude;
    },
  };
}
