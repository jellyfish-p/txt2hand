import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_OPTIONS,
  parseMarkdown,
  layoutDocument,
  layoutBlocks,
  normalizeOptions,
  mathKey,
} from "../src/handwriting.js";

const bodyGlyphs = (layout) =>
  layout.pages
    .flatMap((page) => page.items)
    .filter((item) => item.kind === "glyph" && !item.decoration);
const compact = (text) => text.replace(/\s/gu, "");

test("Markdown preserves rich text, nested lists, tasks, tables and safe image placeholders", () => {
  const blocks = parseMarkdown(
    `# 标题\n\n**加粗**与 *斜体*、[链接](https://example.com)。\n\n1. 项目一\n   - [x] 已完成\n   - [ ] 待完成\n\n> 引用内容\n\n\`\`\`js\n  const answer = 42;\n\`\`\`\n\n| 中文 | English |\n| --- | ---: |\n| 单元格 | value |\n\n![样图](https://example.com/photo.png)\n\n<script>throw new Error('never execute')</script>\n\n---`,
  );
  assert.equal(blocks[0].type, "heading");
  assert.equal(blocks[0].level, 1);
  assert.ok(blocks[1].runs.some((run) => run.bold && run.text === "加粗"));
  assert.ok(blocks[1].runs.some((run) => run.italic && run.text === "斜体"));
  assert.ok(blocks[1].runs.some((run) => run.link && run.text === "链接"));
  assert.deepEqual(
    blocks
      .filter((block) => block.type === "list-item")
      .map((block) => block.checked),
    [null, true, false],
  );
  assert.ok(
    blocks.some((block) => block.quoteDepth === 1 && block.text === "引用内容"),
  );
  assert.equal(
    blocks.find((block) => block.type === "code").text,
    "  const answer = 42;",
  );
  const table = blocks.find((block) => block.type === "table");
  assert.equal(table.rows[0][0].text, "单元格");
  assert.equal(table.align[1], "right");
  assert.ok(blocks.some((block) => block.text === "[图片：样图]"));
  const layout = layoutDocument(
    "![样图](https://example.com/image.png)\n\n<script>alert(1)</script>",
  );
  assert.equal(layout.warnings.length, 2);
  assert.ok(!layout.plainText.includes("alert(1)"));
  assert.ok(layout.plainText.includes("[HTML 内容已省略]"));
});

test("multi-page CJK and unbroken English content is preserved in reading order", () => {
  const source = `${"中文标点与分页不能丢字。".repeat(180)}\n\n${"supercalifragilisticexpialidocious".repeat(40)}`;
  const layout = layoutDocument(source, { fontSize: 26, margin: 90 });
  assert.ok(layout.pageCount > 3);
  assert.equal(
    compact(
      bodyGlyphs(layout)
        .map((item) => item.text)
        .join(""),
    ),
    compact(source),
  );
  assert.equal(layout.characterCount, Array.from(compact(source)).length);
  assert.equal(layout.pages.at(-1).number, layout.pageCount);
  assert.ok(
    layout.pages.every(
      (page) =>
        page.width === 794 &&
        page.height === 1123 &&
        page.totalPages === layout.pageCount,
    ),
  );
});

test("entities decode once in prose while inline and fenced code preserve literal text", () => {
  const blocks = parseMarkdown(
    "&lt;div&gt; &amp;lt; &#38;lt; &#x26;lt; &#x4e2d; \\&lt;\n\n`&lt;div&gt; &amp;lt;`\n\n```html\n&lt;div&gt; &amp;lt;\n```",
  );
  assert.equal(blocks[0].text, "<div> &lt; &lt; &lt; 中 &lt;");
  assert.equal(blocks[1].text, "&lt;div&gt; &amp;lt;");
  assert.ok(blocks[1].runs.every((run) => run.code));
  assert.equal(blocks[2].text, "&lt;div&gt; &amp;lt;");
});

test("a seed reproduces layout and a scale change leaves all glyph positions intact", () => {
  const source =
    "# 晨间手记\n\n今天的风很轻。A small change makes each page feel written by hand.";
  const first = layoutDocument(source, { seed: 123, scale: 1 });
  const second = layoutDocument(source, { seed: 123, scale: 3 });
  assert.deepEqual(bodyGlyphs(first), bodyGlyphs(second));
  assert.notDeepEqual(
    bodyGlyphs(first),
    bodyGlyphs(layoutDocument(source, { seed: 124 })),
  );
  const plain = bodyGlyphs(layoutDocument(source, { variation: 0 }));
  assert.ok(plain.every((item) => item.rotation === 0 && item.opacity === 1));
});

test("nearby glyphs share size, width, tilt, spacing and pen pressure across inline styles", () => {
  const text = "春".repeat(144);
  const samples = [1, 17, 42, 73].map((seed) =>
    bodyGlyphs(layoutDocument(text, { seed, variation: 1, fontSize: 24 })),
  );
  for (const read of [
    (g) => g.fontSize, (g) => g.stretchX, (g) => g.rotation,
    (g) => g.advance - g.width, (g) => g.opacity,
  ]) {
    let nearby = 0;
    let distant = 0;
    for (const glyphs of samples) {
      for (let i = 8; i < glyphs.length; i++) {
        nearby += Math.abs(read(glyphs[i]) - read(glyphs[i - 1]));
        distant += Math.abs(read(glyphs[i]) - read(glyphs[i - 8]));
      }
    }
    assert.ok(nearby > 0 && nearby < distant * 0.75);
  }
  const styles = (source) => bodyGlyphs(layoutDocument(source)).map((g) =>
    [g.fontSize, g.stretchX, g.stretchY, g.rotation, g.opacity, g.advance - g.width],
  );
  assert.deepEqual(styles("逐字**字字**逐字"), styles("逐字字字逐字"));
  const plain = bodyGlyphs(layoutDocument(text, { variation: 0, fontSize: 24 }));
  assert.ok(plain.every((g) => g.fontSize === 24 && g.stretchX === 1 &&
    g.stretchY === 1 && g.rotation === 0 && g.opacity === 1 && g.offsetX === 0 &&
    g.offsetY === 0 && g.advance === g.width + 24 * 0.035));
});

