import { useEffect, useLayoutEffect, useState } from "react";
import { api } from "../../services/api.js";

export function CrmEmailInbox({ leads, contacts, onDirtyChange = () => {} }) {
  const [messages, setMessages] = useState(null);
  const [drafts, setDrafts] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const refresh = async () => setMessages(await api.crmMessages());
  useEffect(() => { refresh().catch((cause) => setError(cause.message)); }, []);
  useLayoutEffect(() => () => onDirtyChange(false), [onDirtyChange]);
  useLayoutEffect(() => { onDirtyChange((messages ?? []).some((item) => !item.reply && (drafts[item.id] ?? "").trim())); }, [messages, drafts, onDirtyChange]);
  const act = async (operation, success, { reply = false } = {}) => {
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await operation();
      if (reply && !["sent", "failed", "unknown"].includes(result?.reply?.status ?? result?.status)) throw new Error("Incomplete reply response");
      const message = `${typeof success === "function" ? success(result) : success}${result?.auditWarning ? ` ${result.auditWarning}` : ""}`;
      try { await refresh(); setNotice(message); }
      catch { setNotice(`${message} The inbox could not be refreshed. Reload it and check the provider before retrying.`); }
    }
    catch (cause) {
      if (reply && (!cause.status || cause.status === 408 || cause.status >= 500)) {
        try { await refresh(); } catch { /* The owner can retry the inbox refresh. */ }
        setError("We could not confirm the reply outcome. Check the inbox and Resend before sending again; your draft is still here if the message is still open.");
      } else setError(cause.message);
    }
    finally { setBusy(false); }
  };
  return <section className="card stack" aria-label="Customer email inbox">
    <h2>Customer email inbox</h2>
    <p className="muted">Incoming mail from your connected Resend address appears here. Review each message and write a reply yourself. A reply is sent once; if the outcome is unknown, check Resend before contacting the customer again.</p>
    <button className="btn" type="button" disabled={busy} onClick={() => act(refresh, "Inbox refreshed")}>Refresh inbox</button>
    {error && <p role="alert" className="auth-error">{error}</p>}{notice && <p className="notice" aria-live="polite">{notice}</p>}
    {messages === null && !error && <p className="muted">Loading customer email…</p>}
    {messages !== null && !messages.length && <p className="muted">No customer email received yet.</p>}
    {(messages ?? []).map((item) => {
      const candidates = leads.filter((lead) => contacts.find((contact) => contact.id === lead.contactId)?.email?.toLowerCase() === item.fromEmail);
      return <article className="card stack" key={item.id}>
        <strong>{item.subject || "(No subject)"}</strong><span>From {item.fromEmail} · {new Date(item.createdAt).toLocaleString()}</span>
        <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{item.content || "(No plain text body)"}</p>
        <label>Linked lead<select value={item.leadId ?? ""} disabled={busy || !candidates.length} onChange={(event) => act(() => api.linkCrmMessage(item.id, { leadId: event.target.value, revision: item.revision }), "Message linked to lead")}><option value="">{candidates.length ? "Choose a lead" : "No matching lead"}</option>{candidates.map((lead) => <option key={lead.id} value={lead.id}>{lead.title}</option>)}</select></label>
        {item.reply ? <p className="muted">Reply {item.reply.status}{item.reply.deliveryStatus ? ` · delivery ${item.reply.deliveryStatus}` : ""}. {item.reply.status === "attempting" ? "Send outcome unknown; check Resend before another reply." : ""}</p> : <form className="stack" onSubmit={(event) => { event.preventDefault(); if (window.confirm(`Send this reply to ${item.fromEmail}?`)) act(() => api.replyCrmMessage(item.id, drafts[item.id] ?? ""), (result) => result.status === "unknown" ? "Send outcome unknown. Check Resend before replying again." : result.status === "failed" ? "Resend rejected the reply. Check the sender connection." : "Resend accepted the reply. Watch delivery status here.", { reply: true }); }}><label>Your reply<textarea required maxLength={4000} rows={5} disabled={busy} value={drafts[item.id] ?? ""} onChange={(event) => setDrafts({ ...drafts, [item.id]: event.target.value })} /></label><button type="button" className="btn" disabled={busy} onClick={() => act(async () => { const result = await api.draftCrmMessage(item.id); setDrafts((current) => ({ ...current, [item.id]: result.text })); }, "AI suggestion ready. Check facts and edit before sending.")}>Suggest reply with AI</button><p className="muted">This sends the customer's message to your configured AI provider when clicked. Review every claim before sending.</p><button className="btn btn-primary" disabled={busy || !(drafts[item.id] ?? "").trim()}>Send reply</button></form>}
      </article>;
    })}
  </section>;
}
