import { api } from "../../services/api.js";
import { researchSource } from "./research-sources.js";

const agentReach = researchSource("agent-reach");

export function validResults(results) {
  return Array.isArray(results) && results.length <= 5 && results.every((item) => {
    if (!item || typeof item.title !== "string" || typeof item.snippet !== "string" || typeof item.url !== "string") return false;
    try { const url = new URL(item.url); return url.protocol === "https:" && !url.username && !url.password; }
    catch { return false; }
  });
}

export function ResearchSearch({ onChoose, state, setState }) {
  const { query, results, error, warning, busy } = state;
  const search = async (event) => {
    event.preventDefault();
    if (busy) return;
    setState((current) => ({ ...current, busy: true, error: "", warning: "", results: null }));
    try { const result = await api.searchResearch(query); if (!validResults(result?.results)) throw new Error("The search response was incomplete. Try again."); setState((current) => ({ ...current, results: result.results, warning: typeof result.auditWarning === "string" ? result.auditWarning : "" })); }
    catch (cause) { setState((current) => ({ ...current, error: cause.message })); }
    finally { setState((current) => ({ ...current, busy: false })); }
  };
  return <details><summary>Search public sources with Agent Reach</summary><p className="muted">This optional search requires Agent Reach to be installed separately on this computer. Its <a href={agentReach.setupUrl} target="_blank" rel="noreferrer">official setup guide</a> is written for a technical helper or AI assistant. After setup, restart BusinessOS. The publisher warns that the similarly named PyPI package is a different project; use the official guide. You can also search in your browser and enter a source link yourself below.</p><p className="muted">Your search text is sent to an external web search provider. Results are unverified pages, not confirmed prospects; open and review the source before saving.</p>
    <form className="stack" onSubmit={search}><label>Search terms<input value={query} onChange={(event) => { const value = event.target.value; setState((current) => ({ ...current, query: value, results: null, error: "", warning: "" })); }} maxLength={200} required disabled={busy} placeholder="e.g. local restaurants in Jaipur" /></label><button className="btn" disabled={busy}>{busy ? "Searching…" : "Search"}</button></form>
    {error && <p role="alert" className="auth-error">{error}</p>}
    {warning && <p role="alert" className="auth-error">{warning}</p>}
    {results && (results.length ? <ul>{results.map((item) => <li key={item.url}><a href={item.url} target="_blank" rel="noreferrer">{item.title}</a><p>{item.snippet}</p><button type="button" className="btn" onClick={() => onChoose(item.url)}>Use this source</button></li>)}</ul> : <p role="status">No usable results were returned. Try different search terms.</p>)}
  </details>;
}
