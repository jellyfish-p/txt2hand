import "./style.css";
import { DEFAULT_OPTIONS, renderPage } from "./handwriting.js";
import { prepareDocument } from "./document-preparation.js";
import { createPreviewTask } from "./preview-task.js";
import { isAbortError } from "./abort.js";
import { SAMPLE_MARKDOWN, MATH_SAMPLE_MARKDOWN } from "./sample.js";
import { BUNDLED_FONTS, FALLBACK_FONT_FAMILY } from "./fonts.js";
import { normalizeStrokeOptions } from "./pen-stroke.js";
import { createStrokeDemo } from "./stroke-demo.js";

import { renderAppShell } from "./ui/template.js";
import {
  MAX_LENGTH,
  PRESET_HINTS,
  PRESET_VARIATIONS,
  SIGNATURE_INKS,
  createInitialOptions,
  loadDraft,
  saveDraft,
  updateRangeFill,
} from "./ui/state.js";
import { createFontManager } from "./ui/fonts-loader.js";
import {
  copyCurrentPageImage,
  exportSinglePagePng,
  runExport,
} from "./ui/exporter.js";
import { attachEditorEnhancements } from "./ui/editor-toolbar.js";
import { attachWorkspaceLayout } from "./ui/workspace-layout.js";
import { createPromptModal } from "./ui/prompt-modal.js";
import { createAutomation } from "./automation.js";

document.querySelector("#app").innerHTML = renderAppShell();

const $ = (selector) => document.querySelector(selector);
const fontManager = createFontManager();
window.txt2hand = createAutomation({
  loadFont: (family) => fontManager.loadFontWithFallback(family),
});
const previewTask = createPreviewTask();

const saved = loadDraft();
let options = createInitialOptions(saved);
let documentLayout = null;
let currentPage = 0;
let zoom = 100;
let timer;
let busy = false;
let fontReady = false;
let pendingFontFamily = null;
let lastReadyFamily = null;
let toastTimer;

const editor = $("#markdown");
editor.value = saved?.markdown ?? SAMPLE_MARKDOWN;

const strokeDemo = createStrokeDemo({
  getOptions: () => options,
  onChange: applyStrokeSettings,
  onResample: rewrite,
});

const promptModal = createPromptModal({ notify });

attachWorkspaceLayout({
  workspace: $("#workspace"),
  leftHandle: $("#split-left"),
  rightHandle: $("#split-right"),
  toggleSourceBtn: $("#toggle-source"),
  toggleSettingsBtn: $("#toggle-settings"),
});

attachEditorEnhancements({
  editor,
  toolbar: $("#editor-toolbar"),
  dropZone: $("#editor-drop-wrap"),
  dropOverlay: $("#drop-overlay"),
  onInputChange: queuePreview,
  onFileDrop: importMarkdownFile,
});

syncControls();
updateCounts();

function setPreviewStatus(text, state = "idle") {
  const statusEl = $("#preview-status");
  statusEl.textContent = text;
  statusEl.dataset.status = state;
}

function persist() {
  const ok = saveDraft(editor.value, options);
  $("#save-state").textContent = ok ? "草稿已存本机" : "未保存，请复制原文备份";
}

function notify(message, error = false) {
  clearTimeout(toastTimer);
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.toggle("error", error);
  toast.hidden = false;
  toastTimer = setTimeout(
    () => {
      toast.hidden = true;
    },
    error ? 6500 : 3500,
  );
}

function updateFontDescription(family) {
  const font = BUNDLED_FONTS.find((item) => item.family === family);
  const desc = $("#font-description");
  desc.textContent = font
    ? font.description
    : "使用你导入的手写字体。请确认中文字形完整；刷新后需要重新导入。";
  desc.removeAttribute("data-state");
}

function fontLabel(family) {
  return (
    BUNDLED_FONTS.find((font) => font.family === family)?.label ||
    Array.from($("#font-family").options).find((item) => item.value === family)
      ?.textContent ||
    "自定义字体"
  );
}

