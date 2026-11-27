import { createPenPressure } from "./pen-stroke.js";
import { createRandom } from "./random.js";

const distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
const coordinate = ({ x, y }) => `${Number(x.toFixed(4))} ${Number(y.toFixed(4))}`;
const midpoint = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const offset = (p, dx, dy) => ({ x: p.x + dx, y: p.y + dy });

function direction(a, b) {
  const length = distance(a, b);
  return { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
}

// Unit bisectors don't pull a tangent toward the more densely sampled side.
function tangent(incoming, outgoing) {
  const x = incoming.x + outgoing.x, y = incoming.y + outgoing.y;
  const length = Math.hypot(x, y);
  return length > 1e-8 ? { x: x / length, y: y / length } : outgoing;
}

function cubic(a, c1, c2, b, t) {
  const v = 1 - t, a0 = v ** 3, a1 = 3 * v * v * t, a2 = 3 * v * t * t, a3 = t ** 3;
  return { x: a0 * a.x + a1 * c1.x + a2 * c2.x + a3 * b.x,
    y: a0 * a.y + a1 * c1.y + a2 * c2.y + a3 * b.y };
}

// Only a genuine corner gets a hard change of tangent in the finished ink.
function trace(points, closed, firstCommand = "M") {
  const count = points.length;
  let path = firstCommand + coordinate(closed ? midpoint(points.at(-1), points[0]) : points[0]);
  for (let i = closed ? 0 : 1; i < (closed ? count : count - 1); i++) {
    const current = points[i], middle = midpoint(current, points[(i + 1) % count]);
    path += current.corner
      ? `L${coordinate(current)}L${coordinate(middle)}`
      : `Q${coordinate(current)} ${coordinate(middle)}`;
  }
  return path + (closed ? "Z" : "L" + coordinate(points.at(-1)));
}

function endCap(a, b, tangent, reach) {
  const dx = tangent.x * reach, dy = tangent.y * reach;
  return `Q${coordinate(offset(a, dx, dy))} ${coordinate(offset(midpoint(a, b), dx, dy))}`
    + `Q${coordinate(offset(b, dx, dy))} ${coordinate(b)}`;
}

/** Ink a single pen-down gesture in page units, with a single pressure profile.
 * Corners stay pinned to the recipe. A loop has a continuous cyclic outline
 * with opposite winding on its two sides and no caps at its seam.
 */
export function createPenGesture(knots, {
  width, variation, seed, strokeAmplitude, maxDisplacement, yUp, closed, smooth, corners = [],
}) {
  const n = knots.length;
  const lines = Array.from({ length: closed ? n : n - 1 }, (_, i) => {
    const a = knots[i], b = knots[(i + 1) % n];
    return { direction: direction(a, b), length: distance(a, b) };
  });
  const perimeter = lines.reduce((sum, line) => sum + line.length, 0);
  const incoming = (i) => lines[closed ? (i + n - 1) % n : Math.max(0, i - 1)];
  const outgoing = (i) => lines[closed ? i : Math.min(i, n - 2)];
  const sharp = (i) => !smooth || corners.includes(i);
  const tangents = knots.map((_, i) => tangent(incoming(i).direction, outgoing(i).direction));
  const samples = [];
  let length = 0;
  for (const [i, line] of lines.entries()) {
    const next = (i + 1) % n, a = knots[i], b = knots[next];
    const t1 = sharp(i) ? line.direction : tangents[i];
    const t2 = sharp(next) ? line.direction : tangents[next];
    const h1 = Math.min(line.length / 3, incoming(i).length * 0.6);
    const h2 = Math.min(line.length / 3, outgoing(next).length * 0.6);
    const c1 = offset(a, t1.x * h1, t1.y * h1), c2 = offset(b, -t2.x * h2, -t2.y * h2);
    const count = Math.max(smooth ? 5 : 3, Math.ceil(32 * line.length / perimeter));
    for (let j = 0; j < count; j++) {
      const u = j / count;
      const p = j === 0 ? a : cubic(a, c1, c2, b, u);
      if (samples.length) length += distance(samples.at(-1), p);
      samples.push({ ...p, length, corner: j === 0 && sharp(i),
        envelope: smooth ? 1 : Math.sin(Math.PI * u) ** 2 });
    }
  }
  const end = closed ? knots[0] : knots.at(-1);
  length += distance(samples.at(-1), end);
  if (!closed) samples.push({ ...end, length, envelope: 0 });

  const pressure = createPenPressure({ width, length, variation, seed, closed });
  const random = createRandom(`${seed}|motion`);
  const phase = random() * 2 * Math.PI, phase2 = random() * 2 * Math.PI;
  const amplitude = Math.min(maxDisplacement, width * 0.14 * strokeAmplitude) * variation;
  const axes = (points, i) => {
    const last = points.length - 1, p = points[i];
    const before = closed || i > 0 ? direction(points[(i + last) % points.length], p) : direction(p, points[1]);
    const after = closed || i < last ? direction(p, points[(i + 1) % points.length]) : before;
    return { before, axis: tangent(before, after) };
  };
  const points = samples.map((sample, i) => {
    const t = sample.length / length, { axis } = axes(samples, i);
    const anchored = sample.corner || (!closed && (i === 0 || i === samples.length - 1));
    const envelope = sample.envelope * (closed ? 1 : Math.sin(Math.PI * t) ** 2);
    const motion = anchored ? 0 : amplitude * envelope * (yUp ? -1 : 1)
      * (0.75 * Math.sin(2 * Math.PI * t + phase) + 0.25 * Math.sin(4 * Math.PI * t + phase2));
    return { ...offset(sample, -axis.y * motion, axis.x * motion), t, corner: sample.corner,
      width: pressure(t, (yUp ? -1 : 1) * axis.y) };
  });
  const left = [], right = [];
  for (const [i, p] of points.entries()) {
    const { axis, before } = axes(points, i);
    // A bounded miter preserves deliberate check and arrow tips, including in
    // very narrow font boxes. Inner and outer edges meet at the same station.
    const radius = p.width / (2 * Math.max(0.55, axis.x * before.x + axis.y * before.y));
    left.push({ ...offset(p, -axis.y * radius, axis.x * radius), corner: p.corner });
    right.push({ ...offset(p, axis.y * radius, -axis.x * radius), corner: p.corner });
  }
  let path = trace(left, closed);
  if (closed) {
    path += trace(right.reverse(), true);
    points.push({ ...points[0], t: 1 });
  } else {
    const { axis: start } = axes(points, 0), { axis: finish } = axes(points, points.length - 1);
    path += endCap(left.at(-1), right.at(-1), finish, points.at(-1).width * 0.37)
      + trace(right.toReversed(), false, "L")
      + endCap(right[0], left[0], start, -points[0].width * 0.44) + "Z";
  }
  return { path, centerline: trace(closed ? points.slice(0, -1) : points, closed), points,
    maxDeviation: amplitude, requestedAngleDeg: 0, angleDeg: 0, limited: false };
}
