import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { BUNDLED_FONTS } from "../src/fonts.js";

// Actual page layouts at a fixed seed, for visual design review across revisions.
const stage = process.argv[2] || "current";
if (!/^[a-z0-9-]+$/i.test(stage)) throw new Error("Use a short alphanumeric stage name.");
const output = resolve(".artifacts", `writing-${stage}`);
await mkdir(output, { recursive: true });
const source = String.raw`# 周五，随手记下

今天的风有一点乱，我也想把字写得随意一点。
慢慢来，也是一种前进。把每件小事认真写下来。

读到这里，先停一停，再继续写下一行。
Take your time. November 27, 2026. 0123456789

符号也用同一支笔：a < b ≤ c，x ≠ y，(a + b) ÷ d = e。

- [x] 读完一章，记下一个有意思的想法。
- [ ] 明天继续，不着急。

| 记录 | 表达式 | 备注 |
| --- | --- | --- |
| 平方和 | $a^2+b^2=c^2$ | 字与符号一样自然 |
| 分数 | $\frac{a+b}{\sqrt{x+1}}$ | 线条轻轻起伏 |

$$
\int_0^1 x^2\,\mathrm{d}x=\frac13
\qquad \sum_{k=1}^n k=\frac{n(n+1)}2
$$

> 字迹不必完全整齐，但每一步都要写清楚。
`;
const variants = [
  { name: "zhimang-22", family: "Zhi Mang Xing", size: 22, label: "志莽 22 · 连笔行书" },
  { name: "longcang-24", family: "Long Cang", size: 24, label: "龙藏 24 · 默认随写" },
  { name: "longcang-26", family: "Long Cang", size: 26, label: "龙藏 26 · 速记" },
  { name: "xiaolai-22", family: "Xiaolai", size: 22, label: "小赖 22 · 圆头笔" },
  { name: "xiaolai-24", family: "Xiaolai", size: 24, label: "小赖 24 · 随写" },
  { name: "yozai-24", family: "Yozai", size: 24, label: "悠哉 24 · 细中性笔" },
];
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || (process.platform === "win32" ? "msedge" : "chromium"),
  headless: true,
});
try {
  const page = await browser.newPage();
  await page.goto(process.env.TXT2HAND_URL || "http://127.0.0.1:5173");
  await page.waitForFunction(() => document.querySelector("#preview-status")?.textContent === "预览已更新");
  const result = await page.evaluate(async ({ variants, fonts, source }) => {
    const { prepareDocument } = await import("/src/document-preparation.js");
    const { renderPage } = await import("/src/handwriting.js");
    // Explicitly load bundled faces: check() can be true for an unknown family.
    for (const family of new Set(variants.map((v) => v.family))) {
      const font = fonts.find((f) => f.family === family);
      const face = new FontFace(font.family, `url("/fonts/${font.filename}")`);
      document.fonts.add(await face.load());
    }
    const sheet = document.createElement("canvas");
    const tileWidth = 500, tileHeight = 758;
    sheet.width = tileWidth * 3;
    sheet.height = tileHeight * 2;
    const ctx = sheet.getContext("2d");
    ctx.fillStyle = "#e9eeeb";
    ctx.fillRect(0, 0, sheet.width, sheet.height);
    const pages = [];
    for (const [i, variant] of variants.entries()) {
      const options = { fontFamily: variant.family, fontSize: variant.size,
        seed: 42, variation: 0.55, baselineWave: 0.65, margin: 64,
        lineHeight: 1.8, paper: "ruled", inkColor: "#29456b",
        strokeAmplitude: 3, strokeAngleMin: -2, strokeAngleMax: 2 };
      const layout = await prepareDocument(source, options);
      const x = (i % 3) * tileWidth, y = Math.floor(i / 3) * tileHeight;
      const pageCanvas = renderPage(layout.pages[0], { scale: 2 });
      ctx.fillStyle = "#2b493e";
      ctx.font = '18px "Microsoft YaHei", sans-serif';
      ctx.fillText(variant.label, x + 18, y + 30);
      ctx.drawImage(pageCanvas, x + 10, y + 48, 480, 679);
      ctx.fillStyle = "#64776e";
      ctx.font = '13px "Microsoft YaHei", sans-serif';
      ctx.fillText(`${layout.pageCount} 页 · 自然扰动 55% · 种子 42`, x + 18, y + 746);
      pages.push({ name: variant.name, pages: layout.pageCount, warnings: layout.warnings,
        image: pageCanvas.toDataURL() });
      pageCanvas.width = pageCanvas.height = 1;
    }
    return { sheet: sheet.toDataURL(), pages };
  }, { variants, fonts: BUNDLED_FONTS, source });
  const save = (name, data) => writeFile(resolve(output, name), Buffer.from(data.split(",")[1], "base64"));
  await save("comparison.png", result.sheet);
  for (const page of result.pages) {
    await save(`${page.name}.png`, page.image);
    delete page.image;
  }
  await writeFile(resolve(output, "metrics.json"), JSON.stringify(result.pages, null, 2));
  console.log(`Saved handwriting specimens: ${output}`);
} finally {
  await browser.close();
}
