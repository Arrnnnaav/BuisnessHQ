import { useEffect, useState } from "react";
import { api } from "../../services/api.js";
import { validResults } from "../../plugins/customer-work/ResearchSearch.jsx";
import { researchSource } from "../../plugins/customer-work/research-sources.js";

// One web search. The links appear first; the short answer follows when an AI model is ready.
export function WebSearchResult({ query, onSearched }) {
  const [found, setFound] = useState(null); const [error, setError] = useState(null); const [answer, setAnswer] = useState({ busy: false });
  useEffect(() => {
    let current = true; const update = (setter) => (value) => { if (current) setter(value); };
    const run = async () => {
      let result;
      try { result = await api.askWebSearch(query); if (!validResults(result?.results)) throw new Error("The search response was incomplete. Try again."); }
      catch (cause) { update(setError)(cause); return; } finally { if (current) onSearched(); }
      update(setFound)(result); if (!current || !result.results.length) return;
      update(setAnswer)({ busy: true });
      try { update(setAnswer)({ busy: false, ...(await api.askWebAnswer(query, result.results)) }); }
      catch { update(setAnswer)({ busy: false, failed: true }); }
    };
    // Deferred so React's development double-mount starts one search, not two.
    const timer = setTimeout(run, 0);
    return () => { current = false; clearTimeout(timer); };
  }, [query]);
  if (error) return <div className="auth-error" role="alert"><p>{error.message}</p>{error.status === 503 && <p>Web search uses the free Agent Reach tool, installed separately. <a href={researchSource("agent-reach").setupUrl} target="_blank" rel="noreferrer">Setup guide</a></p>}</div>;
  if (!found) return <p className="notice" role="status">Searching the web…</p>;
  if (!found.results.length) return <p className="notice" role="status">Nothing useful was found. Try different words.</p>;
  return <article className="card web-answer"><h2>From the web</h2>
    {found.auditWarning && <p className="auth-error" role="alert">{found.auditWarning}</p>}
    <div aria-live="polite">{answer.busy ? <p className="muted">Reading the results…</p> : answer.text ? <><p className="answer-text">{answer.text}</p><small className="muted">{answer.provider === "built-in" ? "This computer" : answer.provider} · {answer.model} · Written from the short extracts below and can be wrong. Open the source before you rely on it.</small></> : <p className="muted">{answer.failed ? "The AI could not write a summary. The sources are below." : "Download the free AI under AI & Connections to get a short summary here."}</p>}</div>
    <h3>Sources</h3><ol>{found.results.map((item) => <li key={item.url}><a href={item.url} target="_blank" rel="noreferrer">{item.title}</a> <small className="muted">{new URL(item.url).hostname}</small><p>{item.snippet.length > 220 ? `${item.snippet.slice(0, 220)}…` : item.snippet}</p></li>)}</ol>
  </article>;
}
