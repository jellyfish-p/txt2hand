import "./style.css";
import {
  DEFAULT_OPTIONS,
  renderPage,
} from "./handwriting.js";
import { prepareDocument } from "./document-preparation.js";
import { createPreviewTask } from "./preview-task.js";
import { isAbortError } from "./abort.js";
import { SAMPLE_MARKDOWN, MATH_SAMPLE_MARKDOWN } from "./sample.js";
import { BUNDLED_FONTS, FALLBACK_FONT_FAMILY } from "./fonts.js";
import { normalizeStrokeOptions, STROKE_DEFAULTS } from "./pen-stroke.js";
import { createStrokeDemo } from "./stroke-demo.js";

const STORAGE_KEY = "txt2hand.draft.v1";
const MAX_LENGTH = 20000;
const icons = {
  pen: '<path d="m5 19 1-5L16 4l4 4-10 10-5 1Zm9-13 4 4M4 22h16"/>',
  import: '<path d="M12 15V3m-4 4 4-4 4 4M4 14v6h16v-6"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4M4 16v5h16v-5"/>',
  refresh:
    '<path d="M20 7v5h-5M4 17v-5h5M6.1 7a7 7 0 0 1 11.5-1L20 9M4 15l2.4 3A7 7 0 0 0 18 17"/>',
  left: '<path d="m14 6-6 6 6 6"/>',
  right: '<path d="m10 6 6 6-6 6"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  note: '<path d="M6 3h9l4 4v14H6ZM14 3v5h5M9 12h7M9 16h5"/>',
};
const icon = (name) =>
  `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`;

