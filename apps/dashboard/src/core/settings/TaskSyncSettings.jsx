import { useEffect, useState } from "react";
import { api } from "../../services/api.js";
import { downloadTransfer, readTransfer } from "./CustomerSyncSettings.jsx";
import { RecordView } from "./CustomerSyncExchange.jsx";

function TaskExchange({ pair, busy, run, refresh, noticeFor }) {
  const [file, setFile] = useState(null), [transfer, setTransfer] = useState("");
  const [mode, setMode] = useState("first"), [review, setReview] = useState(null), [choices, setChoices] = useState({});
  const [checkpoint, setCheckpoint] = useState(null);
  const action = (name, input = {}) => api.taskSyncAction(name, { peerId: pair.peerId, ...input });
  const send = (retry = false, reconcile = false) => run(async () => {
    const result = await action("send", { retry, reconcile });
    try { downloadTransfer(result.transfer, "businessos-task-transfer.bossync"); } finally { await refresh(); }
    noticeFor(result, "Task transfer prepared. Send it to the other computer.");
  });
  const reviewFile = () => run(async () => {
    setReview(null); setChoices({}); setTransfer("");
    const data = await readTransfer(file), result = await action("review", { mode, transfer: data });
    setTransfer(data); setReview(result);
  });
  const differences = mode === "first" ? review?.conflicts ?? [] : review?.differences ?? [];
  const reviewChoices = () => run(async () => {
    const selected = differences.map((item) => ({ id: item.id, side: choices[item.id] }));
    setReview(await action("review", { mode, transfer, choices: selected }));
  });
  const apply = () => run(async () => {
    let result;
    try { result = await action("receive", { mode, transfer, resolution: review.resolution, reviewToken: review.reviewToken }); }
    catch (failure) {
      if (failure.status == null || failure.status === 408 || failure.status >= 500) throw new Error("We could not confirm whether the task transfer was applied. You can apply this same reviewed transfer again; do not choose a different file or change the reviewed choices until the result is confirmed.");
      throw failure;
    }
    setReview(null); setTransfer(""); setFile(null); setChoices({}); await refresh();
    noticeFor(result, "Task transfer applied on this computer.");
  });
  const prepare = (retry = false) => run(async () => {
    const result = await action("checkpoint", { retry });
    try { downloadTransfer(result.transfer, "businessos-task-checkpoint.bossync"); } finally { await refresh(); }
    noticeFor(result, "Task checkpoint prepared. Send it to the other computer.");
  });
  const complete = () => run(async () => {
    const result = await action("commit", { transfer: await readTransfer(checkpoint) });
    setCheckpoint(null); await refresh(); noticeFor(result, "Task exchange complete on this computer.");
  });
  return <div className="stack"><h4>Exchange tasks</h4>
    <p>Round {pair.epoch + 1}: {pair.sent ? "transfer exported" : "transfer not exported"}; {pair.received ? "incoming transfer applied" : "incoming transfer not applied"}. Export on both computers before applying, then exchange checkpoints.</p>
    <button type="button" className="btn" disabled={busy} onClick={() => send(pair.sent)}>{pair.sent ? "Download task transfer again" : "Export task transfer"}</button>
    {pair.sent && pair.received && <button type="button" className="btn" disabled={busy} onClick={() => send(false, true)}>Export task reconciliation</button>}
    {pair.sent && <div className="stack"><label>Review mode<select value={mode} disabled={busy} onChange={(event) => { setMode(event.target.value); setReview(null); setTransfer(""); setChoices({}); }}><option value="first">Initial exchange</option>{pair.received && <option value="reconcile">Reconciliation</option>}</select></label>
      <label>Task transfer file<input type="file" accept=".bossync" disabled={busy} onChange={(event) => { setFile(event.target.files?.[0] ?? null); setReview(null); setTransfer(""); setChoices({}); }} /></label>
      <button type="button" className="btn" disabled={busy || !file || (mode === "first" && pair.received)} onClick={reviewFile}>Review task transfer</button>
      {review && differences.length > 0 && !review.changes && <div className="stack"><h4>Choose task versions</h4><p>Choose a version for every difference, then review the resulting changes.</p>{differences.map((item) => <div className="card" key={item.id}><h5>On this computer</h5><RecordView record={item.local} /><h5>On the other computer</h5><RecordView record={item.remote} /><label>Version for {item.local?.title || item.remote?.title || item.id}<select value={choices[item.id] ?? ""} disabled={busy} onChange={(event) => setChoices((current) => ({ ...current, [item.id]: event.target.value }))}><option value="">Choose a version</option><option value="local">Keep this computer's version</option><option value="remote">Keep the other computer's version</option></select></label></div>)}<button type="button" className="btn" disabled={busy || differences.some((item) => !choices[item.id])} onClick={reviewChoices}>Review selected task changes</button></div>}
      {review && Array.isArray(review.changes) && <div className="stack"><h4>Changes to tasks on this computer</h4>{review.changes.length ? review.changes.map((item) => <div className="card" key={item.id}><h5>Currently on this computer</h5><RecordView record={item.local} /><h5>After applying</h5><RecordView record={item.remote} /></div>) : <p>No changes to this computer.</p>}<button type="button" className="btn btn-primary" disabled={busy} onClick={apply}>Apply reviewed task transfer</button></div>}
    </div>}
    {pair.sent && pair.received && <div className="stack"><p>Prepare matching checkpoints on both computers, then exchange the checkpoint files.</p><button type="button" className="btn" disabled={busy} onClick={() => prepare()}>{pair.checkpointPrepared ? "Prepare task checkpoint again" : "Prepare task checkpoint"}</button>{pair.checkpointPrepared && <><label>Task checkpoint from the other computer<input type="file" accept=".bossync" disabled={busy} onChange={(event) => setCheckpoint(event.target.files?.[0] ?? null)} /></label><button type="button" className="btn" disabled={busy || !checkpoint} onClick={complete}>Complete task checkpoint</button></>}</div>}
    {pair.lastCheckpointAvailable && <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => prepare(true)}>Download last task checkpoint again</button>}
  </div>;
}