async function changeFont(family, configuration = {}) {
  const request = fontManager.nextRevision();
  previewTask.cancel();
  const label = configuration.label || fontLabel(family);
  const pendingOption = configuration.pendingOption;
  pendingFontFamily = family;
  fontReady = false;
  clearTimeout(timer);
  documentLayout = null;
  drawCurrentPage();
  $("#paper-mount").hidden = true;
  $("#page-strip").hidden = true;
  $("#empty-state").hidden = true;
  $("#loading-message").hidden = false;
  $("#loading-message").textContent = `正在准备${label}…`;
  setPreviewStatus("正在载入字体…", "working");
  $("#font-family").setAttribute("aria-busy", "true");
  $("#font-description").textContent = `正在载入${label}，首次使用请稍等。`;
  $("#font-description").dataset.state = "loading";
  syncControls();
  updateButtons();

  try {
    await fontManager.loadFontWithFallback(family, configuration.load);
    if (request !== fontManager.currentRevision()) return;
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
    if (request !== fontManager.currentRevision()) return;
    pendingOption?.remove();
    let recoveryFamily = lastReadyFamily;
    if (!recoveryFamily && family !== FALLBACK_FONT_FAMILY) {
      try {
        await fontManager.loadBundledFont(FALLBACK_FONT_FAMILY);
        recoveryFamily = FALLBACK_FONT_FAMILY;
      } catch {
        // Rendering can still use the system-glyph handwriting fallback.
      }
    }
    if (request !== fontManager.currentRevision()) return;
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
      fontReady = true;
      syncControls();
      updatePreview();
      $("#font-description").textContent =
        "字体未能载入，已启用字形回退，可继续预览和导出。";
      $("#font-description").dataset.state = "error";
    }
    const message =
      configuration.errorMessage ||
      `“${label}”加载失败，请重试或检查本地字体文件。`;
    notify(
      `${message}${recoveryFamily ? ` 已恢复${fontLabel(recoveryFamily)}。` : " 已使用系统字形回退。"}`,
      true,
    );
  } finally {
    if (pendingOption?.dataset.pending) pendingOption.remove();
    if (request === fontManager.currentRevision()) updateButtons();
  }
}

function updateCounts() {
  const chars = Array.from(editor.value).length;
  $("#char-count").textContent = `${chars.toLocaleString("zh-CN")} 字符`;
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
    const input = $(`#${id}`);
    input.value = value;
    $(`#${id}-value`).textContent = `${value}${suffix}`;
    updateRangeFill(input);
  }

  $("#seed").value = options.seed;
  const ampInput = $("#stroke-amplitude");
  ampInput.value = options.strokeAmplitude;
  $("#stroke-amplitude-value").textContent =
    `${options.strokeAmplitude.toFixed(1)}×`;
  updateRangeFill(ampInput);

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

  const activeFont = pendingFontFamily || options.fontFamily;
  $("#font-family").value = activeFont;
  if (!pendingFontFamily) updateFontDescription(options.fontFamily);

  // Live font & ink specimen preview
  const specimen = $("#font-specimen");
  specimen.style.fontFamily = `"${activeFont}", "${FALLBACK_FONT_FAMILY}", serif`;
  specimen.style.setProperty("--specimen-ink", options.inkColor);

  // Sync preset buttons & contextual hint
  let matchedPreset = null;
  for (const [presetName, presetValue] of Object.entries(PRESET_VARIATIONS)) {
    if (presetValue === options.variation) matchedPreset = presetName;
  }
  $("#preset-hint").textContent = matchedPreset
    ? PRESET_HINTS[matchedPreset]
    : `自定义自然扰动（${Math.round(options.variation * 100)}%），兼顾个人手写节奏。`;

  const currentInk = (options.inkColor || "#29456b").toLowerCase();
  const isSignatureInk = SIGNATURE_INKS.some((item) => item.color === currentInk);
  const customInkWrap = $("#custom-ink-wrap");
  customInkWrap.classList.toggle("active", !isSignatureInk);
  customInkWrap.style.setProperty("--custom-ink", currentInk);
  if (document.activeElement !== $("#custom-ink")) {
    $("#custom-ink").value = currentInk;
  }

  for (const button of document.querySelectorAll(
    "[data-paper], [data-ink], [data-preset]",
  )) {
    const active = button.dataset.paper
      ? button.dataset.paper === options.paper
      : button.dataset.ink
        ? button.dataset.ink.toLowerCase() === currentInk
        : PRESET_VARIATIONS[button.dataset.preset] === options.variation;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  }

  strokeDemo.sync();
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

