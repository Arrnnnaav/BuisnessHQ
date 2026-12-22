import { useEffect, useState } from "react";
import { api } from "../../services/api.js";
import { hasPublicHttpsOrigin } from "./public-access.js";

export function BookingSlots({ ownerId }) {
  const publicOrigin = hasPublicHttpsOrigin(window.location.origin);
  const [slots, setSlots] = useState([]); const [form, setForm] = useState({ title: "Introductory call", startAt: "", endAt: "" });
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [message, setMessage] = useState("");
  const reload = () => api.bookingSlots().then(setSlots);
  useEffect(() => { if (publicOrigin) reload().catch((cause) => setError(cause.message)); }, [publicOrigin]);
  const offer = async (event) => {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    try { await api.offerBookingSlot({ title: form.title, startAt: new Date(form.startAt).toISOString(), endAt: new Date(form.endAt).toISOString() }); await reload(); setForm({ ...form, startAt: "", endAt: "" }); setMessage("Time offered on your booking page."); }
    catch (cause) { setError(cause.message); } finally { setBusy(false); }
  };
  const withdraw = async (slot) => {
    setBusy(true); setError(""); setMessage("");
    try { await api.withdrawBookingSlot(slot.id, slot.revision); await reload(); setMessage("Time removed from your booking page."); }
    catch (cause) { setError(cause.message); } finally { setBusy(false); }
  };
  if (!publicOrigin) return <section className="card stack"><h2>Public booking</h2><p className="muted">This desktop app runs only on this computer. Customers cannot reach a booking link here. Manage appointments above; public booking requires a separately hosted HTTPS service.</p></section>;
  return <section className="card stack"><h2>Booking page</h2><p className="muted">Offer specific times for customers to request. A request creates a CRM lead and a planned appointment. Confirm it directly with the customer. This page does not check an external calendar or send invitations.</p>{ownerId && <label>Share this booking link<input readOnly value={`${window.location.origin}/book/${ownerId}`} onFocus={(event) => event.target.select()} /></label>}
    <form className="form-grid profile-form" onSubmit={offer}><label>Meeting name<input required maxLength={200} value={form.title} disabled={busy} onChange={(event) => setForm({ ...form, title: event.target.value })} /></label><label>Start (your timezone)<input required type="datetime-local" value={form.startAt} disabled={busy} onChange={(event) => setForm({ ...form, startAt: event.target.value })} /></label><label>End (your timezone)<input required type="datetime-local" value={form.endAt} disabled={busy} onChange={(event) => setForm({ ...form, endAt: event.target.value })} /></label><button className="btn btn-primary" disabled={busy}>Offer time</button></form>
    {error && <p role="alert" className="auth-error">{error}</p>}{message && <p role="status" className="notice">{message}</p>}
    <h3>Offered times</h3>{slots.filter((slot) => slot.status === "open" && new Date(slot.startAt) > new Date()).map((slot) => <div className="list-row" key={slot.id}><span>{slot.title} · {new Date(slot.startAt).toLocaleString()} – {new Date(slot.endAt).toLocaleTimeString()}{!slot.bookable && " · Unavailable on booking page"}</span><button type="button" className="btn" disabled={busy} onClick={() => withdraw(slot)}>Remove</button></div>)}{!slots.some((slot) => slot.status === "open" && new Date(slot.startAt) > new Date()) && <p className="muted">No times offered yet.</p>}
  </section>;
}
