import { DEFAULT_OPTIONS } from "../handwriting.js";
import { BUNDLED_FONTS } from "../fonts.js";
import { normalizeStrokeOptions } from "../pen-stroke.js";

export const STORAGE_KEY = "txt2hand.draft.v1";
export const UI_PREFS_KEY = "txt2hand.ui.v1";
export const MAX_LENGTH = 20000;

export const PRESET_VARIATIONS = {
  neat: 0.15,
  natural: 0.55,
  casual: 0.9,
};

export const PRESET_HINTS = {
  neat: "字距匀称、起伏克制，适合整洁的摘抄或作业。",
  natural: "轻微的起伏与笔触变化，让每一个字各有不同。",
  casual: "更放松的倾斜与连贯节奏，像随手写下的笔记。",
};

export const SIGNATURE_INKS = [
  { color: "#29456b", label: "蓝黑墨水" },
  { color: "#353633", label: "黑色墨水" },
  { color: "#38594f", label: "绿色墨水" },
  { color: "#8b4947", label: "红色墨水" },
];

export function loadDraft() {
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
    if (/^#[0-9a-f]{6}$/i.test(input.inkColor))
      clean.inkColor = input.inkColor.toLowerCase();
    if (BUNDLED_FONTS.some((font) => font.family === input.fontFamily))
      clean.fontFamily = input.fontFamily;
    Object.assign(clean, normalizeStrokeOptions(clean));
    return { markdown: data.markdown, options: clean };
  } catch {
    return null;
  }
}

export function saveDraft(markdown, options) {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        markdown,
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
    return true;
  } catch {
    return false;
  }
}

export function loadUiPrefs() {
  try {
    const data = JSON.parse(localStorage.getItem(UI_PREFS_KEY));
    if (!data || typeof data !== "object") return {};
    return {
      sourceWidth: Number.isFinite(data.sourceWidth)
        ? Math.min(560, Math.max(260, data.sourceWidth))
        : null,
      settingsWidth: Number.isFinite(data.settingsWidth)
        ? Math.min(400, Math.max(268, data.settingsWidth))
        : null,
    };
  } catch {
    return {};
  }
}

export function saveUiPrefs(prefs) {
  try {
    localStorage.setItem(UI_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota issues for layout preferences.
  }
}

export function createInitialOptions(saved) {
  return {
    baselineWave: 0.65,
    ...DEFAULT_OPTIONS,
    ...saved?.options,
    ...normalizeStrokeOptions({ ...DEFAULT_OPTIONS, ...saved?.options }),
    scale: 1,
  };
}

/** Update range slider visual progress bar (`--fill`). */
export function updateRangeFill(input) {
  if (!input) return;
  const min = Number(input.min || 0);
  const max = Number(input.max || 100);
  const value = Number(input.value || 0);
  const pct = max > min ? ((value - min) / (max - min)) * 100 : 0;
  input.style.setProperty("--fill", `${Math.max(0, Math.min(100, pct))}%`);
}
