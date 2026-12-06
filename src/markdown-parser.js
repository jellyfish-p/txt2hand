import { lexMathMarkdown } from "./math-markdown.js";

export const MAX_INPUT_CHARACTERS = 20000;

function decodeEntities(text = "") {
  const named = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
  return String(text).replace(
    /&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi,
    (match, entity) => {
      if (entity[0] !== "#") return named[entity.toLowerCase()] ?? match;
      const hex = entity[1]?.toLowerCase() === "x";
      const point = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
      return point > 0 &&
        point <= 0x10ffff &&
        !(point >= 0xd800 && point <= 0xdfff)
        ? String.fromCodePoint(point)
        : "\ufffd";
    },
  );
}

function inlineRuns(tokens, inherited = {}) {
  const result = [];
  for (const token of tokens || []) {
    if (
      token.type === "strong" ||
      token.type === "em" ||
      token.type === "del" ||
      token.type === "link"
    ) {
      const style = { ...inherited };
      if (token.type === "strong") style.bold = true;
      if (token.type === "em") style.italic = true;
      if (token.type === "del") style.strike = true;
      if (token.type === "link") style.link = token.href || "";
      result.push(
        ...inlineRuns(
          token.tokens || [{ type: "text", text: token.text }],
          style,
        ),
      );
    } else if (token.type === "inlineMath") {
      result.push({
        ...inherited,
        math: true,
        tex: token.tex,
        text: token.tex,
        display: Boolean(token.display),
      });
    } else if (token.type === "image") {
      result.push({
        ...inherited,
        text: `[图片：${decodeEntities(token.text || "未命名图片")}]`,
        image: true,
      });
    } else if (token.type === "html") {
      // Keep an explicit marker for diagnostics; never feed HTML into the DOM.
      result.push({ ...inherited, text: "", htmlOmitted: true });
    } else if (token.type === "br") {
      result.push({ ...inherited, text: "\n" });
    } else if (token.type === "codespan") {
      result.push({ ...inherited, text: token.text || "", code: true });
    } else if (token.type === "escape") {
      result.push({ ...inherited, text: token.text || "" });
    } else if (token.tokens?.length) {
      result.push(...inlineRuns(token.tokens, inherited));
    } else if (typeof token.text === "string") {
      // Decode exactly once from the original inline source. Marked may already
      // normalize numeric references in token.text; code and escapes stay literal.
      result.push({
        ...inherited,
        text: decodeEntities(token.raw ?? token.text),
      });
    } else if (typeof token.raw === "string") {
      result.push({ ...inherited, text: decodeEntities(token.raw) });
    }
  }
  return result;
}

const runText = (runs) => runs.map((run) => run.text).join("");

/**
 * Parse Markdown into a flat array of safe blocks. Runs preserve inline emphasis.
 * List/quote nesting is represented by depth/quoteDepth, never by HTML strings.
 */
export function parseMarkdown(markdown = "") {
  const source = String(markdown ?? "").replace(/\r\n?/g, "\n");
  if (Array.from(source).length > MAX_INPUT_CHARACTERS) {
    throw new Error("文稿超过 20,000 字符，请分成几份后再生成。");
  }
  const blocks = [];
  function visit(tokens, context = {}) {
    for (const token of tokens || []) {
      const common = {
        depth: context.depth || 0,
        quoteDepth: context.quoteDepth || 0,
      };
      if (token.type === "space") continue;
      if (
        token.type === "heading" ||
        token.type === "paragraph" ||
        token.type === "text"
      ) {
        const runs = inlineRuns(
          token.tokens || [{ type: "text", text: token.text || "" }],
        );
        const pushText = (textRuns) =>
          blocks.push({
            ...common,
            type: token.type === "heading" ? "heading" : "paragraph",
            ...(token.type === "heading" ? { level: token.depth } : {}),
            runs: textRuns,
            text: runText(textRuns),
          });
        if (runs.some((run) => run.math && run.display)) {
          let pending = [];
          for (const run of runs) {
            if (run.math && run.display) {
              if (runText(pending).trim()) pushText(pending);
              pending = [];
              blocks.push({
                ...common,
                type: "math",
                tex: run.tex,
                text: run.tex,
                display: true,
              });
            } else pending.push(run);
          }
          if (runText(pending).trim()) pushText(pending);
        } else pushText(runs);
      } else if (token.type === "list") {
        let number = Number(token.start) || 1;
        for (const item of token.items || []) {
          const start = blocks.length;
          visit(item.tokens || [], { ...context, depth: common.depth + 1 });
          const first = blocks[start];
          const listDetails = {
            ordered: Boolean(token.ordered),
            number,
            checked: item.task ? Boolean(item.checked) : null,
          };
          if (first && first.type === "paragraph") {
            first.type = "list-item";
            Object.assign(first, listDetails);
          } else {
            blocks.splice(start, 0, {
              ...common,
              depth: common.depth + 1,
              type: "list-item",
              runs: [],
              text: "",
              ...listDetails,
            });
          }
          number += 1;
        }
      } else if (token.type === "blockquote") {
        visit(token.tokens, { ...context, quoteDepth: common.quoteDepth + 1 });
      } else if (token.type === "displayMath") {
        blocks.push({
          ...common,
          type: "math",
          tex: token.tex,
          text: token.tex,
          display: true,
        });
      } else if (token.type === "code") {
        if (
          ["math", "latex", "tex"].includes(
            (token.lang || "").trim().split(/\s+/)[0].toLowerCase(),
          )
        ) {
          blocks.push({
            ...common,
            type: "math",
            tex: token.text || "",
            text: token.text || "",
            display: true,
          });
          continue;
        }
        blocks.push({
          ...common,
          type: "code",
          text: token.text || "",
          language: token.lang || "",
        });
      } else if (token.type === "table") {
        const cell = (value) => {
          const runs = inlineRuns(
            value.tokens || [{ type: "text", text: value.text || "" }],
          ).map((run) => (run.math ? { ...run, display: false } : run));
          return { runs, text: runText(runs) };
        };
        blocks.push({
          ...common,
          type: "table",
          header: token.header.map(cell),
          rows: token.rows.map((row) => row.map(cell)),
          align: token.align || [],
        });
      } else if (token.type === "hr") {
        blocks.push({ ...common, type: "hr" });
      } else if (token.type === "html") {
        blocks.push({
          ...common,
          type: "notice",
          text: "[HTML 内容已省略]",
          runs: [{ text: "[HTML 内容已省略]", htmlOmitted: true }],
        });
      } else if (token.tokens?.length) {
        visit(token.tokens, context);
      }
    }
  }
  visit(lexMathMarkdown(source));
  return blocks;
}