document.querySelector("#app").innerHTML = `
  <header class="app-header">
    <a class="brand" href="./" aria-label="纸间首页"><span class="brand-icon">${icon("pen")}</span><span>纸间<span class="brand-en">txt2hand</span></span></a>
    <div class="header-caption">让文字，留一点手写的温度。</div>
    <div class="header-actions"><span class="local-label">在你的浏览器里完成</span><button class="button primary" id="export-pdf">${icon("download")}导出 PDF</button></div>
  </header>
  <main class="workspace">
    <section class="source-panel" aria-labelledby="source-title">
      <div class="panel-heading"><h1 id="source-title">原文</h1><span class="format-badge">Markdown</span></div>
      <div class="source-actions"><button class="button subtle" id="import-md">${icon("import")}导入文件</button><button class="text-button" id="load-sample">示例</button><button class="text-button" id="clear-source">清空</button></div>
      <label for="markdown" class="sr-only">Markdown 原文</label>
      <textarea id="markdown" spellcheck="false" placeholder="# 写下你的标题\n\n粘贴 Markdown，或导入 .md / .txt 文件。"></textarea>
      <div class="source-footer"><span id="char-count">0 字符</span><span id="save-state">草稿仅保存在本机</span></div>
      <div class="source-note">公式：$…$ 行内，$$…$$ 独立成行。<br>图片以文字说明呈现。<button class="text-button math-example" id="load-math-sample">试试公式示例</button></div>
      <input type="file" id="markdown-file" accept=".md,.markdown,.txt,text/markdown,text/plain" hidden />
    </section>

    <section class="preview-panel" aria-label="手写预览">
      <div class="preview-toolbar"><div class="preview-title"><span>手写预览</span><span class="paper-size">A4 · 210 × 297 mm</span></div><button class="button rewrite" id="rewrite">${icon("refresh")}重写一次</button></div>
      <div class="preview-scroll" id="preview-scroll">
        <div class="paper-mount" id="paper-mount" aria-label="手写页面"></div>
        <div class="empty-state" id="empty-state" hidden>${icon("note")}<h2>从一句话开始</h2><p>在左侧写下文字，手写页面就会出现在这里。</p><button class="button" id="empty-sample">试试示例文稿</button></div>
        <div class="loading-message" id="loading-message">正在准备手写字体…</div>
      </div>
      <div class="preview-footer"><div class="pagination"><button class="icon-button" id="prev-page" aria-label="上一页">${icon("left")}</button><span id="page-indicator">第 1 / 1 页</span><button class="icon-button" id="next-page" aria-label="下一页">${icon("right")}</button></div><span class="preview-status" id="preview-status" role="status">准备中</span><div class="zoom-controls"><button class="icon-button" id="zoom-out" aria-label="缩小预览">−</button><output id="zoom-value">100%</output><button class="icon-button" id="zoom-in" aria-label="放大预览">＋</button></div></div>
      <p class="warning-message" id="warnings" role="status" hidden></p>
    </section>

    <aside class="settings-panel" aria-labelledby="settings-title">
      <div class="panel-heading"><h2 id="settings-title">书写设置</h2><button class="text-button" id="reset-settings">重置</button></div>
      <fieldset class="settings-section"><legend>笔迹风格</legend><div class="segmented" id="presets"><button data-preset="neat" type="button">工整</button><button data-preset="natural" type="button" class="active">自然</button><button data-preset="casual" type="button">随手</button></div><p class="field-hint">轻微的起伏，让每一个字各有不同。</p>
        <label class="field-label" for="font-family">手写字体</label><select id="font-family" aria-describedby="font-description">${BUNDLED_FONTS.map((font) => `<option value="${font.family}">${font.label}</option>`).join("")}</select><p class="field-hint font-description" id="font-description" role="status"></p><button class="font-upload text-button" id="import-font">${icon("import")}使用自己的字体</button><input type="file" id="font-file" accept=".ttf,.otf,.woff,.woff2" hidden />
        <label class="range-label" for="variation"><span>自然扰动</span><output id="variation-value">55%</output></label><input id="variation" type="range" min="0" max="100" step="1" value="55" /><div class="range-caption"><span>整齐</span><span>松弛</span></div><p class="field-hint compact">同时变化字距、基线、倾角、大小、墨色和线条弯曲。</p>
        <label class="range-label" for="baseline-wave"><span>文字上下起伏</span><output id="baseline-wave-value">65%</output></label><input id="baseline-wave" type="range" min="0" max="100" step="1" value="65" /><div class="range-caption"><span>平直基线</span><span>明显起伏</span></div><p class="field-hint compact">整行缓慢起伏，邻字连贯波动。行距较小时自动收紧；自然扰动为 0% 时关闭。</p><button type="button" class="text-button" id="open-text-wave">看看文字起伏</button>
      </fieldset>
      <fieldset class="settings-section stroke-settings"><legend>线条起伏</legend>
        <label class="range-label" for="stroke-amplitude"><span>曲线幅度</span><output id="stroke-amplitude-value">${STROKE_DEFAULTS.strokeAmplitude.toFixed(1)}×</output></label><input id="stroke-amplitude" type="range" min="0" max="8" step="0.1" value="${STROKE_DEFAULTS.strokeAmplitude}" /><div class="range-caption"><span>不弯曲</span><span>更有手感 · 8×</span></div>
        <div class="stroke-angle-heading"><span>随机倾角范围</span><output id="stroke-range-value">−2° ～ +2°</output></div><div class="angle-bound-controls"><label for="stroke-angle-min">下界<div class="angle-input"><input id="stroke-angle-min" type="number" min="-15" max="15" step="0.1" value="${STROKE_DEFAULTS.strokeAngleMin}" aria-describedby="stroke-angle-help" /><span>°</span></div></label><span class="angle-separator">至</span><label for="stroke-angle-max">上界<div class="angle-input"><input id="stroke-angle-max" type="number" min="-15" max="15" step="0.1" value="${STROKE_DEFAULTS.strokeAngleMax}" aria-describedby="stroke-angle-help" /><span>°</span></div></label></div>
        <p class="field-hint compact" id="stroke-angle-help">正角右端上扬，负角右端下倾；上下界相同即固定倾角。公式连接处和狭窄空间会收紧角度。</p><p class="stroke-setting-state" id="stroke-setting-state" role="status"></p><button class="button stroke-demo-launch" id="open-stroke-demo" type="button">${icon("pen")}打开线条演示</button>
      </fieldset>
      <fieldset class="settings-section"><legend>纸张与墨色</legend><div class="paper-options" id="paper-options"><button data-paper="ruled" type="button" class="paper-option active" aria-pressed="true"><span class="paper-swatch ruled"></span>横线纸</button><button data-paper="grid" type="button" class="paper-option" aria-pressed="false"><span class="paper-swatch grid"></span>方格纸</button><button data-paper="blank" type="button" class="paper-option" aria-pressed="false"><span class="paper-swatch blank"></span>空白纸</button></div><div class="ink-row"><span>墨色</span><div class="ink-options" id="ink-options"><button style="--ink:#29456b" data-ink="#29456b" class="ink-swatch active" aria-label="蓝黑墨水" aria-pressed="true">${icon("check")}</button><button style="--ink:#353633" data-ink="#353633" class="ink-swatch" aria-label="黑色墨水" aria-pressed="false">${icon("check")}</button><button style="--ink:#38594f" data-ink="#38594f" class="ink-swatch" aria-label="绿色墨水" aria-pressed="false">${icon("check")}</button><button style="--ink:#8b4947" data-ink="#8b4947" class="ink-swatch" aria-label="红色墨水" aria-pressed="false">${icon("check")}</button></div></div></fieldset>
      <fieldset class="settings-section layout-settings"><legend>页面排版</legend><label class="range-label" for="font-size"><span>字号</span><output id="font-size-value">${DEFAULT_OPTIONS.fontSize} px</output></label><input type="range" id="font-size" min="16" max="32" step="1" value="${DEFAULT_OPTIONS.fontSize}" /><label class="range-label" for="line-height"><span>行距</span><output id="line-height-value">1.8 倍</output></label><input type="range" id="line-height" min="1.4" max="2.6" step="0.1" value="1.8" /><label class="range-label" for="margin"><span>页边距</span><output id="margin-value">64 px</output></label><input type="range" id="margin" min="40" max="96" step="2" value="64" /></fieldset>
      <details class="advanced"><summary>复现与导出</summary><label class="field-label" for="seed">笔迹种子</label><div class="seed-row"><input type="number" id="seed" min="0" max="4294967295" step="1" value="42" /><button class="icon-button" id="new-seed" aria-label="更换笔迹种子">${icon("refresh")}</button></div><p class="field-hint">相同原文、设置与种子，得到相同笔迹。</p><label class="field-label" for="quality">导出清晰度</label><select id="quality"><option value="2">高清 · 1588 × 2246 px</option><option value="3" selected>打印 · 2382 × 3369 px</option></select><p class="field-hint">自定义字体刷新后需要重新导入。</p></details>
      <div class="export-section"><button class="button export-images" id="export-png">${icon("download")}导出 PNG 图片</button><span>多页自动打包为 ZIP</span></div>
    </aside>
  </main>
  <div class="toast" id="toast" role="alert" hidden></div>
`;

