import { useEffect, useRef, useState } from "react";
import { useUnsavedGuard } from "../../hooks/useUnsavedGuard.js";
import { api } from "../../services/api.js";
import { formatTaskDate } from "./task-date.js";
import { validTaskList } from "./task-list.js";

export function TasksPage() {
  const [tasks, setTasks] = useState([]);
  const [title, setTitle] = useState("");
  const [detail, setDetail] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [filter, setFilter] = useState("open");
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const requestId = useRef(0);
  const unsaved = Boolean(title || detail || dueAt);
  useUnsavedGuard(unsaved, "Discard the unsaved task and leave this page?");

  const refresh = async () => {
    const current = ++requestId.current;
    setLoading(true); setLoadError("");
    try {
      const next = await api.tasks(filter);
      if (current !== requestId.current) return false;
      if (!validTaskList(next)) throw new Error("Task list was incomplete. Try again.");
      setTasks(next); return true;
    } catch (cause) {
      if (current === requestId.current) setLoadError(cause.message);
      return false;
    } finally {
      if (current === requestId.current) setLoading(false);
    }
  };

  useEffect(() => { refresh(); return () => { requestId.current++; }; }, [filter]);

  const create = async (event) => {
    event.preventDefault();
    if (!title.trim()) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await api.createTask({ title, detail, dueAt: dueAt ? new Date(`${dueAt}T23:59:59`).toISOString() : null, dueDate: dueAt || null, source: "owner" });
      if (typeof result?.id !== "string" || !result.id || result.status !== "open") throw new Error("Incomplete task response");
      setTitle(""); setDetail(""); setDueAt("");
      const refreshed = await refresh();
      setNotice(`${result.auditWarning ?? "Task added."}${refreshed ? "" : " Task was saved; reload to refresh the list."}`);
    } catch (cause) {
      if (!cause.status || cause.status === 408 || cause.status >= 500) {
        const refreshed = await refresh();
        setError(`We could not confirm whether the task was saved. ${refreshed ? "Check your open tasks" : "Reload and check your open tasks"} before retrying; your entries are still here.`);
      } else setError(cause.message);
    }
    finally { setBusy(false); }
  };

  const setStatus = async (task, status) => {
    setBusy(true); setError(""); setNotice("");
    try { const result = await api.setTaskStatus(task.id, status); if (result?.id !== task.id || result?.status !== status) throw new Error("Incomplete task response"); const refreshed = await refresh(); setNotice(`${result.auditWarning ?? "Task updated."}${refreshed ? "" : " Task was saved; reload to refresh the list."}`); }
    catch (cause) {
      if (!cause.status || cause.status === 408 || cause.status >= 500) {
        const refreshed = await refresh();
        setError(`We could not confirm whether the task was updated. ${refreshed ? "Check the task in Open, Done or Dismissed" : "Reload and check the task in Open, Done or Dismissed"} before retrying.`);
      } else setError(cause.message);
    }
    finally { setBusy(false); }
  };

  return <div className="page">
    <div className="page-heading"><p className="muted">Owner work and suggestions from BusinessOS.</p><label>Show tasks <select value={filter} disabled={busy} onChange={(event) => setFilter(event.target.value)}><option value="open">Open</option><option value="done">Done</option><option value="dismissed">Dismissed</option></select></label></div>
    {error && <div className="notice notice-error" role="alert">{error}</div>}
    {loadError && <div className="notice notice-error" role="alert">{loadError} {!busy && <button className="link-btn" type="button" onClick={refresh}>Try again</button>}</div>}
    {notice && <p className="notice" role="status">{notice}</p>}
    <form className="card task-form" onSubmit={create}><div className="form-grid"><input aria-label="Task title" placeholder="What needs doing?" value={title} disabled={busy} onChange={(event) => setTitle(event.target.value)} required /><input aria-label="Due date" type="date" value={dueAt} disabled={busy} onChange={(event) => setDueAt(event.target.value)} /><input aria-label="Task detail" placeholder="Optional detail" value={detail} disabled={busy} onChange={(event) => setDetail(event.target.value)} /><button className="btn btn-primary" disabled={busy}>{busy ? "Working…" : "Add task"}</button></div></form>
    {loading ? <p role="status">Loading tasks…</p> : !loadError && <div className="stack">{tasks.map((task) => <article className="card task-row" key={task.id}><div><h3>{task.title}</h3><p className="muted">{task.detail || "No additional detail."}</p><small className="muted">{task.source}{task.pluginId ? ` · ${task.pluginId}` : ""}{task.dueAt ? ` · due ${formatTaskDate(task, { weekday: "short", day: "numeric", month: "short", year: "numeric" })}` : ""}</small></div><div className="task-actions">{task.status === "open" ? <><button className="btn" disabled={busy} onClick={() => setStatus(task, "done")}>Done</button><button className="btn btn-quiet" disabled={busy} onClick={() => setStatus(task, "dismissed")}>Dismiss</button></> : <button className="btn btn-quiet" disabled={busy} onClick={() => setStatus(task, "open")}>Reopen</button>}</div></article>)}{!tasks.length && <div className="empty-state"><h2>No {filter} tasks</h2><p>Create one above, or ask the Guide to add work for you.</p></div>}</div>}
  </div>;
}