test("large fonts, narrow pages and deep list nesting keep every glyph inside the page", () => {
  const source = `# 大标题和连续文本\n\n${"很长的句子，（包含标点）".repeat(45)}\n\n${"  ".repeat(25)}- 深层列表\n\n99999. 有序列表内容\n\n\`\`\`\n  keep indentation\n${"a".repeat(160)}\n\`\`\`\n\n| 第一列 | 第二列 |\n|---|---|\n|${"表格".repeat(70)}|${"cell ".repeat(80)}|`;
  const layout = layoutDocument(source, {
    fontSize: 48,
    lineHeight: 1.25,
    margin: 160,
    variation: 1,
  });
  for (const page of layout.pages) {
    for (const item of page.items) {
      if (item.kind !== "glyph") continue;
      assert.ok(Number.isFinite(item.x) && Number.isFinite(item.y));
      assert.ok(item.x >= 150, `left edge: ${item.text} at ${item.x}`);
      assert.ok(
        item.x + item.width <= 794 - 150,
        `right edge: ${item.text} at ${item.x + item.width}`,
      );
      assert.ok(
        item.y - item.fontSize >= 145,
        `top edge: ${item.text} at ${item.y - item.fontSize}`,
      );
      assert.ok(
        item.y + item.fontSize * 0.3 <= 1123 - 150,
        `bottom edge: ${item.text} at ${item.y}`,
      );
    }
  }
  const code = layoutDocument("```\n  indented\n```");
  assert.equal(
    bodyGlyphs(code)
      .slice(0, 2)
      .map((item) => item.text)
      .join(""),
    "  ",
  );
});

test("empty input is a valid blank A4 page and oversized input fails explicitly", () => {
  const layout = layoutDocument(" \n\n");
  assert.equal(layout.pageCount, 1);
  assert.equal(layout.characterCount, 0);
  assert.equal(bodyGlyphs(layout).length, 0);
  assert.throws(() => layoutDocument("字".repeat(20001)), /20,000/);
  assert.equal(DEFAULT_OPTIONS.fontFamily, "Long Cang");
});

test("ruled paper nominal baselines stay on the same row grid through headings, paragraphs and lists", () => {
  for (const variation of [0, 0.55]) {
    const layout = layoutDocument(
      "# 标题\n\n第一段文字。\n\n第二段文字。\n\n- 列表一\n- 列表二\n\n## 第二个标题\n\n结尾正文。",
      {
        variation,
        paper: "ruled",
        fontSize: 22,
        lineHeight: 1.8,
      },
    );
    for (const glyph of bodyGlyphs(layout)) {
      const row =
        (glyph.nominalBaseline - DEFAULT_OPTIONS.margin - 22) / (22 * 1.8);
      assert.ok(
        Math.abs(row - Math.round(row)) < 0.000001,
        `off-grid nominal baseline at ${glyph.nominalBaseline}`,
      );
      if (!variation) assert.equal(glyph.y, glyph.nominalBaseline);
    }
  }
});

test("ordinary neighboring rows and checklist entries use consecutive grid lines across differing ink heights", () => {
  const measure = (text, style) => ({
    width: style.fontSize * 0.9,
    actualBoundingBoxLeft: 0,
    actualBoundingBoxRight: style.fontSize * 0.88,
    actualBoundingBoxAscent: style.fontSize * (text === "高" ? 1.01 : 0.75),
    actualBoundingBoxDescent: style.fontSize * (text === "低" ? 0.36 : 0.15),
  });
  const source = "低\n高\n低\n高\n\n- [x] 低\n- [ ] 高\n- [ ] 低";
  const step = 24 * 1.8;
  for (const paper of ["ruled", "grid"]) {
    for (const baselineWave of [0, 0.65, 1]) {
      const layout = layoutDocument(source,
        { paper, baselineWave, variation: 0.55, fontSize: 24, lineHeight: 1.8 }, measure);
      const baselines = bodyGlyphs(layout).map((item) => item.nominalBaseline);
      assert.equal(baselines.length, 7);
      for (const i of [1, 2, 3, 5, 6])
        assert.ok(Math.abs(baselines[i] - baselines[i - 1] - step) < 0.000001);
      assert.ok(baselines[4] - baselines[3] > step + 1, "Retain the paragraph break.");
    }
  }
});

test("tall inline math still reserves whole grid rows on either side of its ink", () => {
  const tex = "fraction";
  const options = { fontSize: 24, lineHeight: 1.8, variation: 1, baselineWave: 1, paper: "grid" };
  const source = `甲\n$${tex}$\n乙`;
  const layout = layoutDocument(source, options, knownInkMeasure,
    new Map([[mathKey(tex), mathAsset(3, 5, 3.2)]]));
  const [before, after] = bodyGlyphs(layout);
  const [formula] = formulaItems(layout);
  const [formulaTop, formulaBottom] = verticalInkBounds(formula);
  assert.ok(verticalInkBounds(before)[1] < formulaTop);
  assert.ok(verticalInkBounds(after)[0] > formulaBottom);
  assert.ok(formula.nominalBaseline - before.nominalBaseline > 24 * 1.8 + 1);
  assert.ok(after.nominalBaseline - formula.nominalBaseline > 24 * 1.8 + 1);
});

const formulaItems = (layout) =>
  layout.pages
    .flatMap((page) => page.items)
    .filter((item) => item.kind === "math");