const $ = (selector) => document.querySelector(selector);
const saved = loadDraft();
let options = {
  baselineWave: 0.65,
  ...DEFAULT_OPTIONS,
  ...saved?.options,
  ...normalizeStrokeOptions({ ...DEFAULT_OPTIONS, ...saved?.options }),
  scale: 1,
};
let documentLayout = null;
let currentPage = 0;
let zoom = 100;
let timer;
const previewTask = createPreviewTask();
let busy = false;
let fontReady = false;
let fontRevision = 0;
let pendingFontFamily = null;
let lastReadyFamily = null;
const fontLoads = new Map();
let toastTimer;
let strokeDemo = null;
const editor = $("#markdown");
editor.value = saved?.markdown ?? SAMPLE_MARKDOWN;
syncControls();
updateCounts();
strokeDemo = createStrokeDemo({
  getOptions: () => options,
  onChange: applyStrokeSettings,
  onResample: rewrite,
});
$("#open-stroke-demo").addEventListener("click", () => strokeDemo.open());
$("#open-text-wave").addEventListener("click", () => {
  location.hash = "text-wave";
});

function loadDraft() {
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!data || typeof data.markdown !== "string") return null;
    const input = data.options || {};
    const clean = {};
    for (const [key, min, max] of [
      ["fontSize", 16, 32],
      ["lineHeight", 1.4, 2.6],
      ["margin", 40, 96],
      ["variation", 0, 1],
      ["baselineWave", 0, 1],
      ["seed", 0, 4294967295],
      ["strokeAmplitude", 0, 8],
      ["strokeAngleMin", -15, 15],
      ["strokeAngleMax", -15, 15],
    ]) {
      if (Number.isFinite(input[key]))
        clean[key] = Math.min(max, Math.max(min, input[key]));
    }
    if (["blank", "grid", "ruled"].includes(input.paper))
      clean.paper = input.paper;
    if (/^#[0-9a-f]{6}$/i.test(input.inkColor)) clean.inkColor = input.inkColor;
    if (BUNDLED_FONTS.some((font) => font.family === input.fontFamily))
      clean.fontFamily = input.fontFamily;
    Object.assign(clean, normalizeStrokeOptions(clean));
    return { markdown: data.markdown, options: clean };
  } catch {
    return null;
  }
}

