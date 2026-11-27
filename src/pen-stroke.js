import { createRandom as randomGenerator } from "./random.js";

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const number = (value) => Number(value.toFixed(4));

export const STROKE_DEFAULTS = Object.freeze({
  strokeAmplitude: 3,
  strokeAngleMin: -2,
  strokeAngleMax: 2,
});

export function normalizeStrokeOptions(input = {}) {
  input = input && typeof input === "object" ? input : {};
  const value = (key, low, high) =>
    clamp(
      Number.isFinite(input[key]) ? input[key] : STROKE_DEFAULTS[key],
      low,
      high,
    );
  const first = value("strokeAngleMin", -15, 15);
  const second = value("strokeAngleMax", -15, 15);
  return {
    strokeAmplitude: value("strokeAmplitude", 0, 8),
    strokeAngleMin: Math.min(first, second),
    strokeAngleMax: Math.max(first, second),
  };
}

// Shape-preserving Hermite slopes keep every Bezier control inside its adjacent
// samples' range. Random control points must never create spikes or overshoot.
function slopes(values, step) {
  const deltas = values.slice(1).map((value, i) => (value - values[i]) / step);
  return values.map((_, i) => {
    if (i === 0) return deltas[0];
    if (i === values.length - 1) return deltas.at(-1);
    const before = deltas[i - 1],
      after = deltas[i];
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  });
}

function smoothField(random, intervals) {
  const values = Array.from({ length: intervals + 1 }, () => random() * 2 - 1);
  const tangents = slopes(values, 1 / intervals);
  return (t) => {
    const i = Math.min(intervals - 1, Math.floor(t * intervals));
    const u = t * intervals - i;
    const u2 = u * u,
      u3 = u2 * u;
    return (
      (2 * u3 - 3 * u2 + 1) * values[i] +
      ((u3 - 2 * u2 + u) * tangents[i]) / intervals +
      (-2 * u3 + 3 * u2) * values[i + 1] +
      ((u3 - u2) * tangents[i + 1]) / intervals
    );
  };
}

const smoothstep = (t) => {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
};

// Pressure belongs to a whole pen-down motion. The hand settles into the
// stroke, bears down through its body, then releases a little more gradually.
// Periodic terms make the pressure match exactly at the seam of a closed loop.
export function createPenPressure({ width, length, variation, seed, closed = false }) {
  const random = randomGenerator(`${seed}|pressure`);
  const turn = 2 * Math.PI;
  const phase = random() * turn, secondPhase = random() * turn;
  const entry = 0.18 + random() * 0.06, release = 0.26 + random() * 0.07;
  const entrySpan = 0.10 + random() * 0.06, releaseSpan = 0.14 + random() * 0.06;
  // A dot is made by setting the nib down. It has no run-up or trailing flick.
  const travel = closed ? 0 : Math.min(1, length / (width * 4));
  return (t, downstroke = 0) => {
    const body = 0.035 + 0.073 * Math.sin(turn * t + phase)
      + 0.025 * Math.sin(2 * turn * t + secondPhase) + 0.055 * downstroke;
    const ends = entry * (1 - smoothstep(t / entrySpan))
      + release * (1 - smoothstep((1 - t) / releaseSpan));
    return width * (1 + variation * (body - travel * ends));
  };
}

/**
 * A deterministic, resolution-independent pen stroke, in caller coordinates.
 * Linear drift + a broad bow + three scales of correlated motion are fitted to
 * bounded cubic curves. The filled outline models pressure without SVG filters.
 * maxDeviation is the base curve budget before intensity/amplitude. Optional
 * maxDisplacement limits total normal motion including tilt (e.g. math joins).
 * Positive angles rise to the right in canvas coordinates. Math SVG uses +1
 * angleDirection because its enclosing group flips the y axis.
 */
