import childProcess from "node:child_process";
import { writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { promisify } from "node:util";

const original = childProcess.execFile;
function mocked(command, ...args) { return original(command, ...args); }
mocked[promisify.custom] = async (command, args, options) => {
  if (command !== "agent-reach") return promisify(original)(command, args, options);
  await writeFile(process.env.BUSINESSOS_TEST_SEARCH_MARKER, "running");
  await new Promise((resolve) => setTimeout(resolve, 1000));
  return { stdout: JSON.stringify({ schema_version: 1, ok: true, items: [{ url: "https://example.test/source", title: "Source" }] }), stderr: "" };
};
childProcess.execFile = mocked;
syncBuiltinESMExports();
