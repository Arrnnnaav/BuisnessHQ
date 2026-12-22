// Reads text from a picture inside this worker so the page stays responsive. The models and
// the runtime ship with BusinessOS, so nothing is downloaded and the picture never leaves
// this computer. The runtime files are the ones the offline voice model already uses.
import * as ort from "onnxruntime-web/webgpu";
import { readText } from "./ocr-engine.js";

ort.env.wasm.wasmPaths = { mjs: "/ort/ort-wasm-simd-threaded.asyncify.mjs", wasm: "/ort/ort-wasm-simd-threaded.asyncify.wasm" };
ort.env.wasm.numThreads = 1;

let engine;
const file = async (name) => { const response = await fetch(`/ocr/${name}`); if (!response.ok) throw new Error(`The text reader file ${name} is missing. Reinstall BusinessOS.`); return response; };
const start = async () => {
  const session = async (name) => ort.InferenceSession.create(new Uint8Array(await (await file(name)).arrayBuffer()), { executionProviders: ["wasm"] });
  const characters = (await (await file("characters.txt")).text()).replaceAll("\r", "").split("\n");
  return { ort, characters, detector: await session("detect.onnx"), reader: await session("read.onnx") };
};

self.onmessage = async ({ data }) => {
  try {
    engine ??= start();
    self.postMessage({ id: data.id, lines: await readText(await engine, data.image) });
  } catch (error) {
    engine = undefined;
    self.postMessage({ id: data.id, error: error?.message ?? "The picture could not be read" });
  }
};
