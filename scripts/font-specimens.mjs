import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { BUNDLED_FONTS, FALLBACK_FONT_FAMILY } from "../src/fonts.js";

// Run against an already running development server: node scripts/font-specimens.mjs
const output = resolve(".artifacts");
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  channel:
    process.env.BROWSER_CHANNEL ||
    (process.platform === "win32" ? "msedge" : "chromium"),
  headless: true,
});
try {
  const page = await browser.newPage({
    viewport: { width: 1180, height: 1240 },
    deviceScaleFactor: 1,
  });
  await page.goto(process.env.TXT2HAND_URL || "http://127.0.0.1:5173");
  await page.waitForFunction(
    () =>
      document.querySelector("#preview-status")?.textContent === "预览已更新",
  );
  const image = await page.evaluate(async ({ fonts, fallback }) => {
    for (const font of fonts) {
      const face = new FontFace(font.family, `url("/fonts/${font.filename}")`);
      document.fonts.add(await face.load());
    }
    const canvas = document.createElement("canvas");
    canvas.width = 1180;
    canvas.height = 208 + fonts.length * 172;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#f4f7f5";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#28564c";
    ctx.font = '600 32px "Microsoft YaHei", sans-serif';
    ctx.fillText("纸间 · 手写字体对比", 48, 66);
    ctx.fillStyle = "#65796c";
    ctx.font = '17px "Microsoft YaHei", sans-serif';
    ctx.fillText("相同文字、相同字号 · 关闭额外扰动，先看字体本身", 48, 101);
    const captions = [
      "日常随写 · 圆润自然",
      "松弛随笔 · 适合长文",
      "潦草速记 · 笔画不规则",
      "连笔行书 · 毛笔感",
      "奔放草书 · 适合短句标题",
    ];
    fonts.forEach((font, index) => {
      const y = 132 + index * 172;
      ctx.fillStyle = "#fffefa";
      ctx.fillRect(32, y, 1116, 156);
      ctx.fillStyle = "#354b3e";
      ctx.font = '600 18px "Microsoft YaHei", sans-serif';
      ctx.fillText(font.label.split(" · ")[0], 54, y + 32);
      ctx.fillStyle = "#728379";
      ctx.font = '14px "Microsoft YaHei", sans-serif';
      ctx.fillText(captions[index], 750, y + 31);
      ctx.strokeStyle = "#e1e9e5";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(54, y + 48);
      ctx.lineTo(1122, y + 48);
      ctx.stroke();
      ctx.fillStyle = "#29456b";
      ctx.font = `34px "${font.family}", "${fallback}"`;
      ctx.fillText("今天的风有一点乱，我也想把字写得随意一点。", 54, y + 92);
      ctx.font = `26px "${font.family}", "${fallback}"`;
      ctx.fillText("慢慢来，也是一种前进。 Hello, 2026.", 54, y + 132);
    });
    ctx.fillStyle = "#6f8376";
    ctx.font = '14px "Microsoft YaHei", sans-serif';
    ctx.fillText(
      `${fonts.length} 款均已在项目中提供；右侧「手写字体」可直接切换。`,
      48,
      canvas.height - 33,
    );
    return canvas.toDataURL("image/png");
  }, { fonts: BUNDLED_FONTS, fallback: FALLBACK_FONT_FAMILY });
  await writeFile(
    resolve(output, "font-comparison.png"),
    Buffer.from(image.split(",")[1], "base64"),
  );
  console.log(`Saved ${resolve(output, "font-comparison.png")}`);
} finally {
  await browser.close();
}
