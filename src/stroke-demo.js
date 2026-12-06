import { createPenStroke, normalizeStrokeOptions } from "./pen-stroke.js";
import { createSymbolStrokes } from "./symbol-strokes.js";
import { layoutDocument, renderPage } from "./handwriting.js";
import { updateRangeFill } from "./ui/state.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const signedAngle = (value) =>
  `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(2)}°`;
const sampleSets = {
  mixed: {
    label: "长短混合",
    lengths: [620, 420, 560, 300, 610, 460, 340, 580],
    widths: [3, 2.5, 4, 3, 2, 4.5, 3.5, 2.5],
  },
  long: {
    label: "长线对照",
    lengths: Array(8).fill(620),
    widths: Array(8).fill(3),
  },
  pressure: {
    label: "粗细对照",
    lengths: Array(8).fill(560),
    widths: [1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5],
  },
};

function svgElement(kind, attributes) {
  const node = document.createElementNS(SVG_NS, kind);
  for (const [key, value] of Object.entries(attributes))
    node.setAttribute(key, String(value));
  return node;
}

/** A view over the same pen-stroke algorithm and settings as the document. */
export function createStrokeDemo({ getOptions, onChange, onResample }) {
  const dialog = document.createElement("dialog");
  dialog.id = "stroke-demo";
  dialog.className = "stroke-demo";
  dialog.setAttribute("aria-labelledby", "stroke-demo-title");
  dialog.setAttribute("aria-describedby", "stroke-demo-description");
  dialog.innerHTML = `
    <div class="stroke-demo-shell">
      <header class="stroke-demo-header"><div><p class="stroke-demo-eyebrow">纸间 · 笔触实验台</p><h2 id="stroke-demo-title">看一笔线条，怎样变得自然</h2><p id="stroke-demo-description">调整参数，实时对照参考线、随机倾角与最终笔迹。</p></div><button type="button" class="icon-button stroke-demo-close" id="close-stroke-demo" aria-label="关闭线条演示" autofocus>×</button></header>
      <div class="stroke-demo-scroll">
        <div class="stroke-demo-controls">
          <div class="stroke-demo-field"><label class="range-label" for="demo-variation"><span>自然扰动</span><output id="demo-variation-value"></output></label><input id="demo-variation" type="range" min="0" max="100" step="1" /></div>
          <div class="stroke-demo-field" id="demo-baseline-field" hidden><label class="range-label" for="demo-baseline-wave"><span>文字上下起伏</span><output id="demo-baseline-wave-value"></output></label><input id="demo-baseline-wave" type="range" min="0" max="100" step="1" /></div>
          <div class="stroke-demo-field"><label class="range-label" for="demo-amplitude"><span>曲线幅度</span><output id="demo-amplitude-value"></output></label><input id="demo-amplitude" type="range" min="0" max="8" step="0.1" /></div>
          <div class="stroke-demo-field"><p class="stroke-demo-label">随机倾角范围</p><div class="angle-bound-controls"><label for="demo-angle-min">下界<div class="angle-input"><input id="demo-angle-min" type="number" min="-15" max="15" step="0.1" aria-describedby="demo-angle-help" /><span>°</span></div></label><span class="angle-separator">至</span><label for="demo-angle-max">上界<div class="angle-input"><input id="demo-angle-max" type="number" min="-15" max="15" step="0.1" aria-describedby="demo-angle-help" /><span>°</span></div></label></div></div>
          <div class="stroke-demo-field"><label class="stroke-demo-label" for="demo-sample-set">样本类型</label><select id="demo-sample-set"><option value="mixed">长短混合</option><option value="long">长线对照</option><option value="pressure">粗细对照</option><option value="symbols">符号逐笔扰动</option><option value="text">文字上下起伏</option></select><button type="button" class="button stroke-demo-resample" id="demo-resample">↻ 重抽 8 笔</button></div>
        </div>
        <div class="stroke-demo-explanation"><p id="demo-angle-help"><strong>正角 +：右端上扬；负角 −：右端下倾。</strong><span>上下界相同即固定角度；曲线幅度为 0 时，仍会取样倾角。</span></p><p>这些自由样本直接使用设置的角度区间。正文与公式连接处、狭窄空间会收紧角度。</p></div>
        <div class="stroke-demo-legend" aria-label="线条图例"><span><i class="legend-reference"></i>0° 参考</span><span><i class="legend-angle"></i>抽样倾角直线</span><span><i class="legend-ink"></i>最终曲线</span></div>
        <p class="stroke-demo-state" id="demo-state" role="status"></p>
        <div class="stroke-demo-samples" id="demo-samples" aria-label="八笔实时线条样本"></div>
      </div>
      <footer class="stroke-demo-footer"><span>与书写设置同步 · 种子 <output id="demo-seed"></output></span><span>相同参数与种子，可重现同一组笔迹。</span></footer>
    </div>`;
  document.body.append(dialog);
  const find = (selector) => dialog.querySelector(selector);
  let drawFrame = null;

  for (let index = 0; index < 8; index++) {
    const card = document.createElement("article");
    card.className = "stroke-demo-card";
    card.innerHTML = `<div class="stroke-demo-card-heading"><h3>第 ${String(index + 1).padStart(2, "0")} 笔</h3><output class="demo-sample-angle"></output></div>`;
    const plot = svgElement("svg", { viewBox: "0 0 760 230", role: "img" });
    card.append(plot);
    find("#demo-samples").append(card);
  }

  function draw() {
    drawFrame = null;
    if (!dialog.open) return;
    const options = getOptions();
    const settings = normalizeStrokeOptions(options);
    const variation = Math.max(0, Math.min(1, Number(options.variation) || 0));
    const symbols = find("#demo-sample-set").value === "symbols";
    const textMode = find("#demo-sample-set").value === "text";
    dialog.classList.toggle("is-text-mode", textMode);
    find("#demo-baseline-field").hidden = !textMode;
    find("#demo-amplitude").closest(".stroke-demo-field").hidden = textMode;
    find("#demo-angle-min").closest(".stroke-demo-field").hidden = textMode;
    find(".stroke-demo-explanation").hidden = textMode;
    find("#stroke-demo-title").textContent = textMode
      ? "看一行文字，怎样自然起伏"
      : "看一笔线条，怎样变得自然";
    find("#stroke-demo-description").textContent = textMode
      ? "沿用当前手写字体与真实排版，虚线标出名义基线。"
      : "调整参数，实时对照参考线、随机倾角与最终笔迹。";
    find("#demo-resample").textContent = textMode
      ? "↻ 换一组起伏"
      : symbols
        ? "↻ 重抽 8 个符号"
        : "↻ 重抽 8 笔";
    find(".stroke-demo-legend").innerHTML = textMode
      ? '<span><i class="legend-reference"></i>名义基线</span><span><i class="legend-ink"></i>起伏后的文字</span>'
      : symbols
        ? '<span><i class="legend-reference"></i>规整笔画</span><span><i class="legend-angle"></i>每笔端点连线</span><span><i class="legend-ink"></i>扰动笔画</span>'
        : '<span><i class="legend-reference"></i>0° 参考</span><span><i class="legend-angle"></i>抽样倾角直线</span><span><i class="legend-ink"></i>最终曲线</span>';
    const sample =
      sampleSets[find("#demo-sample-set").value] || sampleSets.mixed;
    find("#demo-state").textContent =
      variation === 0
        ? "自然扰动为 0%，所有样本保持平直、0°；曲线幅度和倾角区间暂不生效。"
        : `自然扰动 ${Math.round(variation * 100)}% · 幅度 ${settings.strokeAmplitude.toFixed(1)}× · 倾角 ${signedAngle(settings.strokeAngleMin)} 至 ${signedAngle(settings.strokeAngleMax)}。每一笔独立取样。`;
    find("#demo-state").classList.toggle("is-zero", variation === 0);
    if (symbols)
      find("#demo-state").textContent = variation
        ? `自然扰动 ${Math.round(variation * 100)}% · 幅度 ${settings.strokeAmplitude.toFixed(1)}×。各笔独立改变角度、间距、曲线与粗细；标注为每笔施加的附加偏角，狭窄处会收紧。`
        : "自然扰动为 0%，符号恢复规整笔画，关闭夹角、间距与曲线变化。";
    if (textMode)
      find("#demo-state").textContent =
        !variation || !options.baselineWave
          ? "上下起伏已关闭，文字保持平直基线，其他字形设置继续生效。"
          : `上下起伏 ${Math.round(options.baselineWave * 100)}% · 自然扰动 ${Math.round(variation * 100)}%。整行缓慢起伏，邻字连贯过渡；右上角显示实际基线位移范围（像素，负数向上）。`;
    dialog.style.setProperty("--demo-ink", options.inkColor || "#29456b");
    for (const [index, card] of Array.from(
      find("#demo-samples").children,
    ).entries()) {
      card.querySelector("svg").style.display = textMode ? "none" : "block";
      const textCanvas = card.querySelector("canvas");
      if (textCanvas) textCanvas.hidden = !textMode;
      delete card.dataset.textWave;
      delete card.dataset.symbol;
      if (textMode) {
        drawText(card, index, options);
        continue;
      }
      if (symbols) {
        drawSymbol(card, index, options, settings, variation);
        continue;
      }
      card.querySelector("h3").textContent =
        `第 ${String(index + 1).padStart(2, "0")} 笔`;
      delete card.dataset.symbol;
      const length = sample.lengths[index];
      const x1 = (760 - length) / 2;
      const x2 = x1 + length;
      const y = 115;
      const result = createPenStroke({
        ...settings,
        x1,
        y1: y,
        x2,
        y2: y,
        width: sample.widths[index],
        variation,
        seed: `${options.seed}|demo|${find("#demo-sample-set").value}|${index}`,
      });
      const angle = result.angleDeg;
      const rise = (Math.tan((angle * Math.PI) / 180) * length) / 2;
      const plot = card.querySelector("svg");
      // Keep the same units per pixel across amplitudes and samples. The fixed
      // viewport has room for the full ±15° range and the 8× pressure samples.
      plot.setAttribute("viewBox", "0 0 760 230");
      plot.setAttribute(
        "aria-label",
        `第${index + 1}笔，抽样倾角${signedAngle(angle)}，${angle > 0 ? "右端上扬" : angle < 0 ? "右端下倾" : "水平"}`,
      );
      plot.replaceChildren(
        svgElement("line", { x1, y1: y, x2, y2: y, class: "demo-reference" }),
        svgElement("line", {
          x1,
          y1: y + rise,
          x2,
          y2: y - rise,
          class: "demo-angle-reference",
        }),
        svgElement("path", {
          d: result.path,
          class: "demo-final-stroke",
          fill: options.inkColor || "#29456b",
        }),
      );
      const output = card.querySelector(".demo-sample-angle");
      output.textContent = signedAngle(angle);
      output.dataset.angle = String(angle);
      output.dataset.requestedAngle = String(result.requestedAngleDeg);
      output.dataset.direction = angle > 0 ? "up" : angle < 0 ? "down" : "flat";
    }
  }

  function drawText(card, index, options) {
    const examples = [
      "今天的风很轻，字也跟着慢慢起伏。",
      "同一行的高低变化，会在几个字之间连贯过渡。",
      "Handwriting rises and falls across a sentence.",
      "中文与 English 混排，也沿着同一条基线。",
      "山色远，水声近，一笔一画慢慢写。",
      "0123456789  a < b  x = y  每次落笔略有不同。",
      "上扬一点，再缓缓落下，保持自然的行间距离。",
      "相同种子可以复现；换一个种子，就是另一页。",
    ];
    const layout = layoutDocument(examples[index], {
      ...options,
      fontSize: 28,
      lineHeight: 1.8,
      margin: 64,
      paper: "blank",
      seed: `${options.seed}|text-demo:${index}`,
    });
    const glyphs = layout.pages[0].items.filter(
      (item) => item.kind === "glyph" && !item.decoration,
    );
    const nominal = glyphs[0]?.nominalBaseline ?? 92;
    const cropY = nominal - 100;
    const source = renderPage(layout.pages[0], { scale: 2 });
    let canvas = card.querySelector("canvas");
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.className = "demo-text-canvas";
      card.append(canvas);
    }
    canvas.hidden = false;
    canvas.width = 1520;
    canvas.height = 460;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    context.scale(2, 2);
    context.fillStyle = "#fffefb";
    context.fillRect(0, 0, 760, 230);
    context.drawImage(
      source,
      17 * 2,
      cropY * 2,
      760 * 2,
      230 * 2,
      0,
      0,
      760,
      230,
    );
    source.width = source.height = 1;
    context.strokeStyle = "#bac9bc";
    context.lineWidth = 0.7;
    context.setLineDash([4, 5]);
    const baselines = new Set(
      glyphs.map((glyph) => glyph.nominalBaseline).filter(Number.isFinite),
    );
    for (const baseline of baselines) {
      context.beginPath();
      context.moveTo(45, baseline - cropY);
      context.lineTo(714, baseline - cropY);
      context.stroke();
    }
    const offsets = glyphs.map((glyph) => glyph.baselineOffsetY || 0);
    const low = Math.min(...offsets),
      high = Math.max(...offsets);
    const format = (value) => `${value > 0 ? "+" : ""}${value.toFixed(1)}`;
    card.querySelector("h3").textContent =
      `文字样本 ${String(index + 1).padStart(2, "0")}`;
    const output = card.querySelector(".demo-sample-angle");
    output.textContent = `${format(low)} ～ ${format(high)} px`;
    output.dataset.direction = "text";
    output.dataset.minOffset = String(low);
    output.dataset.maxOffset = String(high);
    card.dataset.textWave = "true";
    canvas.setAttribute("role", "img");
    canvas.setAttribute(
      "aria-label",
      `${examples[index]}，基线位移${format(low)}到${format(high)}像素`,
    );
  }

  function drawSymbol(card, index, options, settings, variation) {
    const character = ["<", ">", "=", "≤", "≥", "≡", "≠", "∥"][index];
    const width = character === "∥" ? 90 : 190;
    const height = character === "=" ? 76 : character === "≡" ? 120 : 156;
    const bounds = { x: 380 - width / 2, y: 115 - height / 2, width, height };
    const parameters = {
      ...settings,
      variation,
      seed: `${options.seed}|demo-symbol:${index}`,
      renderPlain: true,
    };
    const result = createSymbolStrokes(character, bounds, parameters);
    const plain = createSymbolStrokes(character, bounds, {
      ...parameters,
      variation: 0,
    });
    const plot = card.querySelector("svg");
    card.dataset.symbol = character;
    card.querySelector("h3").textContent =
      `符号 ${character} · ${result.strokes.length} 笔`;
    plot.setAttribute("viewBox", "0 0 760 230");
    plot.setAttribute(
      "aria-label",
      `${character}，${result.strokes.length}笔分别扰动`,
    );
    const nodes = plain.strokes.map((stroke) =>
      svgElement("path", {
        d: stroke.centerline,
        fill: "none",
        class: "demo-reference",
      }),
    );
    for (const stroke of result.strokes) {
      const start = stroke.points[0],
        end = stroke.points.at(-1);
      nodes.push(
        svgElement("line", {
          x1: start.x,
          y1: start.y,
          x2: end.x,
          y2: end.y,
          class: "demo-angle-reference",
        }),
      );
      nodes.push(
        svgElement("path", {
          d: stroke.path,
          class: "demo-final-stroke",
          fill: options.inkColor || "#29456b",
          opacity: stroke.opacity,
          "data-part": stroke.role,
          "data-angle": stroke.angleDeg,
        }),
      );
    }
    plot.replaceChildren(...nodes);
    const output = card.querySelector(".demo-sample-angle");
    output.textContent = result.strokes
      .map((stroke) => signedAngle(stroke.angleDeg))
      .join(" / ");
    output.dataset.angle = String(result.strokes[0].angleDeg);
    output.dataset.requestedAngle = String(result.strokes[0].requestedAngleDeg);
    output.dataset.direction = "symbol";
  }

  function sync() {
    const options = getOptions();
    const settings = normalizeStrokeOptions(options);
    find("#demo-variation").value = Math.round(options.variation * 100);
    find("#demo-variation-value").textContent =
      `${Math.round(options.variation * 100)}%`;
    updateRangeFill(find("#demo-variation"));
    find("#demo-baseline-wave").value = Math.round(
      (options.baselineWave ?? 0.65) * 100,
    );
    find("#demo-baseline-wave-value").textContent =
      `${Math.round((options.baselineWave ?? 0.65) * 100)}%`;
    updateRangeFill(find("#demo-baseline-wave"));
    find("#demo-amplitude").value = settings.strokeAmplitude;
    find("#demo-amplitude-value").textContent =
      `${settings.strokeAmplitude.toFixed(1)}×`;
    updateRangeFill(find("#demo-amplitude"));
    if (document.activeElement !== find("#demo-angle-min"))
      find("#demo-angle-min").value = settings.strokeAngleMin;
    if (document.activeElement !== find("#demo-angle-max"))
      find("#demo-angle-max").value = settings.strokeAngleMax;
    find("#demo-seed").textContent = String(options.seed);
    if (dialog.open && drawFrame === null)
      drawFrame = requestAnimationFrame(draw);
  }

  function open() {
    if (!dialog.open) dialog.showModal();
    document.body.classList.add("stroke-demo-open");
    const targetHash =
      find("#demo-sample-set").value === "text"
        ? "#text-wave"
        : find("#demo-sample-set").value === "symbols"
          ? "#stroke-symbols"
          : "#stroke-demo";
    if (location.hash !== targetHash) {
      const target = new URL(location.href);
      target.hash = targetHash;
      history.replaceState(history.state, "", target);
    }
    sync();
  }
  find("#close-stroke-demo").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    document.body.classList.remove("stroke-demo-open");
    if (drawFrame !== null) cancelAnimationFrame(drawFrame);
    drawFrame = null;
    if (
      ["#stroke-demo", "#stroke-symbols", "#text-wave"].includes(location.hash)
    ) {
      const target = new URL(location.href);
      target.hash = "";
      history.replaceState(history.state, "", target);
    }
  });
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const bounds = dialog.getBoundingClientRect();
    if (
      event.clientX < bounds.left ||
      event.clientX > bounds.right ||
      event.clientY < bounds.top ||
      event.clientY > bounds.bottom
    )
      dialog.close();
  });
  for (const [id, key, factor] of [
    ["demo-variation", "variation", 100],
    ["demo-baseline-wave", "baselineWave", 100],
    ["demo-amplitude", "strokeAmplitude", 1],
    ["demo-angle-min", "strokeAngleMin", 1],
    ["demo-angle-max", "strokeAngleMax", 1],
  ]) {
    const input = find(`#${id}`);
    input.addEventListener("input", () => {
      if (!input.value || !Number.isFinite(input.valueAsNumber)) return;
      onChange({ [key]: input.valueAsNumber / factor }, key);
    });
    const settleInput = () => {
      input.value = getOptions()[key] * factor;
      sync();
    };
    input.addEventListener("change", settleInput);
    input.addEventListener("blur", settleInput);
  }
  find("#demo-resample").addEventListener("click", onResample);
  find("#demo-sample-set").addEventListener("change", () => {
    open();
    draw();
  });
  window.addEventListener("hashchange", () => {
    if (
      ["#stroke-demo", "#stroke-symbols", "#text-wave"].includes(location.hash)
    ) {
      if (location.hash === "#text-wave")
        find("#demo-sample-set").value = "text";
      else if (location.hash === "#stroke-symbols")
        find("#demo-sample-set").value = "symbols";
      else if (["symbols", "text"].includes(find("#demo-sample-set").value))
        find("#demo-sample-set").value = "mixed";
      open();
    } else if (dialog.open) dialog.close();
  });
  sync();
  if (location.hash === "#stroke-symbols")
    find("#demo-sample-set").value = "symbols";
  if (location.hash === "#text-wave") find("#demo-sample-set").value = "text";
  if (["#stroke-demo", "#stroke-symbols", "#text-wave"].includes(location.hash))
    open();
  return { open, sync, close: () => dialog.close() };
}
