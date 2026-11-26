import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("catalog API requires review and rejects stale or changed imports", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-catalog-review-"));
  const child = spawn(process.execPath, ["apps/server.mjs"], { env: { ...process.env, BUSINESSOS_DATA_ROOT: root, BUSINESSOS_STORAGE: "json", BUSINESSOS_DESKTOP_MODE: "1", HOST: "127.0.0.1", PORT: "0" }, stdio: ["ignore", "pipe", "pipe", "ipc"] });
  try {
    const origin = await new Promise((resolve, reject) => {
      let output = ""; const timer = setTimeout(() => reject(new Error("Server startup timeout")), 15000);
      child.stdout.on("data", (chunk) => { output += chunk; const match = output.match(/BusinessOS dashboard: (http:\/\/127\.0\.0\.1:\d+)/); if (match) { clearTimeout(timer); resolve(match[1]); } });
      child.once("exit", () => { clearTimeout(timer); reject(new Error("Server exited before startup")); });
    });
    const post = (path, input, token) => fetch(`${origin}${path}`, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(input) });
    const registration = await post("/api/auth/register", { name: "Catalog owner", email: "catalog-review@example.test", password: "Synthetic-catalog-password-2026" });
    const token = (await registration.json()).session.token;
    const input = { files: [{ name: "catalog.csv", format: "csv", content: "Name,Price\nFlyers,20\n" }] };
    assert.equal((await post("/api/catalog/workbook/import", input, token)).status, 400);
    const preview = await (await post("/api/catalog/workbook/preview", input, token)).json();
    assert.equal(preview.addedRows, 1);
    assert.equal(preview.added[0].name, "Flyers");
    const altered = { ...input, files: [{ ...input.files[0], content: "Name,Price\nFlyers,999\n" }], reviewToken: preview.reviewToken };
    assert.equal((await post("/api/catalog/workbook/import", altered, token)).status, 400);
    assert.equal((await post("/api/catalog/workbook", { type: "add-row", cells: { name: "Other" } }, token)).status, 200);
    assert.equal((await post("/api/catalog/workbook/import", { ...input, reviewToken: preview.reviewToken }, token)).status, 400);
    const fresh = await (await post("/api/catalog/workbook/preview", input, token)).json();
    const applied = await post("/api/catalog/workbook/import", { ...input, reviewToken: fresh.reviewToken }, token);
    assert.equal(applied.status, 201);
    assert.ok((await applied.json()).workbook.rows.some((row) => row.cells.name === "Flyers"));
    const quoted = { files: [{ name: "quoted.csv", format: "csv", content: 'Name,Price\n"Brochure, large",30\n"Multiline\nitem",40\n' }] };
    const quotedReview = await (await post("/api/catalog/workbook/preview", quoted, token)).json();
    assert.deepEqual(quotedReview.added.map((row) => row.name), ["Brochure, large", "Multiline\nitem"]);
    const malformed = { files: [{ name: "bad.csv", format: "csv", content: 'Name,Price\n"Flyer"unexpected,20\n' }] };
    const malformedReview = await post("/api/catalog/workbook/preview", malformed, token);
    assert.equal(malformedReview.status, 400);
    assert.match((await malformedReview.json()).error, /quoting/i);
    const duplicateHeaders = { files: [{ name: "bad.csv", format: "csv", content: "Name,name\nOne,Two\n" }] };
    assert.equal((await post("/api/catalog/workbook/preview", duplicateHeaders, token)).status, 400);
    const xlsx = { files: [{ name: "file.xlsx", format: "xlsx", content: "AAAA" }] };
    const unavailable = await post("/api/catalog/workbook/preview", xlsx, token);
    assert.equal(unavailable.status, 400);
    assert.match((await unavailable.json()).error, /save|export.*CSV/i);
    const exportResponse = await fetch(`${origin}/api/catalog/workbook/export`, { headers: { authorization: `Bearer ${token}` } });
    assert.equal(exportResponse.status, 403);
    assert.match((await exportResponse.json()).error, /CSV/);
    const next = { files: [{ name: "next.csv", format: "csv", content: "Name,Price\nBanners,50\n" }] };
    const nextReview = await (await post("/api/catalog/workbook/preview", next, token)).json();
    const simultaneous = await Promise.all([post("/api/catalog/workbook/import", { ...next, reviewToken: nextReview.reviewToken }, token), post("/api/catalog/workbook/import", { ...next, reviewToken: nextReview.reviewToken }, token)]);
    assert.deepEqual(simultaneous.map((response) => response.status).sort(), [201, 400], "the same reviewed import cannot be applied twice concurrently");
    for (let index = 0; index < 2; index++) assert.equal((await post("/api/catalog/workbook", { type: "add-row", cells: { name: "Duplicate" } }, token)).status, 200);
    const ambiguous = await post("/api/catalog/workbook/preview", { files: [{ name: "ambiguous.csv", format: "csv", content: "Name,Price\nDuplicate,50\n" }] }, token);
    assert.equal(ambiguous.status, 400);
    assert.match((await ambiguous.json()).error, /multiple.*name/i);
  } finally {
    if (child.exitCode === null) await new Promise((resolve) => { child.once("exit", resolve); child.send({ type: "businessos.shutdown" }); });
    await rm(root, { recursive: true, force: true });
  }
});
