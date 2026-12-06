import { createCanvas, GlobalFonts, Image, Path2D } from "@napi-rs/canvas";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { createAutomation } from "../automation.js";
import { BUNDLED_FONTS, FALLBACK_FONT_FAMILY } from "../fonts.js";

const registered = new Set();
let queue = Promise.resolve();

function installCanvasRuntime() {
  const descriptors = new Map();
  const faces = BUNDLED_FONTS.filter(font => GlobalFonts.has(font.family)).map(font => ({
    family: font.family, status: "loaded", weight: "400", style: "normal",
  }));
  const runtime = {
    document: {
      createElement(tag) {
        if (tag !== "canvas") throw new Error(`Node renderer does not create ${tag} elements.`);
        return createCanvas(300, 150);
      },
      fonts: {
        async load(declaration) {
          const selected = faces.filter(face => declaration.includes(`"${face.family}"`));
          if (!selected.length) throw new Error(`Font is not registered: ${declaration}`);
          return selected;
        },
        check: declaration => faces.some(face => declaration.includes(`"${face.family}"`)),
        [Symbol.iterator]: () => faces[Symbol.iterator](),
      },
    },
    Image, Path2D,
    requestAnimationFrame: callback => setTimeout(() => callback(performance.now()), 0),
  };
  for (const [key, value] of Object.entries(runtime)) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, writable: true, configurable: true });
  }
  return () => {
    for (const [key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  };
}

/** Render with native Canvas, without a browser or network. Calls are serialized. */
export function render(request, { fontsDirectory = fileURLToPath(new URL("./fonts/", import.meta.url)) } = {}) {
  const snapshot = structuredClone(request);
  const task = queue.then(async () => {
    const selected = snapshot?.options?.fontFamily || "Zhi Mang Xing";
    for (const family of new Set([selected, FALLBACK_FONT_FAMILY])) {
      const font = BUNDLED_FONTS.find(font => font.family === family);
      if (!font) continue; // The shared request validator supplies the diagnostic.
      const path = join(fontsDirectory, font.filename);
      if (!registered.has(path)) {
        if (!GlobalFonts.registerFromPath(path, family)) throw new Error(`无法读取字体 ${path}；请使用包含 fonts/ 的完整 Node 核心包。`);
        registered.add(path);
      }
    }
    if (typeof document !== "undefined") throw new Error("Node 核心应在没有 DOM 的独立 Node.js 环境运行。");
    const restore = installCanvasRuntime();
    try {
      let bytes;
      const renderer = createAutomation({
        loadFont: async () => {},
        deliver: async artifact => { bytes = new Uint8Array(await artifact.blob.arrayBuffer()); },
      });
      const result = await renderer.export(snapshot);
      return { ...result, bytes };
    } finally {
      restore();
    }
  });
  queue = task.catch(() => {});
  return task;
}

export const fonts = Object.freeze(BUNDLED_FONTS.map(font => font.family));