export function TaskSyncSettings() {
  const [enabled, setEnabled] = useState(false), [status, setStatus] = useState(null), [peer, setPeer] = useState("");
  const [peerId, setPeerId] = useState(""), [deviceId, setDeviceId] = useState(""), [requestFile, setRequestFile] = useState(null), [requestData, setRequestData] = useState(""), [preview, setPreview] = useState(null);
  const [password, setPassword] = useState(""), [invitationFile, setInvitationFile] = useState(null), [invitationPassword, setInvitationPassword] = useState(""), [retryPassword, setRetryPassword] = useState("");
  const [code, setCode] = useState(""), [peerCode, setPeerCode] = useState(""), [disconnectText, setDisconnectText] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [statusStale, setStatusStale] = useState(false);
  const refresh = async () => { try { const next = await api.taskSyncStatus(); setStatus(next); setStatusStale(false); return next; } catch (failure) { setStatusStale(true); throw failure; } };
  useEffect(() => { let active = true; api.taskSyncCapabilities().then(async (value) => { if (!active || !value.experimental) return; setEnabled(true); try { await refresh(); } catch (failure) { if (active) setError(failure.message); } }).catch(() => {}); return () => { active = false; }; }, []);
  const run = async (work) => { setBusy(true); setError(""); setNotice(""); try { await work(); } catch (failure) { try { await refresh(); } catch { /* Retain the review while disabling stale controls. */ } setError(failure.message); } finally { setBusy(false); } };
  const noticeFor = (result, message) => setNotice(`${message}${result.auditWarning ? ` ${result.auditWarning}` : ""}`);
  const pair = status?.pairs.find((item) => item.peerId === peer) ?? null;
  useEffect(() => { if (status && !status.pairs.some((item) => item.peerId === peer)) { setPeer(status.pairs[0]?.peerId ?? ""); setCode(""); setPeerCode(""); } }, [status, peer]);
  const request = (retry = false) => run(async () => { const result = await api.taskSyncAction("request", { peerId: retry ? status.request.peerId : peerId.trim(), retry }); try { downloadTransfer(result.transfer, "businessos-task-pair-request.bossync"); } finally { await refresh(); } noticeFor(result, "Task pairing request prepared."); });
  const inspect = () => run(async () => { setPreview(null); setRequestData(""); const data = await readTransfer(requestFile), result = await api.taskSyncAction("inspect", { deviceId: deviceId.trim(), transfer: data }); setRequestData(data); setPreview(result); });
  const invite = () => run(async () => { const result = await api.taskSyncAction("invite", { deviceId: deviceId.trim(), transfer: requestData, password }); setPassword(""); setPreview(null); setRequestData(""); try { downloadTransfer(result.transfer, "businessos-task-pair-invitation.bossync"); } finally { await refresh(); } noticeFor(result, "Task invitation prepared. Share the passphrase separately."); });
  const accept = () => run(async () => { const result = await api.taskSyncAction("accept", { transfer: await readTransfer(invitationFile), password: invitationPassword }); setInvitationPassword(""); setInvitationFile(null); await refresh(); noticeFor(result, "Task invitation accepted. Compare codes on both computers."); });
  const cancel = () => run(async () => { const result = await api.taskSyncAction("cancel-request", { deviceId: status.request.deviceId, peerId: status.request.peerId }); await refresh(); noticeFor(result, "Task pairing request canceled."); });
  const showCode = () => run(async () => { setCode((await api.taskSyncAction("code", { peerId: pair.peerId })).code); });
  const confirm = () => run(async () => { const result = await api.taskSyncAction("confirm", { peerId: pair.peerId, code: peerCode.trim().toUpperCase() }); setPeerCode(""); setCode(""); await refresh(); noticeFor(result, "Task pairing confirmed on this computer."); });
  const retryInvite = () => run(async () => { const result = await api.taskSyncAction("retry-invitation", { peerId: pair.peerId, deviceId: pair.deviceId, password: retryPassword }); setRetryPassword(""); downloadTransfer(result.transfer, "businessos-task-pair-invitation.bossync"); noticeFor(result, "Task invitation prepared again."); });
  const disconnect = () => run(async () => { const result = await api.taskSyncAction("disconnect", { peerId: pair.peerId, deviceId: pair.deviceId }); setDisconnectText(""); setCode(""); await refresh(); noticeFor(result, result.keyRemoved ? "Task pairing disconnected on this computer." : "Pairing disconnected, but its encrypted key could not be removed. Contact support."); });
  if (!enabled) return null;
  return <section className="card stack" aria-labelledby="task-sync-title"><h2 id="task-sync-title">Task sync (experimental)</h2><p>Back up both computers first. Task pairing is separate from customer sync. Both computers must start with the same tasks. Compare pairing codes through a trusted channel; a matching code alone does not identify the other person.</p>
    {error && <p role="alert" className="auth-error">{error}</p>}{notice && <p role="status" className="notice">{notice}</p>}
    {statusStale && <p role="status">Task sync status is unavailable. Retry status before continuing.</p>}
    {(!status || statusStale) && <button type="button" className="btn" disabled={busy} onClick={() => run(refresh)}>Retry task sync status</button>}
    {status && <fieldset disabled={statusStale} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}><div className="stack"><h3>On the second computer</h3>{status.request ? <><p>{status.request.state === "expired" ? "The task pairing request expired. Cancel it and start again." : `Request waiting for ${status.request.peerId}.`}</p>{status.request.state === "pending" && <><button type="button" className="btn" disabled={busy} onClick={() => request(true)}>Download task request again</button><label>Task pairing invitation file<input type="file" accept=".bossync" disabled={busy} onChange={(event) => setInvitationFile(event.target.files?.[0] ?? null)} /></label><label>Task invitation passphrase<input type="password" value={invitationPassword} disabled={busy} onChange={(event) => setInvitationPassword(event.target.value)} /></label><button type="button" className="btn" disabled={busy || !invitationFile || invitationPassword.length < 16} onClick={accept}>Accept task invitation</button></>}<button type="button" className="btn btn-quiet" disabled={busy} onClick={cancel}>Cancel task pairing request</button></> : <><label>First computer's task pairing ID<input value={peerId} maxLength={100} disabled={busy} onChange={(event) => setPeerId(event.target.value)} /></label><button type="button" className="btn" disabled={busy || !/^[a-zA-Z0-9-]{1,100}$/.test(peerId.trim())} onClick={() => request()}>Create task pairing request</button></>}</div>
      <div className="stack"><h3>On the first computer</h3><label>This computer's task pairing ID<input value={deviceId} maxLength={100} disabled={busy} onChange={(event) => { setDeviceId(event.target.value); setPreview(null); setRequestData(""); }} /></label><label>Task pairing request file<input type="file" accept=".bossync" disabled={busy} onChange={(event) => { setRequestFile(event.target.files?.[0] ?? null); setPreview(null); setRequestData(""); }} /></label><button type="button" className="btn" disabled={busy || !requestFile || !/^[a-zA-Z0-9-]{1,100}$/.test(deviceId.trim())} onClick={inspect}>Review task pairing request</button>{preview && <><p>{preview.baseMatches ? "The task fingerprint matches this computer." : "The task fingerprint does not match. Start from the same backup before pairing."}</p><p>Request from device {preview.peerId}. The request does not prove who sent it.</p><label>Task pairing passphrase<input type="password" value={password} maxLength={1024} disabled={busy} onChange={(event) => setPassword(event.target.value)} /></label><button type="button" className="btn" disabled={busy || !preview.baseMatches || password.length < 16} onClick={invite}>Create task invitation</button></>}</div>
      {status.pairs.length > 0 && <div className="stack"><label>Paired task device<select value={peer} disabled={busy} onChange={(event) => { setPeer(event.target.value); setCode(""); setPeerCode(""); setDisconnectText(""); }}>{status.pairs.map((item) => <option value={item.peerId} key={item.peerId}>{item.peerId}</option>)}</select></label>{pair && <><p>Task device: {pair.peerId}.</p>{!pair.verified ? <><button type="button" className="btn" disabled={busy} onClick={showCode}>Show task pairing code</button>{code && <code data-testid="task-sync-verification-code">{code}</code>}<label>Task code shown on the other computer<input value={peerCode} disabled={busy} onChange={(event) => setPeerCode(event.target.value)} /></label><button type="button" className="btn" disabled={busy || !code || !peerCode.trim()} onClick={confirm}>Confirm task pairing code</button>{pair.invitationRetryAvailable && <><label>Original task pairing passphrase<input type="password" value={retryPassword} disabled={busy} onChange={(event) => setRetryPassword(event.target.value)} /></label><button type="button" className="btn" disabled={busy || retryPassword.length < 16} onClick={retryInvite}>Download task invitation again</button></>}</> : <TaskExchange key={`${pair.peerId}:${pair.epoch}`} pair={pair} busy={busy} run={run} refresh={refresh} noticeFor={noticeFor} />}<details><summary>Disconnect task device</summary><p>The other computer remains paired until disconnected there too. Tasks stay on this computer.</p><label>Type DISCONNECT TASKS<input value={disconnectText} disabled={busy} onChange={(event) => setDisconnectText(event.target.value)} /></label><button type="button" className="btn btn-danger" disabled={busy || disconnectText !== "DISCONNECT TASKS"} onClick={disconnect}>Disconnect task pairing</button></details></>}</div>}
    </fieldset>}
  </section>;
}
