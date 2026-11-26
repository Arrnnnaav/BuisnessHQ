import { useEffect, useState } from "react";
import { api } from "../../services/api.js";

export function MetaAdsWorkspace() {
  const [accounts, setAccounts] = useState([]);
  const [accountId, setAccountId] = useState("");
  const [campaigns, setCampaigns] = useState([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    api.metaAdAccounts().then((result) => {
      if (!active) return;
      const list = result.data ?? [];
      setAccounts(list); setAccountId(list[0]?.id ?? "");
    }).catch((cause) => { if (active) setError(cause.message); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!accountId) return;
    let active = true;
    api.metaCampaigns(accountId).then((result) => { if (active) setCampaigns(result.data ?? []); }).catch((cause) => { if (active) setError(cause.message); });
    return () => { active = false; };
  }, [accountId]);

  const plan = async () => {
    setBusy(true); setError(""); setNotice("");
    try { const result = await api.metaAdsRunTeam({ advertiserId: accountId }); setNotice(result.status === "awaiting_approval" ? `Plan saved for owner review (${result.workflowId}). No campaign was sent to Meta.` : `Planning result: ${result.status}. No campaign was sent to Meta.`); }
    catch (cause) { setError(cause.message); }
    finally { setBusy(false); }
  };

  return <div className="stack">
    <section className="card hero"><p className="eyebrow">META ADS · PLANNING PREVIEW</p><h2>Review account activity and plan campaigns</h2><p className="muted">BusinessOS can read connected Meta ad accounts and campaigns and draft a strategy for review. Campaign creation, budget changes and sending remain disabled.</p>{accountId && <button className="btn" type="button" disabled={busy} onClick={plan}>{busy ? "Preparing plan…" : "Draft strategy for review"}</button>}</section>
    {error && <p className="auth-error" role="alert">{error}</p>}{notice && <p className="notice" role="status">{notice}</p>}
    {accounts.length ? <section className="card"><label>Ad account<select value={accountId} onChange={(event) => setAccountId(event.target.value)}>{accounts.map((item) => <option key={item.id} value={item.id}>{item.name ?? item.id}</option>)}</select></label><h3>Campaigns</h3>{campaigns.length ? <div className="stack">{campaigns.map((item) => <div className="list-row" key={item.id}><div><b>{item.name ?? item.id}</b><div className="muted">{item.id} · {item.objective ?? "Objective unknown"}</div></div><span className="tag">{item.status ?? "unknown"}</span></div>)}</div> : <p className="muted">No campaigns returned for this account.</p>}</section> : <section className="card"><h3>Connect Meta first</h3><p className="muted">A reviewed Meta connection is required before account data or planning is available.</p></section>}
  </div>;
}

export default MetaAdsWorkspace;