function persist() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        markdown: editor.value,
        options: {
          ...options,
          fontFamily: BUNDLED_FONTS.some(
            (font) => font.family === options.fontFamily,
          )
            ? options.fontFamily
            : DEFAULT_OPTIONS.fontFamily,
        },
      }),
    );
    $("#save-state").textContent = "草稿已存本机";
  } catch {
    $("#save-state").textContent = "未保存，请复制原文备份";
  }
}

function notify(message, error = false) {
  clearTimeout(toastTimer);
  $("#toast").textContent = message;
  $("#toast").classList.toggle("error", error);
  $("#toast").hidden = false;
  toastTimer = setTimeout(
    () => {
      $("#toast").hidden = true;
    },
    error ? 6500 : 3500,
  );
}

function updateFontDescription(family) {
  const font = BUNDLED_FONTS.find((item) => item.family === family);
  $("#font-description").textContent = font
    ? font.description
    : "使用你导入的手写字体。请确认中文字形完整；刷新后需要重新导入。";
  $("#font-description").removeAttribute("data-state");
}

function fontLabel(family) {
  return (
    BUNDLED_FONTS.find((font) => font.family === family)?.label ||
    Array.from($("#font-family").options).find((item) => item.value === family)
      ?.textContent ||
    "自定义字体"
  );
}

function loadBundledFont(family) {
  if (fontLoads.has(family)) return fontLoads.get(family);
  const font = BUNDLED_FONTS.find((item) => item.family === family);
  if (!font) return Promise.reject(new Error("没有找到这款内置字体。"));
  const loading = (async () => {
    let addedFace;
    try {
      if (family !== DEFAULT_OPTIONS.fontFamily && family !== FALLBACK_FONT_FAMILY) {
        const url = new URL(`fonts/${font.filename}`, document.baseURI);
        addedFace = new FontFace(family, `url("${url.href}")`, {
          style: "normal",
          weight: "400",
          display: "swap",
        });
        await addedFace.load();
        document.fonts.add(addedFace);
      }
      const faces = await document.fonts.load(`22px "${family}"`, "手写文字");
      if (!faces.length) throw new Error("没有找到字体文件。");
    } catch (error) {
      if (addedFace) document.fonts.delete(addedFace);
      fontLoads.delete(family);
      throw error;
    }
  })();
  fontLoads.set(family, loading);
  return loading;
}

