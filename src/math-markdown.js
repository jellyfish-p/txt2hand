import { Marked } from "marked";

export const mathKey = (tex, display = false) =>
  `${display ? "display" : "inline"}:${tex}`;

function escapedAt(source, index) {
  let slashes = 0;
  for (let cursor = index - 1; cursor >= 0 && source[cursor] === "\\"; cursor--)
    slashes++;
  return slashes % 2 === 1;
}

function closingDelimiter(source, delimiter, start) {
  let index = source.indexOf(delimiter, start);
  while (index !== -1 && escapedAt(source, index))
    index = source.indexOf(delimiter, index + delimiter.length);
  return index;
}

const displayMath = {
  name: "displayMath",
  level: "block",
  start(source) {
    return source.match(/(?:^|\n) {0,3}(?:\$\$|\\\[)/)?.index;
  },
  tokenizer(source) {
    const opening = /^ {0,3}(\$\$|\\\[)/.exec(source);
    if (!opening) return;
    const closing = opening[1] === "$$" ? "$$" : "\\]";
    let end = closingDelimiter(source, closing, opening[0].length);
    while (end !== -1) {
      const suffix = /^[ \t]*(?:\n|$)/.exec(source.slice(end + closing.length));
      if (suffix) {
        const tex = source.slice(opening[0].length, end).trim();
        if (!tex) return;
        const raw = source.slice(0, end + closing.length + suffix[0].length);
        return { type: "displayMath", raw, tex, text: tex, display: true };
      }
      end = closingDelimiter(source, closing, end + closing.length);
    }
  },
};

const inlineMath = {
  name: "inlineMath",
  level: "inline",
  start(source) {
    for (let index = 0; index < source.length; index++) {
      if (escapedAt(source, index)) continue;
      if (source.startsWith("\\(", index) || source.startsWith("\\[", index))
        return index;
      if (source[index] === "$" && source[index - 1] !== "$") return index;
    }
  },
  tokenizer(source) {
    if (source.startsWith("\\(")) {
      const end = closingDelimiter(source, "\\)", 2);
      if (end === -1) return { type: "mathLiteral", raw: source, text: source };
      if (!source.slice(2, end).trim() || /\n\s*\n/.test(source.slice(2, end)))
        return;
      const tex = source.slice(2, end).trim();
      return {
        type: "inlineMath",
        raw: source.slice(0, end + 2),
        tex,
        text: tex,
        display: false,
      };
    }
    if (source.startsWith("\\[") || source.startsWith("$$")) {
      const closing = source.startsWith("$$") ? "$$" : "\\]";
      const end = closingDelimiter(source, closing, 2);
      if (end === -1) return { type: "mathLiteral", raw: source, text: source };
      const tex = source.slice(2, end).trim();
      if (!tex) return;
      return {
        type: "inlineMath",
        raw: source.slice(0, end + 2),
        tex,
        text: tex,
        display: true,
      };
    }
    if (source[0] !== "$" || source[1] === "$" || /\s/.test(source[1] || " "))
      return;
    const end = closingDelimiter(source, "$", 1);
    if (end === -1 && !/\d/.test(source[1]))
      return { type: "mathLiteral", raw: source, text: source };
    if (
      end <= 1 ||
      source[end + 1] === "$" ||
      /\d/.test(source[end + 1] || "") ||
      /\s/.test(source[end - 1]) ||
      source.slice(1, end).includes("\n")
    )
      return;
    const tex = source.slice(1, end);
    return {
      type: "inlineMath",
      raw: source.slice(0, end + 1),
      tex,
      text: tex,
      display: false,
    };
  },
};

// This instance is private: math support never changes another Marked consumer.
const markdown = new Marked({ gfm: true, breaks: false });
markdown.use({ extensions: [displayMath, inlineMath] });

export const lexMathMarkdown = (source) => markdown.lexer(source);
