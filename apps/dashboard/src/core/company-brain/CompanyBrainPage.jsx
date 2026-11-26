import { useEffect, useState } from "react";
import { api } from "../../services/api.js";
import { useUnsavedGuard } from "../../hooks/useUnsavedGuard.js";
import { procedureDraftForWorkflow } from "./workflow-procedure.js";

export function CompanyBrainPage() {
  const [records, setRecords] = useState([]);
  const [workflows, setWorkflows] = useState([]);
  const [type, setType] = useState("fact");
  const [key, setKey] = useState("");
  const [value, setValue] = useState("");
  const [source, setSource] = useState("");
  const [editing, setEditing] = useState(null);
  const [draftSource, setDraftSource] = useState("");
  const [error, setError] = useState("");
  useUnsavedGuard(Boolean(key || value || source), "Discard the unsaved knowledge entry and leave this page?");
  const refresh = () => api.state().then((state) => { setRecords(state.brain ?? []); setWorkflows(state.workflows ?? []); }).catch((cause) => setError(cause.message));
  useEffect(refresh, []);
  const add = async (event) => {
    event.preventDefault();
    try {
      if (editing) await api.reviseBrain(editing.id, { key, value, source, expectedUpdatedAt: editing.updatedAt });
      else await api.addBrain({ type, key, value, source: source.trim() || "owner dashboard", confidence: 1, status: "verified", tags: draftSource ? ["owner", "workflow-derived"] : ["owner"] });
      setKey(""); setValue(""); setSource(""); setEditing(null); setDraftSource(""); setError("");
      await refresh();
    } catch (cause) { setError(cause.message); }
  };
  const retire = async (id) => {
    try { await api.retireBrain(id); setError(""); await refresh(); }
    catch (cause) { setError(cause.message); }
  };
  const revise = (record) => {
    setEditing({ id: record.id, updatedAt: record.updatedAt });
    setType("procedure"); setKey(record.key); setValue(record.value); setSource(record.source); setDraftSource(""); setError("");
  };
  const draftable = workflows.map((run) => ({ run, draft: procedureDraftForWorkflow(run) })).filter(({ draft }) => draft && !records.some((record) => record.source === draft.source)).slice(0, 3);
  const useWorkflow = (draft) => { setEditing(null); setType("procedure"); setKey(draft.key); setValue(draft.value); setSource(draft.source); setDraftSource(draft.source); setError(""); };
  return <div className="stack">
    {error && <p className="auth-error" role="alert">{error}</p>}
    <form className="card stack" onSubmit={add}>
      <div className="brain-fields">
        <select aria-label="Knowledge type" value={type} onChange={(event) => setType(event.target.value)} disabled={Boolean(editing || draftSource)}>
          <option value="fact">Fact</option><option value="procedure">How we do it</option><option value="policy">Rule</option>
        </select>
        <input aria-label="Knowledge name" placeholder={type === "procedure" ? "Workflow name" : "Fact or rule name"} value={key} onChange={(event) => setKey(event.target.value)} required />
        <input aria-label="Source" placeholder="Source or evidence reference (optional)" value={source} onChange={(event) => setSource(event.target.value)} readOnly={Boolean(draftSource)} />
      </div>
      <textarea aria-label="Knowledge details" placeholder={type === "procedure" ? "Write the steps, decisions, and exceptions in order" : "What should BusinessOS know?"} value={value} onChange={(event) => setValue(event.target.value)} rows={type === "procedure" ? 5 : 3} required />
      {draftSource && <p className="notice">Drafted from recorded workflow states. Review and edit the steps before saving as verified knowledge. No workflow input, message text or credentials were copied.</p>}
      <div className="brain-form-actions"><button className="btn btn-primary" type="submit">{editing ? "Save new verified version" : `Add verified ${type === "procedure" ? "procedure" : type}`}</button>{(editing || draftSource) && <button className="btn btn-quiet" type="button" onClick={() => { setEditing(null); setDraftSource(""); setKey(""); setValue(""); setSource(""); }}>Cancel {editing ? "revision" : "draft"}</button>}</div>
    </form>
    {draftable.length > 0 && <section className="card stack" aria-label="Workflow procedure drafts"><h2>Turn a workflow into a procedure</h2><p className="muted">Choose an owner-approved workflow request to start a procedure draft. Only its type and recorded states are copied; you review the instructions before saving.</p>{draftable.map(({ run, draft }) => <div className="list-row" key={run.id}><div><strong>{draft.key}</strong><small className="muted">Approved {new Date(run.updatedAt).toLocaleDateString()}</small></div><button className="btn btn-quiet" type="button" onClick={() => useWorkflow(draft)}>Use as draft</button></div>)}</section>}
    <div className="card">{records.map((record) => <div className="list-row" key={record.id}>
      <div><b>{record.key}</b><div className="muted brain-value">{record.value}</div><small className="muted">{record.type}{record.type === "procedure" ? ` v${record.version ?? 1}` : ""} · {record.source} · {record.type === "procedure" ? `verified ${new Date(record.lastVerifiedAt ?? record.createdAt).toLocaleDateString()}` : `confidence ${record.confidence}`}</small>{record.supersededBy && <small className="muted">Replaced by a newer version</small>}</div>
      <div className="brain-record-actions"><span className={`tag ${record.status === "verified" ? "green" : "warning"}`}>{record.status}</span>{record.type === "procedure" && record.status === "verified" && <button className="btn btn-quiet" type="button" onClick={() => revise(record)} aria-label={`Revise ${record.key}`}>Revise</button>}{record.type === "procedure" && record.status !== "retired" && <button className="btn btn-quiet" type="button" onClick={() => retire(record.id)} aria-label={`Retire ${record.key}`}>Retire</button>}</div>
    </div>)}{!records.length && <div className="empty">No verified knowledge yet.</div>}</div>
  </div>;
}
