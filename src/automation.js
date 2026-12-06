import { BUNDLED_FONTS } from "./fonts.js";
import { normalizeOptions } from "./handwriting-options.js";
import { MAX_INPUT_CHARACTERS } from "./markdown-parser.js";
import { createExportArtifact, triggerDownload } from "./ui/exporter.js";

const defaults = Object.freeze({
  fontFamily: "Zhi Mang Xing", fontSize: 22, lineHeight: 1.45,
  margin: 58, paper: "blank", inkColor: "#29456b", variation: 0.7,
  baselineWave: 0.8, seed: 42, scale: 3, strokeAmplitude: 3,
  strokeAngleMin: -2.5, strokeAngleMax: 2.5,
});
const optionNames = new Set(Object.keys(normalizeOptions()));

/** Browser callers use this interface; UI selectors and build chunk names stay private. */
export function createAutomation({ loadFont, deliver = artifact => triggerDownload(artifact.blob, artifact.filename) }) {
  let busy = false;
  return Object.freeze({
    version: 1,
    fonts: Object.freeze(BUNDLED_FONTS.map(font => font.family)),
    async export(request) {
      if (busy) throw new Error("已有导出任务，请等待其完成后再调用。");
      if (!request || typeof request !== "object" || Array.isArray(request)) {
        throw new TypeError("请提供包含 markdown 或 sections 的导出请求。");
      }
      const { markdown, sections, options = {}, format = "png", filename, pageNumbers = false } = request;
      if ((markdown !== undefined) === (sections !== undefined)) {
        throw new TypeError("markdown 与 sections 必须提供其中一个。");
      }
      const sources = sections === undefined ? [markdown] : sections;
      if (!Array.isArray(sources) || !sources.length || sources.some(text => typeof text !== "string" || !text.trim())) {
        throw new TypeError("请提供非空文稿；sections 应为非空字符串数组。");
      }
      if (sources.reduce((count, text) => count + Array.from(text).length, 0) > MAX_INPUT_CHARACTERS) {
        throw new RangeError(`单次文稿总长最多 ${MAX_INPUT_CHARACTERS} 字符，请分批导出。`);
      }
      if (!["png", "pdf"].includes(format)) throw new TypeError("format 支持 png 或 pdf；多页 PNG 自动打包 ZIP。");
      if (typeof pageNumbers !== "boolean") throw new TypeError("pageNumbers 应为布尔值。");
      if (filename !== undefined && typeof filename !== "string") throw new TypeError("filename 应为文件名字符串。");
      if (!options || typeof options !== "object" || Array.isArray(options) || Object.keys(options).some(key => !optionNames.has(key))) {
        throw new TypeError("options 包含未知设置，请查看 agent.md 中的参数说明。");
      }
      const settings = normalizeOptions({ ...defaults, ...options });
      if (!BUNDLED_FONTS.some(font => font.family === settings.fontFamily)) {
        throw new TypeError("请选择 window.txt2hand.fonts 中的一款内置字体。");
      }
      // Capture caller input before the first await; an in-flight request is immutable.
      const snapshot = [...sources];
      busy = true;
      try {
        await loadFont(settings.fontFamily);
        const artifact = await createExportArtifact({
          sections: snapshot, format, filename, pageNumbers,
          options: settings, strict: true,
        });
        const { blob, ...result } = artifact;
        await deliver(artifact);
        return { version: 1, ...result };
      } finally {
        busy = false;
      }
    },
  });
}