const mathAsset = (widthEm, heightEm, ascentEm = heightEm * 0.75) => ({
  widthEm,
  heightEm,
  ascentEm,
  descentEm: heightEm - ascentEm,
});

test("math delimiters preserve TeX and inline styles inside Markdown structures", () => {
  const blocks = parseMarkdown(String.raw`正文 **$E=mc^2$** 与 \(\frac{a}{b}\)。

$$
\sum_{k=1}^{n} k = \frac{n(n+1)}{2}
$$

\[x^2+y^2=z^2\]

~~~math
\begin{bmatrix}1 & 2 \\ 3 & 4\end{bmatrix}
~~~

~~~latex
\int_0^1 x^2 dx
~~~

- 列表中的 $x_1$

> 引用中的 \(\sqrt{x}\)

| 名称 | 值 |
| --- | --- |
| 公式 | $\alpha+\beta$ |`);
  const first = blocks[0].runs.filter((run) => run.math);
  assert.equal(first.length, 2);
  assert.equal(first[0].tex, "E=mc^2");
  assert.equal(first[0].bold, true);
  assert.equal(first[1].tex, String.raw`\frac{a}{b}`);
  const display = blocks.filter((block) => block.type === "math");
  assert.equal(display.length, 4);
  assert.ok(
    display.every((block) => block.display && block.text === block.tex),
  );
  assert.ok(display[2].tex.includes(String.raw`\\`));
  assert.ok(
    blocks
      .find((block) => block.type === "list-item")
      .runs.some((run) => run.math),
  );
  assert.ok(
    blocks.find((block) => block.quoteDepth === 1).runs.some((run) => run.math),
  );
  assert.equal(
    blocks.find((block) => block.type === "table").rows[0][1].runs[0].tex,
    String.raw`\alpha+\beta`,
  );
  const mixed = parseMarkdown(String.raw`前文 \[x+1\] 中间 $$y+2$$ 后文`);
  assert.deepEqual(
    mixed.map((block) => block.type),
    ["paragraph", "math", "paragraph", "math", "paragraph"],
  );
  assert.deepEqual(
    mixed.filter((block) => block.type === "math").map((block) => block.tex),
    ["x+1", "y+2"],
  );
});

test("math parsing leaves currency, code, escaped dollars, link targets and unclosed formulas literal", () => {
  const source = String.raw`金额 $5 and $10，转义 \$20。

§$x^2$ \(x\)§

~~~javascript
const literal = "$x$ and \\(y\\)";
~~~

[普通链接](https://example.com/$x$)

$unclosed

\(x_2 + **literal**

\[x_2 + y`.replaceAll("§", "`");
  const blocks = parseMarkdown(source);
  assert.ok(!blocks.some((block) => block.type === "math"));
  assert.ok(
    !blocks.flatMap((block) => block.runs || []).some((run) => run.math),
  );
  assert.equal(blocks[0].text, "金额 $5 and $10，转义 $20。");
  assert.equal(blocks[1].text, String.raw`$x^2$ \(x\)`);
  assert.ok(blocks.find((block) => block.type === "code").text.includes("$x$"));
  assert.equal(blocks.at(-2).text, String.raw`\(x_2 + **literal**`);
  assert.equal(blocks.at(-1).text, String.raw`\[x_2 + y`);
});

test("inline fractions share a baseline, wrap atomically and reserve vertical space", () => {
  const tex = String.raw`\frac{a}{b}`;
  const assets = new Map([[mathKey(tex, false), mathAsset(3, 4, 3)]]);
  const layout = layoutDocument(
    `前文 $${tex}$ 后文\n下一行`,
    {
      paper: "blank",
      variation: 0,
      fontSize: 22,
      lineHeight: 1.4,
    },
    undefined,
    assets,
  );
  const [formula] = formulaItems(layout);
  assert.equal(formula.width, 66);
  assert.equal(formula.height, 88);
  const sameLine = bodyGlyphs(layout).filter(
    (glyph) => glyph.line === formula.line,
  );
  assert.ok(sameLine.every((glyph) => glyph.y === formula.baseline));
  const nextLine = bodyGlyphs(layout).filter(
    (glyph) => glyph.line > formula.line,
  );
  assert.ok(
    nextLine.every(
      (glyph) => glyph.y - glyph.fontSize > formula.y + formula.height,
    ),
  );
  const wrapped = layoutDocument(
    `${"前".repeat(20)} $${tex}$ 结尾`,
    {
      variation: 0,
      fontSize: 22,
    },
    undefined,
    new Map([[mathKey(tex), mathAsset(20, 1.5)]]),
  );
  const wrappedFormula = formulaItems(wrapped);
  assert.equal(wrappedFormula.length, 1);
  assert.equal(wrappedFormula[0].width, 440);
  assert.ok(wrappedFormula[0].line > bodyGlyphs(wrapped)[0].line);
  assert.ok(layout.warnings.length === 0 && wrapped.warnings.length === 0);
});

test("inline and display math leave the notebook ruling visible", () => {
  const assets = new Map([
    [mathKey("x"), mathAsset(1, 1)], [mathKey("x", true), mathAsset(1, 1)],
  ]);
  for (const paper of ["ruled", "grid"]) {
    const layout = layoutDocument("行内 $x$ 。\n\n$$x$$", { paper }, undefined, assets);
    assert.equal(formulaItems(layout).length, 2);
    assert.ok(!layout.pages.flatMap((page) => page.items).some((item) => item.kind === "rect"));
  }
});

