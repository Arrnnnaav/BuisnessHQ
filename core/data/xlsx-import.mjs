import { spawn } from "node:child_process";

export async function parseXlsx(base64, name = "workbook.xlsx") {
  if (!base64) throw new Error("An XLSX file is required");
  const python = process.env.BUSINESSOS_PYTHON ?? (process.platform === "win32" ? "py" : "python3");
  const args = process.platform === "win32" && python === "py" ? ["-3.12", "scripts/xlsx_bridge.py"] : ["scripts/xlsx_bridge.py"];
  const cwd = new URL("../../", import.meta.url);
  return new Promise((resolve, reject) => {
    const child = spawn(python, args, { cwd, windowsHide: true });
    let stdout = ""; let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolve({ name, ...JSON.parse(stdout) }) : reject(new Error(stderr || `XLSX parser exited with ${code}`)));
    child.stdin.end(JSON.stringify({ operation: "read", data: base64 }));
  });
}
