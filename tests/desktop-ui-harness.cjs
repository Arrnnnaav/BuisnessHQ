// Test-only entry point. Never included in the desktop package.
const { app, BrowserWindow, dialog } = require("electron");
const { isAbsolute, join } = require("node:path");
const { appendFileSync, existsSync, statSync, unlinkSync } = require("node:fs");
const profile = process.env.BUSINESSOS_TEST_PROFILE;
const port = process.env.BUSINESSOS_TEST_CDP_PORT;
const packagedApp = process.env.BUSINESSOS_TEST_PACKAGED_ASAR;
const archive = process.env.BUSINESSOS_TEST_ARCHIVE;
const crashDialog = process.env.BUSINESSOS_TEST_EXIT_DURING_DIALOG;
if (process.env.BUSINESSOS_TEST_BLOCK_OUTBOUND === "1") {
  const childProcess = require("node:child_process");
  const { syncBuiltinESMExports } = require("node:module");
  const { pathToFileURL } = require("node:url");
  const spawn = childProcess.spawn;
  childProcess.spawn = (executable, args, options) => spawn(executable, ["--import", pathToFileURL(join(__dirname, "fixtures", "block-outbound.mjs")).href, ...args], options);
  syncBuiltinESMExports();
}
if (["save", "open"].includes(crashDialog)) {
  const childProcess = require("node:child_process");
  const { syncBuiltinESMExports } = require("node:module");
  const spawn = childProcess.spawn;
  let server;
  childProcess.spawn = (...args) => { server = spawn(...args); return server; };
  syncBuiltinESMExports();
  const crash = async () => {
    if (!server || server.exitCode != null) throw new Error("Test server is not running");
    await new Promise((resolve, reject) => {
      server.once("exit", resolve);
      if (!server.kill()) reject(new Error("Could not stop test server"));
    });
    return { canceled: true };
  };
  if (crashDialog === "save") dialog.showSaveDialog = crash;
  else dialog.showOpenDialog = crash;
}
if (!profile || !isAbsolute(profile) || !statSync(profile).isDirectory() || !/^\d+$/.test(port ?? "")) throw new Error("An isolated test profile and port are required");
// Retained only in isolated test profiles; records lifecycle outcomes without workspace data.
{
  const childProcess = require("node:child_process");
  const { syncBuiltinESMExports } = require("node:module");
  const spawn = childProcess.spawn;
  childProcess.spawn = (...args) => {
    const child = spawn(...args);
    if (Array.isArray(args[1]) && args[1].some((arg) => String(arg).replaceAll("\\", "/").endsWith("/apps/server.mjs"))) {
      const log = (event) => appendFileSync(join(profile, "test-server-lifecycle.log"), `${new Date().toISOString()} pid=${child.pid} ${event}\n`);
      log("spawn");
      const send = child.send;
      child.send = function (message, ...rest) { if (message?.type === "businessos.shutdown") log("shutdown requested"); return send.call(this, message, ...rest); };
      const kill = child.kill;
      child.kill = function (...rest) { log("force requested"); return kill.apply(this, rest); };
      child.on("exit", (code, signal) => log(`exit code=${code} signal=${signal}`));
      child.on("error", (error) => log(`process error code=${error.code ?? "unknown"}`));
    }
    return child;
  };
  syncBuiltinESMExports();
}
app.setPath("userData", profile);
app.commandLine.appendSwitch("remote-debugging-port", port);
// Keep the automation window hidden; it still renders and responds through CDP.
BrowserWindow.prototype.show = function () {};
if (process.env.BUSINESSOS_TEST_HIGH_ZOOM === "1") {
  app.on("browser-window-created", (_event, window) => {
    window.setSize(900, 700);
    window.webContents.on("did-finish-load", () => window.webContents.setZoomFactor(2));
  });
}
// Record print requests instead of opening the system print dialog.
app.on("web-contents-created", (_event, contents) => { contents.print = () => appendFileSync(join(profile, "test-print.log"), `${contents.getURL()}\n`); });
dialog.showErrorBox = (title, message) => { appendFileSync(join(profile, "test-shell-errors.log"), `${title}\n`); console.error(`${title}: ${message}`); };
if (process.env.BUSINESSOS_TEST_CANCEL_UNSAVED_CLOSE === "1") {
  dialog.showMessageBoxSync = (_window, options) => {
    appendFileSync(join(profile, "test-unsaved-close.log"), `${options.title}\n`);
    return 0;
  };
  app.on("browser-window-created", (_event, window) => {
    const request = join(profile, "test-request-close");
    const quit = join(profile, "test-request-quit");
    // Windows refuses to delete a file the test is still writing; the next tick takes it.
    const take = (file) => { if (!existsSync(file)) return false; try { unlinkSync(file); return true; } catch (error) { if (["EBUSY", "EPERM"].includes(error.code)) return false; throw error; } };
    const timer = setInterval(() => {
      if (take(request)) window.close();
      if (take(quit)) app.quit();
    }, 100);
    window.once("closed", () => clearInterval(timer));
  });
}
if (archive) {
  if (!isAbsolute(archive)) throw new Error("An absolute test archive path is required");
  if (crashDialog !== "save") dialog.showSaveDialog = async () => ({ canceled: false, filePath: archive });
  if (crashDialog !== "open") dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [archive] });
  dialog.showMessageBox = async () => ({ response: 1 });
}
if (packagedApp) {
  if (!isAbsolute(packagedApp) || !statSync(packagedApp).isDirectory()) throw new Error("A valid packaged ASAR path is required");
  Object.defineProperty(app, "isPackaged", { value: true });
  app.getAppPath = () => packagedApp;
  require(`${packagedApp}/apps/desktop/main.cjs`);
} else {
  require("../apps/desktop/main.cjs");
}
