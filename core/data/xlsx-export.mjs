import { spawn } from "node:child_process";

export async function createXlsx(workbook) {
  const python = process.env.BUSINESSOS_PYTHON ?? (process.platform === "win32" ? "py" : "python3");
  const args = process.platform === "win32" && python === "py" ? ["-3.12", "scripts/xlsx_bridge.py"] : ["scripts/xlsx_bridge.py"];
  const cwd = new URL("../../", import.meta.url);
  return new Promise((resolve, reject) => {
    const child = spawn(python, args, { cwd, windowsHide: true }); let stdout = ""; let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; }); child.stderr.on("data", (chunk) => { stderr += chunk; }); child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolve(JSON.parse(stdout).data) : reject(new Error(stderr || `XLSX writer exited with ${code}`)));
    child.stdin.end(JSON.stringify({ operation: "write", workbook }));
  });
}
