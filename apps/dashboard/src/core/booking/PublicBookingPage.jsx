import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { groupSlotsByDay } from "./group-slots.js";

export function PublicBookingPage() {
  const { ownerId } = useParams();
  const [slots, setSlots] = useState([]); const [businessName, setBusinessName] = useState(""); const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(null); const [form, setForm] = useState({ name: "", email: "", company: "", phone: "", detail: "", consentAccepted: false });
  const [submissionId] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [done, setDone] = useState(false);
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const time = (value) => new Date(value).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", timeZone });
  useEffect(() => {
    let active = true;
    fetch(`/api/crm/booking/${encodeURIComponent(ownerId)}`).then(async (response) => { const value = await response.json(); if (!response.ok) throw new Error(value.error ?? "Booking unavailable"); return value; }).then((value) => { if (active) { setSlots(value.slots); setBusinessName(value.businessName); } }).catch((cause) => { if (active) setError(cause.message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [ownerId]);
  const submit = async (event) => {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const response = await fetch(`/api/crm/booking/${encodeURIComponent(ownerId)}/${encodeURIComponent(selected.id)}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...form, submissionId }) });
      const value = await response.json(); if (!response.ok) throw new Error(value.error ?? "This time is unavailable");
      setDone(true);
    } catch (cause) { setError(cause.message); } finally { setBusy(false); }
  };
  return <main className="auth-screen"><div className="auth-card booking-card stack"><p className="eyebrow">BusinessOS booking</p><h1>Request a time{businessName ? ` with ${businessName}` : ""}</h1><p className="muted">Times shown in {timeZone}. The business will confirm with you directly; this page does not send an email invitation.</p>
    {loading && <p role="status">Loading available times…</p>}
    {error && <p role="alert" className="auth-error">{error}</p>}
    {done ? <p role="status" className="notice">Request received. The business will contact you to confirm.</p> : <>{!loading && !error && !slots.length && <p>No times are available right now.</p>}{!selected && groupSlotsByDay(slots, timeZone).map(({ day, slots: daySlots }) => <section className="booking-day" key={day}><h2>{day}</h2><div className="booking-times">{daySlots.map((slot) => <button key={slot.id} type="button" className="btn booking-time" onClick={() => setSelected(slot)}><strong>{time(slot.startAt)}–{time(slot.endAt)}</strong><span>{slot.title}</span></button>)}</div></section>)}{selected && <form className="auth-form" onSubmit={submit}><p><strong>{selected.title}</strong> · {new Date(selected.startAt).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", timeZone })}, {time(selected.startAt)}–{time(selected.endAt)}</p><label>Your name<input required maxLength={200} autoComplete="name" value={form.name} disabled={busy} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label><label>Email<input required type="email" maxLength={254} autoComplete="email" value={form.email} disabled={busy} onChange={(event) => setForm({ ...form, email: event.target.value })} /></label><label>Company (optional)<input maxLength={200} autoComplete="organization" value={form.company} disabled={busy} onChange={(event) => setForm({ ...form, company: event.target.value })} /></label><label>Phone (optional)<input type="tel" maxLength={50} autoComplete="tel" value={form.phone} disabled={busy} onChange={(event) => setForm({ ...form, phone: event.target.value })} /></label><label>What would you like to discuss? (optional)<textarea maxLength={1000} value={form.detail} disabled={busy} onChange={(event) => setForm({ ...form, detail: event.target.value })} /></label><label className="booking-consent"><input required type="checkbox" checked={form.consentAccepted} disabled={busy} onChange={(event) => setForm({ ...form, consentAccepted: event.target.checked })} /> I agree to share my name, email, optional company, phone and message with this business to arrange this appointment.</label><div><button className="btn btn-primary" disabled={busy}>{busy ? "Sending…" : "Request this time"}</button><button type="button" className="btn" disabled={busy} onClick={() => { setSelected(null); setError(""); }}>Choose another time</button></div></form>}</>}
  </div></main>;
}
