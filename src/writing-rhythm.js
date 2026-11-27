// Each paragraph or table cell begins with a fresh posture. Continue through
// inline Markdown styles so a bold word still belongs to the same handwriting.
export function createWritingRhythm(random, strength) {
  const signed = () => random() * 2 - 1;
  const posture = () => ({ reach: signed(), lean: signed(), pressure: signed() });
  let from = posture();
  let to = posture();
  let span = 3 + random() * 3;
  let position = 0;

  return function nextGlyph() {
    if (position >= span) {
      position -= span;
      from = to;
      to = posture();
      span = 3 + random() * 3;
    }
    const t = position / span;
    const blend = t * t * (3 - 2 * t);
    const between = (start, end) => start + (end - start) * blend;
    const reach = between(from.reach, to.reach);
    const lean = between(from.lean, to.lean);
    const pressure = between(from.pressure, to.pressure);
    position += 1;

    // The same reach opens the glyph and the space following it. Keep the
    // independent movement small enough for neighboring letters to share it.
    return {
      sizeScale: 1 + strength * (reach * 0.042 + signed() * 0.016),
      stretchX: 1 + strength * (reach * 0.054 + signed() * 0.016),
      stretchY: 1 + strength * (pressure * 0.013 + signed() * 0.01),
      trackingEm: 0.035 + strength * (reach * 0.028 + signed() * 0.006),
      rotation: strength * (lean * 0.054 + signed() * 0.016),
      opacity: 1 - strength * (0.075 - pressure * 0.055 + signed() * 0.02),
    };
  };
}