test("math keeps closing punctuation and opening brackets on its line, including oversized formulas", () => {
  const options = { variation: 0, fontSize: 22, margin: 160, paper: "blank" };
  const measureText = () => 20;
  for (const [source, widthEm, punctuation] of [
    ["前$x$。", 19.5, ["。"]],
    ["前（$x$）", 18.5, ["（", "）"]],
    ["前（$x$）。", 100, ["（", "）", "。"]],
  ]) {
    const layout = layoutDocument(
      source,
      options,
      measureText,
      new Map([[mathKey("x"), mathAsset(widthEm, 1)]]),
    );
    const [formula] = formulaItems(layout);
    assert.ok(formula.line > bodyGlyphs(layout)[0].line);
    for (const mark of punctuation) {
      const glyph = bodyGlyphs(layout).find((item) => item.text === mark);
      assert.equal(
        glyph.line,
        formula.line,
        `${mark} must stay with its formula`,
      );
      assert.ok(glyph.x + glyph.width <= 794 - options.margin);
    }
    assert.equal(
      formulaItems(layout).length,
      1,
      "a formula remains indivisible",
    );
    assert.ok(
      formula.x >= options.margin &&
        formula.x + formula.width <= 794 - options.margin,
    );
  }
});

test("display formulas paginate whole, center, and scale oversized geometry inside A4 margins", () => {
  const assets = new Map([
    [mathKey("tall", true), mathAsset(8, 10)],
    [mathKey("wide", true), mathAsset(100, 4)],
    [mathKey("huge", true), mathAsset(8, 100)],
  ]);
  const layout = layoutDocument(
    `${"正文\n".repeat(20)}\n$$tall$$\n\n$$wide$$\n\n$$huge$$\n\n结束`,
    {
      variation: 0,
    },
    undefined,
    assets,
  );
  const formulas = formulaItems(layout);
  assert.deepEqual(
    formulas.map((item) => item.tex),
    ["tall", "wide", "huge"],
  );
  assert.ok(
    layout.pages.findIndex((page) => page.items.includes(formulas[0])) > 0,
  );
  for (const formula of formulas) {
    assert.ok(formula.display);
    assert.ok(Math.abs(formula.x + formula.width / 2 - 397) < 0.000001);
    assert.ok(formula.x >= 64 && formula.x + formula.width <= 794 - 64);
    assert.ok(
      formula.y >= 64 && formula.y + formula.height <= 1123 - 64 + 0.000001,
    );
  }
  assert.ok(layout.warnings.some((warning) => warning.includes("页宽")));
  assert.ok(layout.warnings.some((warning) => warning.includes("过高")));
  assert.ok(
    bodyGlyphs(layout)
      .map((item) => item.text)
      .join("")
      .endsWith("结束"),
  );
});

test("table formulas keep their full geometry through row splitting and pagination", () => {
  const tex = String.raw`\frac{x_1}{x_2}`;
  const assets = new Map([[mathKey(tex), mathAsset(6, 5, 3)]]);
  const source = `| 序号 | 公式 |\n|---|---|\n${Array.from({ length: 28 }, (_, index) => `| ${index + 1} | $${tex}$ |`).join("\n")}`;
  const layout = layoutDocument(
    source,
    { variation: 0, fontSize: 32, margin: 96 },
    undefined,
    assets,
  );
  assert.equal(formulaItems(layout).length, 28);
  assert.ok(layout.pageCount > 3);
  for (const page of layout.pages) {
    const formulas = page.items.filter((item) => item.kind === "math");
    for (const [index, formula] of formulas.entries()) {
      assert.ok(formula.x >= 96 && formula.x + formula.width <= 794 - 96);
      assert.ok(formula.y >= 96 && formula.y + formula.height <= 1123 - 96);
      if (index)
        assert.ok(
          formula.y > formulas[index - 1].y + formulas[index - 1].height,
        );
    }
  }
});

test("missing or failed math assets retain every LaTeX character with a warning", () => {
  const tex = String.raw`\frac{a_1+b}{\sqrt{x}}`;
  const source = `前 $${tex}$ 后\n\n$$${tex}$$`;
  for (const assets of [
    new Map(),
    new Map([[mathKey(tex), { error: "invalid TeX" }]]),
  ]) {
    const layout = layoutDocument(source, { variation: 0 }, undefined, assets);
    assert.equal(formulaItems(layout).length, 0);
    assert.equal(
      compact(
        bodyGlyphs(layout)
          .map((item) => item.text)
          .join(""),
      ),
      `前${tex}后${tex}`,
    );
    assert.ok(
      layout.warnings.some((warning) => warning.includes("LaTeX 原文")),
    );
  }
});

test("formula perturbation follows the seed and its rotated bounds stay inside narrow pages", () => {
  const assets = new Map([
    [mathKey("wide"), mathAsset(140, 3)],
    [mathKey("huge", true), mathAsset(100, 90)],
    [mathKey("tall"), mathAsset(5, 130)],
  ]);
  const source =
    "正文 $wide$ 后文\n\n$$huge$$\n\n| 内容 | 公式 |\n|---|---|\n| 保留 | $tall$ |";
  const options = { variation: 1, fontSize: 48, lineHeight: 3, margin: 160 };
  const first = layoutDocument(
    source,
    { ...options, seed: 42 },
    undefined,
    assets,
  );
  assert.deepEqual(
    formulaItems(first),
    formulaItems(
      layoutDocument(source, { ...options, seed: 42 }, undefined, assets),
    ),
  );
  assert.notDeepEqual(
    formulaItems(first),
    formulaItems(
      layoutDocument(source, { ...options, seed: 43 }, undefined, assets),
    ),
  );
  const regular = formulaItems(
    layoutDocument(source, { ...options, variation: 0 }, undefined, assets),
  );
  assert.ok(regular.every((item) => item.rotation === 0));
  for (let seed = 0; seed < 12; seed++) {
    const layout = layoutDocument(
      source,
      { ...options, seed },
      undefined,
      assets,
    );
    assert.equal(formulaItems(layout).length, 3);
    for (const item of formulaItems(layout)) {
      const cosine = Math.abs(Math.cos(item.rotation));
      const sine = Math.abs(Math.sin(item.rotation));
      const halfWidth = (item.width * cosine + item.height * sine) / 2;
      const halfHeight = (item.height * cosine + item.width * sine) / 2;
      const centerX = item.x + item.width / 2;
      const centerY = item.y + item.height / 2;
      assert.ok(centerX - halfWidth >= 160 - 0.000001);
      assert.ok(centerX + halfWidth <= 794 - 160 + 0.000001);
      assert.ok(centerY - halfHeight >= 160 - 0.000001);
      assert.ok(centerY + halfHeight <= 1123 - 160 + 0.000001);
    }
  }
});