function setExportMenuOpen(open) {
  const menu = $("#export-menu");
  const toggle = $("#export-menu-toggle");
  const next = Boolean(open && !toggle.disabled);
  menu.hidden = !next;
  toggle.setAttribute("aria-expanded", String(next));
}

function updateExportMenuMeta() {
  const totalPages = documentLayout?.pages.length || 0;
  const isMultiPage = totalPages > 1;
  $("#export-png-label").textContent = isMultiPage
    ? "导出全部 PNG（打包 ZIP）"
    : "导出 PNG 图片";
  $("#export-png-desc").textContent = isMultiPage
    ? `共 ${totalPages} 页，打包为 .zip 压缩包`
    : "保存当前页为高清 .png 图片";
  const currentBtn = $("#export-current-png");
  currentBtn.hidden = !isMultiPage;
  if (isMultiPage) {
    $("#export-current-desc").textContent =
      `单独保存第 ${currentPage + 1} 页为 .png 图片`;
  }
  const qualitySelect = $("#quality");
  const selectedLabel =
    qualitySelect.options[qualitySelect.selectedIndex]?.textContent || "";
  $("#export-quality-badge").textContent = selectedLabel;
}

function updateButtons() {
  const noContent = !editor.value.trim() || !documentLayout;
  const exportDisabled = busy || !fontReady || noContent;
  $("#export-pdf").disabled = exportDisabled;
  $("#export-menu-toggle").disabled = exportDisabled;
  $("#export-menu-pdf").disabled = exportDisabled;
  $("#export-png").disabled = exportDisabled;
  $("#export-current-png").disabled = exportDisabled;
  $("#export-copy-page").disabled = exportDisabled;
  $("#copy-page").disabled = exportDisabled;
  if (exportDisabled) setExportMenuOpen(false);
  $("#prev-page").disabled = !documentLayout || currentPage <= 0;
  $("#next-page").disabled =
    !documentLayout || currentPage >= documentLayout.pages.length - 1;
  $("#rewrite").disabled = busy || !fontReady;
  $("#import-font").disabled = busy;
  $("#font-family").disabled = busy;
  updateExportMenuMeta();
}

function queuePreview() {
  previewTask.cancel();
  clearTimeout(timer);
  documentLayout = null;
  updateButtons();
  updateCounts();
  persist();
  if (!fontReady) return;
  setPreviewStatus("正在排版…", "working");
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
  setPreviewStatus(empty ? "等待原文" : "正在排版…", empty ? "idle" : "working");
  $("#empty-state").hidden = !empty;
  $("#paper-mount").hidden = empty;
  $("#page-strip").hidden = true;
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
    setPreviewStatus(empty ? "等待原文" : "预览已更新", empty ? "idle" : "ready");
  } catch (error) {
    if (isAbortError(error) || !request.isCurrent() || !fontReady) return;
    documentLayout = null;
    $("#paper-mount").replaceChildren();
    $("#paper-mount").classList.remove("has-stack");
    $("#page-strip").hidden = true;
    setPreviewStatus("排版未完成", "error");
    $("#warnings").textContent = error.message;
    $("#warnings").hidden = false;
  }
  updateButtons();
}

