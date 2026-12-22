import { useEffect, useRef, useState } from "react";
import { api } from "../../services/api.js";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { useUnsavedGuard } from "../../hooks/useUnsavedGuard.js";
import { CrmEmailInbox } from "./CrmEmailInbox.jsx";
import { CrmWhatsAppInbox } from "./CrmWhatsAppInbox.jsx";
import { BookingSlots } from "./BookingSlots.jsx";
import { ResearchProspectForm } from "./ResearchProspectForm.jsx";
import { pendingBookingRequests } from "./booking-requests.js";
import { hasPublicHttpsOrigin } from "./public-access.js";
import { printableQuote } from "./printable-quote.js";
import { formatQuoteAmount } from "./quote-amount.js";
import { followUpWindow, localCalendarDate, localDateToInstant, validBusinessTimeZone } from "./follow-up-date.js";
import { contactsCsv, leadsCsv } from "./contacts-csv.js";
import { useCurrentTime } from "../../core/use-current-time.js";
import { appointmentChoices, appointmentInstant, localAppointmentTime } from "./appointment-time.js";

const labels = { contacts: "Contacts", leads: "Leads", appointments: "Appointments", projects: "Projects", quotes: "Quotations" };
const stages = { leads: ["new", "qualified", "proposal", "won", "lost"], appointments: ["planned", "confirmed", "completed", "cancelled"], projects: ["planned", "active", "complete", "archived"] };
const initial = () => ({ name: "", company: "", email: "", phone: "", notes: "", title: "", detail: "", contactId: "", leadId: "", dueAt: "", startAt: "", endAt: "", startChoice: "", endChoice: "", source: "unknown", sourceDetail: "", currency: "", terms: "", validUntil: "", lines: [{ description: "", quantity: 1, unitPrice: "" }] });
// "Tue, 15 Dec, 3:00 – 4:00 pm": month in words (no 12/05 ambiguity), no seconds, and
// formatRange drops the repeated date when the appointment ends the same day.
const dayKey = (date, timeZone) => new Intl.DateTimeFormat("en-CA", { timeZone: timeZone || undefined }).format(date);
const appointmentWhen = (startAt, endAt, timeZone) => {
  const start = new Date(startAt); const today = new Date(); const tomorrow = new Date(today.getTime() + 86400000);
  // "Today, 3:00 – 4:00 pm" / "Tomorrow, …" for the days that matter most, in the business time zone.
  const near = dayKey(start, timeZone) === dayKey(today, timeZone) ? "Today" : dayKey(start, timeZone) === dayKey(tomorrow, timeZone) ? "Tomorrow" : "";
  const format = new Intl.DateTimeFormat(undefined, near ? { hour: "numeric", minute: "2-digit", timeZone: timeZone || undefined } : { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: timeZone || undefined });
  const sameDay = endAt && dayKey(new Date(endAt), timeZone) === dayKey(start, timeZone);
  const text = endAt ? (near && !sameDay ? `${format.format(start)} – ${new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: timeZone || undefined }).format(new Date(endAt))}` : format.formatRange(start, new Date(endAt))) : format.format(start);
  return near ? `${near}, ${text}` : text;
};
// Reasonable bounds for typed dates: a stray extra digit (year 12026) is refused on save.
const dateRange = (type) => type === "date" ? { min: "2000-01-01", max: "2099-12-31" } : type === "datetime-local" ? { min: "2000-01-01T00:00", max: "2099-12-31T23:59" } : {};
const leadSources = { unknown: "Unknown", website: "Website", referral: "Referral", ads: "Ads", walk_in: "Walk-in", phone: "Phone", partner: "Partner", instagram: "Instagram", whatsapp: "WhatsApp", facebook: "Facebook", other: "Other" };
const acknowledgmentLabels = { pending: "Pending", attempting: "Send outcome unknown; follow up", sent: "Accepted by email provider", failed: "Send failed; follow up", suppressed: "No email sent" };
const replyFields = (config) => JSON.stringify([config?.fromEmail ?? "", config?.inboundAddress ?? "", config?.enabled === true]);
const matchesLead = (record, contact, query) => {
  const text = query.trim().toLocaleLowerCase();
  if (!text) return true;
  if ([record.title, record.detail, record.sourceDetail, contact?.name, contact?.company, contact?.email, contact?.phone].some((value) => value?.toLocaleLowerCase().includes(text))) return true;
  const digits = text.replace(/\D/g, "");
  return /^[\d\s()+.-]+$/.test(text) && digits.length >= 4 && (contact?.phone ?? "").replace(/\D/g, "").includes(digits);
};
const leadCsvTemplate = "contact_name,email,company,lead_title,detail,status,source,source_detail,follow_up_date\nExample Owner,owner@example.com,Example Co,Poster enquiry,Needs event posters,new,referral,Existing customer,2026-11-02\n";
const contactCsvTemplate = "Name,Company,Email,Phone,Notes\nExample Owner,Example Co,owner@example.com,,Existing customer\n";
const amount = (record) => formatQuoteAmount(record);
const researchSource = (value) => {
  try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password ? url.href : null; }
  catch { return null; }
};
function download(records, name) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(records, null, 2)], { type: "application/json" }));
  const link = document.createElement("a"); link.href = url; link.download = `${name}.json`; link.click(); URL.revokeObjectURL(url);
}
function downloadPrintableQuote(record) {
  const url = URL.createObjectURL(new Blob([printableQuote(record)], { type: "text/html;charset=utf-8" }));
  const link = document.createElement("a"); link.href = url; link.download = "businessos-quote.html"; link.click(); URL.revokeObjectURL(url);
}