test("baseline strength changes only vertical motion and zero settings flatten glyphs, markers and inline math", () => {
  const source = String.raw`# 上下起伏

手写文字应该有连续的呼吸感，**粗体**与[链接](https://example.com)也沿着相同的书写方向。行内 $x^2$ 与后面的字一起起伏。

- 列表标记跟随这一行。
1. 第二项内容，英文 words also move smoothly.

~~~
const answer = 42;
~~~

| 名称 | 内容 |
|---|---|
| 表格 | 文字 $x^2$ 和公式 |

$$x^2$$`;
  const assets = new Map([
    [mathKey("x^2"), mathAsset(2, 1.4)],
    [mathKey("x^2", true), mathAsset(2, 1.4)],
  ]);
  const options = { seed: 42, variation: 0.55, paper: "ruled" };
  const make = (extra) =>
    layoutDocument(source, { ...options, ...extra }, undefined, assets);
  const flat = make({ baselineWave: 0 });
  const normal = make({ baselineWave: 0.65 });
  const strong = make({ baselineWave: 1 });
  const inline = (layout) =>
    layout.pages
      .flatMap((page) => page.items)
      .filter(
        (item) =>
          item.kind === "glyph" || (item.kind === "math" && !item.display),
      );
  const fixedProperties = (layout) =>
    inline(layout).map(
      ({ y, offsetY, baselineOffsetY, baseline, ...item }) => item,
    );
  assert.deepEqual(fixedProperties(normal), fixedProperties(flat));
  assert.deepEqual(fixedProperties(strong), fixedProperties(flat));
  assert.equal(flat.pageCount, strong.pageCount);
  for (const item of inline(flat)) {
    assert.equal(item.baselineOffsetY, 0);
    assert.equal(
      item.kind === "math" ? item.baseline : item.y,
      item.nominalBaseline,
    );
  }
  for (const item of inline(make({ baselineWave: 1, variation: 0 }))) {
    assert.equal(item.baselineOffsetY, 0);
    assert.equal(
      item.kind === "math" ? item.baseline : item.y,
      item.nominalBaseline,
    );
  }
  assert.ok(
    inline(normal).some((item) => Math.abs(item.baselineOffsetY) > 1.5),
  );
  assert.ok(
    inline(normal).some(
      (item) => item.decoration && item.baselineOffsetY !== 0,
    ),
  );
  for (const item of inline(normal)) {
    assert.equal(
      item.kind === "math" ? item.baseline : item.y,
      item.nominalBaseline + item.baselineOffsetY,
    );
    if (item.kind === "math") assert.notEqual(item.baselineOffsetY, 0);
  }
  assert.deepEqual(
    inline(normal),
    inline(make({ baselineWave: 0.65, scale: 3 })),
  );
  assert.deepEqual(
    formulaItems(flat).filter((item) => item.display),
    formulaItems(strong).filter((item) => item.display),
  );
  assert.equal(DEFAULT_OPTIONS.baselineWave, 0.65);
  assert.equal(make({ baselineWave: -3 }).options.baselineWave, 0);
  assert.equal(make({ baselineWave: 3 }).options.baselineWave, 1);
});

const knownInkMeasure = (_text, style) => ({
  width: style.fontSize * 0.92,
  actualBoundingBoxLeft: style.fontSize * 0.02,
  actualBoundingBoxRight: style.fontSize * 0.9,
  actualBoundingBoxAscent: style.fontSize * 1.12,
  actualBoundingBoxDescent: style.fontSize * 0.34,
});
function verticalInkBounds(item) {
  if (item.kind === "math") {
    const halfHeight =
      (item.height * Math.abs(Math.cos(item.rotation)) +
        item.width * Math.abs(Math.sin(item.rotation))) /
      2;
    const center = item.y + item.height / 2;
    return [center - halfHeight, center + halfHeight];
  }
  const ys = [-0.02, 0.9].flatMap((x) =>
    [-1.12, 0.34].map(
      (y) =>
        item.y +
        item.fontSize *
          (x * (item.stretchX || 1) * Math.sin(item.rotation || 0) +
            y * (item.stretchY || 1) * Math.cos(item.rotation || 0)),
    ),
  );
  return [Math.min(...ys), Math.max(...ys)];
}

