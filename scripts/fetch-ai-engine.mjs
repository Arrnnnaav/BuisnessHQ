import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// llama.cpp (MIT) for Windows x64: runs on the graphics card through Vulkan when there is
// one and on the processor otherwise. Upgrade by changing both values together.
const BUILD = "b13683";
const SHA256 = "1ead5466700663b7229ec90b5634e68352a88eb206726462352778610ce95f3a";
const NEEDED = /^(llama-server\.exe|(llama|llama-common|llama-server-impl|mtmd|ggml|ggml-base|ggml-vulkan|ggml-cpu-[a-z0-9]+|libomp)\.dll|LICENSE-LLVM-OpenMP)$/;
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

// Puts the engine in vendor/ai-engine, where the packager and a source checkout both find it.
export async function fetchAiEngine(root = resolve(".")) {
  if (process.platform !== "win32") throw new Error("The built-in AI engine is packaged on Windows only");
  const vendor = resolve(root, "vendor"); const zip = join(vendor, `llama-${BUILD}.zip`); const target = join(vendor, "ai-engine"); const work = join(vendor, "ai-engine.tmp");
  await mkdir(vendor, { recursive: true });
  if (!existsSync(zip) || sha256(await readFile(zip)) !== SHA256) {
    const response = await fetch(`https://github.com/ggml-org/llama.cpp/releases/download/${BUILD}/llama-${BUILD}-bin-win-vulkan-x64.zip`, { signal: AbortSignal.timeout(10 * 60_000) });
    if (!response.ok) throw new Error(`AI engine download failed (${response.status})`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (sha256(bytes) !== SHA256) throw new Error("AI engine download did not match its pinned SHA-256");
    await writeFile(zip, bytes);
  }
  await rm(work, { recursive: true, force: true }); await mkdir(work);
  const system = join(process.env.SystemRoot ?? "C:\\Windows", "System32");
  execFileSync(join(system, "tar.exe"), ["-xf", zip, "-C", work]); // Windows' own tar reads zip files
  for (const name of await readdir(work)) if (!NEEDED.test(name)) await rm(join(work, name), { recursive: true, force: true });
  if (!existsSync(join(work, "llama-server.exe"))) throw new Error("AI engine archive has no llama-server.exe");
  // A new Windows computer may not have the Visual C++ runtime. Microsoft allows shipping these beside the program.
  for (const name of ["msvcp140.dll", "vcruntime140.dll", "vcruntime140_1.dll"]) await copyFile(join(system, name), join(work, name));
  await copyFile(resolve(root, "apps/desktop/LICENSE-llama.cpp.txt"), join(work, "LICENSE-llama.cpp"));
  await rm(target, { recursive: true, force: true }); await rename(work, target);
  return target;
}

if (resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) console.log(await fetchAiEngine());
