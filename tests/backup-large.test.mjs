import assert from "node:assert/strict";
import { createCipheriv, randomBytes, scryptSync } from "node:crypto";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const modulePath = process.env.BUSINESSOS_TEST_PACKAGED_BACKUP
  ? pathToFileURL(resolve("dist-desktop/win-unpacked/resources/app.asar/core/storage/runtime-backup.mjs")).href
  : "../core/storage/runtime-backup.mjs";
const { restoreRuntime } = await import(modulePath);

test("restore accepts a valid backup over 65 MiB within the documented content and file limits", { timeout: 180_000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-large-"));
  const password = "synthetic-password-2026";
  try {
    const data = randomBytes(64 * 1024 * 1024);
    const files = [{ path: "artifact.bin", data: data.toString("base64") }];
    for (let i = 0; i < 9999; i++) files.push({ path: randomBytes(100).toString("hex"), data: "" });
    const magic = Buffer.from("BOSBACK1"), salt = randomBytes(16), iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", scryptSync(password, salt, 32), iv);
    cipher.setAAD(magic);
    const archive = gzipSync(Buffer.from(JSON.stringify({ version: 1, files })));
    const content = Buffer.concat([cipher.update(archive), cipher.final()]);
    const backup = join(root, "large.bos");
    await writeFile(backup, Buffer.concat([magic, salt, iv, cipher.getAuthTag(), content]));
    assert.ok((await stat(backup)).size > 65 * 1024 * 1024);
    const destination = join(root, "restored");
    const result = await restoreRuntime({ input: backup, dataRoot: destination, password });
    assert.equal(result.files, 10000);
    assert.deepEqual(await readFile(join(destination, "artifact.bin")), data);
  } finally { await rm(root, { recursive: true, force: true }); }
});
