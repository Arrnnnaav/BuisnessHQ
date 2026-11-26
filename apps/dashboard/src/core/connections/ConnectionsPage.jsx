import { useEffect, useState } from "react";
import { api } from "../../services/api.js";
import { WebsiteConnection } from "./WebsiteConnection.jsx";

const AI_PROVIDERS = { gemini: "Gemini", nvidia: "NVIDIA", openrouter: "OpenRouter", openai: "OpenAI API" };
const AI_MODES = { private: "Local only", balanced: "Local first, cloud when unavailable", quality: "Prefer configured cloud", economical: "Prefer local, then OpenRouter", openai: "Use my OpenAI API key" };

export function ConnectionsPage() {
  const [state, setState] = useState(null);
  const [provider, setProvider] = useState("gemini");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [adsConnection, setAdsConnection] = useState(null);
  const [adsKey, setAdsKey] = useState("");
  const [jevKey, setJevKey] = useState("");
  useEffect(() => { api.state().then(setState).catch((cause) => setError(cause.message)); api.openaiAdsConnection().then(setAdsConnection).catch((cause) => setError(cause.message)); }, []);

  const saveKey = async (event) => {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      await api.connectAi(provider, secret);
      setSecret(""); setState(await api.state());
      setNotice(`${AI_PROVIDERS[provider]} key saved. BusinessOS will use it only for that provider.`);
    } catch (cause) { setError(cause.message); }
    finally { setBusy(false); }
  };
  const saveMode = async (event) => {
    const mode = event.target.value; setBusy(true); setError(""); setNotice("");
    try { await api.updateProfile({ aiMode: mode }); setState(await api.state()); setNotice("AI routing preference saved."); }
    catch (cause) { setError(cause.message); }
    finally { setBusy(false); }
  };
  const removeKey = async (id) => {
    setBusy(true); setError(""); setNotice("");
    try { await api.disconnectAi(id); setState(await api.state()); setNotice(`${id === "typesafe" ? "TypeSafe" : AI_PROVIDERS[id]} key removed.`); }
    catch (cause) { setError(cause.message); }
    finally { setBusy(false); }
  };
  const connectAds = async (event) => {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try { setAdsConnection(await api.connectOpenaiAds(adsKey)); setAdsKey(""); setNotice("OpenAI Ads account verified and key saved."); }
    catch (cause) { setError(cause.message); }
    finally { setBusy(false); }
  };
  const disconnectAds = async () => {
    setBusy(true); setError(""); setNotice("");
    try { setAdsConnection(await api.disconnectOpenaiAds()); setNotice("OpenAI Ads key removed."); }
    catch (cause) { setError(cause.message); }
    finally { setBusy(false); }
  };
  const connectJev = async (event) => {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try { await api.connectAi("typesafe", jevKey); setJevKey(""); setState(await api.state()); setNotice("TypeSafe key saved. Open CRM → Leads to run Jev ranking."); }
    catch (cause) { setError(cause.message); }
    finally { setBusy(false); }
  };

  if (!state) return <p className="notice" role={error ? "alert" : "status"}>{error || "Loading connections…"}</p>;
  const connected = Object.fromEntries((state.integrations ?? []).map((item) => [item.provider, item.configured]));
  return <div className="stack">
    <section className="card">
      <h2>AI providers</h2>
      <p className="muted">Choose where BusinessOS sends AI requests. Local only keeps prompts on your Ollama service. Cloud modes send the prompt and relevant company context to the selected provider.</p>
      <p className="muted">To use your own OpenAI funding, create a project API key in your OpenAI API account, fund that account, save its key here, then select “Use my OpenAI API key.” API billing is separate from a ChatGPT subscription. ChatGPT account sign-in and plan sharing are not connected yet.</p>
      <div className="list-row"><div><b>Local AI (Ollama)</b><div className="muted">{state.aiStatus?.ollama?.available ? "Service reachable" : "Service not reachable"}</div></div><span className={`tag ${state.aiStatus?.ollama?.available ? "green" : "warning"}`}>{state.aiStatus?.ollama?.available ? "Available" : "Unavailable"}</span></div>
      {Object.entries(AI_PROVIDERS).map(([id, label]) => <div className="list-row ai-provider-row" key={id}><div><b>{label}</b><div className="muted">Separate encrypted key; never shared with another provider.</div></div><span className={`tag ${connected[id] ? "green" : "warning"}`}>{connected[id] ? "Key saved" : "No key"}</span>{connected[id] && <button type="button" className="btn" disabled={busy} onClick={() => removeKey(id)}>Remove {label} key</button>}</div>)}
      <label className="ai-mode-control">AI routing preference<select value={state.profile.aiMode ?? "balanced"} onChange={saveMode} disabled={busy}>{Object.entries(AI_MODES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      <p className="muted">Current route: {state.modelRoute?.provider} · {state.modelRoute?.ready ? "ready" : "needs setup"}. {state.modelRoute?.fallbackProvider ? `If local AI fails, this mode may use ${AI_PROVIDERS[state.modelRoute.fallbackProvider]}.` : "No automatic cloud fallback is selected."}</p>
      <form className="form-grid profile-form" onSubmit={saveKey}>
        <label>Provider<select value={provider} onChange={(event) => setProvider(event.target.value)} disabled={busy}>{Object.entries(AI_PROVIDERS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <label>Provider API key<input type="password" autoComplete="off" value={secret} onChange={(event) => setSecret(event.target.value)} required disabled={busy} /></label>
        <button className="btn btn-primary" disabled={busy}>{busy ? "Saving…" : `Save ${AI_PROVIDERS[provider]} key`}</button>
      </form>
      {error && <p className="auth-error" role="alert">{error}</p>}
      {notice && <p className="notice" role="status">{notice}</p>}
    </section>
    <section className="card stack">
      <h2>TypeSafe Jev for lead ranking</h2>
      <p className="muted">Jev ranks open CRM leads when you click “Rank leads” in CRM. It receives your industry, active service names, and each lead’s title and details. Contact names, email addresses and phone numbers are not sent as separate fields. Free-text lead details may contain information you entered. Jev does not write marketing copy or contact leads.</p>
      <p className="muted">Sign in at <a href="https://console.typesafe.ai/" target="_blank" rel="noreferrer">TypeSafe Console</a>, create an API key in your account, and paste it below. TypeSafe bills your account for API use; saving a key makes no request.</p>
      {connected.typesafe ? <div className="list-row"><strong>TypeSafe key saved</strong><button type="button" className="btn" disabled={busy} onClick={() => removeKey("typesafe")}>Remove key</button></div> : <form className="form-grid profile-form" onSubmit={connectJev}><label>TypeSafe API key<input type="password" autoComplete="off" value={jevKey} onChange={(event) => setJevKey(event.target.value)} required disabled={busy} /></label><button className="btn btn-primary" disabled={busy}>Save Jev key</button></form>}
    </section>
    <section className="card">
      <h2>OpenAI Ads</h2>
      <p className="muted">Connect a separate Advertiser API key from your OpenAI Ads account. The account and campaign list are read only; campaign creation and spending remain unavailable.</p>
      {adsConnection?.configured ? <div className="list-row"><div><b>{adsConnection.account?.name ?? "Connected ad account"}</b><div className="muted">{adsConnection.account?.id} · {adsConnection.account?.currency ?? "Currency unknown"} · {adsConnection.account?.status ?? "Status unknown"}</div></div><button className="btn" type="button" disabled={busy} onClick={disconnectAds}>Remove Ads key</button></div> : <form className="form-grid profile-form" onSubmit={connectAds}><label>Advertiser API key<input type="password" autoComplete="off" value={adsKey} onChange={(event) => setAdsKey(event.target.value)} required disabled={busy} /></label><button className="btn btn-primary" disabled={busy}>Verify and connect</button></form>}
    </section>
    <WebsiteConnection />
    <p className="notice">Provider keys stay in the encrypted server vault. Other external accounts use separate connections.</p>
  </div>;
}
