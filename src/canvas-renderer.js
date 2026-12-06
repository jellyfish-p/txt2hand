import { normalizeOptions, fontString } from "./handwriting-options.js";
import { createFallbackTextPainter } from "./fallback-handwriting.js";

function drawGlyph(context, item, settings, paintFallback) {
  context.translate(item.x, item.y);
  context.rotate(item.rotation || 0);
  context.scale(item.stretchX || 1, item.stretchY || 1);
  context.font = fontString(item);
  context.fillStyle = item.color || settings.inkColor;
  if (item.symbolStrokes) {
    const opacity = context.globalAlpha;
    for (const stroke of item.symbolStrokes) {
      context.globalAlpha = opacity * stroke.opacity;
      context.fill(new Path2D(stroke.path));
    }
    context.globalAlpha = opacity;
  } else if (!paintFallback(context, item)) context.fillText(item.text, 0, 0);
  if (item.strike || item.link) {
    context.globalAlpha *= 0.55;
    if (item.decorationPath) context.fill(new Path2D(item.decorationPath));
    else {
      context.beginPath();
      context.strokeStyle = item.color || settings.inkColor;
      context.lineWidth = Math.max(0.7, item.fontSize * 0.035);
      const y = item.strike ? -item.fontSize * 0.32 : item.fontSize * 0.13;
      context.moveTo(0, y);
      context.lineTo(item.width / (item.stretchX || 1), y);
      context.stroke();
    }
  }
}

function drawPaper(context, page, settings, paintFallback) {
  context.fillStyle = "#fffefb";
  context.fillRect(0, 0, page.width, page.height);
  const step = settings.fontSize * settings.lineHeight;
  if (settings.paper !== "blank") {
    context.strokeStyle = settings.paper === "grid" ? "#c9d8df" : "#c5d6df";
    context.globalAlpha = settings.paper === "grid" ? 0.55 : 0.62;
    context.lineWidth = 0.65;
    context.beginPath();
    const startY = settings.margin + settings.fontSize * 1.14;
    for (let y = startY; y <= page.height - settings.margin; y += step) {
      context.moveTo(settings.margin - 14, y);
      context.lineTo(page.width - settings.margin + 14, y);
    }
    if (settings.paper === "grid") {
      for (
        let x = settings.margin - 14;
        x <= page.width - settings.margin + 14;
        x += step
      ) {
        context.moveTo(x, startY - step);
        context.lineTo(x, page.height - settings.margin);
      }
    }
    context.stroke();
    context.globalAlpha = 1;
  }
  // Small page numbers remain inside the print area without competing with ink.
  if (page.footer) {
    for (const item of page.footer) {
      context.save();
      context.globalAlpha = item.opacity ?? 1;
      drawGlyph(context, item, settings, paintFallback);
      context.restore();
    }
  } else {
    context.fillStyle = "#83929a";
    context.font = fontString({ ...settings, fontSize: 11 });
    context.textAlign = "center";
    context.fillText(`${page.number} / ${page.totalPages || 1}`, page.width / 2, page.height - 27);
    context.textAlign = "left";
  }
}

/** Render one previously laid-out page. A scale override never changes layout. */
export function renderPage(pageLayout, options = {}) {
  if (typeof document === "undefined")
    throw new Error("手写图片需要在浏览器中生成。");
  if (!pageLayout || !Array.isArray(pageLayout.items))
    throw new Error("页面排版数据无效。");
  const settings = normalizeOptions({ ...pageLayout.options, ...options });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(pageLayout.width * settings.scale);
  canvas.height = Math.round(pageLayout.height * settings.scale);
  // Every page is read back for preview/export. Keep a stable software-backed
  // surface so GPU/CPU switching does not change alpha-rounding between runs.
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context)
    throw new Error("浏览器无法创建 Canvas，请尝试更新浏览器后重试。");
  context.scale(settings.scale, settings.scale);
  context.textBaseline = "alphabetic";
  const paintFallback = createFallbackTextPainter(settings);
  drawPaper(context, pageLayout, settings, paintFallback);
  for (const item of pageLayout.items) {
    context.save();
    context.globalAlpha = item.opacity ?? 1;
    if (item.kind === "glyph") {
      drawGlyph(context, item, settings, paintFallback);
    } else if (item.kind === "math") {
      context.translate(item.x + item.width / 2, item.y + item.height / 2);
      context.rotate(item.rotation || 0);
      context.drawImage(
        item.image,
        -item.width / 2,
        -item.height / 2,
        item.width,
        item.height,
      );
    } else if (item.kind === "line") {
      if (item.penPath) {
        context.fillStyle = item.color || settings.inkColor;
        context.fill(new Path2D(item.penPath));
      } else {
        context.strokeStyle = item.color || settings.inkColor;
        context.lineWidth = item.lineWidth || 1;
        context.beginPath();
        context.moveTo(item.x1, item.y1);
        context.lineTo(item.x2, item.y2);
        context.stroke();
      }
    } else if (item.kind === "rect") {
      context.fillStyle = item.fill || settings.inkColor;
      context.fillRect(item.x, item.y, item.width, item.height);
    }
    context.restore();
  }
  return canvas;
}

