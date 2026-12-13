import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { startLocalServer } from "../apps/desktop/server-lifecycle.mjs";
import { verifyDesktopPackage } from "../scripts/verify-desktop-package.mjs";

test("packaged server reports a corrupt owner hash without changing workspace files", async () => {
  assert.equal((await verifyDesktopPackage()).verdict, "PASS");
  const root = await mkdtemp(join(tmpdir(), "bos-packaged-auth-"));
  const appRoot = resolve("dist-desktop/win-unpacked/resources/app.asar");
  const account = JSON.stringify({ users: [{ id: "owner-1", email: "owner@example.test", salt: "legacy-salt", passwordHash: "g".repeat(128) }], sessions: [] });
  const tasks = JSON.stringify([{ id: "task-1", tenantId: "owner-1", title: "Existing owner task" }]);
  try {
    await writeFile(join(root, "auth.json"), account);
    await writeFile(join(root, "tasks.json"), tasks);
    const startup = startLocalServer({ executable: resolve("dist-desktop/win-unpacked/BusinessOS.exe"), script: join(appRoot, "apps/server.mjs"), appRoot, dataRoot: root });
    await assert.rejects(startup.then(async (server) => { await server.stop(); throw new Error("Server accepted a corrupt password hash"); }), (error) => error.diagnosticCode === "AUTH_UNREADABLE");
    assert.equal(await readFile(join(root, "auth.json"), "utf8"), account);
    assert.equal(await readFile(join(root, "tasks.json"), "utf8"), tasks);
  } finally { await rm(root, { recursive: true, force: true }); }
});
