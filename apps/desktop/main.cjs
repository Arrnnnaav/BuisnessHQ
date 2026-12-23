const { app, BrowserWindow, dialog, ipcMain, shell, session } = require("electron");
const { join, resolve } = require("node:path");

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let window;
  let backend;
  let backupInProgress = false;
  app.on("second-instance", () => { if (window) { if (window.isMinimized()) window.restore(); window.focus(); } });
  app.on("before-quit", (event) => {
    if (backupInProgress) { event.preventDefault(); return; }
    if (app.isQuitting || !backend) return;
    // Let the renderer's unsaved-work prompt run while the server is still
    // available. A cancelled close must leave the workspace usable.
    if (window && !window.isDestroyed()) { event.preventDefault(); window.close(); return; }
    event.preventDefault();
    app.isQuitting = true;
    backend.stop().catch(() => { dialog.showErrorBox("BusinessOS could not stop cleanly", "The local server did not stop cleanly. Reopen BusinessOS and check recent work before backing up."); }).finally(() => app.quit());
  });
  app.whenReady().then(async () => {
    const appRoot = app.isPackaged ? app.getAppPath() : resolve(__dirname, "../..");
    const script = join(appRoot, "apps/server.mjs");
    const dataRoot = join(app.getPath("userData"), "data");
    try {
      const { startLocalServer, externalHttpUrl } = await import("./server-lifecycle.mjs");
      const { guardInterruptedRestore } = await import("./restore-flow.mjs");
      const startBackend = async () => {
        await guardInterruptedRestore(dataRoot);
        const next = await startLocalServer({ executable: process.execPath, script, appRoot, dataRoot });
        next.child.once("exit", () => { if (!app.isQuitting && !backupInProgress) { dialog.showErrorBox("BusinessOS stopped", "The local server stopped. Restart BusinessOS to continue."); app.quit(); } });
        backend = next;
        return next;
      };
      const finishDataOperation = (errorShown) => {
        backupInProgress = false;
        if (backend?.child && (backend.child.exitCode != null || backend.child.signalCode != null) && !app.isQuitting) {
          if (!errorShown) dialog.showErrorBox("BusinessOS stopped", "The local server stopped. Restart BusinessOS and check recent work before continuing.");
          app.isQuitting = true;
          app.quit();
        }
      };
      await startBackend();
      // Deny everything except microphone audio for BusinessOS's own pages (voice assistant).
      const ownMicrophone = (permission, origin, mediaTypes = ["audio"]) => permission === "media" && mediaTypes.length > 0 && mediaTypes.every((type) => type === "audio") && origin === new URL(backend.url).origin;
      const originOf = (value) => { try { return new URL(value).origin; } catch { return ""; } };
      session.defaultSession.setPermissionRequestHandler((_contents, permission, callback, details = {}) => callback(ownMicrophone(permission, originOf(details.requestingUrl), details.mediaTypes)));
      window = new BrowserWindow({
        width: 1440, height: 900, minWidth: 900, minHeight: 640, show: false,
        title: "BusinessOS", backgroundColor: "#f6f4ef",
        webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, webviewTag: false, preload: join(__dirname, "preload.cjs") },
      });
      window.on("close", (event) => { if (backupInProgress) event.preventDefault(); });
      window.webContents.on("will-prevent-unload", (event) => {
        const choice = dialog.showMessageBoxSync(window, { type: "warning", title: "Unsaved work", message: "Discard your unsaved work?", detail: "Choose Keep editing to save your work before closing.", buttons: ["Keep editing", "Discard and close"], defaultId: 0, cancelId: 0 });
        if (choice === 1) event.preventDefault();
      });
      window.webContents.setWindowOpenHandler(({ url }) => {
        // Printable bills and invoices, built by BusinessOS's own page. No other new windows.
        if (url.startsWith(`blob:${new URL(backend.url).origin}/`)) return { action: "allow", overrideBrowserWindowOptions: { parent: window, width: 900, height: 900, title: "Print", autoHideMenuBar: true, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, webviewTag: false } } };
        const external = externalHttpUrl(url, new URL(backend.url).origin);
        if (external) shell.openExternal(external);
        return { action: "deny" };
      });
      window.webContents.on("did-create-window", (child, { url: document }) => {
        child.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
        child.webContents.on("will-navigate", (event, url) => { if (url !== document) event.preventDefault(); });
        // The callback also reports "cancelled"; the document stays open either way.
        child.webContents.once("did-finish-load", () => child.webContents.print({ printBackground: true }, () => {}));
      });
      window.webContents.on("will-navigate", (event, url) => {
        if (new URL(url).origin !== new URL(backend.url).origin) {
          event.preventDefault();
          const external = externalHttpUrl(url, new URL(backend.url).origin);
          if (external) shell.openExternal(external);
        }
      });
      require("./updater.cjs").startUpdater({ app, dialog, getWindow: () => window });
      ipcMain.handle("businessos:app-version", (event) => {
        if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame || new URL(event.senderFrame.url).origin !== new URL(backend.url).origin) throw new Error("Version request denied");
        return app.getVersion();
      });
      ipcMain.handle("businessos:create-backup", async (event, { password, token } = {}) => {
        if (backupInProgress) throw new Error("A backup or restore is already running");
        if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame || new URL(event.senderFrame.url).origin !== new URL(backend.url).origin) throw new Error("Backup request denied");
        if (typeof password !== "string" || Buffer.byteLength(password) < 16 || Buffer.byteLength(password) > 1024) throw new Error("Use a backup password of 16 to 1024 bytes");
        backupInProgress = true;
        let errorShown = false;
        try {
          if (typeof token !== "string" || token.length > 1024 || !(await fetch(`${backend.url}/api/state`, { headers: { authorization: `Bearer ${token}` } })).ok) throw new Error("Sign in before creating a backup");
          const { canceled, filePath } = await dialog.showSaveDialog(window, { title: "Save encrypted BusinessOS backup", defaultPath: join(app.getPath("documents"), `BusinessOS backup ${new Date().toISOString().slice(0, 10)}.bos`), filters: [{ name: "BusinessOS backup", extensions: ["bos"] }] });
          if (canceled || !filePath) return { canceled: true };
          const { backupAndRestart } = await import("./backup-flow.mjs");
          const { backupRuntime } = await import("../../core/storage/runtime-backup.mjs");
          const result = await backupAndRestart({ stop: () => backend.stop(), backup: () => backupRuntime({ dataRoot, output: filePath, password }), restart: async () => { await startBackend(); await window.loadURL(backend.url); } });
          backupInProgress = false;
          await dialog.showMessageBox(window, { type: "info", title: "Backup saved", message: "Your encrypted backup was saved. Keep its password separately and sign in again to continue." });
          return result;
        } catch (error) {
          errorShown = true;
          dialog.showErrorBox(error.code === "BACKUP_SAVED_RESTART_FAILED" ? "Backup saved; restart needed" : "Backup needs attention", `${error.message}\n\nIf BusinessOS did not reopen, restart it before continuing.`);
          throw error;
        } finally { finishDataOperation(errorShown); }
      });
      ipcMain.handle("businessos:restore-backup", async (event, { password, confirmation } = {}) => {
        if (backupInProgress) throw new Error("A backup or restore is already running");
        if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame || new URL(event.senderFrame.url).origin !== new URL(backend.url).origin) throw new Error("Restore request denied");
        if (typeof password !== "string" || Buffer.byteLength(password) < 16 || Buffer.byteLength(password) > 1024) throw new Error("Use the backup password of 16 to 1024 bytes");
        if (confirmation !== "RESTORE BUSINESSOS DATA") throw new Error("Type RESTORE BUSINESSOS DATA to continue");
        backupInProgress = true;
        let errorShown = false;
        try {
          const { canceled, filePaths } = await dialog.showOpenDialog(window, { title: "Choose encrypted BusinessOS backup", properties: ["openFile"], filters: [{ name: "BusinessOS backup", extensions: ["bos"] }] });
          if (canceled || !filePaths?.[0]) return { canceled: true };
          const decision = await dialog.showMessageBox(window, { type: "warning", title: "Restore BusinessOS data", buttons: ["Cancel", "Restore data"], defaultId: 0, cancelId: 0, message: "Replace this computer's BusinessOS workspace with the selected backup?", detail: "All current local data will be kept in a separate recovery folder. Restored sessions will be signed out. Check the backup and its password before continuing." });
          if (decision.response !== 1) return { canceled: true };
          const { prepareDesktopRestore, restoreAndRestart } = await import("./restore-flow.mjs");
          const result = await restoreAndRestart({ dataRoot, prepare: (staged) => prepareDesktopRestore({ dataRoot: staged, input: filePaths[0], password }), stop: () => backend.stop(), restart: async () => { await startBackend(); await window.loadURL(backend.url); } });
          await dialog.showMessageBox(window, { type: "info", title: "Backup restored", message: `BusinessOS reopened with the restored data. Sign in again to check your workspace, then create a new recovery code in Settings. External writes are off until you review and enable them.${result.syncPairsCleared ? " Device sync pairings were cleared and must be established again." : ""}`, detail: `Your previous local data is still at ${result.previousDataRoot}. Keep it until you have verified the restore.` });
          return result;
        } catch (error) {
          errorShown = true;
          dialog.showErrorBox("Restore failed", `${error.message}\n\nIf BusinessOS did not reopen, restart it before continuing.`);
          throw error;
        } finally { finishDataOperation(errorShown); }
      });
      window.once("ready-to-show", () => window.show());
      await window.loadURL(backend.url);
    } catch (error) {
      void backend?.stop().catch(() => {});
      let diagnostic;
      try { diagnostic = await (await import("./startup-diagnostic.mjs")).writeStartupDiagnostic(app.getPath("userData"), error); } catch { /* Startup must still show an error if diagnostics cannot be written. */ }
      const known = ["DATA_IN_USE", "SERVER_EXITED", "SERVER_LAUNCH_FAILED", "STARTUP_TIMEOUT", "RESTORE_INTERRUPTED", "AUDIT_UNREADABLE", "AUTH_UNREADABLE"].includes(error?.diagnosticCode);
      const message = known ? error.message : "BusinessOS could not open its workspace. Your data has not been deleted.";
      dialog.showErrorBox("BusinessOS could not start", `${message}\n\nSupport code: ${diagnostic?.code ?? (known ? error.diagnosticCode : "STARTUP_ERROR")}${diagnostic ? `\nDiagnostic file: ${diagnostic.path}` : ""}`);
      app.quit();
    }
  });
  app.on("window-all-closed", () => app.quit());
}
