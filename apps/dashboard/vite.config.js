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
