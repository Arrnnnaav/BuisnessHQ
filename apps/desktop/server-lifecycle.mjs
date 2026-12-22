import { spawn } from "node:child_process";
import { basename, dirname } from "node:path";

const READY_LINE = /BusinessOS dashboard: http:\/\/127\.0\.0\.1:(\d+)/;

export function externalHttpUrl(value, localOrigin) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.origin !== localOrigin ? url.href : null;
  } catch { return null; }
}

export async function startLocalServer({ executable, script, dataRoot, appRoot, spawnProcess = spawn, timeoutMs = 30_000, stopGraceMs = 5_000, stopForceMs = 5_000 }) {
  const child = spawnProcess(executable, [script], {
    cwd: basename(appRoot).toLowerCase() === "app.asar" ? dirname(appRoot) : appRoot,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "1",
      HOST: "127.0.0.1",
      PORT: "0",
      BUSINESSOS_DATA_ROOT: dataRoot,
      BUSINESSOS_STORAGE: "json",
      BUSINESSOS_DEVELOPER_MODE: "0",
      BUSINESSOS_DESKTOP_MODE: "1",
    },
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  let output = "";
  let errors = "";
  let settled = false;
  let timer;
  let stopping;
  let startupCode;
  child.on("message", (message) => { if (message?.type === "businessos.startup-error" && ["AUDIT_UNREADABLE", "AUTH_UNREADABLE"].includes(message.code)) startupCode = message.code; });
  const stop = () => {
    if (stopping) return stopping;
    if (child.exitCode != null || child.signalCode != null) return Promise.reject(new Error("The local server did not stop cleanly. Reopen BusinessOS and check recent work before retrying."));
    stopping = new Promise((resolve, reject) => {
      let forceDeadline;
      let forced = false;
      const onExit = (code, signal) => { clearTimeout(graceDeadline); clearTimeout(forceDeadline); if (forced || code !== 0 || signal) reject(new Error("The local server did not stop cleanly. Reopen BusinessOS and check recent work before retrying.")); else resolve(); };
      const kill = () => { forced = true; try { child.kill(); } catch { /* The exit deadline still determines whether it stopped. */ } };
      const graceDeadline = setTimeout(() => {
        forceDeadline = setTimeout(() => {
          child.removeListener("exit", onExit);
          reject(new Error("Could not confirm that the BusinessOS server stopped. Restart your computer before retrying."));
        }, stopForceMs);
        kill();
      }, stopGraceMs);
      child.once("exit", onExit);
      if (child.connected) child.send({ type: "businessos.shutdown" }, (error) => { if (error) kill(); });
      else kill();
    });
    return stopping;
  };
  const url = await new Promise((resolve, reject) => {
    const fail = (error) => { if (!settled) { settled = true; clearTimeout(timer); void stop().catch(() => {}); reject(error); } };
    child.once("error", () => fail(Object.assign(new Error("BusinessOS could not start its local server."), { diagnosticCode: "SERVER_LAUNCH_FAILED" })));
    child.once("exit", (code) => {
      const inUse = errors.includes("BusinessOS data directory is already in use");
      const message = inUse ? "BusinessOS data is already open in another process. Close it and retry." : startupCode === "AUDIT_UNREADABLE" ? "BusinessOS could not read or repair its system event log. Your data was not deleted. Keep the data folder and contact support." : startupCode === "AUTH_UNREADABLE" ? "BusinessOS could not read its account data. Your data was not deleted. Keep the data folder and contact support." : `BusinessOS server stopped before startup (exit ${code}).`;
      fail(Object.assign(new Error(message), { diagnosticCode: inUse ? "DATA_IN_USE" : startupCode ?? "SERVER_EXITED" }));
    });
    child.stderr.on("data", (chunk) => { errors = (errors + chunk.toString()).slice(-2048); });
    child.stdout.on("data", (chunk) => {
      output = (output + chunk.toString()).slice(-1024);
      const match = output.match(READY_LINE);
      if (match && !settled) { settled = true; clearTimeout(timer); resolve(`http://127.0.0.1:${match[1]}`); }
    });
    timer = setTimeout(() => fail(Object.assign(new Error("BusinessOS server did not start within 30 seconds."), { diagnosticCode: "STARTUP_TIMEOUT" })), timeoutMs);
  });
  return { url, child, stop };
}