test("strong waves reserve ink space at page edges and between tightly led headings, lists and inline formulas", () => {
  const options = {
    variation: 1,
    baselineWave: 1,
    fontSize: 48,
    lineHeight: 1.25,
    margin: 160,
    paper: "blank",
    seed: 17,
  };
  const assets = new Map([[mathKey("fraction"), mathAsset(3, 4, 3)]]);
  const source = `# 大标题也要留足空间\n\n${"文字逐行排列，不能碰撞。".repeat(22)}\n\n- 列表 $fraction$ 后面继续写字。\n\n${"结尾文字。".repeat(24)}`;
  const layout = layoutDocument(source, options, knownInkMeasure, assets);
  assert.ok(layout.pageCount > 2);
  let moved = false;
  for (const page of layout.pages) {
    const rows = new Map();
    for (const item of page.items) {
      if (item.kind !== "glyph" && item.kind !== "math") continue;
      const [top, bottom] = verticalInkBounds(item);
      assert.ok(
        top >= options.margin - 0.000001,
        `Ink above page margin: ${top}`,
      );
      assert.ok(
        bottom <= 1123 - options.margin + 0.000001,
        `Ink below page margin: ${bottom}`,
      );
      const row = rows.get(item.line) || [Infinity, -Infinity];
      rows.set(item.line, [Math.min(row[0], top), Math.max(row[1], bottom)]);
      moved ||= Math.abs(item.baselineOffsetY) > 1;
    }
    const bands = [...rows.values()];
    for (let index = 1; index < bands.length; index++)
      assert.ok(
        bands[index][0] > bands[index - 1][1],
        "Neighboring lines must have separate ink envelopes.",
      );
  }
  assert.ok(
    moved,
    "Tight leading may limit waves, but must retain some visible motion.",
  );
  assert.equal(
    compact(
      bodyGlyphs(layout)
        .map((item) => item.text)
        .join(""),
    ),
    compact(
      parseMarkdown(source)
        .map((block) => block.text.replace("fraction", ""))
        .join(""),
    ),
  );
});

test("table waves and whole inline formulas stay within their padded row through page splitting", () => {
  const options = {
    variation: 1,
    baselineWave: 1,
    fontSize: 42,
    lineHeight: 1.25,
    margin: 120,
    paper: "blank",
    seed: 42,
  };
  const assets = new Map([[mathKey("fraction"), mathAsset(3, 4, 3)]]);
  const source = `| 内容 | 公式 |\n|---|---|\n${Array.from(
    { length: 8 },
    (_, index) => `| 第${index}行${"连续文字".repeat(12)} | $fraction$ 尾字 |`,
  ).join("\n")}`;
  const layout = layoutDocument(source, options, knownInkMeasure, assets);
  assert.equal(formulaItems(layout).length, 8);
  assert.ok(layout.pageCount > 2);
  for (const page of layout.pages) {
    const rectangles = page.items.filter(
      (item) =>
        item.kind === "rect" &&
        item.x === options.margin &&
        item.width === 794 - options.margin * 2 &&
        item.fill === "#fffefb",
    );
    for (const item of page.items) {
      if (item.kind !== "glyph" && item.kind !== "math") continue;
      const [inkTop, inkBottom] = verticalInkBounds(item);
      const row = rectangles.find(
        (rect) =>
          item.nominalBaseline > rect.y &&
          item.nominalBaseline < rect.y + rect.height,
      );
      assert.ok(row);
      assert.ok(
        inkTop >= row.y + 2,
        "Ink must clear the curved table's top border.",
      );
      assert.ok(
        inkBottom <= row.y + row.height - 2,
        "Ink must clear the curved table's bottom border.",
      );
      assert.ok(inkTop >= options.margin && inkBottom <= 1123 - options.margin);
      if (item.kind === "math")
        assert.equal(
          item.baseline,
          item.nominalBaseline + item.baselineOffsetY,
        );
    }
  }
});

test("weighted table columns reserve the actual width of their smallest unsplittable glyph", () => {
  const headers = ["短", ...Array(6).fill("长".repeat(30))];
  const source = `| ${headers.join(" | ")} |\n| ${headers.map(() => "---").join(" | ")} |\n| ${headers.map(() => "值").join(" | ")} |`;
  const measure = (text, style) => ({
    width: style.fontSize,
    actualBoundingBoxLeft: 1,
    actualBoundingBoxRight: style.fontSize + 2,
    actualBoundingBoxAscent: style.fontSize * 0.85,
    actualBoundingBoxDescent: style.fontSize * 0.15,
  });
  const layout = layoutDocument(source, {
    fontSize: 32, margin: 96, variation: 0, paper: "blank",
  }, measure);
  assert.ok(!layout.warnings.some((warning) => warning.includes("按行展开")));
  for (const page of layout.pages) {
    const verticals = page.items.filter((item) => item.kind === "line" && item.x1 === item.x2);
    for (const glyph of page.items.filter((item) => item.kind === "glyph")) {
      const bounds = verticals.filter((line) => glyph.nominalBaseline > line.y1 && glyph.nominalBaseline < line.y2);
      const left = bounds.filter((line) => line.x1 <= glyph.x).at(-1)?.x1;
      const right = bounds.find((line) => line.x1 > glyph.x)?.x1;
      assert.ok(glyph.x - 1 >= left + 2, `left ink crosses its table border: ${glyph.text}`);
      assert.ok(glyph.x + glyph.fontSize + 2 <= right - 2,
        `right ink crosses its table border: ${glyph.text} at ${glyph.x + glyph.fontSize + 2} > ${right}`);
    }
  }
});

test("table columns size visible formulas and keep naturally fitting notes on one line", () => {
  const note = "字与符号一样自然";
  const inspect = (tex) => {
    const source = `| 记录 | 表达式 | 备注 |\n|---|---|---|\n| 分数 | $${tex}$ | ${note} |`;
    const layout = layoutDocument(source, { fontSize: 32, variation: 0 }, undefined,
      new Map([[mathKey(tex), mathAsset(3.5, 1.8)]]));
    assert.equal(formulaItems(layout).length, 1);
    const noteGlyphs = bodyGlyphs(layout).filter((item) => note.includes(item.text));
    assert.equal(noteGlyphs.map((item) => item.text).join(""), note);
    assert.equal(new Set(noteGlyphs.map((item) => item.line)).size, 1);
    return layout.pages[0].items.filter((item) => item.kind === "line" && item.x1 === item.x2)
      .map((item) => item.x1);
  };
  assert.deepEqual(inspect("x"), inspect(String.raw`\mathord{\mathord{\mathord{x}}}`));
});

