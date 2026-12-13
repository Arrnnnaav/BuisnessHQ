import { useEffect, useState } from "react";
import { api } from "../../services/api.js";
import { useUnsavedGuard } from "../../hooks/useUnsavedGuard.js";

const fields = [["businessName", "Business name"], ["legalName", "Legal business name"], ["industry", "Industry"], ["website", "Website"], ["description", "What does the company do?"], ["email", "Business email"], ["phone", "Phone"], ["address", "Street address"], ["city", "City"], ["state", "State / province"], ["postalCode", "Postal code"], ["country", "Country"]];
const quoteSellerFields = new Set(["businessName", "legalName", "email", "phone", "address", "city", "state", "country", "postalCode"]);
const deviceTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const validProfile = (value) => value && typeof value === "object" && !Array.isArray(value) && typeof value.ownerId === "string" && typeof value.businessName === "string" && Array.isArray(value.serviceAreas) && Array.isArray(value.goals);
const validPacks = (value) => Array.isArray(value) && value.every((pack) => typeof pack?.id === "string" && typeof pack.name === "string" && Array.isArray(pack.checklist) && pack.checklist.every((item) => typeof item === "string") && Array.isArray(pack.templates) && pack.templates.every((item) => typeof item?.title === "string" && typeof item.detail === "string"));
const profileFields = [...fields.map(([key]) => key), "currency", "timezone", "serviceAreas", "goals"];
const normalizeProfileValue = (key, value) => ["serviceAreas", "goals"].includes(key) ? (Array.isArray(value) ? value : String(value ?? "").split(",")).map((item) => item.trim()).filter(Boolean) : value ?? "";

