import { api, session } from "../../services/api.js";
import { localDate } from "../local-date.js";
import { downloadRecoveryCode } from "../../services/recovery.js";
import { useEffect, useRef, useState } from "react";
import { CustomerSyncSettings } from "./CustomerSyncSettings.jsx";
import { TaskSyncSettings } from "./TaskSyncSettings.jsx";

export function SettingsPage() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [safety, setSafety] = useState(null);
  const [safetyError, setSafetyError] = useState(""); const [safetyNotice, setSafetyNotice] = useState("");
  const [safetyLoading, setSafetyLoading] = useState(false); const safetyRequest = useRef(0);
  const [confirmation, setConfirmation] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [recoveryError, setRecoveryError] = useState("");
  const [recoveryWarning, setRecoveryWarning] = useState("");
  const [passwordWarning, setPasswordWarning] = useState("");
  const [passwordUncertain, setPasswordUncertain] = useState(false);
  const [passwordChanged, setPasswordChanged] = useState(false);
  const [passwordStorageError, setPasswordStorageError] = useState(false);
  const [backupError, setBackupError] = useState(""); const [backupNotice, setBackupNotice] = useState("");
  const [signOutError, setSignOutError] = useState("");
  const [desktopVersion, setDesktopVersion] = useState(null);
  useEffect(() => {
    let active = true;
    if (window.businessosDesktop) {
      Promise.resolve().then(() => window.businessosDesktop.appVersion()).then((version) => {
        if (active) setDesktopVersion(typeof version === "string" && version && version.length <= 100 ? version : "Unavailable");
      }).catch(() => { if (active) setDesktopVersion("Unavailable"); });
    }
    return () => { active = false; };
  }, []);
  const loadSafety = async () => {
    const requestId = ++safetyRequest.current; setSafetyLoading(true); setSafetyError("");
    try { const profile = (await api.state()).profile; if (typeof profile?.externalWritesEnabled !== "boolean" || typeof profile?.environment !== "string" || !profile.environment) throw new Error("Safety settings could not be verified."); if (requestId === safetyRequest.current) setSafety(profile); }
    catch (cause) { if (requestId === safetyRequest.current) setSafetyError(cause.message || "Safety settings are unavailable."); }
    finally { if (requestId === safetyRequest.current) setSafetyLoading(false); }
  };
  useEffect(() => { loadSafety(); return () => { safetyRequest.current++; }; }, []);
  const setExternalWrites = async (enabled) => {
    safetyRequest.current++; setSafetyLoading(false); setBusy(true); setSafetyError(""); setSafetyNotice("");
    try { const next = await api.setExternalWrites(enabled); if (next?.externalWritesEnabled !== enabled || typeof next?.environment !== "string" || !next.environment) throw new Error("Safety settings could not be verified."); setSafety((current) => ({ ...current, ...next })); setConfirmation(""); setSafetyNotice(`${enabled ? "External writes enabled for this workspace." : "External writes disabled."}${next.auditWarning ? ` ${next.auditWarning}` : ""}`); }
    catch (failure) { setSafety(null); setSafetyError(`${failure.message} Check the current setting before trying again.`); }
    finally { setBusy(false); }
  };
  const signOut = async () => {
    setBusy(true); setSignOutError("");
    try {
      try { const result = await api.logout(); if (result?.ok !== true) throw new Error("Incomplete sign-out response"); }
      catch (failure) { if (failure.status !== 401) throw failure; }
      if (!session.clear()) { setSignOutError("Sign-in was revoked, but this computer could not remove the saved token. Check browser storage settings and try signing out again."); return; }
      window.location.reload();
    } catch { setSignOutError("Sign-out could not be confirmed. You may still be signed in; check your connection and try again."); }
    finally { setBusy(false); }
  };
  const changePassword = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    if (values.get("newPassword") !== values.get("confirmPassword")) { setError("The new passwords do not match."); return; }
    setBusy(true); setError("");
    try {
      const result = await api.changePassword({ currentPassword: values.get("currentPassword"), newPassword: values.get("newPassword") });
      if (typeof result?.user?.id !== "string" || !result.user.id) throw new Error("Incomplete password-change response");
      form.reset(); const cleared = session.clear();
      if (result.auditWarning || !cleared) { setPasswordChanged(true); setPasswordWarning(result.auditWarning ?? ""); setPasswordStorageError(!cleared); }
      else window.location.reload();
    } catch (failure) {
      if (failure.status == null || failure.status === 408 || failure.status >= 500) { form.reset(); setPasswordStorageError(!session.clear()); setPasswordUncertain(true); }
      else setError(failure.message);
    }
    finally { setBusy(false); }
  };
  const continueToSignIn = () => {
    if (!session.clear()) { setPasswordStorageError(true); return; }
    window.location.reload();
  };
  const downloadWorkspace = async () => {
    setBusy(true); setError(""); setNotice("");
    try {
      const snapshot = await api.workspaceExport();
      const url = URL.createObjectURL(new Blob([JSON.stringify(snapshot, null, 2)], { type: "application/json" }));
      const anchor = document.createElement("a"); anchor.href = url; anchor.download = `businessos-workspace-${localDate()}.json`; anchor.click(); URL.revokeObjectURL(url);
      setNotice("Core workspace data downloaded. Provider keys and site files are excluded.");
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  };
  const createDesktopBackup = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const password = values.get("backupPassword");
    setBackupError(""); setBackupNotice("");
    if (password !== values.get("confirmBackupPassword")) { setBackupError("The backup passwords do not match."); return; }
    form.reset(); setBusy(true); setBackupError(""); setBackupNotice("");
    try {
      const result = await window.businessosDesktop.createBackup(password, session.get());
      if (result.canceled) setBackupNotice("Backup canceled; no file was created.");
    } catch (failure) { setBackupError(failure.message); }
    finally { setBusy(false); }
  };
  const issueRecoveryCode = async (event) => {
    event.preventDefault();
    setBusy(true); setRecoveryError(""); setRecoveryWarning(""); setRecoveryCode("");
    try {
      const form = event.currentTarget;
      const { code, auditWarning } = await api.issueRecoveryCode(new FormData(form).get("currentPassword"));
      if (typeof code !== "string" || !/^[a-fA-F0-9]{4}(?:-[a-fA-F0-9]{4}){7}$/.test(code)) throw new Error("Recovery code response was incomplete");
      form.reset(); setRecoveryCode(code); setRecoveryWarning(auditWarning ?? "");
    } catch (failure) { setRecoveryError(failure.status == null || failure.status === 408 || failure.status >= 500 ? "The new recovery code could not be confirmed. Any previous code may no longer work. Create another code now and save it before signing out." : failure.message); }
    finally { setBusy(false); }
  };
  return <div className="stack">
    <div className="card"><h2>Safety and privacy</h2><p className="muted">External writes allow connected apps, including Google Business posts, to make changes outside BusinessOS when you separately enable each app. This switch applies to the whole workspace.</p><div className="list-row"><span>External writes</span><span className="tag">{!safety ? "Unknown" : safety.externalWritesEnabled ? "On" : "Off"}</span></div>{safetyError && <p role="alert" className="auth-error">{safetyError}</p>}{safetyNotice && <p role="status" className="notice">{safetyNotice}</p>}{!safety && <button className="btn" type="button" onClick={loadSafety} disabled={safetyLoading}>{safetyLoading ? "Checking safety settings…" : "Retry safety settings"}</button>}{safety && (safety.externalWritesEnabled ? <button className="btn" disabled={busy} onClick={() => setExternalWrites(false)}>Turn off external writes</button> : <div className="stack"><label>Type ENABLE EXTERNAL WRITES to turn on<input value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></label><button className="btn" disabled={busy || confirmation !== "ENABLE EXTERNAL WRITES"} onClick={() => setExternalWrites(true)}>Turn on external writes</button></div>)}<div className="list-row"><span>PointAI setup guide</span><span className="tag">Manual steps</span></div></div>
    <div className="card">
      <h2>Change password</h2>
      <p className="muted">Changing your password signs out your account on every device. Sign in again with the new password.</p>
      {passwordUncertain || passwordChanged ? <div className="stack" role={passwordUncertain ? "alert" : "status"}><p>{passwordUncertain ? "We could not confirm whether your password was changed. Sign in with the new password. If that does not work, try your previous password." : `Your password was changed. ${passwordWarning}`}</p>{passwordStorageError && <p>This computer could not remove the saved sign-in. Check browser storage settings, then continue to sign in.</p>}<button className="btn btn-primary" type="button" onClick={continueToSignIn}>Continue to sign in</button></div> : <form className="stack" onSubmit={changePassword}>
        <label>Current password<input style={{ display: "block", width: "100%" }} name="currentPassword" type="password" autoComplete="current-password" required disabled={busy} /></label>
        <label>New password<input style={{ display: "block", width: "100%" }} name="newPassword" type="password" autoComplete="new-password" minLength={12} maxLength={1024} required disabled={busy} /></label>
        <label>Confirm new password<input style={{ display: "block", width: "100%" }} name="confirmPassword" type="password" autoComplete="new-password" minLength={12} maxLength={1024} required disabled={busy} /></label>
        {error && <p role="alert" className="auth-error">{error}</p>}
        <button className="btn" type="submit" disabled={busy}>{busy ? "Changing password…" : "Change password and sign out"}</button>
      </form>}
    </div>
    <div className="card"><h2>Recovery code</h2><p className="muted">Create a one use code to regain access if you forget your password. Save it outside BusinessOS. Creating another code invalidates the previous one.</p>{!recoveryCode && <form className="stack" onSubmit={issueRecoveryCode}><label htmlFor="recovery-current-password">Current password<input id="recovery-current-password" style={{ display: "block", width: "100%" }} name="currentPassword" type="password" autoComplete="current-password" required disabled={busy} /></label>{recoveryError && <p role="alert" className="auth-error">{recoveryError}</p>}<button className="btn" type="submit" disabled={busy}>{busy ? "Creating…" : "Create recovery code"}</button></form>}{recoveryCode && <div className="stack" role="status"><p>Save this code now. It will not be shown again.</p>{recoveryWarning && <p>{recoveryWarning}</p>}<code style={{ overflowWrap: "anywhere" }}>{recoveryCode}</code><button className="btn" type="button" onClick={() => downloadRecoveryCode(recoveryCode)}>Download code</button><button className="btn" type="button" onClick={() => { setRecoveryCode(""); setRecoveryWarning(""); }}>I've saved this code</button></div>}</div>
    {window.businessosDesktop && <div className="card stack"><h2>About BusinessOS</h2><p>Version: {desktopVersion ?? "Loading…"}</p><p className="muted">Automatic updates are not currently available. Back up your workspace before installing an update from your trusted distributor.</p></div>}
    {window.businessosDesktop && <div className="card stack"><h2>Encrypted desktop backup</h2><p className="muted">Save an encrypted copy of this computer's BusinessOS data, including connected account keys. Backups support up to 192 MiB of data and 10,000 files. BusinessOS pauses and restarts during backup; sign in again afterward. Keep the backup file and its password in separate safe places. Existing backup files cannot be overwritten.</p><p className="muted">Your workspace does not automatically sync between devices. A backup can be restored on another computer, but restoring replaces that computer's current workspace rather than merging changes. Restore turns off external writes and clears device sync pairings; review your settings and pair devices again if needed.</p><form className="stack" onSubmit={createDesktopBackup}><label>Backup password<input name="backupPassword" type="password" autoComplete="new-password" minLength={16} maxLength={1024} required disabled={busy} /></label><label>Confirm backup password<input name="confirmBackupPassword" type="password" autoComplete="new-password" minLength={16} maxLength={1024} required disabled={busy} /></label>{backupError && <p role="alert" className="auth-error">{backupError}</p>}{backupNotice && <p role="status" className="notice">{backupNotice}</p>}<button className="btn btn-primary" disabled={busy}>{busy ? "Saving backup…" : "Choose where to save backup"}</button></form></div>}
    {window.businessosDesktop && <CustomerSyncSettings />}
    {window.businessosDesktop && <TaskSyncSettings />}
    <div className="card"><h2>Download workspace data</h2><p className="muted">Download your profile, catalog, Company Brain, tasks, customer work, SEO records, website connection details, approvals and owner action history as JSON. The file contains customer information. API keys, sessions, site files and detailed technical audit fields are excluded. Download site source from its connected repository separately.</p><button className="btn" onClick={downloadWorkspace} disabled={busy}>{busy ? "Preparing…" : "Download core data"}</button>{notice && <p role="status" className="notice">{notice}</p>}{error && <p role="alert" className="auth-error">{error}</p>}</div>
    <div className="card"><h2>Session</h2><p className="muted">Sign out of this BusinessOS workspace on this device.</p>{signOutError && <p role="alert" className="auth-error">{signOutError}</p>}<button className="btn btn-danger" onClick={signOut} disabled={busy}>Sign out</button></div>
  </div>;
}
