// Test-only: pause one auth write after it reaches the atomic rename boundary.
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { join, basename } from "node:path";

const originalRename = fs.rename;
const root = process.env.BUSINESSOS_DATA_ROOT;
const exists = (path) => fs.access(path).then(() => true, () => false);
let paused = false;
fs.rename = async (from, to) => {
  if (!paused && basename(to) === "auth.json" && await exists(join(root, "pause-auth-write"))) {
    paused = true;
    await fs.writeFile(join(root, "auth-write-paused"), "paused");
    while (!await exists(join(root, "release-auth-write"))) await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return originalRename(from, to);
};
syncBuiltinESMExports();