export function BusinessProfilePage() {
  const [profile, setProfile] = useState(null);
  const [form, setForm] = useState({});
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [packs, setPacks] = useState([]);
  const [packError, setPackError] = useState("");
  const [packsLoading, setPacksLoading] = useState(true);
  const [uncertainTasks, setUncertainTasks] = useState([]);
  const [packId, setPackId] = useState("");
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const selectedPack = packs.find((pack) => pack.id === packId);
  const dirty = Boolean(profile) && JSON.stringify(form) !== JSON.stringify(profile);
  useUnsavedGuard(dirty, "Discard your unsaved profile changes and leave this page?");
  const loadPacks = async () => {
    setPacksLoading(true); setPackError("");
    try { const value = await api.industryPacks(); if (!validPacks(value)) throw new Error("The starter pack list was incomplete."); setPacks(value); }
    catch { setPackError("Industry starter packs are unavailable. Try loading them again."); }
    finally { setPacksLoading(false); }
  };
  useEffect(() => { loadPacks(); }, []);
  const loadProfile = async () => {
    if (dirty && !window.confirm("Reloading will discard your unsaved profile changes. Continue?")) return;
    setBusy(true); setError(""); setMessage("");
    try { const state = await api.state(); if (!validProfile(state?.profile)) throw new Error("The saved profile response was incomplete."); setProfile(state.profile); setForm(state.profile); setUncertain(false); }
    catch (cause) { setError(`Profile unavailable: ${cause.message}`); }
    finally { setBusy(false); }
  };
  useEffect(() => { loadProfile(); }, []);
  const save = async (event) => {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    try { const changes = Object.fromEntries(profileFields.map((key) => [key, normalizeProfileValue(key, form[key])]).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(normalizeProfileValue(key, profile[key])))); const result = await api.updateProfile(changes); if (!validProfile(result)) throw new Error("Incomplete profile response"); setProfile(result); setForm(result); setUncertain(false); setMessage("Profile saved"); }
    catch (cause) { if (!cause.status || cause.status === 408 || cause.status >= 500) { setUncertain(true); setError("We could not confirm whether your profile was saved. Your edits are still here. Reload the saved profile to check, or save again."); } else setError(cause.message); }
    finally { setBusy(false); }
  };
  const applyPack = async () => {
    if (dirty || uncertain) return;
    setBusy(true); setError(""); setMessage("");
    try { const result = await api.applyIndustryPack(packId); if (!validProfile(result?.profile) || result.pack?.id !== packId) throw new Error("Incomplete pack response"); setProfile(result.profile); setForm(result.profile); setMessage(`${result.pack.name} applied. Review your business details.${result.auditWarning ? ` ${result.auditWarning}` : ""}`); }
    catch (cause) { if (!cause.status || cause.status === 408 || cause.status >= 500) { setUncertain(true); setError("We could not confirm whether the pack was applied. Reload the saved profile before trying again."); } else setError(cause.message); } finally { setBusy(false); }
  };
  const createTemplateTask = async (template) => {
    const key = `${selectedPack.id}:${template.title}`;
    if (uncertainTasks.includes(key)) return;
    setBusy(true); setError(""); setMessage("");
    try { const result = await api.createTask({ ...template, source: `industry-pack:${selectedPack.id}` }); if (typeof result?.id !== "string" || !result.id || result.status !== "open") throw new Error("Incomplete task response"); setMessage(`Task created: ${template.title}.${result.auditWarning ? ` ${result.auditWarning}` : ""}`); }
    catch (cause) { if (!cause.status || cause.status === 408 || cause.status >= 500) { setUncertainTasks((current) => [...current, key]); setError(`We could not confirm whether "${template.title}" was created. Check your tasks before allowing another attempt.`); } else setError(cause.message); } finally { setBusy(false); }
  };
  if (!profile) return <div className="stack"><p className="notice" role={error ? "alert" : undefined}>{error || "Loading profile…"}</p>{error && <button type="button" className="btn" disabled={busy} onClick={loadProfile}>Retry profile</button>}</div>;
  return <div className="stack">
    {error && <p className="auth-error" role="alert">{error}</p>}{message && <p className="notice" aria-live="polite">{message}</p>}
    {uncertain && <button type="button" className="btn" disabled={busy} onClick={loadProfile}>Reload saved profile</button>}
    <section className="card stack" aria-labelledby="pack-heading">
      <h2 id="pack-heading">Industry starter pack</h2>
      <p className="muted">Choose onboarding guidance and task templates. Applying a pack fills empty industry and goals fields while keeping saved business details. Save any profile edits before applying.</p>
      {packError && <p role="alert">{packError} <button type="button" className="link-btn" disabled={packsLoading} onClick={loadPacks}>Retry starter packs</button></p>}
      {profile.industryPack && <p>Applied pack: {packs.find((pack) => pack.id === profile.industryPack.id)?.name ?? profile.industryPack.id}</p>}
      <label>Choose your business type<select value={packId} onChange={(event) => setPackId(event.target.value)} disabled={busy}><option value="">Select a pack</option>{packs.map((pack) => <option key={pack.id} value={pack.id}>{pack.name}</option>)}</select></label>
      {selectedPack && <>
        <h3>Setup checklist</h3><ul>{selectedPack.checklist.map((item) => <li key={item}>{item}</li>)}</ul>
        {dirty && <p>Save your profile changes before applying a pack.</p>}
        <button type="button" className="btn btn-primary" disabled={busy || dirty || uncertain} onClick={applyPack}>Apply onboarding defaults</button>
        <h3>Task templates</h3>{selectedPack.templates.map((template) => { const key = `${selectedPack.id}:${template.title}`; return <div className="stack" key={template.title}><strong>{template.title}</strong><p>{template.detail}</p><button type="button" className="btn" disabled={busy || uncertainTasks.includes(key)} onClick={() => createTemplateTask(template)}>Create task: {template.title}</button>{uncertainTasks.includes(key) && <p>Check <a href="/tasks">your tasks</a> for this item before retrying. <button type="button" className="link-btn" disabled={busy} onClick={() => setUncertainTasks((current) => current.filter((item) => item !== key))}>Allow another attempt</button></p>}</div>; })}
      </>}
    </section>
    <form className="card form-grid profile-form" onSubmit={save}><fieldset disabled={busy} style={{ display: "contents" }}>{fields.map(([key, label]) => <label key={key}>{label}<input maxLength={quoteSellerFields.has(key) ? 500 : 10000} value={form[key] ?? ""} onChange={(event) => setForm({ ...form, [key]: event.target.value })} /></label>)}
      <label>Business currency (ISO code)<input list="currency-options" maxLength="3" placeholder="USD" value={form.currency ?? ""} onChange={(event) => setForm({ ...form, currency: event.target.value.toUpperCase() })} /></label>
      <datalist id="currency-options">{["USD", "EUR", "GBP", "INR", "CAD", "AUD", "JPY", "SGD", "AED"].map((code) => <option value={code} key={code} />)}</datalist>
      <label>Business time zone<input list="timezone-options" placeholder={deviceTimezone} value={form.timezone ?? ""} onChange={(event) => setForm({ ...form, timezone: event.target.value })} /></label>
      <p className="muted">Follow-up dates, dashboard chart periods and manual appointments use this business time zone when set; otherwise they use this computer’s time zone. Public booking slot entry uses this computer’s time zone.</p>
      <datalist id="timezone-options">{[deviceTimezone, "UTC", "America/New_York", "America/Los_Angeles", "Europe/London", "Europe/Paris", "Asia/Kolkata", "Asia/Singapore", "Australia/Sydney"].map((zone) => <option value={zone} key={zone} />)}</datalist>
      <button type="button" className="btn btn-quiet" onClick={() => setForm({ ...form, timezone: deviceTimezone })}>Use device time zone</button>
      <label>Service areas<input value={Array.isArray(form.serviceAreas) ? form.serviceAreas.join(", ") : form.serviceAreas ?? ""} onChange={(event) => setForm({ ...form, serviceAreas: event.target.value })} /></label><label>Business goals<input value={Array.isArray(form.goals) ? form.goals.join(", ") : form.goals ?? ""} onChange={(event) => setForm({ ...form, goals: event.target.value })} /></label><div><button className="btn btn-primary">Save profile</button></div></fieldset></form>
    <div className="card"><h2>How this is used</h2><p className="muted">Your saved profile grounds the catalog, Company Brain, AI answers, SEO recommendations, and setup guidance. Set your actual currency and time zone before adding priced items. Verify suggested pack defaults before saving. Credentials belong in Connections, not here.</p></div>
  </div>;
}
