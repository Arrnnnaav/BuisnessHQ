import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkSiteContract } from "../scripts/site-contract-check.mjs";

const root = await mkdtemp(join(tmpdir(), "businessos-site-contract-"));
const manifest = { version: 1, site: { url: "https://customer.test", defaultBranch: "main" }, editable: [{ path: "public/llms.txt", type: "llms_txt" }] };
try {
  await mkdir(join(root, "public"));
  await writeFile(join(root, "public/llms.txt"), "# Verified company\n\nOur public business information.\n");
  await writeFile(join(root, "seo.manifest.json"), JSON.stringify(manifest));
  assert.equal((await checkSiteContract(root)).verdict, "PASS");
  manifest.site.url = "https://example.com";
  await writeFile(join(root, "seo.manifest.json"), JSON.stringify(manifest));
  assert.equal((await checkSiteContract(root)).verdict, "BLOCKED", "Starter placeholders cannot count as a customer handoff");
  manifest.site.url = "https://customer.test";
  manifest.editable[0].path = "public/missing.txt";
  await writeFile(join(root, "seo.manifest.json"), JSON.stringify(manifest));
  assert.equal((await checkSiteContract(root)).verdict, "BLOCKED");
  manifest.editable[0].path = "../private.txt";
  await writeFile(join(root, "seo.manifest.json"), JSON.stringify(manifest));
  assert.equal((await checkSiteContract(root)).verdict, "BLOCKED");
  console.log("site contract self-test passed (valid handoff, placeholder URL, missing file, traversal denial)");
} finally { await rm(root, { recursive: true, force: true }); }