async function changeFont(family, configuration = {}) {
  const request = ++fontRevision;
  previewTask.cancel();
  const label = configuration.label || fontLabel(family);
  const pendingOption = configuration.pendingOption;
  pendingFontFamily = family;
  fontReady = false;
  clearTimeout(timer);
  documentLayout = null;
  drawCurrentPage();
  $("#paper-mount").hidden = true;
  $("#empty-state").hidden = true;
  $("#loading-message").hidden = false;
  $("#loading-message").textContent = `正在准备${label}…`;
  $("#preview-status").textContent = "正在载入字体…";
  $("#font-family").setAttribute("aria-busy", "true");
  $("#font-description").textContent = `正在载入${label}，首次使用请稍等。`;
  $("#font-description").dataset.state = "loading";
  syncControls();
  updateButtons();

  try {
    const loadSelected =
      configuration.load ||
      (() =>
        BUNDLED_FONTS.some((font) => font.family === family)
          ? loadBundledFont(family)
          : document.fonts
              .load(`22px "${family}"`, "手写文字")
              .then((faces) => {
                if (!faces.length)
                  throw new Error("自定义字体已失效，请重新导入。");
              }));
    // WenKai also supplies any glyphs missing from a more cursive font.
    await Promise.all([
      loadBundledFont(FALLBACK_FONT_FAMILY),
      loadSelected(),
    ]);
    if (request !== fontRevision) return;
    if (pendingOption) {
      $("#font-family")
        .querySelectorAll("[data-custom]")
        .forEach((item) => item.remove());
      delete pendingOption.dataset.pending;
      pendingOption.dataset.custom = "true";
      pendingOption.disabled = false;
    }
    options.fontFamily = family;
    lastReadyFamily = family;
    pendingFontFamily = null;
    fontReady = true;
    $("#font-family").removeAttribute("aria-busy");
    syncControls();
    persist();
    updatePreview();
  } catch {
    if (request !== fontRevision) return;
    pendingOption?.remove();
    let recoveryFamily = lastReadyFamily;
    if (!recoveryFamily && family !== FALLBACK_FONT_FAMILY) {
      try {
        await loadBundledFont(FALLBACK_FONT_FAMILY);
        recoveryFamily = FALLBACK_FONT_FAMILY;
      } catch {
        // Keep the loading failure visible until another font is selected.
      }
    }
    if (request !== fontRevision) return;
    pendingFontFamily = null;
    $("#font-family").removeAttribute("aria-busy");
    if (recoveryFamily) {
      options.fontFamily = recoveryFamily;
      lastReadyFamily = recoveryFamily;
      fontReady = true;
      syncControls();
      persist();
      updatePreview();
    } else {
      options.fontFamily = DEFAULT_OPTIONS.fontFamily;
      syncControls();
      $("#loading-message").textContent =
        "字体加载失败，请重试或选择另一款字体。";
      $("#preview-status").textContent = "字体未就绪";
      $("#font-description").textContent =
        "字体未能载入，请确认本地字体文件完整后重试。";
      $("#font-description").dataset.state = "error";
    }
    const message =
      configuration.errorMessage ||
      `“${label}”加载失败，请重试或检查本地字体文件。`;
    notify(
      `${message}${recoveryFamily ? ` 已恢复${fontLabel(recoveryFamily)}。` : ""}`,
      true,
    );
  } finally {
    if (pendingOption?.dataset.pending) pendingOption.remove();
    if (request === fontRevision) updateButtons();
  }
}

function updateCounts() {
  $("#char-count").textContent =
    `${Array.from(editor.value).length.toLocaleString("zh-CN")} 字符`;
}

function syncControls() {
  if (!Number.isFinite(options.baselineWave)) options.baselineWave = 0.65;
  for (const [id, key, factor, suffix] of [
    ["variation", "variation", 100, "%"],
    ["baseline-wave", "baselineWave", 100, "%"],
    ["font-size", "fontSize", 1, " px"],
    ["line-height", "lineHeight", 1, " 倍"],
    ["margin", "margin", 1, " px"],
  ]) {
    const value = Math.round(options[key] * factor * 10) / 10;
    $(`#${id}`).value = value;
    $(`#${id}-value`).textContent = `${value}${suffix}`;
  }
  $("#seed").value = options.seed;
  $("#stroke-amplitude").value = options.strokeAmplitude;
  $("#stroke-amplitude-value").textContent =
    `${options.strokeAmplitude.toFixed(1)}×`;
  if (document.activeElement !== $("#stroke-angle-min"))
    $("#stroke-angle-min").value = options.strokeAngleMin;
  if (document.activeElement !== $("#stroke-angle-max"))
    $("#stroke-angle-max").value = options.strokeAngleMax;
  const signedAngle = (value) =>
    `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value)}°`;
  $("#stroke-range-value").textContent =
    `${signedAngle(options.strokeAngleMin)} ～ ${signedAngle(options.strokeAngleMax)}`;
  $("#stroke-setting-state").textContent =
    options.variation === 0
      ? "自然扰动为 0%，线条保持平直，倾角为 0°。"
      : options.strokeAmplitude === 0
        ? "曲线幅度为 0，仍按上面的区间取样倾角。"
        : "幅度与自然扰动共同控制弯曲程度。";
  $("#font-family").value = pendingFontFamily || options.fontFamily;
  if (!pendingFontFamily) updateFontDescription(options.fontFamily);
  for (const button of document.querySelectorAll(
    "[data-paper], [data-ink], [data-preset]",
  )) {
    const active = button.dataset.paper
      ? button.dataset.paper === options.paper
      : button.dataset.ink
        ? button.dataset.ink === options.inkColor
        : { neat: 0.15, natural: 0.55, casual: 0.9 }[button.dataset.preset] ===
          options.variation;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  }
  strokeDemo?.sync();
}

