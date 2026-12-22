// Text recognition with PP-OCRv6 (PaddleOCR, Apache-2.0): one small model finds the text
// lines, a second reads each line. No browser or Node APIs here, so the worker and the
// tests run the same code. Images are { data: RGBA bytes, width, height }.

const DETECT = { maxSide: 1600, threshold: 0.2, boxThreshold: 0.4, unclip: 1.4 };
const READ_HEIGHT = 48;
const MIN_CONFIDENCE = 0.5;

// Bilinear sample of a rotated rectangle into a width x height CHW tensor, BGR order.
function sample(image, { cx, cy, w, h, angle }, width, height, mean, std) {
  const out = new Float32Array(3 * width * height); const plane = width * height;
  const cos = Math.cos(angle); const sin = Math.sin(angle);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const u = ((x + 0.5) / width - 0.5) * w; const v = ((y + 0.5) / height - 0.5) * h;
    const sx = Math.min(image.width - 1, Math.max(0, cx + u * cos - v * sin - 0.5));
    const sy = Math.min(image.height - 1, Math.max(0, cy + u * sin + v * cos - 0.5));
    const x0 = Math.floor(sx); const y0 = Math.floor(sy); const fx = sx - x0; const fy = sy - y0;
    const x1 = Math.min(x0 + 1, image.width - 1); const y1 = Math.min(y0 + 1, image.height - 1);
    const a = (y0 * image.width + x0) * 4; const b = (y0 * image.width + x1) * 4; const c = (y1 * image.width + x0) * 4; const d = (y1 * image.width + x1) * 4;
    for (let channel = 0; channel < 3; channel++) {
      const source = 2 - channel; const data = image.data;
      const value = (data[a + source] * (1 - fx) + data[b + source] * fx) * (1 - fy) + (data[c + source] * (1 - fx) + data[d + source] * fx) * fy;
      out[channel * plane + y * width + x] = (value / 255 - mean[channel]) / std[channel];
    }
  }
  return out;
}

// Turns the detector's probability map into one rotated box per connected text region.
export function boxesFromMap(map, width, height) {
  const seen = new Uint8Array(map.length); const stack = []; const boxes = [];
  for (let start = 0; start < map.length; start++) {
    if (seen[start] || map[start] <= DETECT.threshold) continue;
    const points = []; let score = 0; let sumX = 0; let sumY = 0;
    seen[start] = 1; stack.push(start);
    while (stack.length) {
      const at = stack.pop(); const x = at % width; const y = (at - x) / width;
      points.push(x, y); score += map[at]; sumX += x; sumY += y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx; const ny = y + dy; const next = ny * width + nx;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height || seen[next] || map[next] <= DETECT.threshold) continue;
        seen[next] = 1; stack.push(next);
      }
    }
    const count = points.length / 2;
    if (count < 12 || score / count < DETECT.boxThreshold) continue;
    const mx = sumX / count; const my = sumY / count; let xx = 0; let yy = 0; let xy = 0;
    for (let i = 0; i < points.length; i += 2) { const dx = points[i] - mx; const dy = points[i + 1] - my; xx += dx * dx; yy += dy * dy; xy += dx * dy; }
    // Short words have no reliable slope; only clearly wide regions get an angle.
    const angle = xx > 9 * yy ? 0.5 * Math.atan2(2 * xy, xx - yy) : 0;
    const cos = Math.cos(angle); const sin = Math.sin(angle);
    let minU = Infinity; let maxU = -Infinity; let minV = Infinity; let maxV = -Infinity;
    for (let i = 0; i < points.length; i += 2) {
      const dx = points[i] - mx; const dy = points[i + 1] - my; const u = dx * cos + dy * sin; const v = dy * cos - dx * sin;
      if (u < minU) minU = u; if (u > maxU) maxU = u; if (v < minV) minV = v; if (v > maxV) maxV = v;
    }
    const w = maxU - minU + 1; const h = maxV - minV + 1; const grow = (w * h * DETECT.unclip) / (2 * (w + h));
    const u = (minU + maxU) / 2; const v = (minV + maxV) / 2;
    boxes.push({ cx: mx + u * cos - v * sin + 0.5, cy: my + u * sin + v * cos + 0.5, w: w + 2 * grow, h: h + 2 * grow, angle });
  }
  return boxes;
}

// Joins words that sit on the same printed row, following the page's overall tilt.
export function rowsFromWords(words) {
  const angles = words.filter((word) => word.box.w > 4 * word.box.h).map((word) => word.box.angle).sort((a, b) => a - b);
  const tilt = angles[Math.floor(angles.length / 2)] ?? 0; const cos = Math.cos(tilt); const sin = Math.sin(tilt);
  const placed = words.map((word) => ({ ...word, x: word.box.cx * cos + word.box.cy * sin, y: word.box.cy * cos - word.box.cx * sin })).sort((a, b) => a.y - b.y);
  const rows = [];
  for (const word of placed) {
    const row = rows.at(-1); const last = row?.at(-1);
    if (last && Math.abs(word.y - last.y) < 0.4 * Math.min(word.box.h, last.box.h)) row.push(word); else rows.push([word]);
  }
  return rows.map((row) => row.sort((a, b) => a.x - b.x).map((word) => word.text).join("  "));
}

function decode(logits, steps, classes, characters) {
  let text = ""; let previous = 0; let total = 0; let count = 0;
  for (let step = 0; step < steps; step++) {
    let best = 0; let value = -Infinity;
    for (let index = 0; index < classes; index++) { const next = logits[step * classes + index]; if (next > value) { value = next; best = index; } }
    if (best && best !== previous) { text += characters[best - 1] ?? " "; total += value; count++; }
    previous = best;
  }
  return { text: text.trim(), confidence: count ? total / count : 0 };
}

// `ort` is the ONNX runtime; `detector` and `reader` are loaded sessions.
export async function readText({ ort, detector, reader, characters }, image) {
  const scale = Math.min(1, DETECT.maxSide / Math.max(image.width, image.height));
  const width = Math.max(32, Math.round((image.width * scale) / 32) * 32); const height = Math.max(32, Math.round((image.height * scale) / 32) * 32);
  const whole = { cx: image.width / 2, cy: image.height / 2, w: image.width, h: image.height, angle: 0 };
  const input = sample(image, whole, width, height, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]);
  const found = await detector.run({ [detector.inputNames[0]]: new ort.Tensor("float32", input, [1, 3, height, width]) });
  const words = [];
  for (const small of boxesFromMap(found[detector.outputNames[0]].data, width, height)) {
    const sx = image.width / width; const sy = image.height / height;
    const box = { cx: small.cx * sx, cy: small.cy * sy, w: small.w * sx, h: small.h * sy, angle: small.angle };
    const readWidth = Math.min(3200, Math.max(16, Math.round((READ_HEIGHT * box.w) / box.h)));
    const line = sample(image, box, readWidth, READ_HEIGHT, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5]);
    const read = await reader.run({ [reader.inputNames[0]]: new ort.Tensor("float32", line, [1, 3, READ_HEIGHT, readWidth]) });
    const output = read[reader.outputNames[0]]; const result = decode(output.data, output.dims[1], output.dims[2], characters);
    if (result.text && result.confidence >= MIN_CONFIDENCE) words.push({ ...result, box });
  }
  return rowsFromWords(words);
}
