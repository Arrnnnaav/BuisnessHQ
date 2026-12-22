import { useCallback, useEffect, useState } from "react";
import { api } from "../../services/api.js";

const monthName = (month) => new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
const ordinal = (day) => `${day}${day % 10 === 1 && day !== 11 ? "st" : day % 10 === 2 && day !== 12 ? "nd" : day % 10 === 3 && day !== 13 ? "rd" : "th"}`;

// Bills that repeat every month. Review fills the page's own form; only the owner's submit records it.
// `version` changes whenever the page's bills change, so finished months disappear.
export function RecurringPanel({ kind, version, disabled, onReview }) {
  const [data, setData] = useState({ items: [], due: [] }); const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.recurring().then((all) => setData({ items: all.items.filter((item) => item.kind === kind), due: all.due.filter((item) => item.kind === kind) })).catch((cause) => setError(cause.message)), [kind]);
  useEffect(() => { load(); }, [load, version]);
  const run = async (operation) => { setBusy(true); setError(""); try { await operation(); await load(); } catch (cause) { setError(cause.message); } finally { setBusy(false); } };
  if (!data.items.length && !error) return null;
  return <section className="accounting-panel receivables-list" aria-label="Repeats every month"><h2>Repeats every month</h2>
    <p className="muted">Each month is prepared for you to check. Nothing is recorded until you approve it.</p>
    {error ? <p className="auth-error" role="alert">{error}</p> : null}
    {data.due.length ? <div className="receivables-history"><h3>Ready to check</h3>{data.due.map((item) => <div key={item.key}><span><strong>{item.name}</strong><small>{monthName(item.month)} · dated {item.issueDate}</small></span><span><button type="button" className="btn btn-primary" disabled={disabled || busy} aria-label={`Review ${item.name}, ${monthName(item.month)}`} onClick={() => onReview({ ...item, label: `${item.name}, ${monthName(item.month)}` })}>Review</button> <button type="button" className="btn btn-quiet" disabled={disabled || busy} aria-label={`Skip ${item.name}, ${monthName(item.month)}`} onClick={() => window.confirm(`Skip ${item.name} for ${monthName(item.month)}? It will not be prepared again.`) && run(() => api.skipRecurring(item.id, item.month))}>Skip month</button></span></div>)}</div> : null}
    {data.items.length ? <div className="receivables-history"><h3>Set up</h3>{data.items.map((item) => <div key={item.id}><span><strong>{item.name}</strong><small>On the {ordinal(item.day)} of every month{item.day > 28 ? ", or the last day of a shorter month" : ""}</small></span><button type="button" className="btn btn-quiet" disabled={disabled || busy} aria-label={`Stop repeating ${item.name}`} onClick={() => window.confirm(`Stop repeating ${item.name}? Bills already recorded stay.`) && run(() => api.stopRecurring(item.id))}>Stop</button></div>)}</div> : null}
  </section>;
}