function applyStrokeSettings(patch, changedKey) {
  const next = { ...options, ...patch };
  if (
    changedKey === "strokeAngleMin" &&
    next.strokeAngleMin > next.strokeAngleMax
  )
    next.strokeAngleMax = next.strokeAngleMin;
  if (
    changedKey === "strokeAngleMax" &&
    next.strokeAngleMax < next.strokeAngleMin
  )
    next.strokeAngleMin = next.strokeAngleMax;
  Object.assign(options, normalizeStrokeOptions(next));
  if (Number.isFinite(patch.variation))
    options.variation = Math.max(0, Math.min(1, patch.variation));
  if (Number.isFinite(patch.baselineWave))
    options.baselineWave = Math.max(0, Math.min(1, patch.baselineWave));
  syncControls();
  queuePreview();
}

function updateButtons() {
  const noContent = !editor.value.trim() || !documentLayout;
  $("#export-pdf").disabled = busy || !fontReady || noContent;
  $("#export-png").disabled = busy || !fontReady || noContent;
  $("#prev-page").disabled = !documentLayout || currentPage <= 0;
  $("#next-page").disabled =
    !documentLayout || currentPage >= documentLayout.pages.length - 1;
  $("#rewrite").disabled = busy || !fontReady;
  $("#import-font").disabled = busy;
  $("#font-family").disabled = busy;
}

function queuePreview() {
  previewTask.cancel();
  clearTimeout(timer);
  documentLayout = null;
  updateButtons();
  updateCounts();
  persist();
  if (!fontReady) return;
  $("#preview-status").textContent = "正在排版…";
  timer = setTimeout(updatePreview, 220);
}

async function updatePreview() {
  clearTimeout(timer);
  if (!fontReady) return;
  const request = previewTask.start();
  const source = editor.value;
  const settings = { ...options };
  const empty = !source.trim();
  documentLayout = null;
  updateButtons();
  $("#preview-status").textContent = empty ? "等待原文" : "正在排版…";
  $("#empty-state").hidden = !empty;
  $("#paper-mount").hidden = empty;
  $("#loading-message").hidden = true;
  try {
    const layout = empty
      ? null
      : await prepareDocument(source, settings, { signal: request.signal });
    if (!request.isCurrent() || !fontReady) return;
    documentLayout = layout;
    currentPage = Math.max(
      0,
      Math.min(currentPage, (documentLayout?.pages.length || 1) - 1),
    );
    drawCurrentPage();
    const warnings = documentLayout?.warnings || [];
    $("#warnings").textContent = warnings.join(" ");
    $("#warnings").hidden = warnings.length === 0;
    $("#preview-status").textContent = empty ? "等待原文" : "预览已更新";
  } catch (error) {
    if (isAbortError(error) || !request.isCurrent() || !fontReady) return;
    documentLayout = null;
    $("#paper-mount").replaceChildren();
    $("#preview-status").textContent = "排版未完成";
    $("#warnings").textContent = error.message;
    $("#warnings").hidden = false;
  }
  updateButtons();
}

function drawCurrentPage() {
  const mount = $("#paper-mount");
  const oldCanvas = mount.querySelector("canvas");
  if (oldCanvas) {
    oldCanvas.width = 1;
    oldCanvas.height = 1;
  }
  mount.replaceChildren();
  if (documentLayout?.pages.length) {
    const canvas = renderPage(documentLayout.pages[currentPage], {
      ...options,
      scale: 1.5,
    });
    canvas.setAttribute("role", "img");
    canvas.setAttribute(
      "aria-label",
      `第 ${currentPage + 1} 页手写预览，原文可在左侧编辑区读取`,
    );
    mount.append(canvas);
  }
  $("#page-indicator").textContent =
    `第 ${documentLayout ? currentPage + 1 : 0} / ${documentLayout?.pages.length || 0} 页`;
  updateButtons();
}

