const MAX_BYTES = 25 * 1024 * 1024;
const MAX_SIDE = 2400; // enough for small print on an A4 photo, and keeps memory low
export const PICTURE_TYPES = "image/png,image/jpeg,image/webp,application/pdf";

let worker;
let request = 0;

// Resolves to the printed lines of a photo, screenshot or PDF, top to bottom.
export async function readPicture(file) {
  if (!PICTURE_TYPES.split(",").includes(file.type)) throw new Error("Choose a photo, screenshot or PDF (JPG, PNG, WebP or PDF).");
  if (file.size > MAX_BYTES) throw new Error("This file is larger than 25 MB. Choose a smaller one.");
  if (file.type === "application/pdf") {
    const { lines = [], pictures = [] } = await (await import("./read-pdf.js")).openPdf(file);
    for (const picture of pictures) lines.push(...await readImage(picture));
    return lines;
  }
  let bitmap;
  try { bitmap = await createImageBitmap(file); } catch { throw new Error("This picture could not be opened. It may be damaged."); }
  try { return await readImage(bitmap); } finally { bitmap.close(); }
}

function readImage(bitmap) {
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas"); canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.fillStyle = "#fff"; context.fillRect(0, 0, canvas.width, canvas.height); // transparent screenshots
  context.imageSmoothingQuality = "high"; context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);

  worker ??= new Worker(new URL("./ocr-worker.js", import.meta.url), { type: "module" });
  const current = worker; const id = (request += 1);
  return new Promise((resolve, reject) => {
    const finish = (error, lines) => {
      clearTimeout(timer); current.removeEventListener("message", onMessage); current.removeEventListener("error", onFailure);
      if (error) { current.terminate(); if (worker === current) worker = undefined; reject(error); } else resolve(lines);
    };
    const onMessage = ({ data: reply }) => { if (reply.id === id) finish(reply.error ? new Error(reply.error) : null, reply.lines); };
    const onFailure = () => finish(new Error("The text reader could not start. Type the details instead."));
    const timer = setTimeout(() => finish(new Error("Reading this picture took too long. Try a closer, clearer photo.")), 60_000);
    current.addEventListener("message", onMessage); current.addEventListener("error", onFailure);
    current.postMessage({ id, image: { data, width, height } }, [data.buffer]);
  });
}
