import { createMathJaxFormula } from "./mathjax-svg-adapter.js";

/** Self-contained geometry shared by canvas preview, PNG and PDF exports. */
export function compileMath(tex, display = false, inkColor = "#29456b", writing = {}) {
  if (typeof tex !== "string" || !tex.trim()) throw new Error("公式内容为空");
  if (tex.length > 4000) throw new Error("单个公式超过 4,000 字符，请拆分公式");
  const color = /^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i.test(inkColor)
    ? inkColor : "#29456b";
  const formula = createMathJaxFormula(tex, display, writing);
  const viewBox = formula.bounds;
  if (viewBox.length !== 4 || !viewBox.every(Number.isFinite))
    throw new Error("无法确定公式尺寸，请改用 aligned 或 matrix 环境");
  const [left, top, rawWidth, rawHeight] = viewBox;
  if (rawWidth <= 0 || rawHeight <= 0 || rawWidth > 1e6 || rawHeight > 1e6)
    throw new Error("公式尺寸异常，请缩短公式");
  const padding = 200;
  const widthEm = (rawWidth + 2 * padding) / 1000;
  const heightEm = (rawHeight + 2 * padding) / 1000;
  const ascentEm = (-top + padding) / 1000;
  const descentEm = (rawHeight + top + padding) / 1000;
  const pixelsPerEm = Math.min(
    96,
    8192 / Math.max(widthEm, heightEm),
    Math.sqrt(16e6 / (widthEm * heightEm)),
  );
  const svg = formula.render({
    viewBox: [left - padding, top - padding, rawWidth + 2 * padding, rawHeight + 2 * padding],
    pixelWidth: Math.max(1, Math.ceil(widthEm * pixelsPerEm)),
    pixelHeight: Math.max(1, Math.ceil(heightEm * pixelsPerEm)),
    inkColor: color,
  });
  return { svg, widthEm, heightEm, ascentEm, descentEm };
}
