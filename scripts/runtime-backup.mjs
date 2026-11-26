import { parseArgs } from "node:util";
import { resolve } from "node:path";
import { backupRuntime, restoreRuntime } from "../core/storage/runtime-backup.mjs";

const { values, positionals } = parseArgs({ allowPositionals: true, options: {
  "data-root": { type: "string" }, file: { type: "string" }, offline: { type: "boolean" }, help: { type: "boolean" },
} });
if (values.help) {
  console.log("Usage: npm run data:backup -- --offline --file=<outside-data-root.bos> [--data-root=<data>]\n       npm run data:restore -- --offline --file=<backup.bos> --data-root=<new-directory>\nSet BUSINESSOS_BACKUP_PASSWORD securely. Stop all writers first. Restore revokes owner sessions.");
} else {
  try {
    if (!values.offline || !values.file) throw new Error("Stop API/operator/jobs, then supply --offline and --file");
    const dataRoot = resolve(values["data-root"] ?? process.env.BUSINESSOS_DATA_ROOT ?? "data");
    const password = process.env.BUSINESSOS_BACKUP_PASSWORD;
    if (positionals[0] === "backup") console.log(JSON.stringify(await backupRuntime({ dataRoot, output: values.file, password })));
    else if (positionals[0] === "restore") {
      if (!values["data-root"]) throw new Error("Restore requires an explicit new --data-root directory");
      console.log(JSON.stringify(await restoreRuntime({ dataRoot, input: values.file, password })));
    } else throw new Error("Choose backup or restore");
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
