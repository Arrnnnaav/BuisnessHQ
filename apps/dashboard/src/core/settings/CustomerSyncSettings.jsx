import { useEffect, useState } from "react";
import { api } from "../../services/api.js";
import { CustomerSyncExchange } from "./CustomerSyncExchange.jsx";

const MAX_TRANSFER_BYTES = 1_400_000;

export async function readTransfer(file) {
  if (!file || file.size > MAX_TRANSFER_BYTES) throw new Error("Choose a BusinessOS transfer file under 1.4 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}

export function downloadTransfer(encoded, filename) {
  const binary = atob(encoded), bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
  const link = document.createElement("a"); link.href = url; link.download = filename; link.click(); URL.revokeObjectURL(url);
}

export function CustomerSyncSettings() {
  const [enabled, setEnabled] = useState(false);
  const [status, setStatus] = useState(null);
  const [statusStale, setStatusStale] = useState(false);
  const [code, setCode] = useState("");
  const [peerCode, setPeerCode] = useState("");
  const [peerId, setPeerId] = useState("");
  const [deviceId, setDeviceId] = useState("");
  const [includeProjects, setIncludeProjects] = useState(false);
  const [requestFile, setRequestFile] = useState(null);
  const [requestData, setRequestData] = useState("");
  const [preview, setPreview] = useState(null);
  const [agreeProjects, setAgreeProjects] = useState(false);
  const [pairPassword, setPairPassword] = useState("");
  const [invitationFile, setInvitationFile] = useState(null);
  const [invitationPassword, setInvitationPassword] = useState("");
  const [retryPassword, setRetryPassword] = useState("");
  const [disconnectText, setDisconnectText] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    try {
      const next = await api.customerSyncStatus();
      const nextCode = next.state === "paired" && !next.verified ? (await api.customerSyncAction("code")).code : "";
      setStatus(next); setCode(nextCode); setStatusStale(false); return next;
    } catch (failure) { setStatusStale(true); throw failure; }
  };
  useEffect(() => {
    let active = true;
    api.customerSyncCapabilities().then(async (capabilities) => {
      if (!active || !capabilities.experimental) return;
      setEnabled(true);
      try { await refresh(); } catch (failure) { if (active) setError(failure.message); }
    }).catch(() => {});
    return () => { active = false; };
  }, []);
  const run = async (work) => {
    setBusy(true); setError(""); setNotice("");
    try { await work(); } catch (failure) { try { await refresh(); } catch { /* Keep controls unavailable until status can be read. */ } setError(failure.message); }
    finally { setBusy(false); }
  };
  const noticeFor = (result, message) => setNotice(`${message}${result.auditWarning ? ` ${result.auditWarning}` : ""}`);
  const createRequest = (retry = false) => run(async () => {
    const result = await api.customerSyncAction("request", { peerId: retry ? status.peerId : peerId.trim(), includeProjects: retry ? status.includeProjects : includeProjects, retry });
    try { downloadTransfer(result.transfer, "businessos-pair-request.bossync"); }
    finally { await refresh(); }
    noticeFor(result, "Pairing request prepared. Send the file to the first computer.");
  });
  const reviewRequest = () => run(async () => {
    setPreview(null); setRequestData(""); setAgreeProjects(false);
    const transfer = await readTransfer(requestFile);
    const result = await api.customerSyncAction("inspect", { deviceId: deviceId.trim(), transfer });
    setRequestData(transfer); setPreview(result);
  });
  const createInvitation = () => run(async () => {
    const result = await api.customerSyncAction("invite", { deviceId: deviceId.trim(), transfer: requestData, password: pairPassword, includeProjects: preview.includeProjects });
    setPairPassword(""); setRequestData(""); setPreview(null);
    try { downloadTransfer(result.transfer, "businessos-pair-invitation.bossync"); }
    finally { await refresh(); }
    noticeFor(result, "Invitation prepared. Send the file to the second computer and share the passphrase separately.");
  });
  const acceptInvitation = () => run(async () => {
    const transfer = await readTransfer(invitationFile);
    const result = await api.customerSyncAction("accept", { transfer, password: invitationPassword });
    setInvitationPassword(""); setInvitationFile(null); await refresh();
    noticeFor(result, "Invitation accepted. Compare the code on both computers.");
  });
  const confirmCode = () => run(async () => {
    const result = await api.customerSyncAction("confirm", { code: peerCode.trim().toUpperCase() });
    setPeerCode(""); await refresh(); noticeFor(result, "Pairing confirmed on this computer.");
  });
  const retryInvitation = () => run(async () => {
    const result = await api.customerSyncAction("retry-invitation", { deviceId: status.deviceId, peerId: status.peerId, password: retryPassword });
    setRetryPassword(""); downloadTransfer(result.transfer, "businessos-pair-invitation.bossync");
    noticeFor(result, "Invitation prepared again. Send the file to the second computer.");
  });
  const cancel = (action) => run(async () => {
    const result = await api.customerSyncAction(action, { deviceId: status.deviceId, peerId: status.peerId });
    setDisconnectText(""); await refresh();
    noticeFor(result, action === "disconnect" ? (result.keyRemoved ? "Pairing disconnected on this computer." : "Pairing disconnected, but its encrypted key could not be removed. Contact support.") : "Pairing request canceled.");
  });
  if (!enabled) return null;
  return <section className="card stack" aria-labelledby="customer-sync-title">
    <h2 id="customer-sync-title">Customer sync (experimental)</h2>
    <p>Setup is being tested. Back up both computers first. This setup covers contacts, leads, appointments, quotes and optionally projects. Tasks, messages and booking slots are not transferred.</p>
    <p>Pairing and transfer are experimental. Review changes on both computers and keep separate backups.</p>
    {error && <p role="alert" className="auth-error">{error}</p>}
    {notice && <p role="status" className="notice">{notice}</p>}
    {statusStale && <p role="status">Customer sync status is unavailable. Retry status before continuing.</p>}
    {(!status || statusStale) && <button className="btn" type="button" disabled={busy} onClick={() => run(refresh)}>Retry sync status</button>}
    <fieldset disabled={statusStale} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
    {status?.state === "unpaired" && <>
      <div className="stack"><h3>On the second computer</h3><p>Choose a pairing ID on the first computer, enter it here, and send the request file to that computer.</p>
        <label>First computer's pairing ID<input value={peerId} maxLength={100} disabled={busy} onChange={(event) => setPeerId(event.target.value)} /></label>
        <label><input type="checkbox" checked={includeProjects} disabled={busy} onChange={(event) => setIncludeProjects(event.target.checked)} /> Include projects</label>
        <button className="btn" type="button" disabled={busy || !/^[a-zA-Z0-9-]{1,100}$/.test(peerId.trim())} onClick={() => createRequest()}>Create pairing request</button>
      </div>
      <div className="stack"><h3>On the first computer</h3><p>Enter the same pairing ID and review the request. Both computers must start with matching data in the selected scope.</p>
        <label>This computer's pairing ID<input value={deviceId} maxLength={100} disabled={busy} onChange={(event) => { setDeviceId(event.target.value); setPreview(null); setRequestData(""); }} /></label>
        <label>Pairing request file<input type="file" accept=".bossync" disabled={busy} onChange={(event) => { setRequestFile(event.target.files?.[0] ?? null); setPreview(null); setRequestData(""); }} /></label>
        <button className="btn" type="button" disabled={busy || !requestFile || !/^[a-zA-Z0-9-]{1,100}$/.test(deviceId.trim())} onClick={reviewRequest}>Review pairing request</button>
        {preview && <div className="stack"><p>{preview.includeProjects ? "Projects are included." : "Projects are not included."}</p><p>{preview.baseMatches ? "The request's data fingerprint matches this computer." : "The data fingerprint does not match. Start from the same backup before pairing."}</p><p>Request from device {preview.peerId}. The request itself does not prove who sent it.</p>
          {preview.includeProjects && <label><input type="checkbox" checked={agreeProjects} disabled={busy} onChange={(event) => setAgreeProjects(event.target.checked)} /> I agree to include projects</label>}
          <label>Pairing passphrase<input type="password" value={pairPassword} minLength={16} maxLength={1024} disabled={busy} onChange={(event) => setPairPassword(event.target.value)} /></label>
          <p>Use at least 16 characters and share the passphrase through a separate trusted channel.</p>
          <button className="btn" type="button" disabled={busy || !preview.baseMatches || (preview.includeProjects && !agreeProjects) || pairPassword.length < 16} onClick={createInvitation}>Create pairing invitation</button>
        </div>}
      </div>
    </>}
    {(status?.state === "request-pending" || status?.state === "request-expired") && <div className="stack"><p>{status.state === "request-expired" ? "The pairing request expired. Cancel it and start again." : `Request waiting for ${status.peerId}.`}</p>
      {status.state === "request-pending" && <><button className="btn" type="button" disabled={busy} onClick={() => createRequest(true)}>Download request again</button><label>Pairing invitation file<input type="file" accept=".bossync" disabled={busy} onChange={(event) => setInvitationFile(event.target.files?.[0] ?? null)} /></label><label>Invitation passphrase<input type="password" value={invitationPassword} maxLength={1024} disabled={busy} onChange={(event) => setInvitationPassword(event.target.value)} /></label><button className="btn" type="button" disabled={busy || !invitationFile || invitationPassword.length < 16} onClick={acceptInvitation}>Accept pairing invitation</button></>}
      <button className="btn btn-quiet" type="button" disabled={busy} onClick={() => cancel("cancel-request")}>Cancel pairing request</button>
    </div>}
    {status?.state === "paired" && <div className="stack"><p>Paired device: {status.peerId}. {status.includeProjects ? "Projects included." : "Projects excluded."}</p>
      {!status.verified ? <><p>Compare these codes directly with the other computer through a trusted channel. A matching code alone does not identify the other person.</p>{code && <code data-testid="sync-verification-code">{code}</code>}<label>Code shown on the other computer<input value={peerCode} disabled={busy} onChange={(event) => setPeerCode(event.target.value)} /></label><button className="btn" type="button" disabled={busy || !code || !peerCode.trim()} onClick={confirmCode}>Confirm matching code</button>{status.invitationRetryAvailable && <details><summary>Download invitation again</summary><p>Use the original passphrase. The invitation can be retried while its request is valid and the selected data is unchanged.</p><label>Original pairing passphrase<input type="password" value={retryPassword} maxLength={1024} disabled={busy} onChange={(event) => setRetryPassword(event.target.value)} /></label><button className="btn" type="button" disabled={busy || retryPassword.length < 16} onClick={retryInvitation}>Download invitation again</button></details>}</> : <><p>Pairing confirmed on this computer.</p><CustomerSyncExchange status={status} busy={busy} run={run} refresh={refresh} noticeFor={noticeFor} readTransfer={readTransfer} downloadTransfer={downloadTransfer} /></>}
      <details><summary>Disconnect this computer</summary><p>The other computer remains paired until it is disconnected there too. Existing records stay on this computer.</p><label>Type DISCONNECT to continue<input value={disconnectText} disabled={busy} onChange={(event) => setDisconnectText(event.target.value)} /></label><button className="btn btn-danger" type="button" disabled={busy || disconnectText !== "DISCONNECT"} onClick={() => cancel("disconnect")}>Disconnect pairing</button></details>
    </div>}
    </fieldset>
  </section>;
}
