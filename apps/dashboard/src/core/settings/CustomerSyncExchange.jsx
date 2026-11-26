import { useEffect, useState } from "react";
import { api } from "../../services/api.js";

function fieldLabel(key) {
  const spaced = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/_/g, " ").replace(/\bid\b/gi, "ID");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function FieldValue({ value }) {
  if (value === null) return <span>Not set</span>;
  if (Array.isArray(value)) return value.length ? <ol>{value.map((item, index) => <li key={index}><FieldValue value={item} /></li>)}</ol> : <span>None</span>;
  if (typeof value === "object") return Object.keys(value).length ? <FieldList fields={value} /> : <span>None</span>;
  if (typeof value === "boolean") return <span>{value ? "Yes" : "No"}</span>;
  return <span style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{String(value) || "Empty"}</span>;
}

function FieldList({ fields }) {
  return <dl>{Object.entries(fields).map(([key, value]) => <div key={key}><dt><strong>{fieldLabel(key)}</strong></dt><dd><FieldValue value={value} /></dd></div>)}</dl>;
}

export function RecordView({ record }) {
  if (!record) return <p>No record (deleted).</p>;
  return <FieldList fields={record} />;
}

export function CustomerSyncExchange({ status, busy, run, refresh, noticeFor, readTransfer, downloadTransfer }) {
  const [file, setFile] = useState(null);
  const [transfer, setTransfer] = useState("");
  const [review, setReview] = useState(null);
  const [choices, setChoices] = useState({});
  const [reviewedChoices, setReviewedChoices] = useState(null);
  const [relationshipChoices, setRelationshipChoices] = useState({});
  const [reviewedRelationships, setReviewedRelationships] = useState(null);
  const [checkpoint, setCheckpoint] = useState(null);
  const [reconcileFile, setReconcileFile] = useState(null);
  const [reconcileData, setReconcileData] = useState("");
  const [reconcileReview, setReconcileReview] = useState(null);
  const [reconcileChoices, setReconcileChoices] = useState({});
  const [selectionReview, setSelectionReview] = useState(null);
  const [selectedReconcileChoices, setSelectedReconcileChoices] = useState(null);
  useEffect(() => {
    setFile(null); setTransfer(""); setReview(null); setChoices({}); setReviewedChoices(null); setRelationshipChoices({}); setReviewedRelationships(null); setCheckpoint(null);
    setReconcileFile(null); setReconcileData(""); setReconcileReview(null); setReconcileChoices({}); setSelectionReview(null); setSelectedReconcileChoices(null);
  }, [status.epoch]);
  const send = () => run(async () => {
    const result = await api.customerSyncAction("send", { retry: status.sent });
    try { downloadTransfer(result.transfer, "businessos-customer-transfer.bossync"); }
    finally { await refresh(); }
    noticeFor(result, "Customer transfer prepared. Send it to the other computer.");
  });
  const reviewFile = () => run(async () => {
    setReview(null); setChoices({}); setReviewedChoices(null); setRelationshipChoices({}); setReviewedRelationships(null); setTransfer("");
    const data = await readTransfer(file);
    const result = await api.customerSyncAction("review", { transfer: data });
    setTransfer(data); setReview(result);
  });
  const reviewSelections = () => run(async () => {
    const selected = review.conflicts.map((item) => ({ id: item.id, side: choices[item.id] }));
    const result = await api.customerSyncAction("review", { transfer, choices: selected });
    setReview(result); setReviewedChoices(selected); setRelationshipChoices({}); setReviewedRelationships(null);
  });
  const reviewRelationships = () => run(async () => {
    const selected = review.relationshipOptions.map((item) => ({ id: item.id, side: relationshipChoices[item.id] }));
    const result = await api.customerSyncAction("review", { transfer, choices: reviewedChoices, relationshipChoices: selected });
    if (!Array.isArray(result.changes)) throw new Error("Those choices still leave linked records or appointments in conflict. Choose different versions and review again.");
    setReview(result); setReviewedRelationships(selected);
  });
  const apply = () => run(async () => {
    let result;
    try {
      result = await api.customerSyncAction("receive", { transfer, reviewToken: review.reviewToken, choices: reviewedChoices, relationshipChoices: reviewedRelationships, ...(reviewedRelationships ? { selectionToken: review.relationshipSelectionToken } : {}) });
    } catch (failure) {
      if (failure.status != null && failure.status !== 408 && failure.status < 500) throw failure;
      let latest;
      try { latest = await refresh(); }
      catch { throw new Error("We could not confirm whether the customer transfer was applied. Check sync status before continuing."); }
      if (!status.received && latest.received) {
        noticeFor({}, "The connection was interrupted. The server reports an incoming transfer was applied. Check your customer work and event log before continuing.");
        return;
      }
      throw new Error("We could not confirm whether the customer transfer was applied. You can retry the same reviewed transfer after checking sync status.");
    }
    setReview(null); setTransfer(""); setFile(null); setChoices({}); setReviewedChoices(null); setRelationshipChoices({}); setReviewedRelationships(null);
    await refresh(); noticeFor(result, "Customer transfer applied on this computer.");
  });
  const prepare = (retry = false) => run(async () => {
    const result = await api.customerSyncAction("checkpoint", { retry });
    try { downloadTransfer(result.transfer, "businessos-customer-checkpoint.bossync"); }
    finally { await refresh(); }
    noticeFor(result, "Checkpoint prepared. Send the file to the other computer.");
  });
  const complete = () => run(async () => {
    const data = await readTransfer(checkpoint);
    const result = await api.customerSyncAction("commit", { transfer: data });
    setCheckpoint(null); await refresh(); noticeFor(result, "Exchange complete on this computer.");
  });
  const sendReconciliation = () => run(async () => {
    const result = await api.customerSyncAction("send", { reconcile: true });
    try { downloadTransfer(result.transfer, "businessos-customer-reconciliation.bossync"); }
    finally { await refresh(); }
    noticeFor(result, "Reconciliation transfer prepared. Send it to the other computer.");
  });
  const reviewReconciliation = () => run(async () => {
    setReconcileReview(null); setSelectionReview(null); setReconcileChoices({}); setSelectedReconcileChoices(null); setReconcileData("");
    const data = await readTransfer(reconcileFile);
    const result = await api.customerSyncAction("review", { transfer: data, reconcile: true });
    setReconcileData(data); setReconcileReview(result);
  });
  const reviewReconciliationSelections = () => run(async () => {
    const selected = reconcileReview.differences.map((item) => ({ id: item.id, side: reconcileChoices[item.id] }));
    const result = await api.customerSyncAction("review", { transfer: reconcileData, reconcile: true, choices: selected });
    setSelectedReconcileChoices(selected); setSelectionReview(result);
  });
  const applyReconciliation = () => run(async () => {
    const result = await api.customerSyncAction("receive", { transfer: reconcileData, reconcile: true, reviewToken: selectionReview.reviewToken, selectionToken: selectionReview.selectionToken, choices: selectedReconcileChoices });
    setReconcileFile(null); setReconcileData(""); setReconcileReview(null); setSelectionReview(null); setReconcileChoices({}); setSelectedReconcileChoices(null);
    await refresh(); noticeFor(result, "Reconciliation applied on this computer.");
  });
  const recordConflicts = review?.conflicts?.length > 0 && review.conflicts.every((item) => typeof item.id === "string" && Object.hasOwn(item, "local") && Object.hasOwn(item, "remote"));
  return <div className="stack" aria-labelledby="customer-exchange-title">
    <h3 id="customer-exchange-title">Exchange customer work</h3>
    <p>Both computers must first export and exchange their transfer files. Review the incoming changes on each computer, then exchange checkpoint files. Changes made after exporting may require another review.</p>
    <p>Round {status.epoch + 1}: {status.sent ? "transfer exported" : "transfer not exported"}; {status.received ? "incoming transfer applied" : "incoming transfer not applied"}.</p>
    <button className="btn" type="button" disabled={busy} onClick={send}>{status.sent ? "Download transfer again" : "Export customer transfer"}</button>
    {status.sent && <p>The retry downloads the most recently exported transfer, including a reconciliation transfer if one was created.</p>}
    {status.sent && !status.received && <div className="stack">
      <label>Customer transfer file<input type="file" accept=".bossync" disabled={busy} onChange={(event) => { setFile(event.target.files?.[0] ?? null); setTransfer(""); setReview(null); setChoices({}); setReviewedChoices(null); setRelationshipChoices({}); setReviewedRelationships(null); }} /></label>
      <button className="btn" type="button" disabled={busy || !file} onClick={reviewFile}>Review transfer</button>
      {recordConflicts && <div className="stack"><h4>Choose which version to keep</h4><p>Both computers changed these records. Choose a version for every conflict, then review the resulting changes.</p>{review.conflicts.map((item) => <div className="card" key={item.id}><h5>On this computer</h5><RecordView record={item.local} /><h5>On the other computer</h5><RecordView record={item.remote} /><label>Version for {item.local?.title || item.local?.name || item.remote?.title || item.remote?.name || item.id}<select value={choices[item.id] ?? ""} disabled={busy} onChange={(event) => setChoices((current) => ({ ...current, [item.id]: event.target.value }))}><option value="">Choose a version</option><option value="local">Keep this computer's version</option><option value="remote">Keep the other computer's version</option></select></label></div>)}<button className="btn" type="button" disabled={busy || review.conflicts.some((item) => !choices[item.id])} onClick={reviewSelections}>Review selected changes</button></div>}
      {review?.conflicts?.length > 0 && !recordConflicts && Array.isArray(review.relationshipOptions) && review.relationshipOptions.length > 0 && <div className="stack"><h4>Resolve linked-record conflicts</h4><p>These records have conflicting links, duplicate contact details or overlapping appointments. Choose a version for every affected record. Choosing a missing record removes it from this computer. The app checks the resulting links and appointment times before you can apply.</p>{review.relationshipOptions.map((item) => <div className="card" key={item.id}><h5>On this computer</h5><RecordView record={item.local} /><h5>On the other computer</h5><RecordView record={item.remote} /><label>Linked-record version for {item.local?.title || item.local?.name || item.remote?.title || item.remote?.name || "record"} ({item.id})<select value={relationshipChoices[item.id] ?? ""} disabled={busy || (!item.local && !item.remote)} onChange={(event) => setRelationshipChoices((current) => ({ ...current, [item.id]: event.target.value }))}><option value="">Choose a version</option><option value="local">Keep this computer's version</option><option value="remote">Keep the other computer's version</option></select></label>{!item.local && !item.remote && <p>Neither transfer contains this linked record. Correct the source data before syncing.</p>}</div>)}<button className="btn" type="button" disabled={busy || review.relationshipOptions.some((item) => !relationshipChoices[item.id])} onClick={reviewRelationships}>Review linked-record choices</button></div>}
      {review?.conflicts?.length > 0 && !recordConflicts && !review.relationshipOptions?.length && <p role="alert">These changes cannot be resolved here. No data was applied. Correct the conflicting work before continuing.</p>}
      {review && Array.isArray(review.changes) && <div className="stack"><h4>Changes to this computer</h4><p>Review every change below. The app will check that your local data and the transfer have not changed before applying.</p>{review.changes.length === 0 ? <p>No changes to this computer.</p> : review.changes.map((item) => <div className="card" key={item.id}><h5>Currently on this computer</h5><RecordView record={item.local} /><h5>After applying</h5><RecordView record={item.remote} /></div>)}<button className="btn btn-primary" type="button" disabled={busy} onClick={apply}>Apply reviewed transfer</button></div>}
    </div>}
    {status.sent && status.received && <div className="stack"><p>Prepare a checkpoint on both computers after they contain the same customer work. Exchange the checkpoint files to finish the round.</p><button className="btn" type="button" disabled={busy} onClick={() => prepare()}>{status.checkpointPrepared ? "Prepare checkpoint again" : "Prepare checkpoint"}</button>{status.checkpointPrepared && <><label>Checkpoint file from the other computer<input type="file" accept=".bossync" disabled={busy} onChange={(event) => setCheckpoint(event.target.files?.[0] ?? null)} /></label><button className="btn" type="button" disabled={busy || !checkpoint} onClick={complete}>Complete checkpoint</button></>}</div>}
    {status.sent && status.received && <details><summary>Resolve remaining differences</summary><div className="stack"><p>If the computers changed after exporting or their checkpoints do not match, send a reconciliation transfer. The receiving computer must choose a version for every difference. Repeat in the other direction if needed, then prepare new checkpoints.</p>
      <button className="btn" type="button" disabled={busy} onClick={sendReconciliation}>Export reconciliation transfer</button>
      <label>Reconciliation transfer file<input type="file" accept=".bossync" disabled={busy} onChange={(event) => { setReconcileFile(event.target.files?.[0] ?? null); setReconcileData(""); setReconcileReview(null); setSelectionReview(null); setReconcileChoices({}); setSelectedReconcileChoices(null); }} /></label>
      <button className="btn" type="button" disabled={busy || !reconcileFile} onClick={reviewReconciliation}>Review reconciliation</button>
      {reconcileReview && <div className="stack"><h4>Choose versions for remaining differences</h4>{reconcileReview.differences.length === 0 ? <p>No differences found.</p> : reconcileReview.differences.map((item) => <div className="card" key={item.id}><h5>On this computer</h5><RecordView record={item.local} /><h5>On the other computer</h5><RecordView record={item.remote} /><label>Reconciliation version for {item.local?.title || item.local?.name || item.remote?.title || item.remote?.name || item.id}<select value={reconcileChoices[item.id] ?? ""} disabled={busy} onChange={(event) => { setReconcileChoices((current) => ({ ...current, [item.id]: event.target.value })); setSelectionReview(null); setSelectedReconcileChoices(null); }}><option value="">Choose a version</option><option value="local">Keep this computer's version</option><option value="remote">Keep the other computer's version</option></select></label></div>)}<button className="btn" type="button" disabled={busy || reconcileReview.differences.some((item) => !reconcileChoices[item.id])} onClick={reviewReconciliationSelections}>Review reconciliation choices</button></div>}
      {selectionReview && <div className="stack"><h4>Changes after reconciliation</h4><p>Confirm these changes on this computer. A changed workspace or different selections require another review.</p>{selectionReview.changes.length === 0 ? <p>No changes to this computer.</p> : selectionReview.changes.map((item) => <div className="card" key={item.id}><h5>Currently on this computer</h5><RecordView record={item.local} /><h5>After applying</h5><RecordView record={item.remote} /></div>)}<button className="btn btn-primary" type="button" disabled={busy} onClick={applyReconciliation}>Apply reviewed reconciliation</button></div>}
    </div></details>}
    {status.epoch > 0 && <button className="btn btn-quiet" type="button" disabled={busy} onClick={() => prepare(true)}>Download last checkpoint again</button>}
  </div>;
}
