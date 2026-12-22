import { useEffect, useRef, useState } from "react";
import { api, session } from "../../services/api.js";
import { downloadRecoveryCode } from "../../services/recovery.js";

// Each registered owner has a separate workspace.
export function SignIn({ onSignedIn }) {
  const [status, setStatus] = useState(null);
  const [registerMode, setRegisterMode] = useState(false);
  const [registrationUncertain, setRegistrationUncertain] = useState(false);
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [replacementCode, setReplacementCode] = useState("");
  const [recoveryWarning, setRecoveryWarning] = useState("");
  const [form, setForm] = useState({ name: "", email: "", password: "", code: "", confirmPassword: "" });
  const [error, setError] = useState(null);
  const [restoreNotice, setRestoreNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const loadStatus = () => {
    setError(null);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    api.authStatus({ signal: controller.signal })
      .then((result) => { if (typeof result?.initialized !== "boolean") throw new Error("Workspace status was incomplete"); setStatus(result); setRegisterMode(!result.initialized); })
      .catch((cause) => setError(cause))
      .finally(() => clearTimeout(timeout));
  };
  useEffect(() => { loadStatus(); }, []);
  // Switching between sign in, create workspace and recovery: put focus on the first field,
  // so keyboard users are not left on a link that has scrolled away.
  const firstMode = useRef(true);
  useEffect(() => { if (firstMode.current) { firstMode.current = false; return; } document.querySelector("#auth-name, #auth-email")?.focus(); }, [registerMode, recoveryMode]);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    let recoveryRequestStarted = false;
    const authController = new AbortController();
    const authTimeout = setTimeout(() => authController.abort(), 15000);
    try {
      if (recoveryMode) {
        if (form.password !== form.confirmPassword) throw new Error("The new passwords do not match.");
        recoveryRequestStarted = true;
        const result = await api.recoverWithCode({ email: form.email, code: form.code.trim(), newPassword: form.password }, { signal: authController.signal });
        if (typeof result.replacementCode !== "string" || !/^[a-fA-F0-9]{4}(?:-[a-fA-F0-9]{4}){7}$/.test(result.replacementCode)) throw new Error("Recovery response was incomplete");
        setReplacementCode(result.replacementCode);
        setRecoveryWarning(result.auditWarning ?? "");
        setForm((current) => ({ ...current, password: "", confirmPassword: "", code: "" }));
        return;
      }
      const input = registerMode ? form : { email: form.email, password: form.password };
      const result = registerMode ? await api.register(input, { signal: authController.signal }) : await api.login(input, { signal: authController.signal });
      if (typeof result?.session?.token !== "string" || !/^[a-zA-Z0-9_-]{43}$/.test(result.session.token)) throw new Error(registerMode ? "Workspace response was incomplete" : "Sign-in response was incomplete. Try again.");
      if (!session.set(result.session.token)) throw Object.assign(new Error("Sign-in could not be saved on this computer. Check browser storage settings, then try again."), { code: "SESSION_STORAGE_UNAVAILABLE" });
      onSignedIn();
    } catch (cause) {
      if (cause.code === "SESSION_STORAGE_UNAVAILABLE") {
        if (registerMode) { setStatus({ initialized: true }); setRegisterMode(false); setError(new Error("Your workspace was created, but sign-in could not be saved on this computer. Check browser storage settings, then sign in.")); }
        else setError(cause);
      } else if (recoveryRequestStarted && (cause.status == null || cause.status === 408 || cause.status >= 500)) {
        setError(new Error("We could not confirm whether your password was reset. Try signing in with the new password. If it works, create a new recovery code in Settings. If it does not, retry with your saved code."));
      } else if (registerMode && (cause.status == null || cause.status === 408 || cause.status >= 500)) {
        setRegistrationUncertain(true);
        setError(new Error("We could not confirm whether the workspace was created. Check the connection, then try signing in or creating it again."));
        let initialized = false;
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 3000);
        try { const next = await api.authStatus({ signal: controller.signal }); if (typeof next?.initialized !== "boolean") throw new Error("Workspace status was incomplete"); initialized = next.initialized; setStatus(next); if (initialized) setRegisterMode(false); } catch { /* Keep setup available when status cannot be checked. */ }
        finally { clearTimeout(timeout); }
        setError(new Error(initialized
          ? "We could not confirm whether the workspace was created. Try signing in with the email and password you entered. If that does not work, try creating it again."
          : "We could not confirm whether the workspace was created. Check the connection, then try signing in or creating it again."));
      } else if (authController.signal.aborted) setError(new Error("Sign-in took too long. Check the connection and try again."));
      else setError(cause);
    } finally {
      clearTimeout(authTimeout);
      setBusy(false);
    }
  };

  const restoreBackup = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    setBusy(true); setError(null); setRestoreNotice("");
    try {
      const result = await window.businessosDesktop.restoreBackup(values.get("backupPassword"), values.get("confirmation"));
      if (result.canceled) setRestoreNotice("Restore canceled. Your current workspace was not changed.");
    } catch (cause) { setError(cause); }
    finally { form.reset(); setBusy(false); }
  };

  if (!status) return <div className="auth-screen"><div className="auth-card" role={error ? "alert" : "status"}><h1>BusinessOS</h1><p>{error ? "The workspace could not be reached." : "Loading your workspace…"}</p>{error && <button type="button" className="btn btn-primary" onClick={loadStatus}>Try again</button>}</div></div>;

  return (
    <main className="auth-screen">
      <div className="auth-card">
        <div className="auth-brand"><span className="auth-brand-mark" aria-hidden="true">B</span><span>BusinessOS</span></div>
        <h1>{recoveryMode ? "Recover your workspace" : registerMode ? "Create your workspace" : "Welcome back"}</h1>
        <p className="auth-intro">{recoveryMode ? "Use the code you saved earlier to choose a new password. This works only if you created a code before losing access." : registerMode ? "Set up a private place for your business work." : "Sign in to pick up where you left off."}</p>
        {replacementCode ? <div className="stack" role="status"><p>Your password was reset. Save this replacement code now; it will not be shown again.</p>{recoveryWarning && <p>{recoveryWarning}</p>}<code style={{ overflowWrap: "anywhere" }}>{replacementCode}</code><button type="button" className="btn" onClick={() => downloadRecoveryCode(replacementCode)}>Download replacement code</button><button type="button" className="btn btn-primary" onClick={() => { setReplacementCode(""); setRecoveryMode(false); }}>Return to sign in</button></div> : <form className="auth-form" onSubmit={submit}>
          {registerMode && <label htmlFor="auth-name">Your name<input id="auth-name" name="name" value={form.name} autoComplete="name" required disabled={busy}
            onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>}
          <label htmlFor="auth-email">Email address<input id="auth-email" name="email" type="email" value={form.email} autoComplete="username" spellCheck={false} required disabled={busy}
            onChange={(event) => setForm({ ...form, email: event.target.value })} /></label>
          {recoveryMode && <label htmlFor="auth-recovery-code">Recovery code<input id="auth-recovery-code" name="code" value={form.code} autoComplete="one-time-code" required disabled={busy}
            onChange={(event) => setForm({ ...form, code: event.target.value })} /></label>}
          <label htmlFor="auth-password">{recoveryMode ? "New password" : "Password"}<input id="auth-password" name="password" type="password" value={form.password}
            autoComplete={registerMode || recoveryMode ? "new-password" : "current-password"} minLength={registerMode || recoveryMode ? 12 : undefined} aria-describedby={registerMode || recoveryMode ? "auth-password-hint" : undefined} required disabled={busy}
            onChange={(event) => setForm({ ...form, password: event.target.value })} /></label>
          {recoveryMode && <label htmlFor="auth-confirm-password">Confirm new password<input id="auth-confirm-password" name="confirmPassword" type="password" value={form.confirmPassword} autoComplete="new-password" minLength={12} required disabled={busy}
            onChange={(event) => setForm({ ...form, confirmPassword: event.target.value })} /></label>}
          {(registerMode || recoveryMode) && <p className="auth-hint" id="auth-password-hint">Use at least 12 characters.</p>}
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? "Working…" : recoveryMode ? "Reset password" : registerMode ? "Create workspace" : "Sign in"}
          </button>
        </form>}
        {error && <p className="auth-error" role="alert">{error.message}</p>}
        {(status.initialized || registrationUncertain) && !replacementCode && (recoveryMode || registerMode || status.registrationOpen !== false) && <button type="button" className="link-btn auth-switch" disabled={busy} onClick={() => { setRegisterMode(recoveryMode ? false : !registerMode); setRecoveryMode(false); setReplacementCode(""); setError(null); }}>
          {recoveryMode || registerMode ? "Return to sign in" : "New here? Create a workspace"}
        </button>}
        {status.initialized && !registerMode && !recoveryMode && <button type="button" className="link-btn auth-switch" disabled={busy} onClick={() => { setRecoveryMode(true); setError(null); }}>Use a recovery code</button>}
        {window.businessosDesktop && !replacementCode && <details className="stack"><summary>Restore from an encrypted backup</summary><p className="auth-hint">Choose a .bos backup saved earlier. BusinessOS keeps your current local data in a separate recovery folder and signs out restored sessions. Restore turns off external writes and clears device sync pairings. After restoring, sign in and create a new recovery code in Settings; the backup may contain an older code.</p><form className="auth-form" onSubmit={restoreBackup}><label>Backup password<input name="backupPassword" type="password" autoComplete="off" minLength={16} maxLength={1024} required disabled={busy} /></label><label>Type RESTORE BUSINESSOS DATA<input name="confirmation" autoComplete="off" required disabled={busy} /></label><button className="btn" type="submit" disabled={busy}>{busy ? "Working…" : "Choose backup to restore"}</button></form>{restoreNotice && <p role="status">{restoreNotice}</p>}</details>}
      </div>
    </main>
  );
}
