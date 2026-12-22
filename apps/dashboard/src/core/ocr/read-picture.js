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

// The copy that is kept with the bill. Large photos are made smaller so years of bills fit in a backup.
export async function billCopy(file) {
  let copy = file;
  if (file.type !== "application/pdf" && file.size > 600_000) {
    const bitmap = await createImageBitmap(file);
    try { copy = await new Promise((resolve, reject) => { draw(bitmap, 2000).canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("This picture could not be saved."))), "image/jpeg", 0.8); }); } finally { bitmap.close(); }
  }
  if (copy.size > 8_000_000) throw new Error("This file is larger than 8 MB, so it cannot be kept.");
  const url = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(new Error("The file could not be read.")); reader.readAsDataURL(copy); });
  return { mimeType: copy.type, dataBase64: url.slice(url.indexOf(",") + 1) };
}

function draw(bitmap, maxSide) {
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas"); canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.fillStyle = "#fff"; context.fillRect(0, 0, canvas.width, canvas.height); // transparent screenshots
  context.imageSmoothingQuality = "high"; context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return { canvas, context };
}

function readImage(bitmap) {
  const { canvas, context } = draw(bitmap, MAX_SIDE);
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