editor.addEventListener("input", queuePreview);
for (const [id, key] of [
  ["stroke-amplitude", "strokeAmplitude"],
  ["stroke-angle-min", "strokeAngleMin"],
  ["stroke-angle-max", "strokeAngleMax"],
]) {
  const input = $(`#${id}`);
  input.addEventListener("input", () => {
    if (!input.value || !Number.isFinite(input.valueAsNumber)) return;
    applyStrokeSettings({ [key]: input.valueAsNumber }, key);
  });
  const settleInput = () => {
    input.value = options[key];
    syncControls();
  };
  input.addEventListener("change", settleInput);
  input.addEventListener("blur", settleInput);
}
for (const [id, key, factor] of [
  ["variation", "variation", 100],
  ["baseline-wave", "baselineWave", 100],
  ["font-size", "fontSize", 1],
  ["line-height", "lineHeight", 1],
  ["margin", "margin", 1],
]) {
  $(`#${id}`).addEventListener("input", (event) => {
    options[key] = Number(event.target.value) / factor;
    syncControls();
    queuePreview();
  });
}
for (const button of document.querySelectorAll(
  "[data-paper], [data-ink], [data-preset]",
)) {
  button.addEventListener("click", () => {
    if (button.dataset.paper) options.paper = button.dataset.paper;
    if (button.dataset.ink) options.inkColor = button.dataset.ink;
    if (button.dataset.preset)
      options.variation = { neat: 0.15, natural: 0.55, casual: 0.9 }[
        button.dataset.preset
      ];
    syncControls();
    queuePreview();
  });
}
function rewrite() {
  options.seed = crypto.getRandomValues(new Uint32Array(1))[0];
  syncControls();
  queuePreview();
}
$("#rewrite").addEventListener("click", rewrite);
$("#new-seed").addEventListener("click", rewrite);
$("#seed").addEventListener("change", (event) => {
  options.seed = Math.max(
    0,
    Math.min(4294967295, Math.floor(Number(event.target.value) || 0)),
  );
  syncControls();
  queuePreview();
});
$("#reset-settings").addEventListener("click", () => {
  options = { ...DEFAULT_OPTIONS, scale: 1 };
  $("#quality").value = "3";
  syncControls();
  changeFont(DEFAULT_OPTIONS.fontFamily);
});
function loadSample() {
  editor.value = SAMPLE_MARKDOWN;
  currentPage = 0;
  queuePreview();
}
$("#load-sample").addEventListener("click", loadSample);
$("#load-math-sample").addEventListener("click", () => {
  editor.value = MATH_SAMPLE_MARKDOWN;
  currentPage = 0;
  queuePreview();
});
$("#empty-sample").addEventListener("click", loadSample);
$("#clear-source").addEventListener("click", () => {
  editor.value = "";
  currentPage = 0;
  queuePreview();
  editor.focus();
});
$("#prev-page").addEventListener("click", () => {
  currentPage--;
  drawCurrentPage();
  $("#preview-scroll").scrollTop = 0;
});
$("#next-page").addEventListener("click", () => {
  currentPage++;
  drawCurrentPage();
  $("#preview-scroll").scrollTop = 0;
});
function setZoom(value) {
  zoom = Math.min(150, Math.max(60, value));
  $("#paper-mount").style.setProperty("--zoom", zoom / 100);
  $("#zoom-value").textContent = `${zoom}%`;
  $("#zoom-out").disabled = zoom <= 60;
  $("#zoom-in").disabled = zoom >= 150;
}
$("#zoom-out").addEventListener("click", () => setZoom(zoom - 10));
$("#zoom-in").addEventListener("click", () => setZoom(zoom + 10));
$("#import-md").addEventListener("click", () => $("#markdown-file").click());
$("#markdown-file").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  try {
    if (file.size > 256000)
      throw new Error("文件过大，请导入 20,000 字符以内的 Markdown 或文本。");
    const text = (await file.text()).replace(/^\uFEFF/, "");
    if (Array.from(text).length > MAX_LENGTH)
      throw new Error("文稿超过 20,000 字符，请拆分后导入。");
    editor.value = text;
    currentPage = 0;
    queuePreview();
    notify(`已导入 ${file.name}`);
  } catch (error) {
    notify(error.message, true);
  }
});