export function createPenStroke({
  x1,
  y1,
  x2,
  y2,
  width = 1,
  variation = 0.55,
  seed = 42,
  maxDeviation,
  maxDisplacement,
  strokeAmplitude = STROKE_DEFAULTS.strokeAmplitude,
  strokeAngleMin = STROKE_DEFAULTS.strokeAngleMin,
  strokeAngleMax = STROKE_DEFAULTS.strokeAngleMax,
  angleDirection = -1,
  pinStart = false,
  pinEnd = false,
}) {
  if (![x1, y1, x2, y2, width].every(Number.isFinite) || width <= 0)
    throw new TypeError("Pen stroke coordinates and width must be finite.");
  const length = Math.hypot(x2 - x1, y2 - y1);
  if (!length)
    return {
      path: "",
      centerline: "",
      points: [],
      maxDeviation: 0,
      requestedAngleDeg: 0,
      angleDeg: 0,
      limited: false,
    };
  const settings = normalizeStrokeOptions({
    strokeAmplitude,
    strokeAngleMin,
    strokeAngleMax,
  });
  const amount = Number.isFinite(variation) ? clamp(variation, 0, 1) : 0;
  const budget = Number.isFinite(maxDeviation)
    ? Math.max(0, maxDeviation)
    : Math.min(length * 0.025, width * 1.6);
  const hardLimit = Number.isFinite(maxDisplacement)
    ? Math.max(0, maxDisplacement)
    : Infinity;
  const requestedAmplitude = budget * amount * settings.strokeAmplitude;
  const amplitude = Math.min(requestedAmplitude, hardLimit * 0.6);
  const ux = (x2 - x1) / length,
    uy = (y2 - y1) / length;
  const position = (x, y) => [x1 + ux * x - uy * y, y1 + uy * x + ux * y];
  const coordinate = (x, y) => position(x, y).map(number).join(" ");
  if (!amount) {
    return {
      path: `M${coordinate(0, width / 2)}L${coordinate(length, width / 2)}L${coordinate(length, -width / 2)}L${coordinate(0, -width / 2)}Z`,
      centerline: `M${coordinate(0, 0)}L${coordinate(length, 0)}`,
      points: [
        { x: x1, y: y1, width, t: 0 },
        { x: x2, y: y2, width, t: 1 },
      ],
      maxDeviation: 0,
      requestedAngleDeg: 0,
      angleDeg: 0,
      limited: false,
    };
  }
  const random = randomGenerator(seed);
  // Independent streams keep a sampled angle unchanged when amplitude changes.
  const requestedAngleDeg =
    settings.strokeAngleMin +
    randomGenerator(`${seed}|angle`)() *
      (settings.strokeAngleMax - settings.strokeAngleMin);
  const span =
    pinStart && pinEnd ? 0 : pinStart || pinEnd ? length : length / 2;
  const direction = angleDirection === 1 ? 1 : -1;
  const requestedSlope =
    Math.tan((requestedAngleDeg * Math.PI) / 180) * direction;
  const slopeLimit = span ? Math.max(0, hardLimit - amplitude) / span : 0;
  const slope = span ? clamp(requestedSlope, -slopeLimit, slopeLimit) : 0;
  const angleDeg = (Math.atan(slope * direction) * 180) / Math.PI;
  const drift = pinStart || pinEnd ? 0 : random() * 2 - 1;
  const bow = random() * 2 - 1;
  const mediumCount = clamp(Math.ceil(length / (width * 35)), 3, 14);
  const fineCount = clamp(Math.ceil(length / (width * 10)), 6, 40);
  const coarse = smoothField(random, 3);
  const medium = smoothField(random, mediumCount);
  const fine = smoothField(random, fineCount);
  const pressure = createPenPressure({ width, length, variation: amount, seed });
  const count = Math.max(12, fineCount * 2);
  const step = length / count;
  const offsets = [],
    halfWidths = [],
    points = [];
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const envelope = 4 * t * (1 - t);
    const anchor =
      (pinStart ? smoothstep(t / 0.16) : 1) *
      (pinEnd ? smoothstep((1 - t) / 0.16) : 1);
    const linearPosition =
      pinStart && pinEnd
        ? 0
        : pinStart
          ? t * smoothstep(t / 0.16)
          : pinEnd
            ? (t - 1) * smoothstep((1 - t) / 0.16)
            : t - 0.5;
    const offset =
      slope * length * linearPosition +
      amplitude *
        anchor *
        (0.15 * drift +
          envelope *
            (0.28 * bow +
              0.28 * coarse(t) +
              0.12 * medium(t) +
              0.05 * fine(t)));
    const half = pressure(t) / 2;
    offsets.push(offset);
    halfWidths.push(half);
    const [x, y] = position(t * length, offset);
    points.push({
      x: i === count && pinEnd ? x2 : x,
      y: i === count && pinEnd ? y2 : y,
      width: half * 2, t,
    });
  }
  function fit(values, pinned = false) {
    const tangents = slopes(values, step);
    if (pinned && pinStart) tangents[0] = 0;
    if (pinned && pinEnd) tangents[count] = 0;
    return values.slice(1).map((end, i) => ({
      start: [i * step, values[i]],
      c1: [(i + 1 / 3) * step, values[i] + (tangents[i] * step) / 3],
      c2: [(i + 2 / 3) * step, end - (tangents[i + 1] * step) / 3],
      end: [(i + 1) * step, end],
    }));
  }
  const segment = (curve, reverse = false) =>
    reverse
      ? `C${coordinate(...curve.c2)} ${coordinate(...curve.c1)} ${coordinate(...curve.start)}`
      : `C${coordinate(...curve.c1)} ${coordinate(...curve.c2)} ${coordinate(...curve.end)}`;
  const top = offsets.map((offset, i) => offset + halfWidths[i]);
  const lower = offsets.map((offset, i) => offset - halfWidths[i]);
  // Quadratic round caps stay within one half-width of the endpoint.
  const endHalf = halfWidths.at(-1),
    endOffset = offsets.at(-1);
  const startHalf = halfWidths[0],
    startOffset = offsets[0];
  const path =
    `M${coordinate(0, top[0])}` +
    fit(top, true)
      .map((curve) => segment(curve))
      .join("") +
    `Q${coordinate(length + endHalf, endOffset + endHalf)} ${coordinate(length + endHalf, endOffset)}` +
    `Q${coordinate(length + endHalf, endOffset - endHalf)} ${coordinate(length, lower.at(-1))}` +
    fit(lower, true)
      .reverse()
      .map((curve) => segment(curve, true))
      .join("") +
    `Q${coordinate(-startHalf, startOffset - startHalf)} ${coordinate(-startHalf, startOffset)}` +
    `Q${coordinate(-startHalf, startOffset + startHalf)} ${coordinate(0, top[0])}Z`;
  return {
    path,
    centerline:
      `M${coordinate(0, offsets[0])}` +
      fit(offsets, true)
        .map((curve) => segment(curve))
        .join(""),
    points,
    maxDeviation: amplitude + Math.abs(slope) * span,
    requestedAngleDeg,
    angleDeg,
    limited:
      Math.abs(angleDeg - requestedAngleDeg) > 1e-8 ||
      amplitude < requestedAmplitude,
  };
}