test("expanded wide tables retain math and emphasis from every header run", () => {
  const tex = String.raw`\frac{a}{b}`;
  const headers = [`**$${tex}$** *斜体*`, ...Array.from({ length: 8 }, (_, index) => `列${index + 2}`)];
  const source = `| ${headers.join(" | ")} |\n| ${headers.map(() => "---").join(" | ")} |\n| ${headers.map(() => "值").join(" | ")} |`;
  const layout = layoutDocument(source, { variation: 0 }, undefined,
    new Map([[mathKey(tex), mathAsset(1.2, 2, 1.3)]]));
  assert.ok(layout.warnings.some((warning) => warning.includes("按行展开")));
  assert.equal(formulaItems(layout).length, 1);
  assert.ok(bodyGlyphs(layout).filter((item) => "斜体".includes(item.text)).every((item) => item.italic));
  assert.ok(!bodyGlyphs(layout).some((item) => item.text === "\\"));
});

test("table expansion keeps italic overhang inside page margins after minimum widths reject the grid", () => {
  const headers = Array(8).fill("*f*");
  const source = `| ${headers.join(" | ")} |\n| ${headers.map(() => "---").join(" | ")} |\n| ${headers.map(() => "f").join(" | ")} |`;
  const options = { fontSize: 48, margin: 160, variation: 0, paper: "blank" };
  const measure = (_text, style) => ({
    width: style.fontSize * 0.45,
    actualBoundingBoxLeft: style.fontSize * 0.35,
    actualBoundingBoxRight: style.fontSize * 1.6,
    actualBoundingBoxAscent: style.fontSize * 0.8,
    actualBoundingBoxDescent: style.fontSize * 0.2,
  });
  const layout = layoutDocument(source, options, measure);
  assert.ok(layout.warnings.some((warning) => warning.includes("按行展开")));
  assert.ok(!layout.pages.flatMap((page) => page.items).some((item) => item.kind === "line"));
  for (const item of bodyGlyphs(layout)) {
    assert.ok(item.x - item.fontSize * 0.35 >= options.margin,
      `Expanded header ink crossed the left margin: ${item.x - item.fontSize * 0.35}`);
    assert.ok(item.x + item.fontSize * 1.6 <= 794 - options.margin,
      `Expanded cell ink crossed the right margin: ${item.x + item.fontSize * 1.6}`);
  }
  assert.equal(bodyGlyphs(layout).filter((item) => item.text === "f" && item.italic).length, 8);
});

test("header-only wide table expansion retains default header emphasis and its ink envelope", () => {
  const headers = Array(9).fill("*A*");
  const source = `| ${headers.join(" | ")} |\n| ${headers.map(() => "---").join(" | ")} |`;
  const options = { fontSize: 48, margin: 160, variation: 0, paper: "blank" };
  const layout = layoutDocument(source, options, (_text, style) => ({
    width: style.fontSize * 0.45,
    actualBoundingBoxLeft: style.fontSize * 0.35,
    actualBoundingBoxRight: style.fontSize * 1.6,
    actualBoundingBoxAscent: style.fontSize * 0.8,
    actualBoundingBoxDescent: style.fontSize * 0.2,
  }));
  const glyphs = bodyGlyphs(layout);
  assert.equal(glyphs.filter((item) => item.text === "A").length, 9);
  assert.ok(glyphs.filter((item) => item.text === "A").every((item) => item.bold && item.italic));
  for (const item of glyphs) {
    assert.ok(item.x - item.fontSize * 0.35 >= options.margin);
    assert.ok(item.x + item.fontSize * 1.6 <= 794 - options.margin);
  }
});

test("table allocation contains rotated ink and intact formulas, or expands when atomic minimums cannot fit", () => {
  const headers = ["短", ...Array(5).fill("长".repeat(30))];
  const tex = "fraction";
  const cells = ["短", "$fraction$", ...Array(4).fill("值")];
  const source = `| ${headers.join(" | ")} |\n| ${headers.map(() => "---").join(" | ")} |\n| ${cells.join(" | ")} |`;
  const assets = new Map([[mathKey(tex), mathAsset(1.5, 2.5, 1.8)]]);
  for (const seed of [1, 17, 42]) {
    const layout = layoutDocument(source, {
      fontSize: 32, margin: 96, variation: 1, paper: "blank", seed,
    }, knownInkMeasure, assets);
    assert.equal(formulaItems(layout).length, 1);
    assert.ok(!layout.warnings.some((warning) => warning.includes("按行展开")));
    for (const page of layout.pages) {
      const verticals = page.items.filter((item) => item.kind === "line" && item.x1 === item.x2);
      for (const item of page.items.filter((item) => item.kind === "glyph" || item.kind === "math")) {
        let xs;
        if (item.kind === "math") {
          const half = (item.width * Math.abs(Math.cos(item.rotation)) + item.height * Math.abs(Math.sin(item.rotation))) / 2;
          xs = [item.x + item.width / 2 - half, item.x + item.width / 2 + half];
        } else xs = [-0.02, 0.9].flatMap((x) => [-1.12, 0.34].map((y) =>
          item.x + item.fontSize * (x * item.stretchX * Math.cos(item.rotation) - y * item.stretchY * Math.sin(item.rotation)),
        ));
        const center = (Math.min(...xs) + Math.max(...xs)) / 2;
        const bounds = verticals.filter((line) => item.nominalBaseline > line.y1 && item.nominalBaseline < line.y2);
        const left = bounds.filter((line) => line.x1 < center).at(-1)?.x1;
        const right = bounds.find((line) => line.x1 > center)?.x1;
        assert.ok(Math.min(...xs) >= left + 5);
        assert.ok(Math.max(...xs) <= right - 5);
      }
    }
  }
  const expanded = layoutDocument(source, { fontSize: 32, margin: 96 },
    (_text, style) => style.fontSize * 4, assets);
  assert.ok(expanded.warnings.some((warning) => warning.includes("按行展开")));
  assert.equal(formulaItems(expanded).length, 1);
});

