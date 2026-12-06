const ACTIONS = {
  heading: { mode: "line", prefix: "## ", placeholder: "小节标题" },
  bold: { mode: "wrap", before: "**", after: "**", placeholder: "重点文字" },
  list: { mode: "line", prefix: "- ", placeholder: "列表项" },
  checklist: { mode: "line", prefix: "- [ ] ", placeholder: "待办事项" },
  quote: { mode: "line", prefix: "> ", placeholder: "摘录句子" },
  inlineMath: { mode: "wrap", before: "$", after: "$", placeholder: "a^2 + b^2 = c^2" },
  blockMath: {
    mode: "block",
    text: "$$\n\\int_0^1 x^2\\,dx = \\frac{1}{3}\n$$",
  },
  table: {
    mode: "block",
    text: "| 项目 | 说明 |\n| --- | --- |\n| 内容一 | 备注 |",
  },
  divider: { mode: "block", text: "---" },
};

function applyAction(editor, actionName, onChange) {
  const action = ACTIONS[actionName];
  if (!action) return;
  const start = editor.selectionStart;
  const end = editor.selectionEnd;
  const value = editor.value;
  const selected = value.slice(start, end);

  let nextText;
  let selStart;
  let selEnd;

  if (action.mode === "wrap") {
    const inner = selected || action.placeholder;
    const inserted = `${action.before}${inner}${action.after}`;
    nextText = value.slice(0, start) + inserted + value.slice(end);
    selStart = start + action.before.length;
    selEnd = selStart + inner.length;
  } else if (action.mode === "line") {
    const lineStart = value.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
    if (selected) {
      const lines = value
        .slice(lineStart, end)
        .split("\n")
        .map((line) => `${action.prefix}${line}`)
        .join("\n");
      nextText = value.slice(0, lineStart) + lines + value.slice(end);
      selStart = lineStart;
      selEnd = lineStart + lines.length;
    } else {
      const inserted = `${action.prefix}${action.placeholder}`;
      const prefixGap =
        start > 0 && value[start - 1] !== "\n" ? "\n" : "";
      nextText =
        value.slice(0, start) + prefixGap + inserted + value.slice(end);
      selStart = start + prefixGap.length + action.prefix.length;
      selEnd = selStart + action.placeholder.length;
    }
  } else {
    const beforeGap =
      start === 0
        ? ""
        : value.slice(Math.max(0, start - 2), start) === "\n\n"
          ? ""
          : value[start - 1] === "\n"
            ? "\n"
            : "\n\n";
    const afterGap =
      end === value.length
        ? "\n"
        : value.slice(end, end + 2) === "\n\n"
          ? ""
          : value[end] === "\n"
            ? "\n"
            : "\n\n";
    const inserted = `${beforeGap}${action.text}${afterGap}`;
    nextText = value.slice(0, start) + inserted + value.slice(end);
    selStart = start + beforeGap.length;
    selEnd = selStart + action.text.length;
  }

  editor.value = nextText;
  editor.focus();
  editor.setSelectionRange(selStart, selEnd);
  onChange();
}

export function attachEditorEnhancements({
  editor,
  toolbar,
  dropZone,
  dropOverlay,
  onInputChange,
  onFileDrop,
}) {
  toolbar.addEventListener("click", (event) => {
    const button = event.target.closest("[data-md-action]");
    if (!button) return;
    applyAction(editor, button.dataset.mdAction, onInputChange);
  });

  // Tab indentation & quick formatting shortcuts inside the editor
  editor.addEventListener("keydown", (event) => {
    if (event.key === "Tab" && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      const start = editor.selectionStart;
      const end = editor.selectionEnd;
      editor.value =
        editor.value.slice(0, start) + "  " + editor.value.slice(end);
      editor.setSelectionRange(start + 2, start + 2);
      onInputChange();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
      const key = event.key.toLowerCase();
      if (key === "b") {
        event.preventDefault();
        applyAction(editor, "bold", onInputChange);
      } else if (key === "m") {
        event.preventDefault();
        applyAction(editor, "inlineMath", onInputChange);
      }
    }
  });

  // Drag-and-drop Markdown / text file onto editor
  let dragDepth = 0;
  const hasFiles = (event) =>
    Array.from(event.dataTransfer?.types || []).includes("Files");

  dropZone.addEventListener("dragenter", (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepth++;
    dropOverlay.hidden = false;
  });

  dropZone.addEventListener("dragover", (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  });

  dropZone.addEventListener("dragleave", (event) => {
    if (!hasFiles(event)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dropOverlay.hidden = true;
  });

  dropZone.addEventListener("drop", (event) => {
    dragDepth = 0;
    dropOverlay.hidden = true;
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;
    event.preventDefault();
    onFileDrop(file);
  });
}
