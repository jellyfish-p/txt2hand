import { renderPage } from "../handwriting.js";
import { prepareDocument } from "../document-preparation.js";
import { MAX_PAGES, PAGE_WIDTH, PAGE_HEIGHT, normalizeOptions } from "../handwriting-options.js";

const nextFrame = () =>
  new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

export const canvasToBlob = (canvas) =>
  new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob
          ? resolve(blob)
          : reject(new Error("图片编码失败，请降低导出清晰度后重试。")),
      "image/png",
    ),
  );

export function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function deriveFilename(markdown) {
  const heading = markdown.match(/^#{1,6}\s+(.+)$/m)?.[1] || "手写文稿";
  return (
    heading
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, "")
      .replace(/[*_`]/g, "")
      .slice(0, 60)
      .trim() || "手写文稿"
  );
}

export async function createExportArtifact({
  format,
  source,
  sections,
  options,
  scale,
  filename,
  pageNumbers = true,
  strict = false,
  onProgress = () => {},
}) {
  const exportOptions = normalizeOptions({ ...options, scale: scale ?? options?.scale });
  let canvas;
  try {
    onProgress("正在准备…");
    await nextFrame();
    const pages = [], warnings = [];
    for (const text of sections || [source]) {
      const layout = await prepareDocument(text, exportOptions);
      pages.push(...layout.pages);
      warnings.push(...layout.warnings);
      if (pages.length > MAX_PAGES) throw new Error(`文稿超过 ${MAX_PAGES} 页，请分批导出。`);
    }
    const uniqueWarnings = [...new Set(warnings)];
    if (strict && uniqueWarnings.length) throw new Error(uniqueWarnings.join("\n"));
    const name = filename
      ? filename.replace(/\.(png|pdf|zip)$/i, "").replace(/[<>:"/\\|?*\x00-\x1f]/g, "").slice(0, 60).trim() || "手写文稿"
      : deriveFilename(source || sections[0]);
    const count = pages.length;
    const pdf =
      format === "pdf"
        ? new (await import("jspdf")).jsPDF({
            orientation: "portrait",
            unit: "mm",
            format: "a4",
            compress: true,
          })
        : null;
    const files = {};
    let singleBlob;
    for (let index = 0; index < count; index++) {
      onProgress(`正在导出 ${index + 1} / ${count}`);
      await nextFrame();
      const page = pageNumbers ? pages[index] : { ...pages[index], footer: [] };
      canvas = renderPage(page, exportOptions);
      if (pdf) {
        if (index > 0) pdf.addPage();
        pdf.addImage(
          canvas.toDataURL("image/jpeg", 0.96),
          "JPEG",
          0,
          0,
          210,
          297,
        );
      } else {
        const blob = await canvasToBlob(canvas);
        if (count === 1) singleBlob = blob;
        else
          files[`${name}-${String(index + 1).padStart(3, "0")}.png`] =
            new Uint8Array(await blob.arrayBuffer());
      }
      canvas.width = 1;
      canvas.height = 1;
      canvas = null;
    }
    const outputFormat = pdf ? "pdf" : singleBlob ? "png" : "zip";
    let blob;
    if (pdf) {
      pdf.setProperties({ title: name, creator: "纸间 · txt2hand" });
      blob = pdf.output("blob");
    } else if (singleBlob) {
      blob = singleBlob;
    } else {
      const { zipSync } = await import("fflate");
      blob = new Blob([zipSync(files, { level: 0 })], { type: "application/zip" });
    }
    return {
      blob, filename: `${name}.${outputFormat}`, format: outputFormat,
      pageCount: count, warnings: uniqueWarnings, pageNumbers,
      width: Math.round(PAGE_WIDTH * exportOptions.scale),
      height: Math.round(PAGE_HEIGHT * exportOptions.scale),
    };
  } finally {
    if (canvas) {
      canvas.width = 1;
      canvas.height = 1;
    }
  }
}

export async function runExport(request) {
  const artifact = await createExportArtifact(request);
  triggerDownload(artifact.blob, artifact.filename);
  return artifact.pageCount;
}

export async function exportSinglePagePng({
  pageData,
  pageIndex,
  source,
  options,
  scale,
}) {
  const canvas = renderPage(pageData, { ...options, scale });
  try {
    const blob = await canvasToBlob(canvas);
    const name = deriveFilename(source);
    const suffix = String(pageIndex + 1).padStart(3, "0");
    triggerDownload(blob, `${name}-${suffix}.png`);
  } finally {
    canvas.width = 1;
    canvas.height = 1;
  }
}

export async function copyCurrentPageImage(pageData, options, scale) {
  if (
    typeof ClipboardItem === "undefined" ||
    !navigator.clipboard?.write
  ) {
    throw new Error("当前浏览器环境不支持复制图片到剪贴板，请使用导出 PNG。");
  }
  const canvas = renderPage(pageData, { ...options, scale });
  try {
    const blob = await canvasToBlob(canvas);
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
  } finally {
    canvas.width = 1;
    canvas.height = 1;
  }
}