function renderPageStrip(totalPages) {
  const strip = $("#page-strip");
  if (!totalPages || totalPages <= 1) {
    strip.hidden = true;
    strip.replaceChildren();
    return;
  }
  strip.hidden = false;
  const maxVisible = 12;
  const nodes = [];
  const pagesToShow = [];
  if (totalPages <= maxVisible) {
    for (let i = 0; i < totalPages; i++) pagesToShow.push(i);
  } else {
    const set = new Set([
      0,
      totalPages - 1,
      currentPage,
      Math.max(0, currentPage - 1),
      Math.min(totalPages - 1, currentPage + 1),
    ]);
    for (const p of [...set].sort((a, b) => a - b)) pagesToShow.push(p);
  }
  for (const pageIdx of pagesToShow) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `page-pill${pageIdx === currentPage ? " active" : ""}`;
    btn.textContent = String(pageIdx + 1);
    btn.setAttribute("aria-label", `跳转到第 ${pageIdx + 1} 页`);
    btn.addEventListener("click", () => goToPage(pageIdx));
    nodes.push(btn);
  }
  strip.replaceChildren(...nodes);
}

function goToPage(pageIndex) {
  if (!documentLayout?.pages.length) return;
  const clamped = Math.max(
    0,
    Math.min(pageIndex, documentLayout.pages.length - 1),
  );
  if (clamped === currentPage) return;
  currentPage = clamped;
  drawCurrentPage();
  $("#preview-scroll").scrollTop = 0;
}

function drawCurrentPage() {
  const mount = $("#paper-mount");
  const oldCanvas = mount.querySelector("canvas");
  if (oldCanvas) {
    oldCanvas.width = 1;
    oldCanvas.height = 1;
  }
  mount.replaceChildren();
  const totalPages = documentLayout?.pages.length || 0;
  mount.classList.toggle("has-stack", totalPages > 1);
  if (totalPages) {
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
  renderPageStrip(totalPages);
  $("#page-indicator").textContent =
    `第 ${totalPages ? currentPage + 1 : 0} / ${totalPages} 页`;
  updateButtons();
}

function rewrite() {
  options.seed = crypto.getRandomValues(new Uint32Array(1))[0];
  const rewriteBtn = $("#rewrite");
  rewriteBtn.classList.remove("is-spinning");
  void rewriteBtn.offsetWidth;
  rewriteBtn.classList.add("is-spinning");
  syncControls();
  queuePreview();
}

function setZoom(value) {
  zoom = Math.min(180, Math.max(50, value));
  $("#paper-mount").style.setProperty("--zoom", zoom / 100);
  $("#zoom-value").textContent = `${zoom}%`;
  $("#zoom-out").disabled = zoom <= 50;
  $("#zoom-in").disabled = zoom >= 180;
}

async function importMarkdownFile(file) {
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
}

async function importCustomFontFile(file) {
  if (!file) return;
  if (file.size > 40 * 1024 * 1024) {
    notify("请使用 40 MB 以内的字体文件。", true);
    return;
  }
  const family = `UserHandwriting${fontManager.currentRevision() + 1}`;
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
      document.fonts.add(face);
      const faces = await document.fonts.load(`22px "${family}"`, "手写文字");
      if (!faces.length) throw new Error("字体载入失败。");
    },
  });
}

async function exportDocument(format) {
  if (busy || !fontReady || !editor.value.trim()) return;
  setExportMenuOpen(false);
  busy = true;
  updateButtons();
  const button = $("#export-pdf");
  const original = button.innerHTML;
  try {
    if (format === "current-png") {
      if (!documentLayout?.pages[currentPage]) return;
      button.textContent = "正在导出…";
      await exportSinglePagePng({
        pageData: documentLayout.pages[currentPage],
        pageIndex: currentPage,
        source: editor.value,
        options,
        scale: Number($("#quality").value),
      });
      notify(`已导出第 ${currentPage + 1} 页 PNG 图片。`);
    } else {
      const count = await runExport({
        format,
        source: editor.value,
        options,
        scale: Number($("#quality").value),
        onProgress: (label) => {
          button.textContent = label;
        },
      });
      notify(
        format === "pdf"
          ? `已导出 ${count} 页 PDF。`
          : count > 1
            ? `已打包导出 ${count} 页 PNG（ZIP）。`
            : "已导出 1 页 PNG 图片。",
      );
    }
  } catch (error) {
    notify(`导出失败：${error.message}`, true);
  } finally {
    button.innerHTML = original;
    busy = false;
    updateButtons();
  }
}

