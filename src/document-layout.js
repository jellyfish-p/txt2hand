import { mathKey } from "./math-markdown.js";
import { parseMarkdown } from "./markdown-parser.js";
import { createSymbolStrokes, isStrokeSymbol } from "./symbol-strokes.js";
import { createBaselineWave } from "./baseline-wave.js";
import { createWritingRhythm } from "./writing-rhythm.js";
import { createPenStroke, normalizeStrokeOptions } from "./pen-stroke.js";
import { createRandom } from "./random.js";
import {
  normalizeOptions, createTextMeasurer,
  PAGE_WIDTH, PAGE_HEIGHT, MAX_PAGES, clamp, graphemes,
} from "./handwriting-options.js";

const CLOSING_PUNCTUATION = /^[,.;:!?%\)\]\}，。；：！？、）】》」』…]/u;
const OPENING_PUNCTUATION = /[\(\[\{（【《「『]$/u;

/** Parse Markdown and lay it out through the same block interface as async preparation. */
export function layoutDocument(markdown, options = {}, measureText, mathAssets = new Map()) {
  return layoutBlocks(parseMarkdown(markdown), options, measureText, mathAssets);
}

function makeGroups(glyphs) {
  const groups = [];
  const word = (text) =>
    /[\p{L}\p{N}_'’]/u.test(text) &&
    !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(
      text,
    );
  for (const glyph of glyphs) {
    const previous = groups.at(-1);
    const last = previous?.at(-1);
    if (
      previous &&
      glyph.text !== "\n" &&
      last.text !== "\n" &&
      ((!glyph.math && !last.math && word(glyph.text) && word(last.text)) ||
        (!glyph.math && CLOSING_PUNCTUATION.test(glyph.text)) ||
        (!last.math && OPENING_PUNCTUATION.test(last.text)))
    ) {
      previous.push(glyph);
    } else groups.push([glyph]);
  }
  return groups;
}

function wrapGlyphs(glyphs, width, preserveLeadingWhitespace = false) {
  const lines = [];
  let line = [];
  let used = 0;
  const push = () => {
    lines.push(line);
    line = [];
    used = 0;
  };
  for (const group of makeGroups(glyphs)) {
    if (group.length === 1 && group[0].text === "\n") {
      push();
      continue;
    }
    const groupWidth = group.reduce((sum, glyph) => sum + glyph.advance, 0);
    if (
      line.length &&
      used + groupWidth > width + 0.000001 &&
      groupWidth <= width + 0.000001
    )
      push();
    for (const glyph of group) {
      if (glyph.text === "\n") {
        push();
        continue;
      }
      if (
        !preserveLeadingWhitespace &&
        !line.length &&
        /^\s+$/u.test(glyph.text)
      )
        continue;
      if (line.length && used + glyph.advance > width + 0.000001) push();
      if (
        !preserveLeadingWhitespace &&
        !line.length &&
        /^\s+$/u.test(glyph.text)
      )
        continue;
      line.push(glyph);
      used += glyph.advance;
    }
  }
  if (line.length || !lines.length) push();
  return lines;
}

function blockRuns(block) {
  if (block.type === "table")
    return [block.header, ...block.rows].flat().flatMap((cell) => cell.runs);
  if (block.type === "code") return [{ text: block.text, code: true }];
  return block.runs || [];
}

/**
 * Pure, deterministic typesetting. Optional measureText(text, style) returns a
 * CSS-pixel width (or a TextMetrics object). Each page is independently renderable.
 * Glyph x/y are its baseline anchor; all visual variation is precomputed here.
 * mathAssets is keyed by mathKey(tex, display), with dimensions in em units.
 * Math item x/y are its image's top-left anchor before rotation about its center.
 */
export function layoutBlocks(
  blocks,
  options = {},
  measureText,
  mathAssets = new Map(),
) {
  const settings = normalizeOptions(options);
  const random = createRandom(settings.seed);
  const rhythmRandom = createRandom(`${settings.seed}|body-rhythm`);
  const pages = [];
  const warnings = new Set();
  const base = settings.fontSize;
  const bottom = PAGE_HEIGHT - settings.margin;
  const { measure, inkBounds } = createTextMeasurer(measureText);
  let symbolIndex = 0;
  let page;
  let cursorY;
  let previousTextLine;
  let lineIndex = 0;
  let lastWasList = false;

  for (const block of blocks) {
    const runs = blockRuns(block);
    if (runs.some((run) => run.image))
      warnings.add("图片以文字占位显示；不会下载或嵌入外部图片。");
    if (runs.some((run) => run.htmlOmitted))
      warnings.add("HTML 标签与嵌入内容已省略，仅保留安全的 Markdown 正文。");
  }

  function newPage() {
    if (pages.length >= MAX_PAGES)
      throw new Error("排版超过 100 页，请减小字号或将文稿分成几份。");
    page = {
      width: PAGE_WIDTH,
      height: PAGE_HEIGHT,
      number: pages.length + 1,
      totalPages: 0,
      options: settings,
      items: [],
    };
    pages.push(page);
    cursorY = settings.margin;
    previousTextLine = undefined;
  }
  newPage();

  function ensure(height) {
    if (cursorY + height > bottom && page.items.length) newPage();
  }

  function placeTextLine(metrics, step) {
    const snap = () => {
      if (settings.paper === "blank") return;
      const firstBaseline = settings.margin + base;
      const gridStep = base * settings.lineHeight;
      // Consecutive rows share a grid. A small change in ascenders must not
      // round a whole extra row into a wrapped paragraph or a compact list.
      const previous = previousTextLine?.nextTop === cursorY ? previousTextLine : null;
      const inkTop = previous ? previous.inkBottom + metrics.clearance : cursorY;
      const wanted = previous
        ? Math.max(previous.baseline + previous.step, inkTop + metrics.ascent)
        : cursorY + metrics.baseline;
      const row = Math.max(
        0,
        Math.ceil((wanted - firstBaseline - 0.000001) / gridStep),
      );
      cursorY = firstBaseline + row * gridStep - metrics.baseline;
      metrics.inkTop = Math.max(cursorY, inkTop);
    };
    snap();
    if (cursorY + metrics.required > bottom && page.items.length) {
      newPage();
      snap();
    }
    const baseline = cursorY + metrics.baseline;
    previousTextLine = {
      baseline,
      step,
      nextTop: cursorY + metrics.advance,
      inkBottom: Math.min(baseline + metrics.descent + metrics.waveRoom,
        cursorY + metrics.advance - metrics.clearance),
    };
  }

  function mathUnit(run, fontSize) {
    const asset = mathAssets?.get?.(mathKey(run.tex, Boolean(run.display)));
    const valid =
      asset &&
      !asset.error &&
      asset.widthEm > 0 &&
      asset.heightEm > 0 &&
      Number.isFinite(asset.widthEm) &&
      Number.isFinite(asset.heightEm) &&
      Number.isFinite(asset.ascentEm) &&
      asset.ascentEm >= 0 &&
      Number.isFinite(asset.descentEm) &&
      asset.descentEm >= 0 &&
      Number.isFinite(asset.widthEm * fontSize) &&
      Number.isFinite(
        (asset.heightEm + asset.ascentEm + asset.descentEm) * fontSize,
      ) &&
      (typeof document === "undefined" || asset.image);
    if (!valid) {
      const summary = run.tex.replace(/\s+/g, " ").slice(0, 70);
      warnings.add(
        `公式未能渲染，已保留 LaTeX 原文：${summary}${run.tex.length > 70 ? "…" : ""}`,
      );
      return null;
    }
    const height =
      Math.max(asset.heightEm, asset.ascentEm + asset.descentEm) * fontSize;
    const width = asset.widthEm * fontSize;
    const unit = {
      math: true,
      tex: run.tex,
      text: run.tex,
      display: Boolean(run.display),
      image: asset.image,
      width,
      height,
      ascent: asset.ascentEm * fontSize,
      descent: height - asset.ascentEm * fontSize,
      emSize: fontSize,
      rotation: (((random() - 0.5) * Math.PI) / 150) * settings.variation,
      offsetX: (random() - 0.5) * fontSize * 0.04 * settings.variation,
      offsetY: (random() - 0.5) * fontSize * 0.04 * settings.variation,
    };
    updateMathGeometry(unit);
    return unit;
  }

  function updateMathGeometry(unit) {
    const sine = Math.abs(Math.sin(unit.rotation));
    const cosine = Math.cos(unit.rotation);
    unit.rotationPadX = Math.max(
      0,
      (unit.width * cosine + unit.height * sine - unit.width) / 2,
    );
    unit.rotationPadY = Math.max(
      0,
      (unit.height * cosine + unit.width * sine - unit.height) / 2,
    );
    unit.padX = unit.rotationPadX + Math.abs(unit.offsetX);
    unit.padY = unit.rotationPadY + Math.abs(unit.offsetY);
    unit.sideBearing = unit.emSize * 0.12 + unit.padX;
    unit.advance = unit.width + unit.sideBearing * 2;
  }

  function fitMathUnits(
    units,
    width,
    maxHeight = bottom -
      settings.margin -
      base * settings.lineHeight -
      base * 1.5,
  ) {
    for (const [index, unit] of units.entries()) {
      if (!unit.math) continue;
      // Punctuation attached to a formula must fit on its line as well. Reserve
      // its width before scaling so even a full-width formula keeps its period.
      let attachedWidth = 0;
      for (
        let before = index - 1;
        before >= 0 &&
        !units[before].math &&
        OPENING_PUNCTUATION.test(units[before].text);
        before--
      )
        attachedWidth += units[before].advance;
      for (
        let after = index + 1;
        after < units.length &&
        !units[after].math &&
        CLOSING_PUNCTUATION.test(units[after].text);
        after++
      )
        attachedWidth += units[after].advance;
      const factor = Math.min(
        1,
        Math.max(
          1,
          width -
            attachedWidth -
            unit.emSize * 0.24 -
            Math.abs(unit.offsetX) * 2,
        ) /
          (unit.width + unit.rotationPadX * 2),
        Math.max(1, maxHeight - Math.abs(unit.offsetY) * 2) /
          (unit.height + unit.rotationPadY * 2),
      );
      if (factor >= 1) continue;
      unit.width *= factor;
      unit.height *= factor;
      unit.ascent *= factor;
      unit.descent *= factor;
      updateMathGeometry(unit);
      warnings.add("部分行内公式较宽或较高，已等比缩小以适应当前排版。");
    }
    return units;
  }

  function verticalExtent(unit) {
    if (unit.math)
      return {
        ascent: unit.ascent + unit.rotationPadY,
        descent: unit.descent + unit.rotationPadY,
      };
    const bounds = inkBounds(unit.text, unit) || {
      x: 0,
      y: -unit.fontSize,
      width: unit.width / (unit.stretchX || 1),
      height: unit.fontSize * 1.3,
    };
    const sine = Math.sin(unit.rotation || 0);
    const cosine = Math.cos(unit.rotation || 0);
    const ys = [bounds.x, bounds.x + bounds.width].flatMap((x) =>
      [bounds.y, bounds.y + bounds.height].map(
        (y) =>
          x * (unit.stretchX || 1) * sine + y * (unit.stretchY || 1) * cosine,
      ),
    );
    const guard = unit.symbolStrokes ? unit.fontSize * 0.025 : 0;
    return {
      ascent: Math.max(0, -Math.min(...ys)) + guard,
      descent: Math.max(0, Math.max(...ys)) + guard,
    };
  }

  function horizontalExtent(unit) {
    if (unit.math) return {
      left: unit.sideBearing + unit.offsetX - unit.rotationPadX,
      right: unit.sideBearing + unit.offsetX + unit.width + unit.rotationPadX,
    };
    const bounds = inkBounds(unit.text, unit) || {
      x: 0,
      y: -unit.fontSize,
      width: unit.width / (unit.stretchX || 1),
      height: unit.fontSize * 1.3,
    };
    const sine = Math.sin(unit.rotation || 0);
    const cosine = Math.cos(unit.rotation || 0);
    const xs = [bounds.x, bounds.x + bounds.width].flatMap((x) =>
      [bounds.y, bounds.y + bounds.height].map((y) =>
        x * (unit.stretchX || 1) * cosine - y * (unit.stretchY || 1) * sine,
      ),
    );
    const guard = unit.symbolStrokes ? unit.fontSize * 0.025 : 0;
    return {
      left: Math.min(...xs) + (unit.offsetX || 0) - guard,
      right: Math.max(...xs) + (unit.offsetX || 0) + guard,
    };
  }

  // Font advances alone do not contain italic overhang, rotation or handwritten
  // symbols. Give each table unit a complete ink envelope before wrapping it.
  function containCellInk(units) {
    return units.map((unit) => {
      if (unit.text === "\n") return unit;
      const ink = horizontalExtent(unit);
      const insetX = Math.max(0, -ink.left);
      return {
        ...unit,
        insetX,
        advance: Math.max(unit.advance + insetX, ink.right + insetX),
      };
    });
  }

  function symbolStrokesFor(text, style, width, seed) {
    if (!settings.variation || style.code || !isStrokeSymbol(text)) return;
    const size = style.fontSize;
    const dot = "·⋅•◦".includes(text);
    const fallbackHeight = size * (dot ? 0.18 : text === "=" ? 0.24 : text === "−" ? 0.055 : 0.6);
    const bounds = inkBounds(text, style) || {
      x: dot ? (width - fallbackHeight) / 2 : 0,
      y: -size * 0.32 - fallbackHeight / 2,
      width: dot ? fallbackHeight : width,
      height: fallbackHeight,
    };
    return createSymbolStrokes(text, bounds, { ...settings, seed })?.strokes.map(
      ({ path, opacity, role, angleDeg }) => ({ path, opacity, role, angleDeg }),
    );
  }

  function lineMetrics(units, fontSize, step) {
    const extents = units.map((unit) => {
      const extent = verticalExtent(unit);
      const padding = unit.math ? fontSize * 0.12 : 0;
      return {
        ascent: extent.ascent + padding,
        descent: extent.descent + padding,
      };
    });
    const ascent = Math.max(
      fontSize * 0.82,
      ...extents.map((ink) => ink.ascent),
    );
    const descent = Math.max(
      fontSize * 0.3,
      ...extents.map((ink) => ink.descent),
    );
    const clearance = fontSize * 0.08;
    const room = Math.max(0, (step - ascent - descent - clearance) / 2);
    // Reserve a stable envelope independently of baselineWave. Changing this
    // slider never changes wrapping, pagination, or other glyph random values.
    // Tight leading keeps a smaller wave; tall inline formulas gain real space.
    const waveRoom = Math.min(
      fontSize * 0.48 * settings.variation,
      Math.max(room, fontSize * 0.1 * settings.variation),
    );
    const baseline = Math.max(fontSize, ascent + waveRoom);
    const advance = Math.max(step, baseline + descent + waveRoom + clearance);
    return {
      baseline,
      advance,
      required: Math.max(advance, fontSize * 1.55),
      ascent,
      descent,
      clearance,
      waveRoom,
    };
  }

  function prepare(runs, fontSize, inherited = {}) {
    const nextGlyph = createWritingRhythm(rhythmRandom, settings.variation);
    return runs.flatMap((originalRun) => {
      let run = originalRun;
      if (run.math) {
        const formula = mathUnit(run, fontSize);
        if (formula) return [formula];
        // A missing or invalid asset still leaves the complete TeX legible.
        run = { ...run, math: false, text: run.tex, code: true };
      }
      return graphemes(run.text.replace(/\t/g, "    ")).map((text) => {
        const motion = nextGlyph();
        const style = {
          ...inherited,
          ...run,
          fontFamily: settings.fontFamily,
          fontSize: fontSize * (run.code || inherited.code ? 0.89 : 1) * motion.sizeScale,
        };
        delete style.text;
        const naturalWidth = text === "\n" ? 0 : measure(text, style);
        const width = naturalWidth * motion.stretchX;
        const symbolStrokes = symbolStrokesFor(text, style, naturalWidth,
          `${settings.seed}|body-symbol:${symbolIndex++}`);
        return {
          text,
          ...style,
          width,
          ...(symbolStrokes ? { symbolStrokes } : {}),
          advance: width + fontSize * motion.trackingEm,
          stretchX: motion.stretchX,
          stretchY: motion.stretchY,
          rotation: motion.rotation,
          offsetY: (random() - 0.5) * fontSize * 0.12 * settings.variation,
          offsetX: (random() - 0.5) * fontSize * 0.025 * settings.variation,
          opacity: motion.opacity,
        };
      });
    });
  }

  function emitLine(
    glyphs,
    x,
    top,
    fontSize,
    width,
    extra = {},
    metrics = lineMetrics(glyphs, fontSize, fontSize * settings.lineHeight),
  ) {
    const lineWidth = glyphs.reduce((sum, glyph) => sum + glyph.advance, 0);
    let advance = 0;
    const nominalBaseline = top + metrics.baseline;
    const amplitude = metrics.waveRoom * settings.baselineWave;
    const wave = createBaselineWave({
      seed: `${settings.seed}|baseline:${lineIndex}`,
      fontSize,
      width: Math.max(fontSize, lineWidth),
      amplitude,
    });
    const offsetAt = (position, unit) => {
      const noiseScale =
        fontSize * (unit.math ? 0.02 : 0.06) * settings.variation;
      const noise = noiseScale
        ? clamp((unit.offsetY || 0) / noiseScale, -1, 1)
        : 0;
      const requested =
        wave.sample(position - x) * 0.93 + noise * amplitude * 0.07;
      const extent = verticalExtent(unit);
      const minimum =
        Math.max(settings.margin, metrics.inkTop ?? top) + extent.ascent - nominalBaseline;
      const maximum =
        Math.min(bottom, top + metrics.advance - metrics.clearance) -
        extent.descent -
        nominalBaseline;
      return clamp(requested, Math.min(0, minimum), Math.max(0, maximum));
    };
    for (const glyph of glyphs) {
      if (glyph.math) {
        const mathX = x + advance + (glyph.insetX || 0) + glyph.sideBearing + glyph.offsetX;
        const baselineOffsetY = offsetAt(mathX + glyph.width / 2, glyph);
        const mathY = nominalBaseline + baselineOffsetY - glyph.ascent;
        page.items.push({
          kind: "math",
          tex: glyph.tex,
          text: glyph.tex,
          display: false,
          image: glyph.image,
          x: mathX,
          y: mathY,
          width: glyph.width,
          height: glyph.height,
          rotation: glyph.rotation,
          baseline: nominalBaseline + baselineOffsetY,
          nominalBaseline,
          baselineOffsetY,
          line: lineIndex,
          ...extra,
        });
        advance += glyph.advance;
        continue;
      }
      const baselineOffsetY = offsetAt(x + advance + glyph.width / 2, glyph);
      page.items.push({
        ...glyph,
        kind: "glyph",
        x: x + advance + (glyph.insetX || 0) + glyph.offsetX,
        y: nominalBaseline + baselineOffsetY,
        offsetY: baselineOffsetY,
        nominalBaseline,
        baselineOffsetY,
        color: settings.inkColor,
        line: lineIndex,
        ...extra,
      });
      advance += glyph.advance;
    }
    lineIndex += 1;
    return { lineWidth, nominalBaseline, offsetAt };
  }

  function quoteLine(block, top, height) {
    const depth = Math.min(block.quoteDepth, 5);
    const indent = Math.min(
      depth * base * 0.75,
      (PAGE_WIDTH - settings.margin * 2) * 0.18,
    );
    for (let level = 0; level < depth; level += 1) {
      const x = settings.margin + (level * indent) / depth;
      page.items.push({
        kind: "line",
        x1: x,
        x2: x,
        y1: top,
        y2: Math.min(top + height, bottom),
        color: settings.inkColor,
        opacity: 0.27,
        lineWidth: 2,
      });
    }
  }

  function textBlock(block, { containInk = false } = {}) {
    const headingScale = [1, 1.55, 1.3, 1.13, 1.04, 1, 1];
    const fontSize =
      base *
      (block.type === "heading" ? headingScale[clamp(block.level, 1, 6)] : 1);
    const step =
      fontSize *
      (block.type === "heading"
        ? Math.min(settings.lineHeight, 1.65)
        : settings.lineHeight);
    const contentWidth = PAGE_WIDTH - settings.margin * 2;
    const quoteIndent = Math.min(
      block.quoteDepth * base * 0.75,
      contentWidth * 0.18,
    );
    const marker =
      block.type === "list-item"
        ? block.checked === null
          ? block.ordered
            ? `${block.number}.`
            : "•"
          : block.checked
            ? "☑"
            : "☐"
        : "";
    const markerSize = base * 0.9;
    const markerWidth = marker
      ? measure(marker, {
          fontSize: markerSize,
          fontFamily: settings.fontFamily,
        })
      : 0;
    const listIndent = Math.min(
      Math.max(
        block.depth * base * 0.95,
        markerWidth + (marker ? base * 0.25 : 0),
      ),
      contentWidth * 0.32,
    );
    const guard = fontSize * 0.22;
    const x = settings.margin + quoteIndent + listIndent + guard;
    const width = PAGE_WIDTH - settings.margin - guard - x;
    const prepared = prepare(block.runs || [], fontSize, {
      bold: block.type === "heading",
    });
    // Expanded table cells keep the same ink guarantees after leaving the grid.
    // Ordinary prose retains its existing spacing and wrapping behavior.
    const lines = wrapGlyphs(
      fitMathUnits(
        containInk ? containCellInk(prepared) : prepared,
        width,
      ),
      width,
    );
    if (block.type === "heading") {
      if (page.items.length) cursorY += base * 0.32;
      ensure(Math.min(lines.length + 1, 3) * step);
    } else if (lastWasList && block.type !== "list-item")
      cursorY += base * 0.25;
    lines.forEach((glyphs, index) => {
      const metrics = lineMetrics(glyphs, fontSize, step);
      placeTextLine(metrics, step);
      quoteLine(block, cursorY, metrics.advance);
      if (block.type === "heading") {
        // A large heading can span several ruled rows; clear only the rows that
        // would pass through its ink, retaining the line it rests on.
        const inkHeight = Math.max(
          fontSize * 1.06,
          metrics.ascent + metrics.waveRoom,
        );
        page.items.push({
          kind: "rect",
          x: x - guard,
          y: cursorY + metrics.baseline - inkHeight,
          width: width + guard * 2,
          height: inkHeight + base * 0.07,
          fill: "#fffefb",
          opacity: 1,
        });
      }
      let markerItem;
      if (block.type === "list-item" && index === 0) {
        markerItem = {
          kind: "glyph",
          text: marker,
          x: x - markerWidth - base * 0.2,
          y: cursorY + metrics.baseline,
          fontSize: markerSize,
          fontFamily: settings.fontFamily,
          rotation: 0,
          color: settings.inkColor,
          opacity: 0.86,
          width: markerWidth,
          decoration: true,
          line: lineIndex,
        };
        const strokes = symbolStrokesFor(marker, markerItem, markerWidth,
          `${settings.seed}|list-marker:${lineIndex}`);
        if (strokes) markerItem.symbolStrokes = strokes;
        page.items.push(markerItem);
      }
      const baseline = emitLine(
        glyphs,
        x,
        cursorY,
        fontSize,
        width,
        {},
        metrics,
      );
      if (markerItem) {
        markerItem.nominalBaseline = baseline.nominalBaseline;
        markerItem.baselineOffsetY = baseline.offsetAt(
          markerItem.x + markerWidth / 2,
          markerItem,
        );
        markerItem.y = baseline.nominalBaseline + markerItem.baselineOffsetY;
      }
      cursorY += metrics.advance;
    });
    cursorY +=
      base *
      (block.type === "heading"
        ? 0.32
        : block.type === "list-item"
          ? settings.paper === "blank"
            ? 0.12
            : 0
          : 0.48);
    lastWasList = block.type === "list-item";
  }

  function displayMathBlock(block) {
    const formula = mathUnit(block, base);
    if (!formula) {
      textBlock({
        ...block,
        type: "paragraph",
        runs: [{ text: block.tex, code: true }],
      });
      return;
    }
    const x =
      settings.margin +
      Math.min(
        block.quoteDepth * base * 0.75 + block.depth * base * 0.95,
        (PAGE_WIDTH - settings.margin * 2) * 0.45,
      );
    const width = PAGE_WIDTH - settings.margin - x;
    const padding = base * 0.6;
    const availableHeight = bottom - settings.margin - padding * 2;
    const widthFactor =
      (width - padding * 2 - Math.abs(formula.offsetX) * 2) /
      (formula.width + formula.rotationPadX * 2);
    const heightFactor =
      (availableHeight - Math.abs(formula.offsetY) * 2) /
      (formula.height + formula.rotationPadY * 2);
    const factor = Math.min(1, widthFactor, heightFactor);
    if (heightFactor < 1 && heightFactor <= widthFactor)
      warnings.add("部分独立公式过高，已等比缩小以完整放入一页。");
    else if (widthFactor < 1)
      warnings.add("部分独立公式较宽，已等比缩小以适应页宽。");
    formula.width *= factor;
    formula.height *= factor;
    updateMathGeometry(formula);
    const mathWidth = formula.width;
    const mathHeight = formula.height;
    const height = mathHeight + formula.padY * 2 + padding * 2;
    if (page.items.length) cursorY += base * 0.15;
    ensure(height);
    quoteLine(block, cursorY, height);
    page.items.push({
      kind: "math",
      tex: block.tex,
      text: block.tex,
      display: true,
      image: formula.image,
      x: x + (width - mathWidth) / 2 + formula.offsetX,
      y: cursorY + padding + formula.padY + formula.offsetY,
      width: mathWidth,
      height: mathHeight,
      rotation: formula.rotation,
      line: lineIndex,
    });
    lineIndex += 1;
    cursorY += height + base * 0.45;
    lastWasList = false;
  }

  function codeBlock(block) {
    const padding = base * 0.5;
    const guard = base * 0.15;
    const x =
      settings.margin +
      Math.min(
        block.quoteDepth * base * 0.75 + block.depth * base * 0.95,
        (PAGE_WIDTH - settings.margin * 2) * 0.45,
      );
    const width = PAGE_WIDTH - settings.margin - x;
    const fontSize = base * 0.9;
    const step = fontSize * 1.65;
    const lines = wrapGlyphs(
      prepare([{ text: block.text, code: true }], fontSize),
      width - 2 * (padding + guard),
      true,
    );
    for (const line of lines) {
      const metrics = lineMetrics(line, fontSize, step);
      ensure(metrics.advance + padding * 2);
      quoteLine(block, cursorY, metrics.advance + padding * 0.5);
      page.items.push({
        kind: "rect",
        x,
        y: cursorY,
        width,
        height: metrics.advance + padding * 0.5,
        fill: "#fffefb",
        opacity: 1,
      });
      page.items.push({
        kind: "rect",
        x,
        y: cursorY,
        width,
        height: metrics.advance + padding * 0.5,
        fill: settings.inkColor,
        opacity: 0.035,
      });
      emitLine(
        line,
        x + padding + guard,
        cursorY + padding * 0.18,
        fontSize,
        width - padding * 2,
        {},
        metrics,
      );
      cursorY += metrics.advance + padding * 0.5;
    }
    cursorY += base * 0.5;
    lastWasList = false;
  }

  function tableBlock(block) {
    const columns = block.header.length;
    if (!columns) return;
    const x =
      settings.margin +
      Math.min(
        block.quoteDepth * base * 0.75 + block.depth * base * 0.95,
        (PAGE_WIDTH - settings.margin * 2) * 0.45,
      );
    const width = PAGE_WIDTH - settings.margin - x;
    function expandRows() {
      warnings.add("较宽的表格已按行展开，确保每个单元格都可阅读。");
      for (const row of block.rows) {
        row.forEach((cell, index) =>
          textBlock({
            ...block,
            type: "paragraph",
            runs: [
              ...(block.header[index]?.runs?.length
                ? block.header[index].runs.map((run) => ({ ...run, bold: true }))
                : [{ text: `第 ${index + 1} 列`, bold: true }]),
              { text: "：", bold: true },
              ...cell.runs,
            ],
          }, { containInk: true }),
        );
      }
      if (!block.rows.length)
        textBlock({
          ...block,
          type: "paragraph",
          runs: block.header.flatMap((cell, index) => [
            ...(index ? [{ text: " ｜ ", bold: true }] : []),
            ...cell.runs.map((run) => ({ ...run, bold: true })),
          ]),
        }, { containInk: true });
      return;
    }
    if (columns > 8) return expandRows();
    const fontSize = base * 0.83;
    const step = fontSize * 1.65;
    const padding = base * 0.35;
    const guard = fontSize * 0.13;
    const borderOpacity = 0.46;
    const rows = [block.header, ...block.rows];
    const preparedRows = rows.map((row, rowIndex) =>
      Array.from({ length: columns }, (_, index) => containCellInk(
        prepare(row[index]?.runs || [], fontSize, { bold: rowIndex === 0 }),
      )),
    );
    // Use the ink actually laid out, including formula geometry and overhangs.
    // TeX spelling has no bearing on the width its equation needs on paper.
    const cellInsets = 2 * (padding + guard);
    const columnSizes = block.header.map((_, index) => {
      let widestUnit = 1;
      let longestLine = 1;
      for (const row of preparedRows) {
        let line = 0;
        for (const unit of row[index]) {
          if (unit.text === "\n") {
            line = 0;
            continue;
          }
          line += unit.advance;
          widestUnit = Math.max(widestUnit, unit.advance);
          longestLine = Math.max(longestLine, line);
        }
      }
      return {
        minimum: widestUnit + cellInsets,
        preferred: longestLine + cellInsets,
        weight: Math.sqrt(clamp(longestLine / fontSize, 4, 30)),
      };
    });
    const minimums = columnSizes.map((size) => size.minimum);
    const minimumTotal = minimums.reduce((sum, value) => sum + value, 0);
    if (minimumTotal > width + 0.000001) return expandRows();
    const totalWeight = columnSizes.reduce((sum, size) => sum + size.weight, 0);
    let remaining = width - minimumTotal;
    let remainingWeight = totalWeight;
    const allocated = [...minimums];
    // Fill the easiest-to-fit columns first. Once a column needs no more
    // space, its unused share can prevent an unnecessary wrap in its neighbor.
    const byNeed = columnSizes.map((size, index) => ({
      index, need: size.preferred - size.minimum, weight: size.weight,
    })).sort((a, b) => a.need / a.weight - b.need / b.weight);
    for (const { index, need, weight } of byNeed) {
      const extra = Math.min(need, remaining * weight / remainingWeight);
      allocated[index] += extra;
      remaining -= extra;
      remainingWeight -= weight;
    }
    // If all cells fit unwrapped, share the spare space across the table.
    const widths = allocated.map((size, index) =>
      size + remaining * columnSizes[index].weight / totalWeight,
    );
    for (const [rowIndex, row] of rows.entries()) {
      const cells = Array.from({ length: columns }, (_, index) =>
        wrapGlyphs(
          fitMathUnits(
            preparedRows[rowIndex][index],
            widths[index] - padding * 2 - guard * 2,
            bottom - settings.margin - padding * 2 - fontSize * 1.5,
          ),
          widths[index] - padding * 2 - guard * 2,
        ),
      );
      const lineCount = Math.max(...cells.map((lines) => lines.length));
      const bands = Array.from({ length: lineCount }, (_, line) =>
        lineMetrics(
          cells.flatMap((lines) => lines[line] || []),
          fontSize,
          step,
        ),
      );
      let offset = 0;
      while (offset < lineCount) {
        ensure(bands[offset].advance + padding * 2);
        let count = 0;
        let height = padding * 2;
        const bandTops = [];
        while (offset + count < lineCount) {
          const band = bands[offset + count];
          if (count && cursorY + height + band.advance > bottom) break;
          bandTops.push(height - padding * 2);
          height += band.advance;
          count += 1;
        }
        const top = cursorY;
        page.items.push({
          kind: "rect",
          x,
          y: top,
          width,
          height,
          fill: "#fffefb",
          opacity: 1,
        });
        if (rowIndex === 0)
          page.items.push({
            kind: "rect",
            x,
            y: top,
            width,
            height,
            fill: settings.inkColor,
            opacity: 0.045,
          });
        let cellX = x;
        cells.forEach((lines, index) => {
          page.items.push({
            kind: "line",
            x1: cellX,
            x2: cellX,
            y1: top,
            y2: top + height,
            lineWidth: 0.8,
            opacity: borderOpacity,
            color: settings.inkColor,
          });
          for (
            let line = offset;
            line < Math.min(offset + count, lines.length);
            line += 1
          ) {
            const glyphs = lines[line];
            const inkWidth = glyphs.reduce(
              (sum, glyph) => sum + glyph.advance,
              0,
            );
            const innerWidth = widths[index] - padding * 2 - guard * 2;
            const align = block.align[index];
            const alignX =
              align === "right"
                ? innerWidth - inkWidth
                : align === "center"
                  ? (innerWidth - inkWidth) / 2
                  : 0;
            emitLine(
              glyphs,
              cellX + padding + guard + Math.max(0, alignX),
              top + padding + bandTops[line - offset],
              fontSize,
              innerWidth,
              {},
              bands[line],
            );
          }
          cellX += widths[index];
        });
        page.items.push({
          kind: "line",
          x1: x + width,
          x2: x + width,
          y1: top,
          y2: top + height,
          lineWidth: 0.8,
          opacity: borderOpacity,
          color: settings.inkColor,
        });
        for (const y of [top, top + height])
          page.items.push({
            kind: "line",
            x1: x,
            x2: x + width,
            y1: y,
            y2: y,
            lineWidth: 0.8,
            opacity: borderOpacity,
            color: settings.inkColor,
          });
        cursorY += height;
        offset += count;
        if (offset < lineCount) newPage();
      }
    }
    cursorY += base * 0.6;
    lastWasList = false;
  }

  for (const [blockIndex, block] of blocks.entries()) {
    if (block.type === "math") displayMathBlock(block);
    else if (block.type === "code") codeBlock(block);
    else if (block.type === "table") tableBlock(block);
    else if (block.type === "hr") {
      const x =
        settings.margin +
        Math.min(
          block.quoteDepth * base * 0.75,
          (PAGE_WIDTH - settings.margin * 2) * 0.18,
        );
      const maxAngle = Math.max(
        Math.abs(settings.strokeAngleMin),
        Math.abs(settings.strokeAngleMax),
      );
      const motion = settings.variation
        ? (Math.tan((maxAngle * Math.PI) / 180) *
            (PAGE_WIDTH - settings.margin - x)) /
            2 +
          base * 0.23 * settings.strokeAmplitude * settings.variation
        : 0;
      const height = Math.max(base * 1.6, motion * 2 + base * 0.6);
      ensure(height);
      page.items.push({
        kind: "line",
        x1: x,
        x2: PAGE_WIDTH - settings.margin,
        y1: cursorY + height / 2,
        y2: cursorY + height / 2,
        penStyle: "divider",
        penSeed: `divider:${blockIndex}`,
        lineWidth: 1,
        opacity: 0.4,
        color: settings.inkColor,
      });
      cursorY += height;
      lastWasList = false;
    } else textBlock(block);
  }
  for (const current of pages) {
    current.totalPages = pages.length;
    const footerRandom = createRandom(`${settings.seed}|footer:${current.number}`);
    const footer = graphemes(`${current.number} / ${pages.length}`).map((text, index) => {
      const style = {
        fontFamily: settings.fontFamily,
        fontSize: 11 * (1 + (footerRandom() - 0.5) * 0.035 * settings.variation),
      };
      const width = measure(text, style);
      const strokes = symbolStrokesFor(text, style, width,
        `${settings.seed}|footer-symbol:${current.number}:${index}`);
      return {
        ...style, text, width, color: "#83929a",
        rotation: (footerRandom() - 0.5) * 0.025 * settings.variation,
        y: current.height - 27 + (footerRandom() - 0.5) * 0.5 * settings.variation,
        opacity: 1 - footerRandom() * 0.12 * settings.variation,
        ...(strokes ? { symbolStrokes: strokes } : {}),
      };
    });
    let footerX = (current.width - footer.reduce((sum, item) => sum + item.width, 0)) / 2;
    current.footer = footer.map((item) => {
      const glyph = { ...item, x: footerX };
      footerX += item.width;
      return glyph;
    });
    // Keep the last copy of shared ink so both row backgrounds are already
    // painted. Otherwise the lower cell can erase the downward curve of a join.
    const lines = new Set();
    current.items = current.items.reverse().filter((item) => {
      if (item.kind !== "line") return true;
      const key = [item.x1, item.y1, item.x2, item.y2, item.lineWidth,
        item.opacity, item.color, item.penStyle].join("|");
      if (lines.has(key)) return false;
      lines.add(key);
      return true;
    }).reverse();
    // Geometry is generated once in page units. Preview and exports only scale
    // this same path; drawing never consumes randomness or depends on DPI.
    if (settings.variation)
      for (const item of current.items) {
        if (item.kind === "line") {
          const divider = item.penStyle === "divider";
          const stroke = createPenStroke({
            ...item,
            ...normalizeStrokeOptions(settings),
            width: item.lineWidth || 1,
            variation: settings.variation,
            seed: `${settings.seed}|line|${item.penSeed ?? `${current.number}|${item.x1},${item.y1},${item.x2},${item.y2}`}`,
            maxDeviation: divider
              ? base * 0.23
              : Math.min(base * 0.12, (item.lineWidth || 1) * 2),
            maxDisplacement: divider
              ? undefined
              : Math.min(base * 0.2, (item.lineWidth || 1) * 6),
            pinStart: !divider,
            pinEnd: !divider,
          });
          item.penPath = stroke.path;
          item.penAngle = stroke.angleDeg;
        } else if (item.kind === "glyph" && (item.strike || item.link)) {
          const y = item.strike ? -item.fontSize * 0.32 : item.fontSize * 0.13;
          item.decorationPath = createPenStroke({
            ...normalizeStrokeOptions(settings),
            x1: 0,
            y1: y,
            x2: item.width / (item.stretchX || 1),
            y2: y,
            width: Math.max(0.7, item.fontSize * 0.035),
            variation: settings.variation,
            maxDisplacement: item.fontSize * 0.055,
            seed: `${settings.seed}|decoration|${current.number}|${item.x},${item.nominalBaseline ?? item.y}`,
            pinStart: true,
            pinEnd: true,
          }).path;
        }
      }
  }
  const text = blocks
    .map((block) =>
      block.type === "table"
        ? [block.header, ...block.rows]
            .map((row) => row.map((cell) => cell.text).join("\t"))
            .join("\n")
        : block.text || "",
    )
    .join("\n");
  return {
    width: PAGE_WIDTH,
    height: PAGE_HEIGHT,
    pages,
    pageCount: pages.length,
    characterCount: Array.from(text.replace(/\s/gu, "")).length,
    plainText: text,
    warnings: [...warnings],
    options: settings,
  };
}

