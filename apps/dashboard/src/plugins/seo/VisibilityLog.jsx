import { useEffect, useState } from "react";
import { api } from "../../services/api.js";
import { useDraftReport } from "../../hooks/useUnsavedGuard.js";

const initial = () => ({ prompt: "", engine: "", locale: "", context: "", checkedAt: new Date().toISOString(), brandMentioned: "unknown", answerCorrect: "unknown", citations: "", sourceUrl: "", evidence: "" });
const measured = (value) => value === "unknown" ? null : value === "yes";
const label = (value) => value == null ? "Unknown" : value ? "Yes" : "No";

export function VisibilityLog() {
  const [data, setData] = useState(null), [form, setForm] = useState(initial);
  const [error, setError] = useState(null), [busy, setBusy] = useState(false), [notice, setNotice] = useState("");
  const [stale, setStale] = useState(true);
  const blank = initial();
  useDraftReport(Object.keys(blank).some((key) => key !== "checkedAt" && form[key] !== blank[key]));
  const reload = async () => {
    try {
      const result = await api.visibility();
      if (!Array.isArray(result?.records) || !Array.isArray(result.prompts) || !Array.isArray(result.comparisons) || result.records.some((item) => !item || typeof item.checkedAt !== "string" || !Array.isArray(item.citations)) || result.prompts.some((item) => !item || typeof item.id !== "string") || result.comparisons.some((item) => !item?.latest || !Array.isArray(item.latest.citations)) || (result.report && (!result.report.current || !Array.isArray(result.report.matched)))) throw new Error("Visibility data was incomplete. Retry before continuing.");
      setData(result); setStale(false);
    } catch (cause) { setStale(true); throw cause; }
  };
  const retry = async () => { setBusy(true); setError(null); try { await reload(); } catch (cause) { setError(cause.message); } finally { setBusy(false); } };
  const savedNotice = (message, result) => `${message}${result?.auditWarning ? ` ${result.auditWarning}` : ""}`;
  const uncertain = async (cause) => {
    if (cause.status && cause.status !== 408 && cause.status < 500) { setError(cause.message); return; }
    try { await reload(); setError("The result could not be confirmed. Check the refreshed observations and questions before retrying."); }
    catch { setError("The result could not be confirmed or refreshed. Reload and check your observations and questions before retrying."); }
  };
  useEffect(() => { reload().catch((cause) => setError(cause.message)); }, []);
  const field = (key) => ({ value: form[key], onChange: (event) => setForm({ ...form, [key]: event.target.value }) });
  const savePrompt = async () => {
    setBusy(true); setError(null); setNotice("");
    try {
      const result = await api.saveVisibilityPrompt({ prompt: form.prompt, engine: form.engine, locale: form.locale, context: form.context });
      if (!result?.id) throw new Error("Incomplete save response");
      const message = savedNotice("Buyer question saved for repeat checks.", result);
      try { await reload(); setNotice(message); } catch { setNotice(`${message} Reload to see the updated list.`); }
    } catch (cause) { await uncertain(cause); } finally { setBusy(false); }
  };
  const removePrompt = async (id) => {
    if (!window.confirm("Remove this saved buyer question? Recorded observations will remain.")) return;
    setBusy(true); setError(null); setNotice("");
    try { const result = await api.deleteVisibilityPrompt(id); if (result?.deleted !== true) throw new Error("Incomplete delete response"); const message = savedNotice("Saved question removed.", result); try { await reload(); setNotice(message); } catch { setNotice(`${message} Reload to see the updated list.`); } }
    catch (cause) { await uncertain(cause); } finally { setBusy(false); }
  };
  const save = async (event) => {
    event.preventDefault(); setBusy(true); setError(null); setNotice("");
    try {
      const result = await api.recordVisibility({ ...form, citations: form.citations.split(/\r?\n/).map((url) => url.trim()).filter(Boolean), brandMentioned: measured(form.brandMentioned), answerCorrect: measured(form.answerCorrect) });
      if (!result?.id) throw new Error("Incomplete save response");
      const message = savedNotice("Observation saved as your recorded evidence.", result);
      setForm(initial()); setNotice(message);
      try { await reload(); } catch { setNotice(`${message} Reload the page to refresh comparisons.`); }
    } catch (cause) { await uncertain(cause); } finally { setBusy(false); }
  };
  const remove = async (id) => {
    if (!window.confirm("Delete this recorded observation?")) return;
    setBusy(true); setError(null); setNotice("");
    try { const result = await api.deleteVisibility(id); if (result?.deleted !== true) throw new Error("Incomplete delete response"); const message = savedNotice("Observation deleted.", result); try { await reload(); setNotice(message); } catch { setNotice(`${message} Reload the page to refresh comparisons.`); } }
    catch (cause) { await uncertain(cause); } finally { setBusy(false); }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), ...data }, null, 2)], { type: "application/json" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = "visibility-observations.json"; anchor.click(); URL.revokeObjectURL(url);
  };
  return <section className="card section" aria-labelledby="visibility-heading">
    <h2 id="visibility-heading">Search and AI observations</h2>
    <p className="muted">Repeat the same buyer question, engine, locale and session context to compare observations. These are owner-recorded results. Technical scores do not measure citations or rankings.</p>
    {error && <p className="auth-error" role="alert">{error}</p>}
    {notice && <p className="notice" role="status">{notice}</p>}
    {stale && <div><p className="muted">Visibility data may be out of date. Refresh it before making changes.</p><button type="button" className="btn" disabled={busy} onClick={retry}>Retry visibility data</button></div>}
    {data && <section className="section" aria-labelledby="visibility-watchlist-heading">
      <h3 id="visibility-watchlist-heading">Saved buyer questions</h3>
      <p className="muted">Use the same question and context each time. Saving a question does not run a provider check.</p>
      {data.prompts.length === 0 && <p>No questions saved yet.</p>}
      {data.prompts.map((item) => <article className="section" key={item.id}>
        <strong>{item.prompt}</strong><p className="muted">{item.engine} · {item.locale} · {item.context}</p>
        <button type="button" className="btn" disabled={busy} onClick={() => setForm({ ...initial(), prompt: item.prompt, engine: item.engine, locale: item.locale, context: item.context })}>Use question</button>{" "}
        <button type="button" className="btn" disabled={busy || stale} onClick={() => removePrompt(item.id)}>Remove saved question</button>
      </article>)}
    </section>}
    <form onSubmit={save} className="form-grid profile-form">
      <label>Buyer question<textarea required maxLength={1000} {...field("prompt")} /></label>
      <label>Engine<input required maxLength={100} placeholder="For example: ChatGPT Search" {...field("engine")} /></label>
      <label>Locale and location<input required maxLength={100} placeholder="For example: en-IN, Pune" {...field("locale")} /></label>
      <label>Model and session context<input required maxLength={200} placeholder="Model/version, web or API, signed in or out" {...field("context")} /></label>
      <label>Measured at (ISO timestamp with timezone)<input required maxLength={50} {...field("checkedAt")} /></label>
      <label>Brand mentioned<select {...field("brandMentioned")}><option value="unknown">Unknown</option><option value="yes">Yes</option><option value="no">No</option></select></label>
      <label>Answer correct against verified business facts<select {...field("answerCorrect")}><option value="unknown">Unknown</option><option value="yes">Yes</option><option value="no">No</option></select></label>
      <label>Cited URLs (one per line)<textarea {...field("citations")} /></label>
      <label>Result or evidence URL (optional)<input type="url" maxLength={2000} {...field("sourceUrl")} /></label>
      <label>Answer excerpt and evidence notes<textarea required maxLength={5000} {...field("evidence")} /></label>
      <p className="muted">Keep credentials and private customer details out of evidence. Unknown means unmeasured. Citations are recorded observations, not independently verified by this form.</p>
      <button type="button" className="btn" disabled={busy || stale || !form.prompt.trim() || !form.engine.trim() || !form.locale.trim() || !form.context.trim()} onClick={savePrompt}>Save question for repeat checks</button>
      <button className="btn btn-primary" disabled={busy || stale}>{busy ? "Saving…" : "Record observation"}</button>
    </form>
    {data && <>
      <p>{data.records.length} recorded observation{data.records.length === 1 ? "" : "s"} · {data.comparisons.length} tracked question context{data.comparisons.length === 1 ? "" : "s"}</p>
      <button className="btn" onClick={download}>Export observations</button>
      {data.report && <section className="section" aria-labelledby="visibility-report-heading">
        <h3 id="visibility-report-heading">Last 7 days of recorded answers</h3>
        <p>{data.report.current.questions} distinct question contexts checked · {data.report.current.mentioned} mentioned · {data.report.current.notMentioned} not mentioned · {data.report.current.mentionUnknown} unknown</p>
        <p>{data.report.current.correct} answers marked correct · {data.report.current.incorrect} marked incorrect · {data.report.current.correctnessUnknown} unknown · {data.report.current.recordedCitations} recorded citation URLs</p>
        <p className="muted">Compared with the previous 7 days: {data.report.matched.length} identical question, engine, locale and session contexts. This is a summary of owner-recorded samples, not provider-wide share of voice or proof that a site change caused a result.</p>
        {data.report.matched.filter((item) => item.mentionChange !== null).map((item) => <p key={`${item.prompt}:${item.engine}:${item.locale}:${item.context}`}>{item.prompt} · {item.engine}: {item.mentionChange > 0 ? "Mention appeared" : item.mentionChange < 0 ? "Mention disappeared" : "Mention state unchanged"}</p>)}
      </section>}
      {data.comparisons.map((group) => <article className="section" key={group.comparisonKey}>
        <h3>{group.prompt}</h3><p className="muted">{group.engine} · {group.locale} · {group.context} · {group.samples} sample{group.samples === 1 ? "" : "s"}</p>
        <p>Latest brand mention: {label(group.latest.brandMentioned)} · Answer correct: {label(group.latest.answerCorrect)} · {group.latest.citations.length} recorded citations</p>
        <p className="muted">{group.previous ? `Previous brand mention: ${label(group.previous.brandMentioned)} on ${new Date(group.previous.checkedAt).toLocaleString()}` : "No previous comparable observation"}. No causal improvement claim is inferred.</p>
      </article>)}
      {[...data.records].sort((a, b) => b.checkedAt.localeCompare(a.checkedAt)).map((record) => <details key={record.id}>
        <summary>{record.prompt} · {record.engine} · {new Date(record.checkedAt).toLocaleString()}</summary>
        <p>{record.evidence}</p>
        {record.sourceUrl && <p><a href={record.sourceUrl} target="_blank" rel="noreferrer">Recorded source</a></p>}
        <ul>{record.citations.map((url) => <li key={url}><a href={url} target="_blank" rel="noreferrer">{url}</a></li>)}</ul>
        <button className="btn" disabled={busy || stale} onClick={() => remove(record.id)}>Delete observation</button>
      </details>)}
    </>}
  </section>;
}
