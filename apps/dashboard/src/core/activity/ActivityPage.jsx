import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../services/api.js";
import { systemEventTime, workflowHistoryEntry } from "./workflow-history.js";
import { supportDiagnostics } from "./support-diagnostics.js";

const timeLabel = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Time unavailable" : date.toLocaleString();
};

const validRecords = (items, displayFields) => Array.isArray(items) && items.every((item) =>
  item && typeof item === "object" && !Array.isArray(item) && displayFields.every((field) => item[field] == null || typeof item[field] === "string")
);
const validEvents = (items) => validRecords(items, ["action", "pluginId"]);
const validWorkflows = (items) => validRecords(items, ["action"]);

export function ActivityPage() {
  const [state, setState] = useState(null);
  const [error, setError] = useState("");
  const [integrity, setIntegrity] = useState(null);
  const [checkingIntegrity, setCheckingIntegrity] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportWarning, setExportWarning] = useState("");
  const refresh = () => api.state().then((next) => {
    if (!validEvents(next?.audit) || !validWorkflows(next?.workflows)) throw new Error("Activity response was incomplete. Try again.");
    setState(next); setError("");
  }).catch((cause) => setError(cause.message));
  const checkIntegrity = async () => {
    setCheckingIntegrity(true);
    let result;
    try { const status = (await api.auditIntegrity()).status; result = ["consistent", "inconsistent", "unavailable"].includes(status) ? status : "unavailable"; }
    catch { result = "unavailable"; }
    finally { setCheckingIntegrity(false); }
    setIntegrity(result);
    return result;
  };
  useEffect(() => { refresh(); }, []);
  useEffect(() => { if (window.businessosDesktop) checkIntegrity(); }, []);
  if (!state) return <div className="empty-state" role={error ? "alert" : "status"}><h2>{error ? "Activity unavailable" : "Loading activity…"}</h2>{error && <><p>{error}</p><button className="btn" type="button" onClick={refresh}>Try again</button></>}</div>;

  const history = (state.workflows ?? []).slice(0, 30).map(workflowHistoryEntry);
  const attention = history.filter((item) => item.tone === "attention").length;
  const entries = state.audit ?? [];
  const downloadDiagnostics = async () => {
    setExporting(true); setExportWarning("");
    try {
      const [currentIntegrity, latest] = await Promise.all([
        window.businessosDesktop ? checkIntegrity() : Promise.resolve(null),
        api.state().catch(() => null),
      ]);
      const currentEntries = validEvents(latest?.audit) ? latest.audit : null;
      if (currentEntries) { if (validWorkflows(latest?.workflows)) setState(latest); }
      else setExportWarning("Recent events could not be retrieved. The support download marks them unavailable.");
      const blob = new Blob([JSON.stringify(supportDiagnostics(currentEntries, undefined, currentIntegrity), null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob); const link = document.createElement("a");
      link.href = url; link.download = "businessos-support-events.json"; link.click(); URL.revokeObjectURL(url);
    } finally { setExporting(false); }
  };
  return <div className="activity-page stack">
    {error && <p className="auth-error" role="alert">Latest refresh failed: {error} <button className="link-btn" type="button" onClick={refresh}>Try again</button></p>}
    {exportWarning && <p className="auth-error" role="alert">{exportWarning}</p>}
    {integrity === "inconsistent" && <p className="auth-error" role="alert">The system event log failed its consistency check. Preserve your local data and contact support before relying on this history.</p>}
    {integrity === "unavailable" && <p className="notice">The system event log consistency check is unavailable.</p>}
    {state.auditRecovery && <p className="notice" role="status">The system event log was recovered on {timeLabel(state.auditRecovery.time)}. {state.auditRecovery.outcome === "incomplete-final-event" ? "The last event was incomplete and may be missing." : "A missing final line ending was repaired."} The original log was kept in the local data folder for support.</p>}
    <section className="activity-summary" aria-label="Workflow summary"><div><strong>{history.length ? `${history.length} recent workflow${history.length === 1 ? "" : "s"}` : "No workflows yet"}</strong><p>{attention ? `${attention} need attention or a decision.` : "No workflow exceptions need attention."}</p></div><Link to="/needs-you">Review decisions</Link></section>
    <section aria-labelledby="activity-workflows-title"><h2 id="activity-workflows-title">Workflow history</h2><p className="muted">Approval and execution are separate. A recorded operation does not confirm what is live at the provider.</p>
      {history.length ? <ol className="activity-workflows">{history.map((item) => <li className="activity-workflow" key={item.id}><div className="activity-workflow-head"><div><small>{item.category}</small><h3>{item.title}</h3></div><span className={`activity-status activity-status-${item.tone}`}>{item.status}</span></div><p className="activity-outcome">{item.outcome}</p><ol className="activity-timeline" aria-label={`Recorded steps for ${item.title}`}>{item.timeline.map((step, index) => <li key={`${step.label}-${index}`}><span>{step.label}</span><time dateTime={step.at}>{timeLabel(step.at)}</time></li>)}</ol></li>)}</ol>
        : <div className="empty-state"><h3>No workflow history yet</h3><p>Approvals and automated steps will appear here when your apps prepare work.</p><Link to="/apps">Explore apps</Link></div>}
    </section>
    <details className="activity-events card"><summary>System events <span>{entries.length}</span></summary><p className="muted">Technical event names from this workspace. Workflow inputs and message bodies are not shown here.</p>{window.businessosDesktop && <><button className="btn" type="button" onClick={checkIntegrity} disabled={checkingIntegrity || exporting}>{checkingIntegrity ? "Checking event log…" : "Check event log consistency"}</button>{integrity === "consistent" && <p role="status">The event log passed its consistency check. This does not prove that every event was recorded.</p>}</>}<p className="muted">The support download contains selected event names and times from the last 100 events. It excludes error details and business records, but event timing may still be sensitive. Review the file before sharing it.</p><button className="btn" type="button" onClick={downloadDiagnostics} disabled={checkingIntegrity || exporting}>Download support events</button>{entries.slice().reverse().map((entry, index) => <div className="list-row" key={entry.id ?? index}><div><b>{entry.action ?? "Activity"}</b><div className="muted">{entry.pluginId ?? "BusinessOS"}</div></div><small className="muted">{systemEventTime(entry) ? timeLabel(systemEventTime(entry)) : "Time unavailable"}</small></div>)}{!entries.length && <p className="muted">No system events recorded yet.</p>}</details>
  </div>;
}