$("#import-font").addEventListener("click", () => $("#font-file").click());
$("#font-file").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  if (file.size > 40 * 1024 * 1024) {
    notify("请使用 40 MB 以内的字体文件。", true);
    return;
  }
  const family = `UserHandwriting${fontRevision + 1}`;
  const label = file.name.replace(/\.[^.]+$/, "");
  const item = new Option(label, family);
  item.dataset.pending = "true";
  item.disabled = true;
  $("#font-family").append(item);
  await changeFont(family, {
    label,
    pendingOption: item,
    errorMessage:
      "字体载入失败，请选择有效的 TTF、OTF、WOFF 或 WOFF2 文件（不超过 40 MB）。",
    load: async () => {
      const face = new FontFace(family, await file.arrayBuffer());
      await face.load();
      // Exports may still reference a previous face, so loaded user fonts stay
      // available for this browser session even after the selection changes.
      document.fonts.add(face);
      const faces = await document.fonts.load(`22px "${family}"`, "手写文字");
      if (!faces.length) throw new Error("字体载入失败。");
    },
  });
});
$("#font-family").addEventListener("change", (event) => {
  changeFont(event.target.value);
});

const nextFrame = () =>
  new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
const canvasBlob = (canvas) =>
  new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob
          ? resolve(blob)
          : reject(new Error("图片编码失败，请降低导出清晰度后重试。")),
      "image/png",
    ),
  );
function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function filename(markdown) {
  const heading = markdown.match(/^#{1,6}\s+(.+)$/m)?.[1] || "手写文稿";
  return (
    heading
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, "")
      .replace(/[*_`]/g, "")
      .slice(0, 60)
      .trim() || "手写文稿"
  );
}
async function exportDocument(format) {
  if (busy || !fontReady || !editor.value.trim()) return;
  busy = true;
  updateButtons();
  const source = editor.value;
  const exportOptions = { ...options, scale: Number($("#quality").value) };
  const button = format === "pdf" ? $("#export-pdf") : $("#export-png");
  const original = button.innerHTML;
  let canvas;
  try {
    button.textContent = "正在准备…";
    await nextFrame();
    const layout = await prepareDocument(source, exportOptions);
    const name = filename(source);
    const count = layout.pages.length;
    const pdf =
      format === "pdf"
        ? new (await import("jspdf")).jsPDF({
            orientation: "portrait",
            unit: "mm",
            format: "a4",
            compress: true,
          })
        : null;
    const files = {};
    let singleBlob;
    for (let index = 0; index < count; index++) {
      button.textContent = `正在导出 ${index + 1} / ${count}`;
      await nextFrame();
      canvas = renderPage(layout.pages[index], exportOptions);
      if (pdf) {
        if (index > 0) pdf.addPage();
        pdf.addImage(
          canvas.toDataURL("image/jpeg", 0.96),
          "JPEG",
          0,
          0,
          210,
          297,
        );
      } else {
        const blob = await canvasBlob(canvas);
        if (count === 1) singleBlob = blob;
        else
          files[`${name}-${String(index + 1).padStart(3, "0")}.png`] =
            new Uint8Array(await blob.arrayBuffer());
      }
      canvas.width = 1;
      canvas.height = 1;
      canvas = null;
    }
    if (pdf) {
      pdf.setProperties({ title: name, creator: "纸间 · txt2hand" });
      download(pdf.output("blob"), `${name}.pdf`);
    } else if (singleBlob) download(singleBlob, `${name}.png`);
    else {
      const { zipSync } = await import("fflate");
      download(
        new Blob([zipSync(files, { level: 0 })], { type: "application/zip" }),
        `${name}.zip`,
      );
    }
    notify(`已导出 ${count} 页${format === "pdf" ? " PDF" : "图片"}。`);
  } catch (error) {
    notify(`导出失败：${error.message}`, true);
  } finally {
    if (canvas) {
      canvas.width = 1;
      canvas.height = 1;
    }
    button.innerHTML = original;
    busy = false;
    updateButtons();
  }
}
$("#export-pdf").addEventListener("click", () => exportDocument("pdf"));
$("#export-png").addEventListener("click", () => exportDocument("png"));

updateButtons();
await changeFont(options.fontFamily);
