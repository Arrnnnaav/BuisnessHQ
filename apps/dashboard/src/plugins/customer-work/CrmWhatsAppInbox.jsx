import { useEffect, useLayoutEffect, useState } from "react";
import { api } from "../../services/api.js";
import { hasPublicHttpsOrigin } from "./public-access.js";

export function CrmWhatsAppInbox({ onDirtyChange = () => {} }) {
  const [config, setConfig] = useState(null);
  const [phoneDraft, setPhoneDraft] = useState(null);
  const [businessAccountDraft, setBusinessAccountDraft] = useState(null);
  const [secrets, setSecrets] = useState({ accessToken: "", appSecret: "", verifyToken: "" });
  const [messages, setMessages] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const refresh = async () => { const [nextConfig, nextMessages] = await Promise.all([api.crmWhatsAppConfig(), api.crmWhatsAppMessages()]); setConfig(nextConfig); setMessages(nextMessages); };
  useEffect(() => { refresh().catch((cause) => setError(cause.message)); }, []);
  useLayoutEffect(() => () => onDirtyChange(false), [onDirtyChange]);
  useLayoutEffect(() => { onDirtyChange(Object.values(secrets).some(Boolean) || (phoneDraft !== null && phoneDraft !== (config?.phoneNumberId ?? "")) || (businessAccountDraft !== null && businessAccountDraft !== (config?.businessAccountId ?? "")) || messages.some((item) => !item.reply && (drafts[item.id] ?? "").trim())); }, [secrets, phoneDraft, businessAccountDraft, config, messages, drafts, onDirtyChange]);
  const run = async (action, success, { reply = false, disconnect = false } = {}) => {
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await action();
      if (reply && !["sent", "failed", "unknown"].includes(result?.reply?.status ?? result?.status)) throw new Error("Incomplete reply response");
      if (disconnect && result?.configured !== false) throw new Error("Incomplete disconnect response");
      if (disconnect) { setConfig(result); setPhoneDraft(null); setSecrets({ accessToken: "", appSecret: "", verifyToken: "" }); }
      const message = `${typeof success === "function" ? success(result) : success}${result?.auditWarning ? ` ${result.auditWarning}` : ""}`;
      try { await refresh(); setNotice(message); }
      catch { setNotice(`${message} The inbox could not be refreshed. Reload it and check Meta before retrying.`); }
    }
    catch (cause) {
      if (reply && (!cause.status || cause.status === 408 || cause.status >= 500)) {
        try { await refresh(); } catch { /* The owner can retry the inbox refresh. */ }
        setError("We could not confirm the reply outcome. Check the inbox and Meta before sending again; your draft is still here if the message is still open.");
      } else if (disconnect && (!cause.status || cause.status === 408 || cause.status >= 500)) {
        try { await refresh(); } catch { /* The owner can refresh before reconnecting. */ }
        setError("We could not confirm whether WhatsApp was disconnected. Refresh and check the connection before taking further action.");
      } else setError(cause.message);
    }
    finally { setBusy(false); }
  };
  if (!config) return <p className="notice">{error || "Loading WhatsApp inbox…"}</p>;
  return <section className="card stack" aria-label="WhatsApp inbox"><h2>WhatsApp customer replies</h2>
    <p className="muted">Connect your own Meta WhatsApp Cloud API number. When inbound delivery is configured on a reachable deployment, you can review messages and send one reply within the customer service window; outside it, use an approved Meta template in your Meta account.</p>
    {hasPublicHttpsOrigin(window.location.origin) ? <p>Webhook path: <code>/api/crm/whatsapp/webhook/{config.ownerId}</code>. Your deployment must expose this path over public HTTPS before Meta can deliver messages.</p> : <p className="notice">This local workspace cannot receive Meta webhooks. Connecting credentials here does not enable incoming WhatsApp messages; a separately hosted HTTPS service and a tested connection to this workspace are required.</p>}
    <form className="form-grid profile-form" onSubmit={(event) => { event.preventDefault(); run(async () => { const result = await api.saveCrmWhatsAppConfig({ phoneNumberId: phoneDraft ?? config.phoneNumberId, businessAccountId: businessAccountDraft ?? config.businessAccountId, ...secrets }); if (result?.configured !== true || typeof result.phoneNumberId !== "string") throw new Error("Connection save could not be confirmed. Refresh and check your settings before retrying."); setConfig(result); setPhoneDraft(null); setBusinessAccountDraft(null); setSecrets({ accessToken: "", appSecret: "", verifyToken: "" }); return result; }, "WhatsApp connection saved."); }}>
      <label>Phone number ID<input required value={phoneDraft ?? config.phoneNumberId ?? ""} disabled={busy} onChange={(event) => setPhoneDraft(event.target.value)} /></label>
      <label>WhatsApp Business Account ID<input value={businessAccountDraft ?? config.businessAccountId ?? ""} disabled={busy} onChange={(event) => setBusinessAccountDraft(event.target.value)} /><span className="muted">Required to sync approved templates for automation.</span></label>
      {[["accessToken", "System user access token"], ["appSecret", "Meta app secret"], ["verifyToken", "Webhook verification token"]].map(([key, label]) => <label key={key}>{label}<input type="password" autoComplete="off" required={!config.configured} value={secrets[key]} disabled={busy} placeholder={config.configured ? "Leave blank to keep saved value" : "Paste value"} onChange={(event) => setSecrets({ ...secrets, [key]: event.target.value })} /></label>)}
      <button className="btn btn-primary" disabled={busy}>Save WhatsApp connection</button>
    </form>
    {config.configured && <button type="button" className="btn" disabled={busy} onClick={() => { if (window.confirm("Disconnect WhatsApp and discard any unsaved connection settings?")) run(api.disconnectCrmWhatsApp, "WhatsApp disconnected.", { disconnect: true }); }}>Disconnect WhatsApp</button>}
    <p className="muted">Keep the app secret and access token private. External writes must be enabled before sending. A supported hosted deployment must subscribe its public callback to Meta's <code>messages</code> field using the same verification token.</p>
    <button className="btn" type="button" disabled={busy} onClick={() => run(async () => {}, "Inbox refreshed.")}>Refresh messages</button>
    {error && <p role="alert" className="auth-error">{error}</p>}{notice && <p className="notice" aria-live="polite">{notice}</p>}
    {!messages.length && <p className="muted">No WhatsApp text messages received yet.</p>}
    {messages.map((item) => { const open = Date.now() - Date.parse(item.receivedAt) < 23 * 60 * 60_000; return <article className="card stack" key={item.id}><strong>From {item.from}</strong><span>{new Date(item.receivedAt).toLocaleString()}</span><p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{item.content}</p>{item.reply ? <p className="muted">Reply {item.reply.status}{item.reply.deliveryStatus ? ` · ${item.reply.deliveryStatus}` : ""}. {item.reply.status === "attempting" ? "Outcome unknown; check Meta before another response." : ""}</p> : open ? <form className="stack" onSubmit={(event) => { event.preventDefault(); if (window.confirm(`Send a WhatsApp reply to ${item.from}?`)) run(() => api.replyCrmWhatsApp(item.id, drafts[item.id] ?? ""), (result) => result.status === "unknown" ? "Send outcome unknown; check Meta." : result.status === "failed" ? "Meta rejected the reply." : "Meta accepted the reply; watch delivery status.", { reply: true }); }}><label>Your reply<textarea required maxLength={4000} rows={4} disabled={busy} value={drafts[item.id] ?? ""} onChange={(event) => setDrafts({ ...drafts, [item.id]: event.target.value })} /></label><button className="btn btn-primary" disabled={busy || !(drafts[item.id] ?? "").trim()}>Send reply</button></form> : <p className="muted">The customer service window has closed. Use an approved template in Meta.</p>}</article>; })}
  </section>;
}
