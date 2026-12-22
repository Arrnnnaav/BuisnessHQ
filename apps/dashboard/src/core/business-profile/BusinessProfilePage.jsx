import { useEffect, useState } from "react";
import { api } from "../../services/api.js";
import { useUnsavedGuard } from "../../hooks/useUnsavedGuard.js";

const basicFields = [["businessName", "Business name"], ["industry", "Industry"], ["country", "Country"]];
// Field types and autofill hints so browsers and assistive tech know what each one is (WCAG 1.3.5).
const INPUT_PURPOSE = { legalName: { autoComplete: "organization" }, website: { type: "url", autoComplete: "url" }, email: { type: "email", autoComplete: "email" }, phone: { type: "tel", autoComplete: "tel" }, address: { autoComplete: "street-address" }, city: { autoComplete: "address-level2" }, state: { autoComplete: "address-level1" }, postalCode: { autoComplete: "postal-code" }, upiId: { maxLength: 165, autoCapitalize: "none", spellCheck: false, placeholder: "yourshop@bank" }, gstin: { maxLength: 15, autoCapitalize: "characters", spellCheck: false } };
const detailFields = [["legalName", "Legal business name"], ["website", "Website"], ["description", "What does the company do?"], ["email", "Business email"], ["phone", "Phone"], ["address", "Street address"], ["city", "City"], ["state", "State / province"], ["postalCode", "Postal code"], ["gstin", "GSTIN (if registered for GST)"], ["upiId", "UPI ID (prints a pay QR code on unpaid invoices)"]];
const fields = [...basicFields, ...detailFields];
const quoteSellerFields = new Set(["businessName", "legalName", "email", "phone", "address", "city", "state", "country", "postalCode"]);
const deviceTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
// Fill empty basics from this computer's settings so most owners only type a name and an
// industry. Suggestions sit in the form until the owner saves; nothing is saved silently.
const EURO = new Set(["AT", "BE", "CY", "DE", "EE", "ES", "FI", "FR", "GR", "HR", "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PT", "SI", "SK"]);
const CURRENCY = { IN: "INR", US: "USD", GB: "GBP", CA: "CAD", AU: "AUD", NZ: "NZD", SG: "SGD", AE: "AED", JP: "JPY", ZA: "ZAR", MY: "MYR", PK: "PKR", BD: "BDT", LK: "LKR", NP: "NPR", SA: "SAR", CH: "CHF" };
// The clock's time zone says where the computer is more reliably than the display
// language (many Indian PCs run en-US), so it wins; the language is the fallback.
const ZONE_REGION = { "Asia/Kolkata": "IN", "Asia/Calcutta": "IN", "Asia/Dubai": "AE", "Asia/Singapore": "SG", "Europe/London": "GB", "Asia/Tokyo": "JP", "Asia/Karachi": "PK", "Asia/Dhaka": "BD", "Asia/Colombo": "LK", "Asia/Kathmandu": "NP", "Asia/Katmandu": "NP", "Africa/Johannesburg": "ZA", "Asia/Kuala_Lumpur": "MY", "Asia/Riyadh": "SA", "Pacific/Auckland": "NZ", "America/Toronto": "CA", "America/Vancouver": "CA", "Europe/Zurich": "CH" };
const deviceRegion = (() => { try { return ZONE_REGION[deviceTimezone] ?? (deviceTimezone.startsWith("Australia/") ? "AU" : new Intl.Locale(navigator.language).maximize().region ?? ""); } catch { return ""; } })();
const deviceCountry = (() => { try { return deviceRegion ? new Intl.DisplayNames([navigator.language], { type: "region" }).of(deviceRegion) ?? "" : ""; } catch { return ""; } })();
const deviceCurrency = EURO.has(deviceRegion) ? "EUR" : CURRENCY[deviceRegion] ?? "";
const withSuggestions = (profile) => { const country = profile.country || deviceCountry; return { ...profile, country, currency: profile.currency || deviceCurrency, timezone: profile.timezone || deviceTimezone, financialYearStartMonth: profile.financialYearStartMonth || (/^india$/i.test(country) || (profile.currency || deviceCurrency) === "INR" ? 4 : 1) }; };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const validProfile = (value) => value && typeof value === "object" && !Array.isArray(value) && typeof value.ownerId === "string" && typeof value.businessName === "string" && Array.isArray(value.serviceAreas) && Array.isArray(value.goals);
const validPacks = (value) => Array.isArray(value) && value.every((pack) => typeof pack?.id === "string" && typeof pack.name === "string" && Array.isArray(pack.checklist) && pack.checklist.every((item) => typeof item === "string") && Array.isArray(pack.templates) && pack.templates.every((item) => typeof item?.title === "string" && typeof item.detail === "string"));
const profileFields = [...fields.map(([key]) => key), "currency", "timezone", "financialYearStartMonth", "serviceAreas", "goals"];
const normalizeProfileValue = (key, value) => key === "gstin" ? String(value ?? "").trim().toUpperCase() : key === "upiId" ? String(value ?? "").trim() : key === "financialYearStartMonth" ? (Number(value) || null) : ["serviceAreas", "goals"].includes(key) ? (Array.isArray(value) ? value : String(value ?? "").split(",")).map((item) => item.trim()).filter(Boolean) : value ?? "";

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
  const dirty = Boolean(profile) && JSON.stringify(form) !== JSON.stringify(withSuggestions(profile));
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
    try { const state = await api.state(); if (!validProfile(state?.profile)) throw new Error("The saved profile response was incomplete."); setProfile(state.profile); setForm(withSuggestions(state.profile)); setUncertain(false); }
    catch (cause) { setError(`Profile unavailable: ${cause.message}`); }
    finally { setBusy(false); }
  };
  useEffect(() => { loadProfile(); }, []);
  const save = async (event) => {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    try { const changes = Object.fromEntries(profileFields.map((key) => [key, normalizeProfileValue(key, form[key])]).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(normalizeProfileValue(key, profile[key])))); const result = await api.updateProfile(changes); if (!validProfile(result)) throw new Error("Incomplete profile response"); setProfile(result); setForm(withSuggestions(result)); setUncertain(false); setMessage("Profile saved"); }
    catch (cause) { if (!cause.status || cause.status === 408 || cause.status >= 500) { setUncertain(true); setError("We could not confirm whether your profile was saved. Your edits are still here. Reload the saved profile to check, or save again."); } else setError(cause.message); }
    finally { setBusy(false); }
  };
  const applyPack = async () => {
    if (dirty || uncertain) return;
    setBusy(true); setError(""); setMessage("");
    try { const result = await api.applyIndustryPack(packId); if (!validProfile(result?.profile) || result.pack?.id !== packId) throw new Error("Incomplete pack response"); setProfile(result.profile); setForm(withSuggestions(result.profile)); setMessage(`${result.pack.name} applied. Review your business details.${result.auditWarning ? ` ${result.auditWarning}` : ""}`); }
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
    <form className="card profile-form-wrap" onSubmit={save}><fieldset disabled={busy} className="profile-fieldset">
      <div><h2>The basics</h2><p className="muted">Five answers set up money, dates and reminders across the app. We filled in what this computer already knows; check it and save.</p></div>
      <div className="form-grid profile-form">
        {basicFields.map(([key, label]) => <label key={key}>{label}<input maxLength={quoteSellerFields.has(key) ? 500 : 10000} value={form[key] ?? ""} onChange={(event) => setForm({ ...form, [key]: event.target.value })} /></label>)}
        <label>Business currency<input list="currency-options" maxLength="3" value={form.currency ?? ""} onChange={(event) => setForm({ ...form, currency: event.target.value.toUpperCase() })} /><small className="muted">Three-letter code, like INR or USD.</small></label><label>Financial year starts in<select value={form.financialYearStartMonth ?? 1} onChange={(event) => setForm({ ...form, financialYearStartMonth: Number(event.target.value) })}>{MONTHS.map((name, index) => <option key={name} value={index + 1}>{name}</option>)}</select><small className="muted">Reports open on this year. India: April.</small></label>
        <datalist id="currency-options">{["USD", "EUR", "GBP", "INR", "CAD", "AUD", "JPY", "SGD", "AED"].map((code) => <option value={code} key={code} />)}</datalist>
        <div className="profile-field"><label>Business time zone<input list="timezone-options" value={form.timezone ?? ""} onChange={(event) => setForm({ ...form, timezone: event.target.value })} /></label><small className="muted">Follow-up dates, dashboard chart periods and manual appointments use this business time zone when set. {form.timezone !== deviceTimezone && <button type="button" className="link-btn" onClick={() => setForm({ ...form, timezone: deviceTimezone })}>Use device time zone</button>}</small></div>
        <datalist id="timezone-options">{[deviceTimezone, "UTC", "America/New_York", "America/Los_Angeles", "Europe/London", "Europe/Paris", "Asia/Kolkata", "Asia/Singapore", "Australia/Sydney"].map((zone) => <option value={zone} key={zone} />)}</datalist>
      </div>
      <details className="profile-more">
        <summary>More details <span className="muted">(optional: address, contact, goals; printed on quotes and bills)</span></summary>
        <div className="form-grid profile-form">
          {detailFields.map(([key, label]) => <label key={key}>{label}<input {...(INPUT_PURPOSE[key] ?? {})} maxLength={quoteSellerFields.has(key) ? 500 : 10000} value={form[key] ?? ""} onChange={(event) => setForm({ ...form, [key]: event.target.value })} /></label>)}
          <label>Service areas<input value={Array.isArray(form.serviceAreas) ? form.serviceAreas.join(", ") : form.serviceAreas ?? ""} onChange={(event) => setForm({ ...form, serviceAreas: event.target.value })} /></label><label>Business goals<input value={Array.isArray(form.goals) ? form.goals.join(", ") : form.goals ?? ""} onChange={(event) => setForm({ ...form, goals: event.target.value })} /></label>
        </div>
      </details>
      <div><button className="btn btn-primary">Save profile</button></div></fieldset></form>
    <section className="card stack" aria-labelledby="pack-heading">
      <h2 id="pack-heading">Industry starter pack</h2>
      <p className="muted">Optional. Pick your type of business to get a setup checklist and ready-made tasks. It fills an empty industry and goals and never overwrites saved details.</p>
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
    <p className="muted">Your profile is used by quotes, bills, AI answers and SEO suggestions. Passwords and account keys belong in AI & Connections, not here.</p>
  </div>;
}