test("validated settings and parsed blocks cross the same layout interface without reparsing", () => {
  const options = normalizeOptions({ fontSize: 99, variation: -2, seed: "shared" });
  assert.ok(Object.isFrozen(options));
  assert.equal(normalizeOptions(options), options);
  assert.equal(options.fontSize, 48);
  assert.equal(options.variation, 0);
  const source = "# 标题\n\n内容 **保留**。";
  assert.deepEqual(layoutBlocks(parseMarkdown(source), options), layoutDocument(source, options));
  assert.throws(() => { options.fontSize = 200; }, TypeError);
});

test("list bullets and task boxes use seeded symbol strokes and retain the zero-strength font fallback", () => {
  const source = "- 普通项\n- [x] 已完成\n- [ ] 未完成";
  const markers = (options) => layoutDocument(source, options).pages.flatMap((page) => page.items)
    .filter((item) => item.kind === "glyph" && item.decoration);
  const first = markers({ seed: 42, variation: 0.6, scale: 1 });
  assert.deepEqual(first.map((item) => item.text), ["•", "☑", "☐"]);
  assert.ok(first.every((item) => item.symbolStrokes?.length));
  assert.deepEqual(first, markers({ seed: 42, variation: 0.6, scale: 3 }));
  assert.notDeepEqual(first, markers({ seed: 43, variation: 0.6 }));
  assert.ok(markers({ variation: 0 }).every((item) => !item.symbolStrokes));
});

test("shared table borders have one seeded path, pinned endpoints and no ink at zero strength", () => {
  const source = "| A | B |\n|---|---|\n| 1 | 2 |";
  const lines = (options) => layoutDocument(source, { ...options, paper: "blank" })
    .pages.flatMap((page) => page.items).filter((item) => item.kind === "line");
  const first = lines({ seed: 42, variation: 0.6, scale: 1 });
  assert.equal(first.length, 9, "Two table rows must share exactly one horizontal border.");
  const items = layoutDocument(source).pages[0].items;
  const lastBackground = items.findLastIndex((item) => item.kind === "rect");
  const shared = items.findIndex((item) => item.kind === "line" &&
    item.y1 === items[lastBackground].y && item.y2 === items[lastBackground].y);
  assert.ok(shared > lastBackground, "Both row backgrounds must be painted before their shared border.");
  assert.deepEqual(first, lines({ seed: 42, variation: 0.6, scale: 3 }));
  assert.notDeepEqual(first, lines({ seed: 43, variation: 0.6 }));
  for (const line of first) {
    assert.match(line.penPath, /C/);
    const commands = line.penPath.match(/[MCQLZ][^MCQLZ]*/g);
    const point = (command) => command.match(/-?\d+(?:\.\d+)?/g).map(Number).slice(-2);
    const firstCap = commands.findIndex((command) => command.startsWith("Q"));
    const topStart = point(commands[0]);
    const topEnd = point(commands[firstCap - 1]);
    const lowerEnd = point(commands[firstCap + 1]);
    const lowerStart = point(commands.at(-4));
    for (const [a, b, x, y] of [[topStart, lowerStart, line.x1, line.y1], [topEnd, lowerEnd, line.x2, line.y2]]) {
      assert.ok(Math.abs((a[0] + b[0]) / 2 - x) < 0.00011);
      assert.ok(Math.abs((a[1] + b[1]) / 2 - y) < 0.00011);
    }
  }
  assert.ok(lines({ variation: 0 }).every((item) => !item.penPath));
  const maximumCurve = (strokeAmplitude) => {
    const border = lines({ seed: 42, variation: 0.6, strokeAmplitude })
      .find((item) => item.y1 === item.y2);
    const commands = border.penPath.match(/[MCQLZ][^MCQLZ]*/g);
    const point = (command) => command.match(/-?\d+(?:\.\d+)?/g).map(Number).slice(-2);
    const firstCap = commands.findIndex((command) => command.startsWith("Q"));
    const top = commands.slice(0, firstCap).map(point);
    const lower = [commands[firstCap + 1], ...commands.slice(firstCap + 2).filter((command) => command.startsWith("C"))]
      .map(point).reverse();
    return Math.max(...top.map((p, index) => Math.abs((p[1] + lower[index][1]) / 2 - border.y1)));
  };
  assert.ok(maximumCurve(2) > maximumCurve(0.5) * 2,
    "The table's shared, pinned borders must still respond visibly to curvature strength.");
});

test("page numbers use the selected font and stable lightweight handwriting at every export scale", () => {
  const make = (options) => layoutDocument("内容", { fontFamily: "KaiTi", ...options }).pages[0].footer;
  const first = make({ variation: 0.6, seed: 42, scale: 1 });
  assert.ok(first.every((item) => item.fontFamily === "KaiTi"));
  assert.equal(first.map((item) => item.text).join(""), "1 / 1");
  assert.deepEqual(first, make({ variation: 0.6, seed: 42, scale: 3 }));
  assert.deepEqual(first, layoutDocument("另一段更长的正文。".repeat(4),
    { fontFamily: "KaiTi", variation: 0.6, seed: 42, scale: 1 }).pages[0].footer);
  assert.notDeepEqual(first, make({ variation: 0.6, seed: 43 }));
  assert.ok(make({ variation: 0 }).every((item) => item.rotation === 0 && item.y === 1096 && item.fontSize === 11));
});
