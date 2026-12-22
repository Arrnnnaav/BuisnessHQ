const { readFileSync } = require("node:fs");
const { join } = require("node:path");

// Automatic updates are only safe when electron-updater can verify the downloaded
// installer's Authenticode publisher. It only does that when the build wrote a
// publisherName into app-update.yml, which happens for signed builds. Unsigned, dev and
// portable builds therefore never check for updates.
function updaterEnabled({ isPackaged, platform, env, updateConfigText }) {
  if (!isPackaged || platform !== "win32") return false;
  if (env.PORTABLE_EXECUTABLE_DIR || env.BUSINESSOS_DISABLE_UPDATES === "1") return false;
  return /^publisherName:\s*\S/m.test(updateConfigText ?? "");
}

function startUpdater({ app, dialog, getWindow, log = () => {} }) {
  let updateConfigText = null;
  try { updateConfigText = readFileSync(join(process.resourcesPath, "app-update.yml"), "utf8"); } catch { /* not configured */ }
  if (!updaterEnabled({ isPackaged: app.isPackaged, platform: process.platform, env: process.env, updateConfigText })) return null;
  const { autoUpdater } = require("electron-updater");
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true; // NSIS update keeps the per-user data folder.
  autoUpdater.on("error", (error) => log(`update check failed: ${error?.message ?? error}`));
  autoUpdater.on("update-downloaded", async (info) => {
    const window = getWindow();
    const { response } = await dialog.showMessageBox(window, { type: "info", title: "Update ready", message: `BusinessOS ${info.version} is ready to install.`, detail: "Your data stays on this computer. Restart now, or the update installs the next time you close BusinessOS.", buttons: ["Restart now", "Later"], defaultId: 0, cancelId: 1 });
    if (response === 0) autoUpdater.quitAndInstall(false, true);
  });
  const check = () => autoUpdater.checkForUpdates().catch((error) => log(`update check failed: ${error?.message ?? error}`));
  setTimeout(check, 30_000);
  setInterval(check, 6 * 60 * 60 * 1000).unref();
  return autoUpdater;
}

module.exports = { startUpdater, updaterEnabled };
