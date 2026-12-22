import { copyFileSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The voice model's runtime (ONNX Runtime WebAssembly) is served from this app instead of
// a CDN, so offline voice works in the desktop app under its `connect-src 'self'` policy.
const ORT_FILES = ["ort-wasm-simd-threaded.asyncify.mjs", "ort-wasm-simd-threaded.asyncify.wasm"];
const localOrt = () => ({
  name: "businessos-local-ort",
  buildStart() {
    const dist = dirname(createRequire(import.meta.url).resolve("onnxruntime-web")); // …/onnxruntime-web/dist
    const out = new URL("./public/ort/", import.meta.url);
    mkdirSync(out, { recursive: true });
    // Decoders for scanned PDFs, served the same way.
    const pdf = dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json")); const pdfOut = new URL("./public/pdf/", import.meta.url);
    mkdirSync(pdfOut, { recursive: true });
    for (const file of ["jbig2.wasm", "openjpeg.wasm", "qcms_bg.wasm", "LICENSE_JBIG2", "LICENSE_OPENJPEG", "LICENSE_QCMS"]) copyFileSync(join(pdf, "wasm", file), new URL(file, pdfOut));
    for (const file of readdirSync(join(pdf, "standard_fonts"))) copyFileSync(join(pdf, "standard_fonts", file), new URL(file, pdfOut));
    for (const file of ORT_FILES) copyFileSync(join(dist, file), new URL(file, out));
  },
  // onnxruntime-web also asks Vite to emit its wasm; the worker loads /ort/ instead, so the
  // emitted 27 MB copy is never fetched and is dropped from the package.
  writeBundle({ dir }) {
    for (const file of readdirSync(join(dir, "assets"))) if (/^ort-wasm.*\.wasm$/.test(file)) rmSync(join(dir, "assets", file));
  },
});

// The build output is a plain static bundle served by apps/server.mjs. No extra runtime
// process ships with the product (see spec R4).
export default defineConfig({
  plugins: [react(), localOrt()],
  build: { outDir: "dist", emptyOutDir: true },
  worker: { format: "es" },
  server: { proxy: { "/api": "http://127.0.0.1:4173", "/models": "http://127.0.0.1:4173" } },
});
