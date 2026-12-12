import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
const { updaterEnabled } = createRequire(import.meta.url)("./updater.cjs");

const signed = "provider: github\nowner: x\nrepo: y\npublisherName:\n  - Example Ltd\n";
const base = { isPackaged: true, platform: "win32", env: {}, updateConfigText: "provider: github\npublisherName: Example Ltd\n" };

test("updates run only for packaged, signed, installed Windows builds", () => {
  assert.equal(updaterEnabled(base), true);
  assert.equal(updaterEnabled({ ...base, updateConfigText: signed }), true, "list form written by electron-builder");
  assert.equal(updaterEnabled({ ...base, updateConfigText: "provider: github\n" }), false, "unsigned build has no publisher to verify");
  assert.equal(updaterEnabled({ ...base, updateConfigText: null }), false);
  assert.equal(updaterEnabled({ ...base, isPackaged: false }), false);
  assert.equal(updaterEnabled({ ...base, platform: "darwin" }), false);
  assert.equal(updaterEnabled({ ...base, env: { PORTABLE_EXECUTABLE_DIR: "C:\\x" } }), false);
  assert.equal(updaterEnabled({ ...base, env: { BUSINESSOS_DISABLE_UPDATES: "1" } }), false);
});
