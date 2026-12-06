import { DEFAULT_OPTIONS } from "../handwriting.js";
import { BUNDLED_FONTS, FALLBACK_FONT_FAMILY } from "../fonts.js";

export function createFontManager() {
  const fontLoads = new Map();
  let revision = 0;

  function loadBundledFont(family) {
    if (fontLoads.has(family)) return fontLoads.get(family);
    const font = BUNDLED_FONTS.find((item) => item.family === family);
    if (!font) return Promise.reject(new Error("没有找到这款内置字体。"));
    const loading = (async () => {
      let addedFace;
      try {
        if (
          family !== DEFAULT_OPTIONS.fontFamily &&
          family !== FALLBACK_FONT_FAMILY
        ) {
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

  return {
    nextRevision: () => ++revision,
    currentRevision: () => revision,
    loadBundledFont,
    async loadFontWithFallback(family, customLoader) {
      const loadSelected =
        customLoader ||
        (() =>
          BUNDLED_FONTS.some((font) => font.family === family)
            ? loadBundledFont(family)
            : document.fonts
                .load(`22px "${family}"`, "手写文字")
                .then((faces) => {
                  if (!faces.length)
                    throw new Error("自定义字体已失效，请重新导入。");
                }));
      // The bundled fallback supplies glyphs missing from a more cursive font.
      await Promise.all([
        loadBundledFont(FALLBACK_FONT_FAMILY),
        loadSelected(),
      ]);
    },
  };
}