export function CustomerWorkWorkspace({ plugin }) {
  const researchDraft = useRef(null);
  const formBaseline = useRef(JSON.stringify(initial()));
  const replyBaseline = useRef(null);
  const [researchSearch, setResearchSearch] = useState({ query: "", results: null, error: "", warning: "", busy: false });
  const today = useCurrentTime();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const [kind, setKind] = useState(plugin.id === "crm" ? ["appointments", "leads"].includes(searchParams.get("view")) ? searchParams.get("view") : "contacts" : plugin.id === "quotations" ? "quotes" : "projects");
  // Quotes start in the business currency from the profile; the owner can still change it.
  const businessCurrency = useRef("");
  const loadedKind = useRef(null); // section whose form is on screen; switching sections clears it
  const blank = () => ({ ...initial(), currency: businessCurrency.current });
  const [records, setRecords] = useState([]); const [contacts, setContacts] = useState([]); const [leads, setLeads] = useState([]);
  const [form, setForm] = useState(initial); const [editing, setEditing] = useState(null);
  const [researchDirty, setResearchDirty] = useState(false); const [replyDirty, setReplyDirty] = useState(false); const [whatsAppDirty, setWhatsAppDirty] = useState(false);
  const [error, setError] = useState(""); const [message, setMessage] = useState(""); const [busy, setBusy] = useState(false); const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(""); const [loadVersion, setLoadVersion] = useState(0);
  const [businessTimeZone, setBusinessTimeZone] = useState("");
  const [jevModel, setJevModel] = useState("jev-1.13.0"); const [ranking, setRanking] = useState(null);
  const [leadFilter, setLeadFilter] = useState(searchParams.get("followup") === "overdue" ? "overdue" : "all"); const [leadStage, setLeadStage] = useState("all"); const [leadSource, setLeadSource] = useState("all"); const [leadQuery, setLeadQuery] = useState(""); const [activityLead, setActivityLead] = useState(null); const [activityType, setActivityType] = useState("note"); const [activityNote, setActivityNote] = useState(""); const [followUpDate, setFollowUpDate] = useState("");
  const activityDirty = Boolean(activityLead && (activityNote || followUpDate || activityType !== "note"));
  const [replyConfig, setReplyConfig] = useState(null); const [replyApiKey, setReplyApiKey] = useState(""); const [webhookSecret, setWebhookSecret] = useState(""); const [intakeKey, setIntakeKey] = useState("");
  const replySettingsDirty = Boolean(replyApiKey || webhookSecret || (replyConfig && replyBaseline.current !== null && replyFields(replyConfig) !== replyBaseline.current));
  const unsaved = JSON.stringify(form) !== formBaseline.current || researchDirty || activityDirty || replyDirty || whatsAppDirty || replySettingsDirty;
  useUnsavedGuard(unsaved, "Discard your unsaved customer work and leave this page?");
  const [quoteAvailability, setQuoteAvailability] = useState("loading");
  const switchKind = (next) => {
    if (JSON.stringify(form) !== formBaseline.current && !window.confirm("Discard the unsaved customer form and switch sections?")) return;
    if ((replyDirty || whatsAppDirty || replySettingsDirty) && !window.confirm("You have unsent replies or unsaved connection settings. Switch sections?")) return;
    // Clear before the switch so the new section never renders the previous section's rows.
    setLoading(true); setRecords([]); setKind(next);
  };
  useEffect(() => { if (plugin.id === "crm") api.crmReplyConfig().then((config) => { replyBaseline.current = replyFields(config); setReplyConfig(config); }).catch((cause) => setError(cause.message)); }, [plugin.id]);
  useEffect(() => {
    if (plugin.id !== "crm") return;
    let active = true;
    api.apps().then((apps) => { const quoteApp = apps.find((item) => item.id === "quotations"); if (active) setQuoteAvailability(quoteApp?.state === "enabled" ? "ready" : quoteApp?.installed ? "disabled" : "missing"); }).catch(() => { if (active) setQuoteAvailability("unknown"); });
    return () => { active = false; };
  }, [plugin.id]);
  const refresh = async () => {
    const [rows, people, opportunities] = await Promise.all([api.customerWork(kind), kind === "contacts" ? Promise.resolve([]) : api.customerWork("contacts"), ["quotes", "appointments"].includes(kind) ? api.customerWork("leads") : Promise.resolve([])]);
    setRecords(rows); setContacts(people); setLeads(opportunities); setRanking(null);
  };
  useEffect(() => {
    let active = true; setLoading(true); setLoadError(""); setError(""); setEditing(null);
    // Keep what the owner already typed: reset the form only when switching sections, not on
    // first load (on a slow PC typing can start before this effect runs).
    if (loadedKind.current !== null && loadedKind.current !== kind) { formBaseline.current = JSON.stringify(initial()); setForm(initial()); } loadedKind.current = kind; setRecords([]); setContacts([]); setLeads([]);
    Promise.all([api.customerWork(kind), kind === "contacts" ? Promise.resolve([]) : api.customerWork("contacts"), ["quotes", "appointments"].includes(kind) ? api.customerWork("leads") : Promise.resolve([]), ["leads", "appointments", "quotes"].includes(kind) ? api.profile() : Promise.resolve(null)]).then(([rows, people, opportunities, profile]) => { if (["leads", "appointments"].includes(kind) && (typeof profile?.ownerId !== "string" || !validBusinessTimeZone(profile.timezone ?? ""))) throw new Error(kind === "leads" ? "Business time zone is unavailable. Retry before reviewing follow-ups." : "Business time zone is unavailable. Retry before reviewing appointments."); if (active) { if (kind === "quotes" && /^[A-Z]{3}$/.test(profile?.currency ?? "")) { businessCurrency.current = profile.currency; formBaseline.current = JSON.stringify(blank()); setForm((current) => ({ ...current, currency: current.currency || profile.currency })); } setRecords(rows); setContacts(people); setLeads(opportunities); if (["leads", "appointments"].includes(kind)) setBusinessTimeZone(profile.timezone ?? ""); if (kind === "quotes" && location.state?.quoteLeadId) { const lead = opportunities.find((item) => item.id === location.state.quoteLeadId); if (lead && people.some((person) => person.id === lead.contactId)) setForm((current) => ({ ...current, contactId: lead.contactId, leadId: lead.id })); else setError("The selected lead or customer is no longer available. Choose a customer before creating a quote."); } } }).catch((cause) => { if (active) setLoadError(cause.message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [kind, loadVersion]);
  const field = (key, label, { required = false, type = "text", maxLength = 200 } = {}) => <label key={key}>{label}<input type={type} autoComplete={{ email: "email", tel: "tel" }[type]} value={form[key] ?? ""} maxLength={maxLength} required={required} disabled={busy} {...dateRange(type)} onChange={(event) => setForm((form) => ({ ...form, [key]: event.target.value, ...(["startAt", "endAt"].includes(key) ? { [key === "startAt" ? "startChoice" : "endChoice"]: "" } : {}) }))} /></label>;
  const run = async (operation, success) => {
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await operation();
      if (typeof result?.id !== "string" || !result.id) throw new Error("Incomplete customer work response");
      const notice = `${success}${result.auditWarning ? `. ${result.auditWarning}` : ""}`; setMessage(notice);
      try { await refresh(); }
      catch { setMessage(`${notice}${notice.endsWith(".") ? "" : "."} Reload this page to refresh the saved records.`); }
      return true;
    }
    catch (cause) {
      if (kind === "quotes" && cause.code === "QUOTE_CUSTOMER_CHANGED") {
        try { await refresh(); setError("Customer details changed. The quote has been refreshed; review the customer and approve again."); }
        catch { setError("Customer details changed, but the quote could not be refreshed. Reload the page before approving."); }
      } else if (!cause.status || cause.status === 408 || cause.status >= 500) {
        try { await refresh(); setError("We could not confirm whether the action completed. Check the refreshed records before retrying; your entries are still here."); }
        catch { setError("We could not confirm whether the action completed or refresh the records. Reload the page and check before retrying; your entries are still here."); }
      } else setError(cause.message);
      return false;
    } finally { setBusy(false); }
  };
  const repeatedTimeChoice = (key, label) => {
    const options = appointmentChoices(form[key], businessTimeZone);
    if (options.length < 2) return null;
    const choiceKey = key === "startAt" ? "startChoice" : "endChoice";
    const original = editing?.[key];
    return <label>{label} occurs twice<select value={form[choiceKey] ?? ""} disabled={busy} onChange={(event) => setForm((form) => ({ ...form, [choiceKey]: event.target.value }))}><option value="">{original && localAppointmentTime(original, businessTimeZone) === form[key] ? "Keep the saved time" : "Choose an occurrence"}</option>{options.map((instant, index) => <option key={instant} value={instant}>{index === 0 ? "First" : "Second"} occurrence · {new Date(instant).toLocaleString(undefined, { timeZone: businessTimeZone || undefined, timeZoneName: "shortOffset" })}</option>)}</select></label>;
  };
  const save = async (event) => {
    event.preventDefault();
    let appointmentTimes = {};
    if (kind === "appointments") {
      try { appointmentTimes = { startAt: appointmentInstant(form.startAt, editing?.startAt, form.startChoice, businessTimeZone), endAt: appointmentInstant(form.endAt, editing?.endAt, form.endChoice, businessTimeZone) }; }
      catch (cause) { setError(cause.message); return; }
      setBusy(true); setError(""); setMessage("");
      try {
        const profile = await api.profile();
        if (typeof profile?.ownerId !== "string" || !validBusinessTimeZone(profile.timezone ?? "")) throw new Error("unavailable");
        if ((profile.timezone ?? "") !== businessTimeZone) {
          setError("Business time zone changed while this form was open. Copy your entries, then reload and review the times before saving."); setBusy(false); return;
        }
      } catch {
        setError("Business time zone could not be checked. Your entries are still here; try again before saving."); setBusy(false); return;
      }
    }
    const operation = () => {
      const input = { ...form, ...(["leads", "projects"].includes(kind) ? { dueAt: localDateToInstant(form.dueAt) } : {}), ...(kind === "leads" ? { followUpDate: form.dueAt || null } : {}), ...appointmentTimes, ...(kind === "appointments" ? { expectedTimeZone: businessTimeZone } : {}), ...(editing ? { revision: editing.revision } : {}) };
      return editing ? api.updateCustomerWork(kind, editing.id, input) : api.createCustomerWork(kind, input);
    };
    if (await run(operation, "Saved")) { setEditing(null); formBaseline.current = JSON.stringify(blank()); setForm(blank()); }
  };
  const importCsv = async (event, { label, records, send, describe }) => {
    const file = event.target.files?.[0]; event.target.value = "";
    if (!file) return;
    if (file.size > 1_000_000) { setError(`Choose a ${label} CSV under 1 MB`); return; }
    setBusy(true); setError(""); setMessage("");
    let started = false;
    try {
      const csv = await file.text(); started = true;
      const result = await send(csv);
      if (!Number.isSafeInteger(result?.imported) || result.imported < 0 || !Number.isSafeInteger(result?.skipped) || result.skipped < 0) throw new Error("Incomplete import response");
      const notice = `${describe(result)}${result.auditWarning ? ` ${result.auditWarning}` : ""}`;
      try { await refresh(); setMessage(notice); } catch { setMessage(`${notice} Reload this page to see the saved ${records}.`); }
    } catch (cause) {
      if (started && (!cause.status || cause.status === 408 || cause.status >= 500)) {
        try { await refresh(); setError(`We could not confirm whether the import completed. Check the refreshed ${records} before retrying.`); }
        catch { setError(`We could not confirm whether the import completed or refresh the ${records}. Reload the page and check before retrying.`); }
      } else setError(cause.message);
    }
    finally { setBusy(false); }
  };
  const importHarvey = (event) => importCsv(event, { label: "Harvey", records: "contacts", send: api.importHarvey, describe: (result) => `Imported ${result.imported} contacts; skipped ${result.skipped} duplicates or undeliverable rows.` });
  const importLeadCsv = (event) => importCsv(event, { label: "CRM", records: "leads", send: api.importLeadCsv, describe: (result) => `Imported ${result.imported} ${result.imported === 1 ? "lead" : "leads"}; skipped ${result.skipped} ${result.skipped === 1 ? "lead" : "leads"} with the same customer and title.` });
  const importContactsCsv = (event) => importCsv(event, { label: "contact", records: "contacts", send: api.importContactsCsv, describe: (result) => `Imported ${result.imported} ${result.imported === 1 ? "contact" : "contacts"}; skipped ${result.skipped} matching ${result.skipped === 1 ? "contact" : "contacts"}.` });
  const downloadLeadTemplate = () => {
    const url = URL.createObjectURL(new Blob([leadCsvTemplate], { type: "text/csv" }));
    const link = document.createElement("a"); link.href = url; link.download = "businessos-leads-template.csv"; link.click(); URL.revokeObjectURL(url);
  };
  const edit = (record) => {
    if (JSON.stringify(form) !== formBaseline.current && !window.confirm("Discard the unsaved customer form and edit this record?")) return;
    const next = { ...initial(), ...record, dueAt: localCalendarDate(record.followUpDate || record.dueAt, kind === "leads" ? businessTimeZone : undefined), validUntil: record.validUntil?.slice(0, 10) ?? "", startAt: localAppointmentTime(record.startAt, businessTimeZone), endAt: localAppointmentTime(record.endAt, businessTimeZone) };
    setEditing(record); formBaseline.current = JSON.stringify(next); setForm(next); setMessage("");
  };
  const decide = async (record, status) => {
    let acceptanceNote;
    let expectedSeller;
    let expectedCustomer;
    if (status === "approved") {
      try {
        const profile = (await api.state()).profile;
        expectedSeller = Object.fromEntries(["businessName", "legalName", "email", "phone", "address", "city", "state", "country", "postalCode"].map((key) => [key, String(profile[key] ?? "").trim()]));
        const contact = contacts.find((item) => item.id === record.contactId);
        if (!contact) throw new Error("Customer details are unavailable. Reload and review the quote again.");
        expectedCustomer = Object.fromEntries(["name", "company", "email", "phone"].map((key) => [key, contact[key] ?? ""]));
        const details = Object.values(expectedSeller).filter(Boolean).join("\n") || "No business details are set.";
        const customerDetails = Object.values(expectedCustomer).filter(Boolean).join("\n");
        if (!window.confirm(`Lock "${record.title}" at ${amount(record)}?\n\nOnce locked, its items, prices and terms cannot change, so the customer gets exactly this quote. Check them first.\n\nFor:\n${customerDetails}\n\nFrom:\n${details}\n\nIf a name or address above is wrong, cancel and fix the customer or your Business Profile first.`)) return;
      } catch (cause) { setError(cause.message); return; }
    }
    else { acceptanceNote = window.prompt("How did the customer say yes? For example: \"Said yes at the shop\", \"WhatsApp message on 14 Dec\" or an email reference. This is only your note; the customer is not contacted."); if (!acceptanceNote) return; }
    await run(() => api.decideQuote(record.id, { revision: record.revision, status, acceptanceNote, expectedSeller, expectedCustomer }), `Quote ${status}`);
  };
  const rankLeads = async () => {
    setBusy(true); setError(""); setRanking(null);
    try { setRanking(await api.rankLeadsWithJev(jevModel)); }
    catch (cause) { setError(cause.message); }
    finally { setBusy(false); }
  };
  const logActivity = async (event, lead) => {
    event.preventDefault();
    const input = { revision: lead.revision, type: activityType, note: activityNote, ...(followUpDate ? { followUpDate, followUpDueAt: new Date(`${followUpDate}T23:59:59`).toISOString() } : {}) };
    if (await run(() => api.logLeadActivity(lead.id, input), "Activity added to the lead history")) { setActivityLead(null); setActivityType("note"); setActivityNote(""); setFollowUpDate(""); }
  };
  const toggleActivity = (id) => {
    if (activityDirty && !window.confirm("Discard the unsaved activity entry?")) return;
    setActivityLead(activityLead === id ? null : id);
    setActivityType("note"); setActivityNote(""); setFollowUpDate("");
  };
  const saveReplies = async (event) => {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    try { const result = await api.saveCrmReplyConfig({ fromEmail: replyConfig.fromEmail, apiKey: replyApiKey, enabled: replyConfig.enabled, inboundAddress: replyConfig.inboundAddress, webhookSecret }); if (result?.emailConfigured !== true || typeof result.fromEmail !== "string" || typeof result.inboundAddress !== "string" || typeof result.enabled !== "boolean") throw new Error("Incomplete connection response"); replyBaseline.current = replyFields(result); setReplyConfig(result); setReplyApiKey(""); setWebhookSecret(""); setMessage(`Email reply settings saved.${result.auditWarning ? ` ${result.auditWarning}` : ""}`); }
    catch (cause) { setError(!cause.status || cause.status === 408 || cause.status >= 500 ? "We could not confirm whether the email settings were saved. Your entries are still here; check the connection before retrying." : cause.message); } finally { setBusy(false); }
  };
  const disconnectReplies = async () => {
    if (!window.confirm("Disconnect email and discard any unsaved email connection settings?")) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await api.disconnectCrmReplies();
      if (result?.emailConfigured !== false || result?.enabled !== false) throw new Error("Incomplete disconnect response");
      const next = { ...replyConfig, emailConfigured: false, webhookConfigured: false, enabled: false, fromEmail: "", inboundAddress: "" };
      replyBaseline.current = replyFields(next); setReplyConfig(next); setReplyApiKey(""); setWebhookSecret("");
      setMessage(`Email sender disconnected.${result.auditWarning ? ` ${result.auditWarning}` : ""}`);
    } catch (cause) {
      setError(!cause.status || cause.status === 408 || cause.status >= 500 ? "We could not confirm whether email was disconnected. Reload and check the connection before taking further action." : cause.message);
    } finally { setBusy(false); }
  };
  const rotateIntakeKey = async () => {
    if (replyConfig?.intakeConfigured && !window.confirm("Rotate the website intake key? Update your website backend with the new key immediately; the old key will stop working.")) return;
    setBusy(true); setError("");
    try { const result = await api.rotateCrmIntakeKey(); if (typeof result?.key !== "string" || !/^[a-f0-9]{64}$/.test(result.key)) throw new Error("Incomplete intake key response"); setIntakeKey(result.key); setReplyConfig({ ...replyConfig, intakeConfigured: true }); setMessage(`Copy the new key now. It will not be shown again.${result.auditWarning ? ` ${result.auditWarning}` : ""}`); }
    catch (cause) { if (!cause.status || cause.status === 408 || cause.status >= 500) { setIntakeKey(""); setReplyConfig({ ...replyConfig, intakeConfigured: true }); setError("We could not confirm the new intake key. The previous key may no longer work. Create a new key and update your website backend before relying on website enquiries."); } else setError(cause.message); } finally { setBusy(false); }
  };
  const openLeads = records.filter((record) => kind === "leads" && !["won", "lost"].includes(record.status));
  // "Overdue · 10 Dec", "Today", "Tomorrow" or "Mon 21 Dec": readable at a glance, in the business time zone.
  const followUpLabel = (record) => {
    const day = localCalendarDate(record.followUpDate || record.dueAt, businessTimeZone); const todayKey = localCalendarDate(today, businessTimeZone);
    const tomorrowKey = localCalendarDate(new Date(today.getTime() + 86400000), businessTimeZone);
    const pretty = new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
    if (day === todayKey) return "Today";
    if (day === tomorrowKey) return "Tomorrow";
    return !["won", "lost"].includes(record.status) && day < todayKey ? <strong className="crm-overdue">Overdue · {pretty}</strong> : pretty;
  };
  const overdue = openLeads.filter((record) => followUpWindow(record.followUpDate || record.dueAt, today, businessTimeZone) === "overdue");
  const upcoming = openLeads.filter((record) => followUpWindow(record.followUpDate || record.dueAt, today, businessTimeZone) === "upcoming");
  const unplanned = openLeads.filter((record) => !record.followUpDate && !record.dueAt);
  const sourceStats = Object.entries(leadSources).map(([source, label]) => ({ source, label, count: records.filter((record) => (record.source ?? "unknown") === source).length, won: records.filter((record) => (record.source ?? "unknown") === source && record.status === "won").length })).filter((item) => item.count);
  const inboxRecords = leadFilter === "overdue" ? overdue : leadFilter === "upcoming" ? upcoming : leadFilter === "unplanned" ? unplanned : records;
  const visibleRecords = kind === "appointments" ? records.filter((record) => typeof record.startAt === "string").sort((a, b) => a.startAt.localeCompare(b.startAt)) : kind !== "leads" ? records : inboxRecords.filter((record) =>
    (leadStage === "all" || record.status === leadStage) &&
    (leadSource === "all" || (record.source ?? "unknown") === leadSource) &&
    matchesLead(record, contacts.find((contact) => contact.id === record.contactId), leadQuery));
  const pendingBookings = kind === "appointments" ? pendingBookingRequests(records) : [];
  if (loading) return <p className="notice">Loading customer work…</p>;
  if (loadError) return <div className="empty-state" role="alert"><h2>Customer work unavailable</h2><p>{loadError}</p><button className="btn" type="button" onClick={() => { setLoading(true); setLoadVersion((value) => value + 1); }}>Try again</button>{plugin.id === "crm" && kind !== "contacts" && <button className="btn" type="button" onClick={() => switchKind("contacts")}>Back to contacts</button>}</div>;
  return <div className="stack">
    <p className="muted">Owner-managed customer work. Quotes require whole-number quantities and explicit unit prices; totals exclude taxes. Exports are manual. Do not enter payment credentials or sensitive health information.</p>
    {plugin.id === "crm" && !hasPublicHttpsOrigin(window.location.origin) && <p className="notice" role="status">This desktop workspace is reachable only on this computer. Website intake, public booking and inbound email/WhatsApp webhooks need a separately hosted HTTPS endpoint; provider callbacks cannot reach this local address.</p>}
    {plugin.id === "crm" && <div role="group" aria-label="Customer workspace"><button type="button" className={`btn${kind === "contacts" ? " is-current" : ""}`} aria-pressed={kind === "contacts"} disabled={busy} onClick={() => kind !== "contacts" && switchKind("contacts")}>Contacts</button><button type="button" className={`btn${kind === "leads" ? " is-current" : ""}`} aria-pressed={kind === "leads"} disabled={busy} onClick={() => kind !== "leads" && switchKind("leads")}>Leads</button><button type="button" className={`btn${kind === "appointments" ? " is-current" : ""}`} aria-pressed={kind === "appointments"} disabled={busy} onClick={() => kind !== "appointments" && switchKind("appointments")}>Appointments</button></div>}
    {plugin.id === "crm" && kind === "appointments" && <BookingSlots ownerId={replyConfig?.ownerId} />}
    {plugin.id === "crm" && kind === "appointments" && <section className="card stack"><h2>Booking requests to confirm · {pendingBookings.length}</h2><p className="muted">Contact each customer directly before marking the request confirmed. BusinessOS has not sent an invitation or checked your external calendar.</p>{pendingBookings.length ? pendingBookings.map((record) => <div className="list-row" key={record.id}><span><strong>{record.title}</strong> · {appointmentWhen(record.startAt, null, businessTimeZone)} · {record.booking.name} · {record.booking.email}{record.booking.phone ? ` · ${record.booking.phone}` : ""}</span><button type="button" className="btn" disabled={busy} onClick={() => { if (window.confirm(`Have you confirmed ${record.title} with ${record.booking.name} directly? No message will be sent by BusinessOS.`)) run(() => api.updateCustomerWork("appointments", record.id, { revision: record.revision, status: "confirmed" }), "Appointment marked confirmed"); }}>Mark confirmed</button></div>) : <p className="muted">No booking requests are waiting for confirmation.</p>}</section>}
    {error && <p role="alert" className="auth-error">{error}</p>}{message && <p className="notice" aria-live="polite">{message}</p>}
    {kind === "leads" && <section className="card stack"><h2>Follow-up inbox</h2><p className="muted">Dates come from your lead records. Follow-ups use {businessTimeZone || "this computer's time zone"}. Calls, emails and meetings below are owner-logged; BusinessOS has not verified delivery or attendance.</p><div className="list-row"><span>Open leads: {openLeads.length}</span><span>Overdue: {overdue.length}</span><span>Next 7 days: {upcoming.length}</span><span>No follow-up date: {unplanned.length}</span></div><div className="list-row">{stages.leads.map((stage) => <span key={stage}>{stage}: {records.filter((record) => record.status === stage).length}</span>)}</div><div className="form-grid profile-form"><label>Search leads<input type="search" value={leadQuery} onChange={(event) => setLeadQuery(event.target.value)} placeholder="Title, customer, email, phone, details" /></label><label>Follow-up<select value={leadFilter} onChange={(event) => setLeadFilter(event.target.value)}><option value="all">All</option><option value="overdue">Overdue</option><option value="upcoming">Next 7 days</option><option value="unplanned">No follow-up date</option></select></label><label>Stage<select value={leadStage} onChange={(event) => setLeadStage(event.target.value)}><option value="all">All stages</option>{stages.leads.map((stage) => <option key={stage} value={stage}>{stage}</option>)}</select></label><label>Source<select value={leadSource} onChange={(event) => setLeadSource(event.target.value)}><option value="all">All sources</option>{Object.entries(leadSources).map(([source, label]) => <option key={source} value={source}>{label}</option>)}</select></label></div><h3>Lead sources</h3><p className="muted">Owner-entered sources and stages, not verified ad attribution.</p>{sourceStats.length ? sourceStats.map((item) => <div className="list-row" key={item.source}><span>{item.label}</span><span>{item.count} leads · {item.won} won</span></div>) : <p className="muted">Add leads to see where enquiries are coming from.</p>}</section>}
    <form className="card stack" onSubmit={save}>
      <h2>{editing ? "Edit" : "Create"} {labels[kind]}</h2>
      <div className="form-grid profile-form">
        {kind === "contacts" ? <>{field("name", "Contact name", { required: true })}{field("company", "Company")}{field("email", "Email", { type: "email", maxLength: 254 })}{field("phone", "Phone", { type: "tel", maxLength: 50 })}{field("notes", "Notes", { maxLength: 4000 })}</> : <>
          {field("title", "Title", { required: true })}
          <label>Customer<select required={kind !== "projects"} disabled={busy} value={form.contactId} onChange={(event) => setForm((form) => ({ ...form, contactId: event.target.value, leadId: "" }))}><option value="">Choose a contact</option>{contacts.map((contact) => <option key={contact.id} value={contact.id}>{contact.name}</option>)}</select></label>
          {kind !== "quotes" && <>{field("detail", "Details", { maxLength: 4000 })}{kind !== "appointments" && field("dueAt", kind === "leads" ? "Next follow-up date" : "Due date", { type: "date" })}{kind === "appointments" && <><label>Linked lead (optional)<select value={form.leadId} disabled={busy} onChange={(event) => setForm((form) => ({ ...form, leadId: event.target.value }))}><option value="">No linked lead</option>{leads.filter((lead) => lead.contactId === form.contactId).map((lead) => <option key={lead.id} value={lead.id}>{lead.title}</option>)}</select></label><p className="muted">Appointment times use {businessTimeZone || "this computer’s time zone"}.</p>{field("startAt", "Start time", { required: true, type: "datetime-local" })}{repeatedTimeChoice("startAt", "Start time")}{field("endAt", "End time", { required: true, type: "datetime-local" })}{repeatedTimeChoice("endAt", "End time")}</>}{kind === "leads" && <><label>How did this lead arrive?<select value={form.source} disabled={busy} onChange={(event) => setForm((form) => ({ ...form, source: event.target.value }))}>{Object.entries(leadSources).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>{field("sourceDetail", "Source detail (optional)")}</>}<label>Status<select disabled={busy} value={form.status ?? stages[kind][0]} onChange={(event) => setForm((form) => ({ ...form, status: event.target.value }))}>{stages[kind].map((stage) => <option key={stage}>{stage}</option>)}</select></label></>}
          {kind === "quotes" && <><label>Linked lead (optional)<select value={form.leadId} disabled={busy} onChange={(event) => setForm((form) => ({ ...form, leadId: event.target.value }))}><option value="">No linked lead</option>{leads.filter((lead) => lead.contactId === form.contactId).map((lead) => <option key={lead.id} value={lead.id}>{lead.title}</option>)}</select></label>{field("currency", "Currency code (for example, USD)", { required: true, maxLength: 3 })}{field("validUntil", "Valid until", { type: "date" })}{field("terms", "Terms and exclusions", { maxLength: 4000 })}</>}
        </>}
      </div>
      {kind === "quotes" && <>
        <h3>Quote lines</h3>{form.lines.map((line, index) => <div className="form-grid profile-form" key={index}>
          <label>Description {index + 1}<input required maxLength={200} disabled={busy} value={line.description} onChange={(event) => setForm((form) => ({ ...form, lines: form.lines.map((item, i) => i === index ? { ...item, description: event.target.value } : item) }))} /></label>
          <label>Quantity {index + 1}<input type="number" min="1" max="1000000" step="1" required disabled={busy} value={line.quantity} onChange={(event) => setForm((form) => ({ ...form, lines: form.lines.map((item, i) => i === index ? { ...item, quantity: Number(event.target.value) } : item) }))} /></label>
          <label>Unit price {index + 1}<input inputMode="decimal" required disabled={busy} value={line.unitPrice} onChange={(event) => setForm((form) => ({ ...form, lines: form.lines.map((item, i) => i === index ? { ...item, unitPrice: event.target.value } : item) }))} /></label>
          <button className="btn" type="button" disabled={busy || form.lines.length === 1} onClick={() => setForm((form) => ({ ...form, lines: form.lines.filter((_, i) => i !== index) }))}>Remove line {index + 1}</button>
        </div>)}
        <button className="btn" type="button" disabled={busy || form.lines.length >= 100} onClick={() => setForm((form) => ({ ...form, lines: [...form.lines, { description: "", quantity: 1, unitPrice: "" }] }))}>Add quote line</button>
      </>}
      <div><button className="btn btn-primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button>{editing && <button type="button" className="btn" disabled={busy} onClick={() => { setEditing(null); formBaseline.current = JSON.stringify(initial()); setForm(initial()); }}>Cancel edit</button>}</div>
    </form>
    <section className="card stack"><h2>{labels[kind]}</h2>
      <button type="button" className="btn" disabled={!records.length || busy} onClick={() => download(records, kind)}>Export {labels[kind]} JSON</button>
      {kind === "contacts" && <><button type="button" className="btn" disabled={!records.length || busy} onClick={() => { const url = URL.createObjectURL(new Blob([contactsCsv(records)], { type: "text/csv;charset=utf-8" })); const link = document.createElement("a"); link.href = url; link.download = "businessos-contacts.csv"; link.click(); URL.revokeObjectURL(url); }}>Export contacts CSV</button><p className="muted">CSV includes all contacts and notes in an unencrypted spreadsheet file. Keep it private. Formula-like cells are prefixed with an apostrophe for spreadsheet safety; use an encrypted backup for recovery.</p></>}
      {kind === "leads" && <><button type="button" className="btn" disabled={!records.length || busy} onClick={() => { const url = URL.createObjectURL(new Blob([leadsCsv(records, contacts, businessTimeZone)], { type: "text/csv;charset=utf-8" })); const link = document.createElement("a"); link.href = url; link.download = "businessos-leads.csv"; link.click(); URL.revokeObjectURL(url); }}>Export all leads CSV</button><p className="muted">CSV includes every lead and linked contact, even when filters are active. The file is unencrypted and includes research and notes; keep it private. Formula-like cells are prefixed with an apostrophe. Use an encrypted backup for recovery.</p></>}
      {!records.length && <p>No {labels[kind].toLowerCase()} yet.</p>}
      {kind === "leads" && records.length > 0 && !visibleRecords.length && <p>No leads match these filters.</p>}
      {visibleRecords.map((record) => <article className="card stack" key={record.id}>
        <h3>{record.name ?? record.title}</h3>
        {kind === "leads" && quoteAvailability === "ready" && <Link className="btn" to="/apps/quotations" state={{ quoteLeadId: record.id }}>Create a quote for this lead</Link>}
        {kind === "leads" && quoteAvailability === "missing" && <Link className="crm-quote-link" to="/marketplace">Add Draft Quotations to create a quote</Link>}
        {kind === "leads" && quoteAvailability === "disabled" && <Link className="crm-quote-link" to="/apps">Turn on Draft Quotations to create a quote</Link>}
        {kind === "leads" && quoteAvailability === "unknown" && <Link className="btn" to="/apps">Check Draft Quotations availability</Link>}
        {kind === "contacts" ? <><p>{[record.company, record.email, record.phone].filter(Boolean).join(" · ")}</p><p>{record.notes}</p></> : <><p>{record.contactSnapshot?.name ?? contacts.find((contact) => contact.id === record.contactId)?.name ?? "No linked contact"} · {record.status}</p><p>{record.detail}</p>{(record.dueAt || (kind === "leads" && record.followUpDate)) && <p>{kind === "leads" ? "Follow up" : "Due"}: {kind === "leads" ? followUpLabel(record) : new Date(record.dueAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</p>}</>}
        {kind === "leads" && record.research?.observation && <p>Research observation: {record.research.observation}</p>}
        {kind === "leads" && <><p className="muted">Source: {leadSources[record.source ?? "unknown"]}{record.sourceDetail ? ` · ${record.sourceDetail}` : ""}</p>{record.research && <p>Research source: {researchSource(record.research.sourceUrl) ? <a href={researchSource(record.research.sourceUrl)} target="_blank" rel="noreferrer">Open reviewed source</a> : "Link unavailable"}{record.research.observedOn ? ` · Checked ${record.research.observedOn}` : ""}</p>}{record.intake && <p>Website enquiry · acknowledgment: <strong>{acknowledgmentLabels[record.acknowledgment?.status] ?? "Unknown"}</strong>{record.acknowledgment?.providerMessageId ? ` · provider message ${record.acknowledgment.providerMessageId}` : ""}</p>}<button className="btn" type="button" disabled={busy} onClick={() => toggleActivity(record.id)}>Log activity</button>{activityLead === record.id && <form className="stack" onSubmit={(event) => logActivity(event, record)}><label>Activity type<select value={activityType} disabled={busy} onChange={(event) => setActivityType(event.target.value)}><option value="note">Note</option><option value="call">Call</option><option value="email">Email</option><option value="meeting">Meeting</option></select></label><label>What happened?<textarea required maxLength={2000} value={activityNote} disabled={busy} onChange={(event) => setActivityNote(event.target.value)} /></label><label>Next follow-up date (optional)<input type="date" value={followUpDate} disabled={busy} onChange={(event) => setFollowUpDate(event.target.value)} /></label><button className="btn btn-primary" disabled={busy}>Save activity</button></form>}<h4>History</h4>{(record.activities ?? []).length ? [...record.activities].reverse().map((activity) => <p key={activity.id}><strong>{activity.type}</strong> · {new Date(activity.at).toLocaleString()} · {activity.note} <small>(owner logged)</small></p>) : <p className="muted">No activity logged yet.</p>}</>}
        {kind === "appointments" && <><p><strong>{appointmentWhen(record.startAt, record.endAt, businessTimeZone)}</strong></p>{record.leadId && <p>Lead: {leads.find((lead) => lead.id === record.leadId)?.title ?? "Saved lead"}</p>}<p className="muted">Owner-managed schedule. This does not send an invitation or check an external calendar.</p></>}
        {kind === "quotes" && <><strong>Total: {amount(record)} (taxes excluded)</strong>{record.leadId && <p>Linked lead: {leads.find((lead) => lead.id === record.leadId)?.title ?? "Saved lead"}</p>}<ul>{record.lines.map((line, index) => <li key={index}>{line.description}: {line.quantity} × {line.unitPrice} {record.currency}</li>)}</ul><p>Terms: {record.terms || "Not specified"}</p>{record.validUntil && <p>Valid until: {record.validUntil.slice(0, 10)}</p>}{record.approvedHash && <p>Approved content receipt: <code>{record.approvedHash}</code></p>}{record.acceptanceNote && <p>Customer decision evidence: {record.acceptanceNote}</p>}<button className="btn" disabled={busy} onClick={() => download(record, `quote-${record.id}`)}>Export quote JSON</button>{record.status !== "draft" && <><button className="btn" disabled={busy} onClick={() => { try { downloadPrintableQuote(record); } catch (cause) { setError(cause.message); } }}>Download printable quote</button><p className="muted">Open the downloaded file in a browser to print or save as PDF. It contains customer details.</p></>}{record.status === "draft" && <button className="btn btn-primary" disabled={busy} onClick={() => decide(record, "approved")}>Approve exact quote</button>}{record.status === "approved" && <div><button className="btn" disabled={busy} onClick={() => decide(record, "accepted")}>Record customer acceptance</button><button className="btn" disabled={busy} onClick={() => decide(record, "declined")}>Record customer decline</button></div>}</>}
        {(kind !== "quotes" || record.status === "draft") && <div><button className="btn" disabled={busy} onClick={() => edit(record)}>Edit {record.name ?? record.title}</button><button className="btn btn-danger" disabled={busy} onClick={() => { if (window.confirm(`Delete ${record.name ?? record.title}?`)) run(() => api.deleteCustomerWork(kind, record.id, record.revision), "Deleted"); }}>Delete {record.name ?? record.title}</button></div>}
      </article>)}
    </section>
    {/* Day-to-day work first; imports and provider connections are occasional setup. */}
    {plugin.id === "crm" && kind !== "appointments" && <h2 className="crm-more-heading">Import and connections</h2>}
    {plugin.id === "crm" && kind === "contacts" && <section className="card stack"><h2>Import contacts from a spreadsheet</h2><p className="muted">Upload up to 500 rows using the template or a BusinessOS contacts CSV. Name is required; other columns are optional. Existing emails are skipped without changing contacts. For rows without email, matching names and companies without email are skipped. An invalid new row prevents the whole import. Spreadsheet safety apostrophes remain part of imported text.</p><button className="btn" type="button" onClick={() => { const url = URL.createObjectURL(new Blob([contactCsvTemplate], { type: "text/csv;charset=utf-8" })); const link = document.createElement("a"); link.href = url; link.download = "businessos-contacts-template.csv"; link.click(); URL.revokeObjectURL(url); }}>Download contact CSV template</button><label>Contact CSV<input type="file" accept=".csv,text/csv" disabled={busy} onChange={importContactsCsv} /></label></section>}
    {plugin.id === "crm" && kind === "contacts" && <section className="card stack"><h2>Import Harvey prospects</h2><p className="muted">Import a CSV exported by Harvey. Verified and risky email rows become contacts; duplicates are skipped. Review each contact before any outreach. This import sends no messages.</p><label>Harvey CSV<input type="file" accept=".csv,text/csv" disabled={busy} onChange={importHarvey} /></label></section>}
    {plugin.id === "crm" && kind === "leads" && <ResearchProspectForm onSaved={refresh} onBusyChange={setBusy} onDirtyChange={setResearchDirty} contacts={contacts} draftRef={researchDraft} researchSearch={researchSearch} setResearchSearch={setResearchSearch} />}
    {plugin.id === "crm" && kind === "leads" && replyConfig && <p className="muted">Email sender and incoming email settings are saved together by either email Save button.</p>}
    {plugin.id === "crm" && kind === "leads" && <section className="card stack"><h2>Import leads from a spreadsheet</h2><p className="muted">Download the template, replace the example row, and upload a CSV of up to 500 rows. Existing contacts are matched by email and kept unchanged; new contacts and leads are saved together. Leads with the same customer and title are skipped, ignoring capitalization. An invalid new row prevents the whole import.</p><button className="btn" type="button" onClick={downloadLeadTemplate}>Download CSV template</button><label>Lead CSV<input type="file" accept=".csv,text/csv" disabled={busy} onChange={importLeadCsv} /></label></section>}
    {plugin.id === "crm" && kind === "leads" && replyConfig && <section className="card stack"><h2>Website enquiries and automatic acknowledgment</h2><p className="muted">Connect your website backend using the private intake key. New enquiries become leads with a follow-up task. When enabled, an allowed enquiry gets one fixed email acknowledgment through your Resend account. This setting does not send replies to CSV imports or manually created leads. The global external-write switch must also be on.</p><p>Intake endpoint: <code>/api/crm/intake/{replyConfig.ownerId}</code></p><button type="button" className="btn" disabled={busy} onClick={rotateIntakeKey}>{replyConfig.intakeConfigured ? "Rotate intake key" : "Create intake key"}</button>{intakeKey && <label>New intake key — copy now<input readOnly value={intakeKey} onFocus={(event) => event.target.select()} /></label>}<form className="form-grid profile-form" onSubmit={saveReplies}><label>Verified sender email<input type="email" required value={replyConfig.fromEmail} disabled={busy} onChange={(event) => setReplyConfig({ ...replyConfig, fromEmail: event.target.value })} /></label><label>Resend API key<input type="password" autoComplete="off" required={!replyConfig.emailConfigured} value={replyApiKey} disabled={busy} onChange={(event) => setReplyApiKey(event.target.value)} placeholder={replyConfig.emailConfigured ? "Leave blank to keep saved key" : "Paste key"} /></label><label>Automatic acknowledgment<select value={replyConfig.enabled ? "on" : "off"} disabled={busy} onChange={(event) => setReplyConfig({ ...replyConfig, enabled: event.target.value === "on" })}><option value="off">Off</option><option value="on">On for allowed website enquiries</option></select></label><button className="btn btn-primary" disabled={busy}>Save reply settings</button></form>{replyConfig.emailConfigured && <button type="button" className="btn" disabled={busy} onClick={disconnectReplies}>Disconnect email sender</button>}<p className="muted">The website must POST server-to-server with <code>Authorization: Bearer &lt;intake key&gt;</code>. Include a unique submissionId, name, email, title, optional detail, landingPage, utmSource, consentText, and replyAllowed. Never put the key in browser JavaScript.</p></section>}
    {plugin.id === "crm" && kind === "leads" && <section className="card stack"><h2>Prioritize leads</h2><p className="muted">Score up to 20 new or qualified leads by service fit and stated buying need. Free local AI does this on your computer; a TypeSafe key in <Link to="/connections">AI &amp; Connections</Link> switches to Jev. Nothing changes a lead or contacts anyone.</p><label>Jev model (TypeSafe key only)<select value={jevModel} disabled={busy} onChange={(event) => setJevModel(event.target.value)}><option value="jev-1.13.0">Jev 1.13 stable</option><option value="jev-1.14.0">Jev 1.14 preview</option></select></label><button className="btn" disabled={busy || !records.some((record) => ["new", "qualified"].includes(record.status))} onClick={rankLeads}>{busy ? "Ranking…" : "Rank open leads"}</button>{ranking && <div><p className="muted">Ranked {ranking.evaluated} leads with {ranking.model}. Scores are suggestions; review each lead before changing its stage.</p>{ranking.ranked.map((item, index) => <div className="list-row" key={item.id}><span>{index + 1}. {item.title} · {item.status}</span><span>Fit {item.fit.toFixed(1)}/2 · Need {item.intent.toFixed(1)}/2 {item.confidence < 0.5 ? "· uncertain" : ""}</span></div>)}</div>}</section>}
    {plugin.id === "crm" && kind === "leads" && replyConfig && <section className="card stack"><h2>Incoming email connection</h2>{hasPublicHttpsOrigin(window.location.origin) ? <p className="muted">A reachable HTTPS deployment can configure a signed Resend webhook at <code>/api/crm/email/webhook/{replyConfig.ownerId}</code>. Subscribe to email.received, email.delivered, email.bounced, email.failed, email.complained and email.suppressed. The secret is shown only when created in Resend.</p> : <p className="notice">This local workspace cannot receive Resend webhooks. Saving these settings does not enable incoming email or delivery updates; a separately hosted HTTPS service and a tested connection to this workspace are required.</p>}<form className="form-grid profile-form" onSubmit={saveReplies}><label>Receiving address<input type="email" value={replyConfig.inboundAddress ?? ""} disabled={busy} onChange={(event) => setReplyConfig({ ...replyConfig, inboundAddress: event.target.value })} placeholder="reply@your-domain.com" /></label><label>Webhook signing secret<input type="password" autoComplete="off" value={webhookSecret} disabled={busy} onChange={(event) => setWebhookSecret(event.target.value)} placeholder={replyConfig.webhookConfigured ? "Leave blank to keep saved secret" : "whsec_…"} /></label><button className="btn btn-primary" disabled={busy}>Save email connection</button></form><p className="muted">Webhook verification {replyConfig.webhookConfigured ? "configured" : "not configured"}.</p></section>}
    {plugin.id === "crm" && kind === "leads" && <CrmEmailInbox leads={records} contacts={contacts} onDirtyChange={setReplyDirty} />}
    {plugin.id === "crm" && kind === "leads" && <CrmWhatsAppInbox onDirtyChange={setWhatsAppDirty} />}
  </div>;
}
