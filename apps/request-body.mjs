export async function readLimitedBody(request, maxBytes = 2_000_000) {
  const chunks = []; let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.byteLength;
    if (bytes > maxBytes) throw new Error("Request body is too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, bytes).toString("utf8");
}

export async function parseJsonBody(request, maxBytes = 2_000_000) {
  const data = await readLimitedBody(request, maxBytes);
  try { return data ? JSON.parse(data) : {}; }
  catch { throw new Error("Request body must be valid JSON"); }
}
