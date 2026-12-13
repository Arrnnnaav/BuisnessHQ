#!/usr/bin/env node
import { mkdir, writeFile, copyFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = resolve(fileURLToPath(new URL(".", import.meta.url)));
const projectRoot = resolve(__dirname, "..");

async function install() {
  console.log("Installing OpenAI Ads plugin...");

  // Create asset directories
  await mkdir(resolve(projectRoot, "apps/dashboard/public/assets/icons"), { recursive: true });
  await mkdir(resolve(projectRoot, "apps/dashboard/public/assets/screenshots"), { recursive: true });

  // Create placeholder icon
  const iconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/><polyline points="17 8 12 3 7 8"/><line x1="22" y1="3" x2="22" y2="3.01"/><path d="M12 12h.01"/><path d="M19 12h.01"/></svg>`;
  await writeFile(resolve(projectRoot, "apps/dashboard/public/assets/icons/openai-ads.svg"), iconSvg);

  console.log("OpenAI Ads plugin installed successfully!");
}

install().catch(err => {
  console.error("Install failed:", err);
  process.exit(1);
});
