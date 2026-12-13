import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { test } from "node:test";
import { verifyDesktopPackage } from "../scripts/verify-desktop-package.mjs";

const require = createRequire(import.meta.url);
const { listPackage } = require("@electron/asar");
const sensitiveName = (path) => /(^|[\\/])(\.env(?:\.[^\\/]*)?|\.vault-key)$|\.(?:pfx|p12|pem|key)$/i.test(path);

test("secret filename detection covers nested Windows and POSIX paths", () => {
  for (const path of ["/plugins/.env", "\\core\\.env.production", "/core/.vault-key", "/plugins/signing.PFX", "\\private\\owner.key"]) assert.equal(sensitiveName(path), true);
  for (const path of ["/core/security/credential-vault.mjs", "/apps/dashboard/index.html", "/core/monkey.js"]) assert.equal(sensitiveName(path), false);
});

test("verified desktop archive excludes common secret filenames", async () => {
  assert.equal((await verifyDesktopPackage()).verdict, "PASS");
  const entries = listPackage(resolve("dist-desktop/win-unpacked/resources/app.asar"));
  const matches = entries.filter(sensitiveName);
  assert.equal(matches.length, 0, "Desktop archive contains one or more forbidden secret filenames");
});
