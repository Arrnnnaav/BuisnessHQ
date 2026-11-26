import { useEffect, useState } from "react";
import { api } from "../../services/api.js";

export function OpenAIAdsWorkspace() {
  const [connection, setConnection] = useState(null);
  const [campaigns, setCampaigns] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const account = await api.openaiAdsConnection();
        if (!active) return;
        setConnection(account);
        if (account.configured) {
          const result = await api.openaiAdsCampaigns();
          if (active) setCampaigns(result.data ?? []);
        }
      } catch (cause) { if (active) setError(cause.message); }
      finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, []);

  return <div className="stack">
    <section className="card hero">
      <p className="eyebrow">OPENAI ADS · ACCOUNT PREVIEW</p>
      <h2>See your ChatGPT ad campaigns</h2>
      <p className="muted">BusinessOS reads the account and campaign list with your account-scoped Advertiser API key. Campaign changes, reports and billing are awaiting provider acceptance.</p>
    </section>
    {loading && <p role="status" className="notice">Loading OpenAI Ads…</p>}
    {error && <p role="alert" className="auth-error">{error}</p>}
    {!loading && !connection?.configured && <section className="card"><h3>Connect your ad account</h3><p className="muted">Add an Advertiser API key in Connections to view campaigns.</p></section>}
    {connection?.configured && <section className="card"><h3>{connection.account?.name ?? "Ad account"}</h3><p className="muted">{connection.account?.id} · {connection.account?.currency ?? "Currency unknown"} · {connection.account?.status ?? "Status unknown"} · Review: {connection.account?.review ?? "unknown"}</p></section>}
    {connection?.configured && <section className="card"><h3>Campaigns</h3>{campaigns.length ? <div className="stack">{campaigns.map((item) => <div className="list-row" key={item.id}><div><b>{item.name ?? item.id}</b><div className="muted">{item.id} · {item.bidding_type ?? "Bid type unknown"}</div></div><span className="tag">{item.status ?? "unknown"}</span></div>)}</div> : <p className="muted">No campaigns returned for this account.</p>}</section>}
  </div>;
}

export default OpenAIAdsWorkspace;
