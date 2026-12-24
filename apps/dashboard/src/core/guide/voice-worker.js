// Offline speech recognition. Runs Whisper inside this worker so the page stays responsive;
// the model and its runtime are both served by the local BusinessOS server, and nothing
// is fetched from the internet here (allowRemoteModels is off).
import { env, pipeline } from "@huggingface/transformers";

const MODEL = "onnx-community/whisper-base";
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = "/models/voice/";
env.useBrowserCache = false;
env.useWasmCache = false;
env.backends.onnx.wasm.wasmPaths = { mjs: "/ort/ort-wasm-simd-threaded.asyncify.mjs", wasm: "/ort/ort-wasm-simd-threaded.asyncify.wasm" };

let recognizer;

self.onmessage = async ({ data }) => {
  try {
    recognizer ??= pipeline("automatic-speech-recognition", MODEL, { dtype: { encoder_model: "q8", decoder_model_merged: "q8" }, device: "wasm" });
    const output = await (await recognizer)(data.audio, { task: "transcribe", language: data.language, chunk_length_s: 30 });
    self.postMessage({ id: data.id, text: String(output?.text ?? "").trim() });
  } catch (error) {
    recognizer = undefined;
    self.postMessage({ id: data.id, error: error?.message ?? "Voice recognition failed" });
  }
};
