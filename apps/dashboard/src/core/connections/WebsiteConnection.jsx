import { useCallback, useEffect, useId, useState } from "react";
import { api } from "../../services/api.js";

// Website connection (spec R7). Connects the GitHub repository of a UIBuilder site so
// BusinessOS can propose SEO/AEO/GEO fixes as pull requests. The access token is sent once
// to the local vault and is never shown again: the field is cleared after every submit and
// the server only ever reports whether a token is stored.

const REPO_PATTERN = /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?(?:\.git)?\/?$/;

function Health({ health }) {
  if (!health) return null;
  return (
    <div className="site-health">
      <div className="list-row">
        <span>Repository</span>
        <span><code>{health.repo}</code>{health.private != null && <span className="muted"> · {health.private ? "private" : "public"}</span>}</span>
      </div>
      <div className="list-row">
        <span>Default branch</span>
        <span>
          <code>{health.defaultBranch}</code>
          {health.repoDefaultBranch && health.repoDefaultBranch !== health.defaultBranch && (
            <span className="muted"> · the repository default is {health.repoDefaultBranch}</span>
          )}
        </span>
      </div>
      <div className="list-row">
        <span>Can open pull requests</span>
        <span className={`tag ${health.canPush === true ? "green" : health.canPush === false ? "danger" : "warning"}`}>
          {health.canPush === true ? "Yes" : health.canPush === false ? "No: token needs Contents and Pull requests write" : "Unknown"}
        </span>
      </div>
      <div className="list-row">
        <span>seo.manifest.json</span>
        <span className={`tag ${health.manifestPresent ? "green" : "danger"}`}>
          {health.manifestPresent ? "Found" : health.manifestError?.message ?? "Missing"}
        </span>
      </div>
      {health.editable?.length > 0 && (
        <div className="site-editable">
          <p className="nav-section-label">Files BusinessOS may propose changes to</p>
          <ul>
            {health.editable.map((entry) => (
              <li key={entry.path}><code>{entry.path}</code> <span className="tag">{entry.type}</span></li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function WebsiteConnection() {
  const formId = useId();
  const [sites, setSites] = useState(null);
  const [form, setForm] = useState({ repoUrl: "", defaultBranch: "main", siteUrl: "", token: "" });
  const [health, setHealth] = useState(null);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [status, setStatus] = useState("");

  const git = sites?.find((item) => item.kind === "git_site") ?? null;

  const reload = useCallback(async () => {
    try {
      const list = await api.sites(); setSites(list);
      const connected = list.find((item) => item.kind === "git_site");
      if (connected) setForm((current) => ({ ...current, repoUrl: current.repoUrl || `https://github.com/${connected.owner}/${connected.repo}`, defaultBranch: connected.defaultBranch || current.defaultBranch, siteUrl: current.siteUrl || connected.siteUrl || "" }));
    } catch (cause) { setError(cause.message); setSites([]); }
  }, []);

  useEffect(() => { reload(); }, [reload]);

  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));

  const submit = async (event) => {
    event.preventDefault();
    setError(null); setStatus("");
    const repoUrl = form.repoUrl.trim(); const siteUrl = form.siteUrl.trim(); const token = form.token.trim();
    if (!REPO_PATTERN.test(repoUrl)) { setError("Use the repository address, like https://github.com/your-name/your-site."); return; }
    if (!/^https:\/\/[^\s/]+/.test(siteUrl)) { setError("The live site address must start with https://"); return; }
    if (!token) { setError("Paste the fine-grained access token."); return; }
    setBusy("connect"); setStatus("Checking the repository…");
    try {
      const result = await api.connectSite({ repoUrl, defaultBranch: form.defaultBranch.trim() || "main", siteUrl, token });
      setHealth(result.health); setStatus(`Connected ${result.owner}/${result.repo}.`);
      await reload();
    } catch (cause) {
      setHealth(cause.data?.health ?? null); setError(cause.message); setStatus("");
    } finally {
      // The token never stays in the page, whether or not the connection worked.
      setForm((current) => ({ ...current, token: "" }));
      setBusy(null);
    }
  };

  const check = async () => {
    setBusy("check"); setError(null); setStatus("Checking the connection…");
    try { setHealth(await api.siteHealth()); setStatus("Connection checked."); }
    catch (cause) { setError(cause.message); setStatus(""); }
    finally { setBusy(null); }
  };

  return (
    <section className="card website-connection" aria-labelledby={`${formId}-title`}>
      <div className="approval-head">
        <div>
          <h2 id={`${formId}-title`}>Website repository</h2>
          <p className="muted">
            For sites built by UIBuilder. BusinessOS proposes SEO, AEO and GEO fixes as pull requests,
            and nothing goes live until you approve publishing it.
          </p>
        </div>
        {sites && <span className={`tag ${git ? "green" : "warning"}`}>{git ? "Connected" : "Not connected"}</span>}
      </div>

      {git && (
        <div className="site-connected">
          <div className="list-row"><span>Repository</span><a href={`https://github.com/${git.owner}/${git.repo}`} target="_blank" rel="noreferrer noopener">{git.owner}/{git.repo}</a></div>
          <div className="list-row"><span>Branch</span><code>{git.defaultBranch}</code></div>
          <div className="list-row"><span>Live site</span><a href={git.siteUrl} target="_blank" rel="noreferrer noopener">{git.siteUrl}</a></div>
          <div className="list-row"><span>Access token</span><span className="muted">{git.tokenConfigured ? "Stored in the encrypted vault, never shown" : "Missing"}</span></div>
          <p className="muted">To keep a separate copy of site files, open the repository and choose Code → Download ZIP in GitHub.</p>
          <div><button type="button" className="btn" disabled={busy !== null} onClick={check}>{busy === "check" ? "Checking…" : "Check connection"}</button></div>
        </div>
      )}

      <form className="form-grid profile-form site-form" onSubmit={submit} autoComplete="off" noValidate>
        <label htmlFor={`${formId}-repo`}>Repository address
          <input id={`${formId}-repo`} type="url" inputMode="url" placeholder="https://github.com/your-name/your-site" value={form.repoUrl} onChange={set("repoUrl")} required />
        </label>
        <label htmlFor={`${formId}-branch`}>Default branch
          <input id={`${formId}-branch`} value={form.defaultBranch} onChange={set("defaultBranch")} placeholder="main" />
        </label>
        <label htmlFor={`${formId}-site`}>Live site address
          <input id={`${formId}-site`} type="url" inputMode="url" placeholder="https://example.com" value={form.siteUrl} onChange={set("siteUrl")} required />
        </label>
        <label htmlFor={`${formId}-token`}>{git ? "New access token (replaces the stored one)" : "Fine-grained access token"}
          <input id={`${formId}-token`} type="password" autoComplete="new-password" spellCheck={false} value={form.token} onChange={set("token")} aria-describedby={`${formId}-help`} required />
        </label>
        <div className="site-form-actions">
          <button className="btn btn-primary" disabled={busy !== null}>{busy === "connect" ? "Connecting…" : git ? "Update connection" : "Connect website"}</button>
        </div>
      </form>

      <details className="site-help" id={`${formId}-help`}>
        <summary>How to create the access token</summary>
        <ol>
          <li>On GitHub, open Settings → Developer settings → Personal access tokens → Fine-grained tokens, then choose Generate new token.</li>
          <li>Under Repository access, choose Only select repositories and pick this site's repository only.</li>
          <li>Under Repository permissions, set Contents and Pull requests to Read and write. Leave everything else as No access.</li>
          <li>Set an expiry date, generate the token and paste it above. BusinessOS keeps it in the local encrypted vault and never shows it again.</li>
        </ol>
      </details>

      <p className="visually-hidden" aria-live="polite">{status}</p>
      {status && !error && <p className="notice" aria-hidden="true">{status}</p>}
      {error && <p className="auth-error" role="alert">{error}</p>}
      <Health health={health} />
    </section>
  );
}
