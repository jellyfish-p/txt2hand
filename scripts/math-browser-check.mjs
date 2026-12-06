import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "@playwright/test";
import { unzipSync } from "fflate";

const output = resolve(".artifacts");
await mkdir(output, { recursive: true });
const baseURL = process.env.TXT2HAND_URL || "http://127.0.0.1:5181";
let server;
let browser;
try {
  if (!process.env.TXT2HAND_URL) {
    server = spawn(
      process.execPath,
      [
        "node_modules/vite/bin/vite.js",
        "--host",
        "127.0.0.1",
        "--port",
        "5181",
        "--strictPort",
        "--bypass-lock",
      ],
      { stdio: "pipe" },
    );
    let logs = "";
    server.stdout.on("data", (data) => {
      logs += data;
    });
    server.stderr.on("data", (data) => {
      logs += data;
    });
    for (let attempt = 0; attempt < 80; attempt++) {
      if (server.exitCode !== null) throw new Error(logs);
      if (
        await fetch(baseURL)
          .then((r) => r.ok)
          .catch(() => false)
      )
        break;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  }
  browser = await chromium.launch({
    channel:
      process.env.BROWSER_CHANNEL ||
      (process.platform === "win32" ? "msedge" : "chromium"),
    headless: true,
  });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1080 },
  });
  const errors = [],
    remoteRequests = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    if (/^https?:/.test(request.url()) && !request.url().startsWith(baseURL))
      remoteRequests.push(request.url());
  });
  await page.goto(baseURL);
  const settled = () =>
    page.waitForFunction(
      () =>
        document.querySelector("#preview-status").textContent === "预览已更新",
    );
  await settled();
  await page.locator("#load-math-sample").click();
  await settled();
  assert.ok(
    await page.locator("#warnings").isHidden(),
    "Valid math sample must render without warnings.",
  );
  await page.screenshot({
    path: resolve(output, "math-desktop.png"),
    fullPage: true,
  });
  const rendered = await page.evaluate(async () => {
    const { parseMarkdown, layoutDocument, renderPage } =
      await import("/src/handwriting.js");
    const { prepareMathAssets } = await import("/src/math.js");
    const source = document.querySelector("#markdown").value;
    const options = JSON.parse(
      localStorage.getItem("txt2hand.draft.v1"),
    ).options;
    const assets = await prepareMathAssets(parseMarkdown(source), options);
    const layout = layoutDocument(source, options, undefined, assets);
    return {
      count: layout.pageCount,
      mathCount: layout.pages
        .flatMap((p) => p.items)
        .filter((i) => i.kind === "math").length,
      warnings: layout.warnings,
      images: layout.pages.map((p) => {
        const canvas = renderPage(p, { scale: 2 });
        const image = canvas.toDataURL();
        canvas.width = canvas.height = 1;
        return image;
      }),
    };
  });
  assert.ok(
    rendered.mathCount >= 8,
    "Inline formulas, fractions, matrices and aligned blocks must all become actual math items.",
  );
  assert.deepEqual(rendered.warnings, []);
  for (const [index, image] of rendered.images.entries())
    await writeFile(
      resolve(output, `math-sample-page-${index + 1}.png`),
      Buffer.from(image.split(",")[1], "base64"),
    );
  const pdfDownload = page.waitForEvent("download");
  await page.locator("#export-pdf").click();
  await (await pdfDownload).saveAs(resolve(output, "math-sample.pdf"));
  const pdf = (await readFile(resolve(output, "math-sample.pdf"))).toString(
    "latin1",
  );
  assert.equal((pdf.match(/\/Type \/Page\b/g) || []).length, rendered.count);
  const pngDownload = page.waitForEvent("download");
  await page.locator("#export-menu-toggle").click();
  await page.locator("#export-png").click();
  const download = await pngDownload;
  const path = resolve(
    output,
    rendered.count > 1 ? "math-pages.zip" : "math-page.png",
  );
  await download.saveAs(path);
  const bytes = await readFile(path);
  const files = rendered.count > 1 ? Object.values(unzipSync(bytes)) : [bytes];
  assert.equal(files.length, rendered.count);
  for (const image of files) {
    assert.equal(Buffer.from(image).readUInt32BE(16), 2382);
    assert.equal(Buffer.from(image).readUInt32BE(20), 3369);
  }

  await page
    .locator("#markdown-file")
    .setInputFiles(resolve("examples/math.md"));
  await settled();
  assert.ok(
    await page.locator("#warnings").isHidden(),
    "Alternative delimiters, math fences, cases and table formulas must all work.",
  );
  await page
    .locator("#markdown")
    .fill(
      String.raw`前面正常。$\frac{1$ 后面的正文不能丢失。\n\n$\href{https://invalid.example}{x}$`.replaceAll(
        "\\n",
        "\n",
      ),
    );
  await settled();
  assert.match(await page.locator("#warnings").textContent(), /公式/);
  assert.ok(
    await page.locator("#export-pdf").isEnabled(),
    "Malformed math must preserve an exportable document.",
  );

  // Compare four distinct font families independently of the application's default.
  await page.locator("#font-family").selectOption("Xiaolai");
  await settled();
  const formula = String.raw`$$x=\frac{-b\pm\sqrt{b^2-4ac}}{2a}$$`;
  await page.locator("#markdown").fill(formula);
  const setVariation = async (value) => {
    await page.locator("#variation").evaluate((element, next) => {
      element.value = String(next);
      element.dispatchEvent(new Event("input", { bubbles: true }));
    }, value);
    await settled();
  };
  await setVariation(0);
  const fingerprint = async () =>
    createHash("sha256")
      .update(
        await page
          .locator("#paper-mount canvas")
          .evaluate((c) => c.toDataURL()),
      )
      .digest("hex");
  const plain = await fingerprint();
  await page.locator("summary").click();
  await page.locator("#seed").fill("100");
  await page.locator("#seed").dispatchEvent("change");
  await settled();
  assert.equal(
    await fingerprint(),
    plain,
    "Zero variation must disable whole-formula and per-symbol jitter.",
  );
  const fontHashes = new Set([plain]);
  for (const family of ["Zhi Mang Xing", "Long Cang", "Yozai"]) {
    await page.locator("#font-family").selectOption(family);
    await settled();
    assert.ok(await page.locator("#warnings").isHidden());
    fontHashes.add(await fingerprint());
  }
  assert.equal(
    fontHashes.size,
    4,
    "A formula with zero jitter must still change its actual letter shapes when the handwriting font changes.",
  );
  const yozaiFormula = await fingerprint();
  await page
    .locator("#font-file")
    .setInputFiles(resolve("public/fonts/Yozai-Regular.ttf"));
  await settled();
  assert.ok(
    (await page.locator("#font-family").inputValue()).startsWith(
      "UserHandwriting",
    ),
  );
  assert.equal(
    await fingerprint(),
    yozaiFormula,
    "An imported font must supply exactly the same formula glyphs as its bundled counterpart.",
  );
  await page.locator("#font-family").selectOption("Xiaolai");
  await settled();
  assert.equal(
    await fingerprint(),
    plain,
    "The asset cache must be separated by font family.",
  );
  await setVariation(90);
  const varied = await fingerprint();
  assert.notEqual(
    varied,
    plain,
    "Formula itself must visibly change when jitter is enabled.",
  );
  await page.locator("#seed").fill("101");
  await page.locator("#seed").dispatchEvent("change");
  await settled();
  assert.notEqual(await fingerprint(), varied);
  await page.locator("#seed").fill("100");
  await page.locator("#seed").dispatchEvent("change");
  await settled();
  assert.equal(
    await fingerprint(),
    varied,
    "Math images must reproduce at the same seed.",
  );
  await page.locator('[data-ink="#38594f"]').click();
  await settled();
  assert.notEqual(
    await fingerprint(),
    varied,
    "Formula must follow the ink color.",
  );
  await page
    .locator("#markdown")
    .fill(
      String.raw`$$f(x)=\begin{cases}x^2,&\text{当 }x\ge0\\-x,&x<0\end{cases}$$`,
    );
  await settled();
  assert.ok(await page.locator("#warnings").isHidden());
  const comparison = await page.evaluate(async () => {
    const { prepareMathAssets } = await import("/src/math.js");
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 760;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#f1f5f2";
    ctx.fillRect(0, 0, 1200, 760);
    ctx.fillStyle = "#28564c";
    ctx.font = '600 30px "Microsoft YaHei", sans-serif';
    ctx.fillText("LaTeX 公式也有手写扰动", 40, 52);
    ctx.fillStyle = "#66796c";
    ctx.font = '16px "Microsoft YaHei", sans-serif';
    ctx.fillText(
      "同一随机种子，改变扰动强度；字母、符号、分数线分别变化。",
      40,
      85,
    );
    const expressions = [
      String.raw`x=\frac{-b\pm\sqrt{b^2-4ac}}{2a}`,
      String.raw`\sum_{k=1}^{n}k=\frac{n(n+1)}2`,
    ];
    for (const [index, variation] of [0, 0.55, 0.9].entries()) {
      const y = 112 + index * 198;
      ctx.fillStyle = "#fffefa";
      ctx.fillRect(24, y, 1152, 180);
      ctx.fillStyle = "#456051";
      ctx.font = '600 18px "Microsoft YaHei", sans-serif';
      ctx.fillText(
        `${Math.round(variation * 100)}% ${index === 0 ? "规整" : index === 1 ? "自然" : "随手"}`,
        44,
        y + 34,
      );
      const assets = await prepareMathAssets(
        expressions.map((tex) => ({ type: "math", tex })),
        { variation, seed: 42 },
      );
      for (const [column, tex] of expressions.entries()) {
        const asset = assets.get(`display:${tex}`);
        const size = 34;
        ctx.drawImage(
          asset.image,
          190 + column * 490,
          y + 45,
          asset.widthEm * size,
          asset.heightEm * size,
        );
      }
    }
    ctx.fillStyle = "#6f8376";
    ctx.font = '14px "Microsoft YaHei", sans-serif';
    ctx.fillText("实际页面还会叠加整条公式的轻微位移和倾斜。", 40, 737);
    return canvas.toDataURL();
  });
  await writeFile(
    resolve(output, "math-variation-comparison.png"),
    Buffer.from(comparison.split(",")[1], "base64"),
  );
  const handwritingComparison = await page.evaluate(async () => {
    const { prepareMathAssets } = await import("/src/math.js");
    const { compileMath } = await import("/src/mathjax-renderer.js");
    const expressions = [
      String.raw`x=\frac{-b\pm\sqrt{b^2-4ac}}{2a}`,
      String.raw`A=\begin{pmatrix}1&2\\3&4\end{pmatrix}`,
    ];
    const rows = [
      { family: null, label: "原数学字形", hint: "用于对比" },
      { family: "Yozai", label: "悠哉字体", hint: "手写字母与数字" },
      { family: "Xiaolai", label: "小赖字体", hint: "手写字母与数字" },
      { family: "Long Cang", label: "龙藏体", hint: "手写字母与数字" },
    ];
    const canvas = document.createElement("canvas");
    canvas.width = 1180;
    canvas.height = 900;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#f1f5f2";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#28564c";
    ctx.font = '600 30px "Microsoft YaHei", sans-serif';
    ctx.fillText("公式里的字母、数字，也换成手写字体", 40, 52);
    ctx.fillStyle = "#697d70";
    ctx.font = '16px "Microsoft YaHei", sans-serif';
    ctx.fillText("相同公式、相同字号，保留 55% 自然扰动。", 40, 86);
    for (const [index, row] of rows.entries()) {
      const y = 112 + 178 * index;
      ctx.fillStyle = "#fffefa";
      ctx.fillRect(24, y, 1132, 162);
      ctx.fillStyle = "#365443";
      ctx.font = '600 19px "Microsoft YaHei", sans-serif';
      ctx.fillText(row.label, 44, y + 36);
      ctx.fillStyle = "#77897d";
      ctx.font = '13px "Microsoft YaHei", sans-serif';
      ctx.fillText(row.hint, 44, y + 61);
      const assets = row.family
        ? await prepareMathAssets(
            expressions.map((tex) => ({ type: "math", tex })),
            { fontFamily: row.family, variation: 0.55, seed: 42 },
          )
        : null;
      for (const [column, tex] of expressions.entries()) {
        const asset =
          assets?.get(`display:${tex}`) ||
          compileMath(tex, true, "#29456b", { variation: 0.55, seed: 42 });
        let image = asset.image;
        if (!image) {
          image = new Image();
          image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(asset.svg)}`;
          await image.decode();
        }
        ctx.drawImage(
          image,
          column ? 780 : 240,
          y + 40,
          asset.widthEm * 32,
          asset.heightEm * 32,
        );
      }
    }
    ctx.fillStyle = "#697d70";
    ctx.font = '14px "Microsoft YaHei", sans-serif';
    ctx.fillText(
      "分式、根号和上下标按手写字形的实际宽高排版；预览与导出使用相同字形。",
      40,
      869,
    );
    return canvas.toDataURL();
  });
  await writeFile(
    resolve(output, "math-handwritten-fonts.png"),
    Buffer.from(handwritingComparison.split(",")[1], "base64"),
  );
  const piCheck = await page.evaluate(async () => {
    const { createHandwritingGlyphProvider } = await import("/src/math-handwriting.js");
    const { prepareMathAssets } = await import("/src/math.js");
    const { layoutDocument } = await import("/src/handwriting.js");
    const face = new FontFace("Zhi Mang Xing", 'url("/fonts/ZhiMangXing-Regular.ttf")');
    document.fonts.add(await face.load());
    const options = { fontFamily: "Zhi Mang Xing", variation: 0.7, seed: 42,
      strokeAmplitude: 3, strokeAngleMin: -2.5, strokeAngleMax: 2.5 };
    const make = (extra) => createHandwritingGlyphProvider(options.fontFamily, "#29456b", { ...options, ...extra });
    const [plain, written, repeat, other, straight] = await Promise.all([
      make({ variation: 0 }), make({}), make({}), make({ seed: 73 }), make({ strokeAmplitude: 0 }),
    ]);
    const pi = (provider) => provider("italic", 0x3c0);
    const a = pi(plain), b = pi(written);
    const metrics = (glyph) => ["ascentEm", "descentEm", "advanceEm", "x", "y", "width", "height"].map(key => glyph[key]);
    const tex = String.raw`\pi+\frac{\pi^2}{4}+\int_0^{\pi/2}f(x)dx`;
    const asset = (await prepareMathAssets([{ type: "math", tex }], options)).get(`display:${tex}`);
    const prose = layoutDocument("π π `π`", options).pages.flatMap(p => p.items).filter(i => i.kind === "glyph" && i.text === "π");
    const canvas = document.createElement("canvas");
    canvas.width = 1100; canvas.height = 350;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "white"; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#29456b"; ctx.font = '22px "Microsoft YaHei", sans-serif';
    ctx.fillText("原字体 π", 32, 35); ctx.fillText("手写笔画 π", 300, 35);
    for (const [index, glyph] of [a, b, pi(other)].entries()) {
      const image = new Image(); image.src = glyph.png; await image.decode();
      ctx.drawImage(image, 50 + index * 270, 68, glyph.width * 0.23, glyph.height * 0.23);
    }
    ctx.drawImage(asset.image, 32, 220, asset.widthEm * 34, asset.heightEm * 34);
    return {
      changed: a.png !== b.png, repeat: b.png === pi(repeat).png,
      seed: b.png !== pi(other).png, amplitude: b.png !== pi(straight).png,
      metrics: [metrics(a), metrics(b)],
      untouched: [0x3b1, 0x3d6].every(point => plain("italic", point).png === written("italic", point).png),
      embedded: asset.svg.includes(b.png),
      prose: prose.filter(g => !g.code).every(g => g.symbolStrokes?.length === 3),
      code: prose.filter(g => g.code).every(g => !g.symbolStrokes),
      image: canvas.toDataURL(),
    };
  });
  for (const key of ["changed", "repeat", "seed", "amplitude", "untouched", "embedded", "prose", "code"])
    assert.equal(piCheck[key], true, `Pi handwriting regression: ${key}`);
  assert.deepEqual(piCheck.metrics[0], piCheck.metrics[1], "Handwritten pi must preserve fallback font layout metrics.");
  await writeFile(resolve(output, "pi-handwriting-comparison.png"), Buffer.from(piCheck.image.split(",")[1], "base64"));
  const strokeComparison = await page.evaluate(async () => {
    const { prepareMathAssets } = await import("/src/math.js");
    const { layoutDocument, renderPage } = await import("/src/handwriting.js");
    const { createPenStroke } = await import("/src/pen-stroke.js");
    const tex = String.raw`\frac{a+b+c+d}{x+y+z}+\sqrt{a^2+b^2+c^2}+\overline{ABCD}`;
    const canvas = document.createElement("canvas");
    canvas.width = 1440;
    canvas.height = 1150;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#f1f5f2";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#28564c";
    ctx.font = '600 30px "Microsoft YaHei", sans-serif';
    ctx.fillText("长笔画：倾斜、弯曲、局部抖动与轻微粗细变化", 40, 54);
    ctx.fillStyle = "#697d70";
    ctx.font = '16px "Microsoft YaHei", sans-serif';
    ctx.fillText(
      "同一随机种子；分数线、根号横线、上划线和正文分隔线随扰动强度变化。",
      40,
      86,
    );
    const fingerprints = [];
    for (const [index, variation] of [0, 0.55, 1].entries()) {
      const y = 112 + index * 245;
      ctx.fillStyle = "#fffefa";
      ctx.fillRect(24, y, 1392, 229);
      ctx.fillStyle = "#365443";
      ctx.font = '600 20px "Microsoft YaHei", sans-serif';
      ctx.fillText(`${Math.round(variation * 100)}% 扰动`, 46, y + 39);
      const assets = await prepareMathAssets([{ type: "math", tex }], {
        fontFamily: "Xiaolai",
        variation,
        seed: 42,
      });
      const asset = assets.get(`display:${tex}`);
      if (asset.error) throw new Error(asset.error);
      ctx.drawImage(
        asset.image,
        230,
        y + 30,
        asset.widthEm * 36,
        asset.heightEm * 36,
      );
      ctx.font = '14px "Microsoft YaHei", sans-serif';
      ctx.fillStyle = "#697d70";
      ctx.fillText("正文分隔线", 46, y + 193);
      const layout = layoutDocument("---", {
        variation,
        seed: 42,
        paper: "blank",
      });
      const page = renderPage(layout.pages[0], { scale: 1 });
      fingerprints.push(page.toDataURL());
      const item = layout.pages[0].items.find((i) => i.kind === "line");
      ctx.save();
      ctx.translate(230 - item.x1, y + 189 - item.y1);
      ctx.fillStyle = "#29456b";
      ctx.globalAlpha = item.opacity;
      if (item.penPath) ctx.fill(new Path2D(item.penPath));
      else ctx.fillRect(item.x1, item.y1 - 0.5, item.x2 - item.x1, 1);
      ctx.restore();
    }
    // A magnified isolated stroke makes its local shape visible without moving
    // the surrounding formula or exaggerating the app's actual displacement.
    ctx.fillStyle = "#fffefa";
    ctx.fillRect(24, 864, 1392, 246);
    ctx.fillStyle = "#365443";
    ctx.font = '600 20px "Microsoft YaHei", sans-serif';
    ctx.fillText("单笔放大 4 倍 · 55% 扰动", 46, 903);
    ctx.fillStyle = "#697d70";
    ctx.font = '15px "Microsoft YaHei", sans-serif';
    ctx.fillText(
      "平滑的整体弯曲叠加细小抖动，起收笔稍细；曲线控制点有界。",
      46,
      935,
    );
    ctx.save();
    ctx.translate(90, 1017);
    ctx.scale(4, 4);
    const stroke = createPenStroke({
      x1: 0,
      y1: 0,
      x2: 300,
      y2: 0,
      width: 1.7,
      variation: 0.55,
      seed: "detail42",
      maxDeviation: 4.8,
    });
    ctx.fillStyle = "#29456b";
    ctx.fill(new Path2D(stroke.path));
    ctx.restore();
    const repeat = renderPage(
      layoutDocument("---", { variation: 0.55, seed: 42, paper: "blank" })
        .pages[0],
      { scale: 1 },
    ).toDataURL();
    return {
      image: canvas.toDataURL(),
      distinct: new Set(fingerprints).size,
      repeat: repeat === fingerprints[1],
    };
  });
  assert.equal(
    strokeComparison.distinct,
    3,
    "Isolated divider geometry must change with variation.",
  );
  assert.equal(
    strokeComparison.repeat,
    true,
    "Canvas pen paths must reproduce without renderer randomness.",
  );
  await writeFile(
    resolve(output, "handwritten-strokes.png"),
    Buffer.from(strokeComparison.image.split(",")[1], "base64"),
  );
  const symbolSource = await readFile(resolve("examples/symbols.md"), "utf8");
  await page.locator("#markdown").fill(symbolSource);
  await settled();
  assert.ok(
    await page.locator("#warnings").isHidden(),
    "Multi-stroke symbol formulas must render without warnings.",
  );
  const symbolResult = await page.evaluate(async () => {
    const { parseMarkdown, layoutDocument, renderPage, renderDocument } =
      await import("/src/handwriting.js");
    const { prepareMathAssets } = await import("/src/math.js");
    const source = document.querySelector("#markdown").value;
    const options = {
      fontFamily: "Xiaolai",
      seed: 42,
      variation: 0.75,
      strokeAmplitude: 5,
      strokeAngleMin: -3,
      strokeAngleMax: 5,
      paper: "blank",
      scale: 1,
    };
    const assets = await prepareMathAssets(parseMarkdown(source), options);
    const layout = layoutDocument(source, options, undefined, assets);
    const canvas = renderPage(layout.pages[0], { scale: 1 });
    const direct = await renderDocument(source, options);
    return {
      image: renderPage(layout.pages[0], { scale: 2 }).toDataURL(),
      prose: layout.pages.flatMap((p) => p.items).filter((i) => i.symbolStrokes)
        .length,
      math: [...assets.values()].filter((a) =>
        a.svg?.includes("data-pen-symbol"),
      ).length,
      same: canvas.toDataURL() === direct.pages[0].toDataURL(),
    };
  });
  assert.ok(symbolResult.prose >= 8 && symbolResult.math >= 5);
  assert.equal(
    symbolResult.same,
    true,
    "Convenience export and UI layout must share the font's actual symbol bounds.",
  );
  await writeFile(
    resolve(output, "symbol-strokes-page.png"),
    Buffer.from(symbolResult.image.split(",")[1], "base64"),
  );
  const symbolDownload = page.waitForEvent("download");
  await page.locator("#export-pdf").click();
  await (await symbolDownload).saveAs(resolve(output, "symbol-strokes.pdf"));
  assert.deepEqual(errors, []);
  assert.deepEqual(
    remoteRequests,
    [],
    "Math and font rendering must remain local.",
  );
  console.log(
    `Math browser checks passed: ${rendered.mathCount} formulas, ${rendered.count} PDF/PNG pages, all delimiters, table/cases, error fallback, handwritten fonts, curved strokes, per-symbol and whole-formula jitter, seed, color, offline loading.`,
  );
} finally {
  await browser?.close();
  server?.kill();
}
