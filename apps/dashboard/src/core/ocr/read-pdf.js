import { rowsFromWords } from "./ocr-engine.js";

// Resolves to { lines } for a PDF with real text, or { pictures } (canvases) for a scan.
// Pages 1, 2 and the last are read: bill details sit on the first page, totals on the last.
export async function openPdf(file) {
  const [pdfjs, worker] = await Promise.all([import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs?url")]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), wasmUrl: "/pdf/", standardFontDataUrl: "/pdf/", enableXfa: false });
  try {
    let document_;
    try { document_ = await task.promise; } catch (cause) { throw new Error(cause?.name === "PasswordException" ? "This PDF is locked with a password. Save an unlocked copy, or take a screenshot of it." : "This PDF could not be opened. It may be damaged.", { cause }); }
    const pages = []; for (const number of new Set([1, Math.min(2, document_.numPages), document_.numPages])) pages.push(await document_.getPage(number));
    const lines = [];
    for (const page of pages) lines.push(...rowsFromWords(textWords((await page.getTextContent()).items, page.getViewport({ scale: 1 }).transform, pdfjs.Util.transform)));
    if (lines.join("").replace(/[^A-Za-z0-9]/g, "").length >= 40) return { lines };
    const pictures = [];
    for (const page of pages) {
      const base = page.getViewport({ scale: 1 }); const viewport = page.getViewport({ scale: 2000 / Math.max(base.width, base.height) });
      const canvas = document.createElement("canvas"); canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
      await page.render({ canvas, viewport }).promise; pictures.push(canvas);
    }
    return { pictures };
  } finally { await task.destroy(); }
}

// PDF text pieces in the shape the row builder already understands (page points, y down).
export function textWords(items, pageTransform, multiply) {
  return items.filter((item) => item.str?.trim()).map((item) => {
    const [a, b, c, d, x, y] = multiply(pageTransform, item.transform); const angle = Math.atan2(b, a); const h = Math.hypot(c, d) || item.height || 10; const w = item.width || h;
    return { text: item.str.trim(), box: { cx: x + (w / 2) * Math.cos(angle) + (h / 2) * Math.sin(angle), cy: y + (w / 2) * Math.sin(angle) - (h / 2) * Math.cos(angle), w, h, angle } };
  });
}
