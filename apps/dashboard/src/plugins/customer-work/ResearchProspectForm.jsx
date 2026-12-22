import { useLayoutEffect, useRef, useState } from "react";
import { api } from "../../services/api.js";
import { parseFinderReport } from "./finder-report.js";
import { ResearchSearch } from "./ResearchSearch.jsx";
import { ResearchSourceSupport } from "./ResearchSourceSupport.jsx";
import { parseMapsCsv } from "./maps-csv.js";
import { isScoutDemoReport, parseScoutReport } from "./scout-report.js";
import { parseYcReport } from "./yc-report.js";
import { matchingProspectContacts } from "./prospect-contact-matches.js";
import { researchSource } from "./research-sources.js";

const mapsSource = researchSource("google-maps");
const finderSource = researchSource("first-customer-finder");
const scoutSource = researchSource("lead-signal-scout");
const ycSource = researchSource("yc-outreach");

const empty = () => ({ name: "", email: "", phone: "", sourceUrl: "", observation: "", observedOn: "", followUpDate: "" });

export function ResearchProspectForm({ onSaved, onBusyChange = () => {}, onDirtyChange, contacts = [], draftRef, researchSearch, setResearchSearch }) {
  const [form, setForm] = useState(() => draftRef.current?.form ?? empty());
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(() => draftRef.current?.uncertain ?? false);
  const [message, setMessage] = useState(() => draftRef.current?.message ?? "");
  const [error, setError] = useState(() => draftRef.current?.error ?? "");
  const [candidates, setCandidates] = useState(() => draftRef.current?.candidates ?? []);
  const [candidateQuery, setCandidateQuery] = useState(() => draftRef.current?.candidateQuery ?? "");
  const [reportContext, setReportContext] = useState(() => draftRef.current?.reportContext ?? null);
  const [reportNotice, setReportNotice] = useState(() => draftRef.current?.reportNotice ?? "");
  const [demoReport, setDemoReport] = useState(() => draftRef.current?.demoReport ?? false);
  const [demoSelected, setDemoSelected] = useState(() => draftRef.current?.demoSelected ?? false);
  const reportLoad = useRef(0);
  const loadedForm = useRef(draftRef.current?.loadedForm ?? JSON.stringify(empty()));
  useLayoutEffect(() => {
    draftRef.current = { form, message, error, candidates, candidateQuery, reportContext, reportNotice, demoReport, demoSelected, uncertain, loadedForm: loadedForm.current };
  }, [draftRef, form, message, error, candidates, candidateQuery, reportContext, reportNotice, demoReport, demoSelected, uncertain]);
  useLayoutEffect(() => { onDirtyChange(Object.values(form).some(Boolean)); }, [form, onDirtyChange]);
  const field = (key, label, options = {}) => <label>{label}<input type={options.type ?? "text"} value={form[key] ?? ""} required={options.required} maxLength={options.maxLength} disabled={busy} onChange={(event) => { const value = event.target.value; setForm((current) => ({ ...current, [key]: value, ...(key === "sourceUrl" && value !== current.sourceUrl ? { observedOn: "" } : {}) })); }} /></label>;
  const save = async (event) => {
    event.preventDefault(); if (uncertain || busy) return; setBusy(true); onBusyChange(true); setMessage(""); setError("");
    let requestStarted = false;
    try {
      if (demoSelected) throw new Error("Demo prospects are fictional. Clear this example before saving a real prospect.");
      const input = { ...form, dueAt: form.followUpDate ? new Date(`${form.followUpDate}T12:00:00`).toISOString() : null };
      requestStarted = true;
      const result = await api.saveResearchProspect(input);
      if (!result?.lead?.id || !result?.contact?.id) throw new Error("Incomplete save response");
      const notice = `Prospect saved. Review the source and decide your next step; no message was sent.${result.auditWarning ? ` ${result.auditWarning}` : ""}`;
      loadedForm.current = JSON.stringify(empty()); setForm(empty()); setReportContext(null); setMessage(notice);
      try { await onSaved(); } catch { setMessage(`${notice} Reload the page to see it in your leads.`); }
    } catch (cause) {
      if (requestStarted && (!cause.status || cause.status === 408 || cause.status >= 500)) {
        try { await onSaved(); } catch { /* The owner can reload the list. */ }
        setUncertain(true);
        setError("We could not confirm whether the prospect was saved. Check your leads or reload the page before retrying; your entries are still here.");
      } else setError(cause.message);
    }
    finally { setBusy(false); onBusyChange(false); }
  };
  const loadReport = async (event) => {
    const file = event.target.files?.[0]; event.target.value = "";
    if (!file) return;
    const load = ++reportLoad.current;
    setError(""); setCandidates([]); setCandidateQuery(""); setReportNotice(""); setDemoReport(false);
    try {
      if (file.size > 1_000_000) throw new Error("Choose a report under 1 MB.");
      const contents = await file.text();
      if (load !== reportLoad.current) return;
      const items = parseFinderReport(contents);
      setCandidates(items);
      const isDemo = JSON.parse(contents).demo === true;
      setDemoReport(isDemo);
      setReportNotice(isDemo ? "This report is marked as a demo. Its prospects cannot be saved to your CRM." : "Report loaded. Check each source yourself before saving.");
    } catch (cause) { if (load === reportLoad.current) setError(cause.message); }
  };
  const loadMaps = async (event) => {
    const file = event.target.files?.[0]; event.target.value = "";
    if (!file) return;
    const load = ++reportLoad.current;
    setError(""); setCandidates([]); setCandidateQuery(""); setReportNotice(""); setDemoReport(false);
    try {
      if (file.size > 1_000_000) throw new Error("Choose a maps CSV under 1 MB.");
      const contents = await file.text();
      if (load !== reportLoad.current) return;
      const items = parseMapsCsv(contents);
      setCandidates(items); setReportNotice("Maps listings loaded. Choose a business below, check the source, and add the date you checked it.");
    } catch (cause) { if (load === reportLoad.current) setError(cause.message); }
  };
  const loadScout = async (event) => {
    const file = event.target.files?.[0]; event.target.value = "";
    if (!file) return;
    const load = ++reportLoad.current;
    setError(""); setCandidates([]); setCandidateQuery(""); setReportNotice(""); setDemoReport(false);
    try {
      if (file.size > 1_000_000) throw new Error("Choose a report under 1 MB.");
      const contents = await file.text();
      if (load !== reportLoad.current) return;
      setCandidates(parseScoutReport(contents));
      const isDemo = isScoutDemoReport(JSON.parse(contents));
      setDemoReport(isDemo);
      setReportNotice(isDemo ? "This Scout report appears to be a fictional example. Its prospects cannot be saved to your CRM." : "Scout report loaded. Example reports may be fictional. Check each business and source yourself before saving.");
    } catch (cause) { if (load === reportLoad.current) setError(cause.message); }
  };
  const loadYc = async (event) => {
    const file = event.target.files?.[0]; event.target.value = "";
    if (!file) return;
    const load = ++reportLoad.current;
    setError(""); setCandidates([]); setCandidateQuery(""); setReportNotice(""); setDemoReport(false);
    try {
      if (file.size > 1_000_000) throw new Error("Choose a report under 1 MB.");
      const contents = await file.text();
      if (load !== reportLoad.current) return;
      setCandidates(parseYcReport(contents));
      setReportNotice("YC companies loaded. A directory listing is not a buying signal. Check the source and enter the date yourself before saving.");
    } catch (cause) { if (load === reportLoad.current) setError(cause.message); }
  };
  const query = candidateQuery.trim().toLocaleLowerCase();
  const matchingCandidates = candidates.map((candidate, index) => ({ candidate, index })).filter(({ candidate }) => !query || [candidate.name, candidate.observation, candidate.sourceUrl].some((value) => typeof value === "string" && value.toLocaleLowerCase().includes(query)));
  const possibleContacts = form.contactId ? [] : matchingProspectContacts(form, contacts);
  return <section className="card stack"><h2>Save a research prospect</h2><p className="muted">Review a public source and record why this business may be a fit. A prospect is not a confirmed enquiry. Email and phone are optional; this does not send outreach. Your draft stays while you switch CRM sections; save it before leaving CRM or closing the app.</p>
  <ResearchSourceSupport />
  {window.businessosDesktop && <ResearchSearch state={researchSearch} setState={setResearchSearch} onChoose={(sourceUrl) => { setForm((current) => ({ ...current, sourceUrl, observedOn: current.sourceUrl === sourceUrl ? current.observedOn : "" })); setMessage("Source selected. Open it, check that it supports your observation, and enter the date you checked it."); setError(""); }} />}
  <details><summary>Review a Google Maps Scraper Kit CSV</summary><p className="muted">Choose a CSV exported by the scraper. If a full export contains a place ID, BusinessOS suggests its Maps listing; check that it matches the business and supports your observation. Otherwise it suggests the website when available, adding HTTPS to bare domains. Listings and links are unverified. Email addresses are not imported automatically. <a href={mapsSource.setupUrl} target="_blank" rel="noreferrer">Google Maps Scraper Kit setup</a></p><label>Maps CSV<input type="file" accept=".csv,text/csv" disabled={busy} onChange={loadMaps} /></label></details>
  <details><summary>Review a First Customer Finder analysis</summary><p className="muted">Choose the finder's analysis.json file. Selecting a prospect fills the form for your review; check the source and date yourself. Nothing is saved or contacted automatically. <a href={finderSource.setupUrl} target="_blank" rel="noreferrer">First Customer Finder setup</a></p><label>Finder analysis JSON<input type="file" accept=".json,application/json" disabled={busy} onChange={loadReport} /></label></details>
  <details><summary>Review a Lead Signal Scout run</summary><p className="muted">Choose Scout's version 2.3 run.json. Check the company, source and date yourself; report labels do not independently verify a prospect. No contacts are added automatically. <a href={scoutSource.setupUrl} target="_blank" rel="noreferrer">Lead Signal Scout setup</a></p><label>Scout run JSON<input type="file" accept=".json,application/json" disabled={busy} onChange={loadScout} /></label></details>
  <details><summary>Review a YC Outreach company export</summary><p className="muted">Choose the JSON file created by YC Outreach's command-line scraper (yc_scraper.py). Review each company and its YC listing; guessed or scraped email addresses are not imported and no outreach is sent. <a href={ycSource.setupUrl} target="_blank" rel="noreferrer">YC Outreach setup</a></p><label>YC Outreach JSON<input type="file" accept=".json,application/json" disabled={busy} onChange={loadYc} /></label></details>
  {reportNotice && <p role="status">{reportNotice}</p>}{candidates.length > 0 && <><label>Filter imported prospects<input type="search" value={candidateQuery} maxLength={200} disabled={busy} onChange={(event) => setCandidateQuery(event.target.value)} /></label><p className="muted">Showing {matchingCandidates.length} of {candidates.length} imported prospects. Filtering stays on this computer.</p>{matchingCandidates.length === 0 ? <p role="status">No imported prospects match this filter.</p> : <ul>{matchingCandidates.map(({ candidate, index }) => <li key={index}><button type="button" className="btn" disabled={busy} onClick={() => { if (JSON.stringify(form) !== loadedForm.current && !window.confirm("Replace your unsaved prospect entries with this research result?")) return; const { reportContext: context, ...fields } = candidate; const nextForm = { ...fields, observedOn: "" }; loadedForm.current = JSON.stringify(nextForm); setForm(nextForm); setReportContext(context ?? null); setDemoSelected(demoReport); setMessage(candidate.observedOn ? `Report date: ${candidate.observedOn}. Enter the date you personally checked the source below.` : "Enter the date you personally checked the source below."); setError(""); }}>{candidate.name || `Unnamed prospect ${index + 1}`} — review</button></li>)}</ul>}</>}
  {reportContext && <section aria-label="Research report context"><h3>Research report context</h3><p>Report suggestions are unverified and are not saved with the prospect.</p>{reportContext.whyFit && <><h4>Why it may fit</h4><p>{reportContext.whyFit}</p></>}{reportContext.whyNow && <><h4>Why now</h4><p>{reportContext.whyNow}</p></>}{reportContext.nextStep && <><h4>Suggested next step</h4><p>{reportContext.nextStep}</p></>}{reportContext.signalType && <><h4>Reported signal type</h4><p>{reportContext.signalType}</p></>}{reportContext.readiness && <><h4>Reported purchase readiness</h4><p>{reportContext.readiness}</p></>}{reportContext.channelFit && <><h4>Reported contact route assessment</h4><p>{reportContext.channelFit}</p></>}{reportContext.signalDate && <><h4>Reported signal date</h4><p>{reportContext.signalDate}</p></>}{reportContext.caution && <><h4>Caution</h4><p>{reportContext.caution}</p></>}</section>}
  <form className="stack" onSubmit={save}>
    {possibleContacts.length > 0 && <section aria-label="Possible matching contacts"><p>Possible matching contacts — check the details before linking. No contact is selected automatically.</p>{possibleContacts.map((contact) => <div key={contact.id}><p>{[contact.name, contact.company, contact.email, contact.phone].filter(Boolean).join(" · ")}</p><button type="button" className="btn" disabled={busy} onClick={() => setForm((current) => ({ ...current, contactId: contact.id }))}>Use existing contact: {contact.name}</button></div>)}<p className="muted">Showing up to 10 matches. You can also choose from all contacts below.</p></section>}
    <label>Link to an existing contact (optional)<select value={form.contactId ?? ""} disabled={busy} onChange={(event) => setForm({ ...form, contactId: event.target.value })}><option value="">Create a new contact</option>{contacts.map((contact) => <option key={contact.id} value={contact.id}>{contact.name}{contact.company ? ` · ${contact.company}` : ""}{contact.email ? ` · ${contact.email}` : ""}</option>)}</select></label>
    {form.contactId && <p className="muted">The existing contact stays unchanged. Email and phone entered below are used only when creating a new contact.</p>}
    {field("name", "Business name", { required: true, maxLength: 200 })}
    <div className="form-grid">{field("email", "Email (optional)", { type: "email", maxLength: 254 })}{field("phone", "Phone (optional)", { maxLength: 50 })}</div>
    {field("sourceUrl", "Source link (HTTPS)", { type: "url", required: true, maxLength: 2000 })}
    {field("observedOn", "Date you checked the source", { type: "date", required: true })}
    {field("followUpDate", "Follow-up date (optional)", { type: "date" })}
    <p className="muted">This date appears in the lead follow-up inbox. It does not send a reminder or contact the prospect.</p>
    <label>What did you observe?<textarea required maxLength={2000} disabled={busy} value={form.observation} onChange={(event) => setForm({ ...form, observation: event.target.value })} /></label>
    {demoSelected && <p role="status">This is a fictional demo prospect. Clear it before saving a real prospect.</p>}
    {uncertain && <p>Check your leads or reload the page before another save. <button className="link-btn" type="button" disabled={busy} onClick={() => { setUncertain(false); setError(""); }}>I checked my leads; allow another save</button></p>}
    <div><button className="btn btn-primary" disabled={busy || demoSelected || uncertain}>{busy ? "Saving…" : "Save prospect"}</button>{demoSelected && <button className="btn" type="button" disabled={busy} onClick={() => { loadedForm.current = JSON.stringify(empty()); setForm(empty()); setReportContext(null); setDemoSelected(false); setError(""); }}>Clear demo prospect</button>}</div>
  </form>{message && <p role="status">{message}</p>}{error && <p role="alert" className="auth-error">{error}</p>}</section>;
}