async function copyCurrentPage() {
  if (busy || !fontReady || !documentLayout?.pages[currentPage]) return;
  setExportMenuOpen(false);
  try {
    await copyCurrentPageImage(
      documentLayout.pages[currentPage],
      options,
      Number($("#quality").value),
    );
    notify(`已复制第 ${currentPage + 1} 页图片到剪贴板。`);
  } catch (error) {
    notify(error.message, true);
  }
}

// Event bindings
editor.addEventListener("input", queuePreview);

$("#open-stroke-demo").addEventListener("click", () => strokeDemo.open());
$("#open-prompt-modal").addEventListener("click", () => promptModal.open());
$("#open-text-wave").addEventListener("click", () => {
  location.hash = "text-wave";
});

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
      options.variation = PRESET_VARIATIONS[button.dataset.preset];
    syncControls();
    queuePreview();
  });
}

$("#custom-ink").addEventListener("input", (event) => {
  options.inkColor = event.target.value.toLowerCase();
  syncControls();
  queuePreview();
});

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
$("#empty-sample").addEventListener("click", loadSample);
$("#load-math-sample").addEventListener("click", () => {
  editor.value = MATH_SAMPLE_MARKDOWN;
  currentPage = 0;
  queuePreview();
});
$("#clear-source").addEventListener("click", () => {
  editor.value = "";
  currentPage = 0;
  queuePreview();
  editor.focus();
});

$("#prev-page").addEventListener("click", () => goToPage(currentPage - 1));
$("#next-page").addEventListener("click", () => goToPage(currentPage + 1));

$("#zoom-out").addEventListener("click", () => setZoom(zoom - 10));
$("#zoom-in").addEventListener("click", () => setZoom(zoom + 10));
$("#zoom-reset").addEventListener("click", () => setZoom(100));

$("#preview-scroll").addEventListener(
  "wheel",
  (event) => {
    if (!(event.ctrlKey || event.metaKey)) return;
    event.preventDefault();
    setZoom(zoom + (event.deltaY < 0 ? 10 : -10));
  },
  { passive: false },
);

$("#import-md").addEventListener("click", () => $("#markdown-file").click());
$("#markdown-file").addEventListener("change", (event) => {
  const file = event.target.files[0];
  event.target.value = "";
  importMarkdownFile(file);
});

$("#import-font").addEventListener("click", () => $("#font-file").click());
$("#font-file").addEventListener("change", (event) => {
  const file = event.target.files[0];
  event.target.value = "";
  importCustomFontFile(file);
});
$("#font-family").addEventListener("change", (event) => {
  changeFont(event.target.value);
});

$("#export-pdf").addEventListener("click", () => exportDocument("pdf"));
$("#export-menu-pdf").addEventListener("click", () => exportDocument("pdf"));
$("#export-png").addEventListener("click", () => exportDocument("png"));
$("#export-current-png").addEventListener("click", () =>
  exportDocument("current-png"),
);
$("#export-copy-page").addEventListener("click", copyCurrentPage);
$("#copy-page").addEventListener("click", copyCurrentPage);
$("#quality").addEventListener("change", updateExportMenuMeta);

$("#export-menu-toggle").addEventListener("click", (event) => {
  event.stopPropagation();
  const isOpen = !$("#export-menu").hidden;
  setExportMenuOpen(!isOpen);
});

document.addEventListener("click", (event) => {
  if ($("#export-menu").hidden) return;
  if (!$("#export-split").contains(event.target)) {
    setExportMenuOpen(false);
  }
});

// Keyboard shortcuts
window.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !$("#export-menu").hidden) {
    event.preventDefault();
    setExportMenuOpen(false);
    $("#export-menu-toggle").focus();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && !event.altKey) {
    const key = event.key.toLowerCase();
    if (key === "e") {
      event.preventDefault();
      exportDocument("pdf");
    }
  } else if (event.altKey && !event.ctrlKey && !event.metaKey) {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      goToPage(currentPage - 1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      goToPage(currentPage + 1);
    }
  }
});

updateButtons();
await changeFont(options.fontFamily);
