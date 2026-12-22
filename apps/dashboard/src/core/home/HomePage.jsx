import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../../services/api.js";
import { homeMetrics } from "./home-metrics.js";
import { homeWorkflows } from "./home-workflows.js";
import { activityLabel, visibleActivity } from "./home-activity.js";
import { pendingBookingRequests } from "../../plugins/customer-work/booking-requests.js";
import { formatTaskDate } from "../tasks/task-date.js";
import { validTaskList } from "../tasks/task-list.js";
import { useCurrentTime } from "../use-current-time.js";
import { validBusinessTimeZone } from "../../plugins/customer-work/follow-up-date.js";

// Calendar days (YYYY-MM-DD) are shown as that day; full timestamps (activity) in local time.
const dateLabel = (value) => {
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(String(value));
  const date = new Date(dateOnly ? `${value}T00:00:00Z` : value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat(undefined, dateOnly ? { day: "numeric", month: "short", timeZone: "UTC" } : { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(date);
};
const sourceLabels = { website: "Website", referral: "Referral", ads: "Ads", walk_in: "Walk-in", phone: "Phone", partner: "Partner", instagram: "Instagram", whatsapp: "WhatsApp", facebook: "Facebook", other: "Other", unknown: "Unknown", other_sources: "Other sources" };
const changeLabel = ({ current, previous }) => {
  const change = current - previous;
  if (!change) return "No change vs previous 7 days";
  return `${change > 0 ? "↑" : "↓"} ${Math.abs(change)}${previous ? ` (${Math.round(Math.abs(change) / previous * 100)}%)` : ""} vs previous 7 days`;
};
const changeClass = ({ current, previous }) => current > previous ? "home-delta-up" : current < previous ? "home-delta-down" : "";
const shortDay = (value) => new Intl.DateTimeFormat(undefined, { weekday: "short", timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`));
const recordsAvailable = (value) => Array.isArray(value) && value.every((item) => item && typeof item === "object" && !Array.isArray(item));

export function HomePage({ navigation } = {}) {
  const navigate = useNavigate();
  const now = useCurrentTime();
  const [snapshot, setSnapshot] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [stepBusy, setStepBusy] = useState(false);
  const [stepError, setStepError] = useState("");
  const [firstTask, setFirstTask] = useState("");

  const refresh = async () => {
    setLoading(true);
    setError("");
    try {
      const [state, tasks] = await Promise.all([api.state(), api.tasks()]);
      if (!state || typeof state !== "object" || typeof state.profile?.ownerId !== "string" || !validBusinessTimeZone(state.profile.timezone ?? "") || ![state.apps, state.workflows, state.brain, state.audit].every(recordsAvailable) || !validTaskList(tasks)) throw new Error("Workspace data was incomplete. Try again.");
      const crmEnabled = state.apps?.some((app) => app.id === "crm" && app.state === "enabled");
      let leads = null; let leadError = "";
      let appointments = null; let bookingError = "";
      if (crmEnabled) {
        try { const result = await api.customerWork("leads"); if (!recordsAvailable(result)) throw new Error("Lead data was incomplete. Try again."); leads = result; }
        catch (cause) { leadError = cause.message; }
        try { const result = await api.customerWork("appointments"); if (!recordsAvailable(result)) throw new Error("Appointment data was incomplete. Try again."); appointments = result; }
        catch (cause) { bookingError = cause.message; }
      }
      const gbpEnabled = state.apps?.some((app) => app.id === "google_business" && app.state === "enabled");
      let gbp = null; let gbpError = "";
      if (gbpEnabled) {
        try { const result = await api.gbpStatus(); if (!result || typeof result !== "object" || (result.posts != null && !recordsAvailable(result.posts))) throw new Error("Google Business data was incomplete. Try again."); gbp = result; }
        catch (cause) { gbpError = cause.message; }
      }
      setSnapshot({ state, tasks, leads, leadError, appointments, bookingError, crmEnabled, gbp, gbpEnabled, gbpError });
    } catch (cause) { setError(cause.message); }
    finally { setLoading(false); }
  };
  useEffect(() => { refresh(); }, []);

  if (loading && !snapshot) return <p className="notice" role="status">Loading your workspace…</p>;
  if (!snapshot) return <div className="empty-state" role="alert"><h2>Workspace unavailable</h2><p>{error || "Check the connection and try again."}</p><button type="button" className="btn btn-primary" onClick={refresh}>Try again</button></div>;

  const { state, tasks, leads, leadError, appointments, bookingError, crmEnabled, gbp, gbpEnabled, gbpError } = snapshot;
  const crmInstalled = state.apps.some((app) => app.id === "crm" && app.installed === true);
  const crmDestination = crmEnabled ? "/apps/crm?view=leads" : crmInstalled ? "/apps" : "/marketplace";
  const crmAction = crmEnabled ? "Open leads" : crmInstalled ? "Turn on CRM" : "Explore CRM";
  const pendingBookings = pendingBookingRequests(appointments ?? []);
  const openTasks = tasks.filter((task) => task.status === "open");
  const waiting = (state.workflows ?? []).filter((item) => item.status === "awaiting-approval");
  const approvals = waiting.length;
  const facts = (state.brain ?? []).filter((item) => item.status === "verified").length;
  const activity = visibleActivity(state.audit ?? []);
  const setupNeeded = !state.profile?.businessName || !state.profile?.country || !state.profile?.currency || !state.profile?.timezone;
  const desktop = Boolean(window.businessosDesktop);
  // Short checklist with the first step already ticked: owners start with visible progress
  // and always see exactly one next step. Link names stay stable for e2e tests.
  const steps = [
    { key: "account", label: "Create your workspace", to: "/settings", done: true, doneText: "Done. Your data stays on this computer." },
    { key: "profile", label: "Add your business details", to: "/business-profile", done: !setupNeeded, hint: "Name, location, currency and time zone.", doneText: "Basics added.", cta: "Add details" },
    { key: "crm", label: crmEnabled ? "Open customer leads" : crmInstalled ? "Turn on CRM" : "Add customer tracking (CRM)", to: crmDestination, done: crmEnabled, hint: "Keep customers, leads and follow-up dates in one place. Works on this computer; public booking forms need a hosted service.", doneText: "CRM is on.", cta: crmInstalled ? "Turn on CRM" : "Add CRM", run: () => crmInstalled ? api.enable("crm") : api.install("crm"), then: "/apps/crm?view=leads" },
    { key: "task", label: "Add a task", to: "/tasks", done: tasks.length > 0, hint: "Write down the next thing you need to do.", doneText: "Your task list has started.", cta: "Add a task" },
    { key: "ai", label: "Set up free AI on this computer", to: "/connections", done: Boolean(state.modelRoute?.ready), hint: "Powers the assistant, lead ranking and voice. No paid key needed.", doneText: "AI is ready.", cta: "Set up AI" },
  ];
  // Steps that can finish in place (adding CRM) do so here instead of sending the owner
  // off to find the right card in the marketplace.
  const runStep = async (step) => {
    setStepBusy(true); setStepError("");
    try { await step.run(); await Promise.all([refresh(), navigation?.reload?.()]); if (step.then) navigate(step.then); }
    catch (cause) { setStepError(`${step.cta} did not finish: ${cause.message}`); }
    finally { setStepBusy(false); }
  };
  const doneCount = steps.filter((step) => step.done).length;
  const nextStep = steps.find((step) => !step.done);
  const setupDone = !nextStep;
  // Charts and workflow cards stay hidden until there is something to show in them.
  const showInsights = crmEnabled || gbpEnabled || tasks.length > 0 || approvals > 0 || (state.workflows ?? []).length > 0;
  const metrics = homeMetrics(leads ?? [], tasks, now, state.profile.timezone);
  const periodLabel = `${dateLabel(metrics.period.current[0])}–${dateLabel(metrics.period.current[1])} vs ${dateLabel(metrics.period.previous[0])}–${dateLabel(metrics.period.previous[1])}`;
  const chartMax = Math.max(1, ...metrics.days.flatMap((day) => [day.current, day.previous]));
  const sourceMax = Math.max(1, ...metrics.sources.map(([, count]) => count));
  const outcomes = homeWorkflows({ leads, crmEnabled, crmInstalled, leadError, gbp, gbpEnabled, gbpError, externalWritesEnabled: state.profile?.externalWritesEnabled, workflows: state.workflows, now, timeZone: state.profile.timezone });
  return <div className="home-dashboard">
    {error && <p className="notice notice-error" role="alert">Latest refresh failed: {error} <button type="button" className="link-btn" onClick={refresh}>Try again</button></p>}
    {(leadError || bookingError || gbpError) && <p className="notice" role="status">Some workspace data could not be loaded. <button type="button" className="link-btn" disabled={loading} onClick={refresh}>Retry unavailable data</button></p>}
    {desktop && state.user?.recoveryCodeConfigured === false && <p className="notice">Create a recovery code before you need it. If you forget your password, the code can help you regain access. <Link to="/settings">Set up recovery in Settings</Link></p>}
    {!setupDone && <section className="card home-start" aria-labelledby="home-start-title">
      <div className="home-start-head">
        <div><h2 id="home-start-title">Start with your business</h2><p className="muted">A few short steps, about five minutes. You can do them without connecting an AI provider.</p></div>
        <div className="home-start-progress" role="img" aria-label={`${doneCount} of ${steps.length} steps done`}><strong>{doneCount} of {steps.length}</strong><span className="home-start-track"><span style={{ width: `${doneCount / steps.length * 100}%` }} /></span></div>
      </div>
      <ol className="home-steps">
        {steps.map((step) => <li key={step.key} className={step.done ? "is-done" : step === nextStep ? "is-next" : ""}>
          <span className="home-step-mark" aria-hidden="true">{step.done ? "✓" : ""}</span>
          <div>{step.run && !step.done ? <button type="button" className="link-btn home-step-label" disabled={stepBusy} onClick={() => runStep(step)}>{step.label}</button> : <Link to={step.to}>{step.label}</Link>}<small>{step.done ? step.doneText : step.hint}</small></div>
          {step === nextStep && step.key === "task" ? <form className="home-step-inline" onSubmit={(event) => { event.preventDefault(); if (firstTask.trim()) runStep({ cta: "Add task", run: () => api.createTask({ title: firstTask.trim() }).then(() => setFirstTask("")) }); }}>
            <input aria-label="First task" placeholder="e.g. Call back Mehta about the quote" maxLength="200" value={firstTask} onChange={(event) => setFirstTask(event.target.value)} disabled={stepBusy} />
            <button className="btn btn-primary" disabled={stepBusy || !firstTask.trim()}>{stepBusy ? "Adding…" : "Add task"}</button>
          </form> : step === nextStep && (step.run
            ? <button type="button" className="btn btn-primary home-step-go" disabled={stepBusy} onClick={() => runStep(step)}>{stepBusy ? "Working…" : step.cta}</button>
            : <Link className="btn btn-primary home-step-go" to={step.to} tabIndex="-1" aria-hidden="true">{step.cta}</Link>)}
        </li>)}
      </ol>
      {stepError && <p className="auth-error" role="alert">{stepError}</p>}
    </section>}
    <div className="home-intro"><p className="home-summary">{approvals ? `${approvals} decision${approvals === 1 ? "" : "s"} waiting for your review.` : "No decisions are waiting for you."} {pendingBookings.length ? `${pendingBookings.length} booking request${pendingBookings.length === 1 ? "" : "s"} to confirm.` : ""} {openTasks.length ? `${openTasks.length} open task${openTasks.length === 1 ? "" : "s"} on your list.` : "Your task list is clear."}</p>{showInsights && <span>{periodLabel}</span>}</div>

    {showInsights && <>
    <div className="home-kpis" aria-label="Business snapshot">
      <Link className="home-kpi" to={crmDestination}><span>Leads added</span><strong>{leads ? metrics.leads.current : "—"}</strong><small className={leads ? changeClass(metrics.leads) : ""}>{leads ? changeLabel(metrics.leads) : crmEnabled ? "Data unavailable" : crmInstalled ? "CRM turned off" : "Enable CRM to track"}</small></Link>
      <Link className="home-kpi" to="/tasks"><span>Tasks completed</span><strong>{metrics.completed.current}</strong><small className={changeClass(metrics.completed)}>{changeLabel(metrics.completed)}</small></Link>
      <Link className="home-kpi" to="/needs-you"><span>Needs your review</span><strong>{approvals}</strong><small>Waiting now</small></Link>
      <Link className="home-kpi" to={crmEnabled ? "/apps/crm?view=leads&followup=overdue" : crmDestination}><span>Follow-ups overdue</span><strong>{leads ? metrics.overdue : "—"}</strong><small>{leads ? `Open leads · ${state.profile.timezone || "computer time zone"}` : crmEnabled ? "Data unavailable" : crmInstalled ? "CRM turned off" : "Enable CRM to track"}</small></Link>
    </div>

    <div className="home-insights">
      <section className="home-trend" aria-labelledby="home-trend-title">
        <div className="home-section-head"><div><p className="home-section-label">Customer activity</p><h2 id="home-trend-title">Leads added</h2></div><Link to={crmDestination}>{crmAction}</Link></div>
        {leads?.length ? <><p className="home-chart-note">CRM records added each day · {state.profile.timezone || "computer time zone"}. Compare with the same weekdays in the previous 7 days; CSV imports count on their import date.</p><div className="home-chart-legend"><span><i className="home-legend-current" />Last 7 days</span><span><i className="home-legend-previous" />Previous 7 days</span></div><div className="home-chart" role="img" aria-label={`Leads added: ${metrics.leads.current} in the last 7 days, ${metrics.leads.previous} in the previous 7 days`}>
          {metrics.days.map((day) => <div className="home-chart-day" key={day.day}><div className="home-chart-bars"><span className="home-chart-bar home-chart-bar-previous" style={{ height: `${day.previous / chartMax * 100}%` }} title={`${day.previous} added on the equivalent previous weekday`} /><span className="home-chart-bar home-chart-bar-current" style={{ height: `${day.current / chartMax * 100}%` }} title={`${day.current} added on ${dateLabel(day.day)}`} /></div><small>{shortDay(day.day)}</small></div>)}
        </div><p className="visually-hidden">Leads added by day, current and previous seven-day periods: {metrics.days.map((day) => `${shortDay(day.day)} ${day.current} now, ${day.previous} before`).join("; ")}.</p></>
          : <div className="home-chart-empty"><strong>{leadError ? "CRM data unavailable" : crmEnabled ? "No leads recorded yet" : crmInstalled ? "CRM is turned off" : "See where enquiries come from"}</strong><p>{leadError ? leadError : crmEnabled ? "Add a lead in CRM to start the trend." : "Turn on CRM to track leads added over time and their sources."}</p><Link to={crmDestination}>{crmAction}</Link></div>}
      </section>
      <section className="home-sources" aria-labelledby="home-sources-title"><div className="home-section-head"><div><p className="home-section-label">Recorded sources</p><h2 id="home-sources-title">Where leads came from</h2></div></div>
        {metrics.sources.length && leads ? <><p className="home-chart-note">All CRM leads, based on owner-entered source. This is not verified ad attribution.</p><ul>{metrics.sources.map(([source, count]) => <li key={source}><div><span>{sourceLabels[source] ?? source.replaceAll("_", " ")}</span><strong>{count}</strong></div><div className="home-source-track"><span style={{ width: `${count / sourceMax * 100}%` }} /></div></li>)}</ul></> : <p className="home-chart-note">{leadError ? "Lead sources are unavailable until CRM data is loaded." : "Sources will appear after leads are recorded in CRM."}</p>}
      </section>
    </div>

    <section className="home-outcomes" aria-labelledby="home-outcomes-title">
      <div className="home-section-head"><div><p className="home-section-label">From trigger to result</p><h2 id="home-outcomes-title">Workflows at a glance</h2></div></div>
      <div className="home-outcome-grid">{outcomes.map((item) => <article className="home-outcome" key={item.key}>
        <div className="home-section-head"><h3>{item.title}</h3><Link to={item.href}>Open</Link></div>
        <dl><div><dt>Trigger</dt><dd>{item.trigger}</dd></div><div><dt>Source</dt><dd>{item.source}</dd></div><div><dt>Owner decision</dt><dd>{item.decision}</dd></div><div><dt>Result</dt><dd>{item.result}</dd></div><div><dt>Exception</dt><dd>{item.exception}</dd></div></dl>
      </article>)}</div>
    </section>

    </>}

    <div className="home-workspace">
      <div className="home-primary">
        {bookingError && <p className="notice notice-error" role="alert">Booking requests unavailable: {bookingError}</p>}
        {pendingBookings.length > 0 && <section className="home-review" aria-labelledby="home-bookings-title"><div className="home-section-head"><div><p className="home-section-label">Customer requests</p><h2 id="home-bookings-title">Bookings to confirm <span>{pendingBookings.length}</span></h2></div><Link to="/apps/crm?view=appointments">Open requests</Link></div><ul className="home-review-list">{pendingBookings.slice(0, 3).map((record) => <li key={record.id}><Link to="/apps/crm?view=appointments"><span><strong>{record.title} · {record.booking.name}</strong><small>{new Date(record.startAt).toLocaleString(undefined, { timeZone: state.profile.timezone || undefined })} · Contact customer to confirm</small></span><span className="home-row-action">Review</span></Link></li>)}</ul></section>}
        {(setupDone || approvals > 0) && <section className="home-review" aria-labelledby="home-review-title">
          <div className="home-section-head"><div><p className="home-section-label">Decisions</p><h2 id="home-review-title">Needs your review <span>{approvals}</span></h2></div><Link to="/needs-you">Open review queue</Link></div>
          {waiting.length ? <ul className="home-review-list">{waiting.slice(0, 3).map((item) => <li key={item.id}><Link to="/needs-you"><span><strong>{item.expectedEffect ?? item.type ?? "Decision needs review"}</strong><small>{item.externalEffect ? "External action requires approval" : "Waiting for your decision"}</small></span><span className="home-row-action">Review</span></Link></li>)}</ul>
            : <div className="home-clear"><strong>All clear</strong><p>New proposals will wait here until you review them.</p></div>}
        </section>}

        <section className="home-tasks" aria-labelledby="home-tasks-title">
          <div className="home-section-head"><div><p className="home-section-label">Your work</p><h2 id="home-tasks-title">Next on your list</h2></div><Link to="/tasks">View all tasks</Link></div>
          {openTasks.length > 0 && <p className="muted">{metrics.tasksOverdue} overdue · {state.profile.timezone || "computer time zone"}</p>}
          {openTasks.length ? <ul className="home-task-list">{openTasks.slice(0, 5).map((task) => <li key={task.id}><span><strong>{task.title}</strong><small>{task.dueAt ? `Due ${formatTaskDate(task, { day: "numeric", month: "short" })}` : task.source === "owner" ? "Added by you" : "Suggested task"}</small></span><Link to="/tasks" aria-label={`Open tasks to review ${task.title}`}>Open</Link></li>)}</ul>
            : <div className="home-clear"><strong>No open tasks</strong><p>Add work for yourself or review suggestions from your apps.</p><Link to="/tasks">Add a task</Link></div>}
        </section>
      </div>

      <div className="home-rail">
        {setupDone && <section className="home-health" aria-labelledby="home-health-title">
          <div className="home-section-head"><div><p className="home-section-label">Foundation</p><h2 id="home-health-title">Business health</h2></div></div>
          <Link to="/business-profile"><span>Business profile</span><strong>{setupNeeded ? "Finish setup" : "Basics added"}</strong></Link>
          <Link to="/company-brain"><span>Verified knowledge</span><strong>{facts} fact{facts === 1 ? "" : "s"}</strong></Link>
          <Link to="/connections"><span>AI connection</span><strong>{state.modelRoute?.ready ? "Ready" : "Needs setup"}</strong></Link>
        </section>}

        <section className="home-activity" aria-labelledby="home-activity-title">
          <div className="home-section-head"><div><p className="home-section-label">Record</p><h2 id="home-activity-title">Recent activity</h2></div><Link to="/activity">View all</Link></div>
          {activity.length ? <ul>{activity.map((item, index) => <li key={`${item.action}-${item.timestamp ?? item.at}-${index}`}><strong>{activityLabel(item)}</strong><small>{item.timestamp || item.at ? dateLabel(item.timestamp ?? item.at) : "Recorded activity"}</small></li>)}</ul>
            : <p className="home-quiet">Activity will appear as you use your workspace.</p>}
        </section>
      </div>
    </div>
  </div>;
}
