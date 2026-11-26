import { useEffect, useState } from "react";
import { api } from "../../services/api.js";

export function PointAIGuidePage() {
  const [playbooks, setPlaybooks] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      api.setupPlaybooks().then((items) => Promise.all(items.map(async ({ id }) => ({ id, ...await api.setupPlaybook(id) })))),
      api.pointaiExternalSessions(),
    ]).then(([books, current]) => { if (active) { setPlaybooks(books); setSessions(current); } })
      .catch((cause) => { if (active) setError(cause.message); });
    return () => { active = false; };
  }, []);

  const act = async (operation) => {
    setBusy(true); setError("");
    try { await operation(); setSessions(await api.pointaiExternalSessions()); }
    catch (cause) { setError(cause.message); }
    finally { setBusy(false); }
  };

  return <div className="stack">
    <section className="card hero">
      <p className="eyebrow">POINTAI</p><h2>Connect your business tools</h2>
      <p className="muted">Follow a setup checklist here and open the provider in another tab. Complete each step yourself, then return to mark it done.</p>
      <p className="muted">External page highlighting needs a browser bridge that is still in development. Keep passwords and keys in the connection form.</p>
    </section>
    {error && <p className="notice" role="alert">{error}</p>}
    {!playbooks && !error && <p role="status">Loading setup guides…</p>}
    <div className="grid two">
      {(playbooks ?? []).filter((book) => book.url).map((book) => <section className="card" key={book.id}>
        <h3>{book.title}</h3><p className="muted">{book.steps.length} steps · {book.host}</p>
        <button type="button" className="btn primary" disabled={busy} onClick={() => act(() => api.pointaiExternalStart({ playbookId: book.id }))}>Start guide</button>
      </section>)}
    </div>
    <section className="card"><h3>Your setup sessions</h3>
      {!sessions.length && <p className="muted">Start a guide to track your setup here.</p>}
      {sessions.map((session) => {
        const book = playbooks?.find((item) => item.id === session.playbookId);
        const step = book?.steps[session.step];
        return <div className="card stack" key={session.id}>
          <h4>{book?.title ?? session.playbook.title}</h4>
          {session.status === "completed" ? <p className="muted">Checklist completed. Check the connection in AI &amp; Connections.</p> : <>
            <p>{step?.instruction ?? "Loading step…"}</p>
            <p className="muted">Step {session.step + 1} of {session.playbook.stepCount}</p>
            <div className="actions">
              <a className="btn secondary" href={session.url} target="_blank" rel="noopener noreferrer">Open provider</a>
              <button type="button" className="btn primary" disabled={busy || !book} onClick={() => act(() => api.pointaiExternalAdvance(session.id))}>I completed this step</button>
            </div>
          </>}
        </div>;
      })}
    </section>
  </div>;
}

export default PointAIGuidePage;
