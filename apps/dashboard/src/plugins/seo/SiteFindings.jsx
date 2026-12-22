import { useEffect, useId, useLayoutEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../services/api.js";
import { useDraftReport } from "../../hooks/useUnsavedGuard.js";
import { SEVERITY_TONE, SiteStatusChip, ValidationList } from "../../components/SiteChange/SiteChange.jsx";

// Site audit findings for one tab (SEO, AEO or GEO), grouped by page, with a "Propose fix"
// editor for the finding types a git-site change can fix (spec R7). A proposal only
// creates an approval request in Needs You; nothing is written to the repository here.

export const FIXABLE = new Set(["meta", "jsonld", "faq", "llms_txt", "crawler_policy"]);
const JSON_TYPES = new Set(["meta", "jsonld", "faq", "crawler_policy"]);
// After these, the same finding can be proposed again.
const CLOSED = new Set(["REJECTED", "VALIDATION_FAILED", "ROLLED_BACK", "CANCELLED", "STAGING_WRITE_FAILED"]);

const HINTS = {
  "missing-llms-txt": "Optional for non-Google consumers. Google Search does not use this file for ranking or AI Overviews.",
  "invalid-jsonld": "One JSON object with \"@context\": \"https://schema.org\" and a known @type.",
  "missing-org-schema": "Describe the business (Organization, LocalBusiness) or yourself (Person).",
  "missing-faq-schema": "Only add markup that matches visible questions and answers. Google no longer shows FAQ rich results.",
  "no-answer-first-block": "Answer the question directly for readers; there is no required word count.",
  "missing-article-schema": "Add a BlogPosting with headline, author and datePublished.",
  "ai-crawlers-blocked": "Set each crawler to true (allow) or false (block).",
  "missing-sameas-entities": "Add sameAs links to your official profiles, such as LinkedIn or GitHub.",
  "missing-author-eeat": "Add an author (a Person with a name) to the article schema.",
};

const routeOf = (page) => { try { return new URL(page).pathname || "/"; } catch { return "/"; } };
const slugOf = (page) => routeOf(page).split("/").filter(Boolean).pop()?.replace(/[^a-z0-9-]/gi, "-").toLowerCase() || "home";

// A manifest path may end in a `*` segment; fill it with a name that fits the finding.
function suggestPath(pattern, { code, page }) {
  if (!pattern.includes("*")) return pattern;
  const name = code === "missing-article-schema" || code === "missing-author-eeat" ? `article-${slugOf(page)}`
    : ["missing-org-schema", "missing-sameas-entities", "invalid-jsonld"].includes(code) ? "organization"
      : slugOf(page);
  return pattern.replace("*", name);
}

function template(type, { code, page, siteUrl, details }) {
  const route = routeOf(page); const base = String(siteUrl ?? "").replace(/\/$/, "");
  const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
  if (type === "llms_txt") return `# Your name or business\n\n> One sentence on what you do and who it is for.\n\n## Key pages\n- [Home](${base}/): what visitors find here\n`;
  if (type === "faq") return json({ route, items: (details?.questions?.length ? details.questions : ["Your question?"]).map((q) => ({ q, a: "" })) });
  if (type === "crawler_policy") return json({ default: true, bots: Object.fromEntries((details?.crawlers ?? ["GPTBot", "ClaudeBot", "PerplexityBot"]).map((bot) => [bot, true])) });
  if (type === "meta") return json({ [route]: { title: "", description: "" } });
  if (code === "missing-article-schema" || code === "missing-author-eeat") return json({ "@context": "https://schema.org", "@type": "BlogPosting", headline: "", datePublished: "", author: { "@type": "Person", name: "" } });
  return json({ "@context": "https://schema.org", "@type": "Organization", name: "", url: base || undefined, sameAs: [] });
}

function FixEditor({ opportunity, finding, siteUrl, loadEditable, onProposed, onDirtyChange, editorId }) {
  const fixType = opportunity.fixType ?? finding.fixType;
  const [candidates, setCandidates] = useState(null);
  const [path, setPath] = useState("");
  const [entryType, setEntryType] = useState(fixType);
  const [content, setContent] = useState("");
  const [loadedContent, setLoadedContent] = useState("");
  const showContent = (text) => { setContent(text); setLoadedContent(text); };
  useLayoutEffect(() => { onDirtyChange(content !== loadedContent); }, [content, loadedContent, onDirtyChange]);
  const [fileNote, setFileNote] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [validation, setValidation] = useState(null);
  const context = { code: finding.code, page: finding.url ?? opportunity.page, siteUrl, details: opportunity.evidence?.details };

  useEffect(() => {
    let live = true;
    loadEditable().then((editable) => {
      if (!live) return;
      const matching = (editable ?? []).filter((entry) => entry.type === fixType).map((entry) => suggestPath(entry.path, context));
      setCandidates(matching);
      if (matching[0]) setPath(matching[0]);
      else { setError(new Error(`The site's seo.manifest.json declares no editable ${fixType} file, so this cannot be proposed.`)); showContent(template(fixType, context)); }
    }).catch((cause) => { if (live) { setCandidates([]); setError(cause); } });
    return () => { live = false; };
    // Run once per editor; the finding does not change while it is open.
  }, []);

  const loadFile = async (target) => {
    if (!target) return;
    setLoading(true); setError(null); setValidation(null);
    try {
      const file = await api.siteFile(target);
      setEntryType(file.type ?? fixType);
      if (file.exists) { showContent(file.content ?? ""); setFileNote(`Loaded the current ${target} from the default branch. Edit it below.`); }
      else { showContent(template(file.type ?? fixType, context)); setFileNote(`${target} does not exist yet. Starting from a template.`); }
    } catch (cause) { setError(cause); showContent(template(fixType, context)); setFileNote(""); }
    finally { setLoading(false); }
  };

  useEffect(() => { if (path) loadFile(path); }, [path]);

  const submit = async (event) => {
    event.preventDefault();
    setError(null); setValidation(null);
    if (JSON_TYPES.has(entryType)) {
      try { JSON.parse(content); } catch (cause) { setError(new Error(`This is not valid JSON yet: ${cause.message}`)); return; }
    }
    setBusy(true);
    try {
      const result = await api.gitPropose(opportunity.id, [{ path: path.trim(), type: entryType, content }]);
      setValidation(result.validation);
      onProposed(result);
    } catch (cause) {
      const checks = cause.data?.validation;
      setError(checks ? new Error("This change did not pass its safety checks. Fix the items below and send it again.") : cause);
      setValidation(checks ?? null);
    } finally { setBusy(false); }
  };

  const pathId = `${editorId}-path`; const contentId = `${editorId}-content`; const hintId = `${editorId}-hint`;
  return (
    <form id={editorId} className="fix-editor" onSubmit={submit}>
      <label htmlFor={pathId}>File in your site repository</label>
      <div className="fix-editor-path">
        <input id={pathId} list={`${pathId}-options`} value={path} spellCheck={false}
               onChange={(event) => setPath(event.target.value)} disabled={candidates === null} />
        <datalist id={`${pathId}-options`}>{(candidates ?? []).map((item) => <option key={item} value={item} />)}</datalist>
        <button type="button" className="btn" disabled={!path || loading} onClick={() => loadFile(path)}>
          {loading ? "Loading…" : "Reload file"}
        </button>
      </div>
      {fileNote && <small className="muted">{fileNote}</small>}
      <label htmlFor={contentId}>Proposed content <span className="tag">{entryType}</span></label>
      <textarea id={contentId} className="fix-editor-content" rows={14} spellCheck={entryType === "llms_txt"}
                value={content} onChange={(event) => setContent(event.target.value)} aria-describedby={hintId} />
      <small id={hintId} className="muted">{HINTS[finding.code] ?? "Only the file above changes. Nothing is published until you approve it twice."}</small>
      {error && <p className="auth-error" role="alert">{error.message}</p>}
      <ValidationList validation={validation} onlyFailed={Boolean(validation && !validation.passed)} />
      <div className="approval-actions">
        <button className="btn btn-primary" disabled={busy || loading || !path.trim() || !content.trim()}>
          {busy ? "Checking…" : "Send for approval"}
        </button>
        <small className="muted">Opens nothing yet: the change waits in Needs You.</small>
      </div>
    </form>
  );
}

function FindingRow({ finding, opportunity, experiment, gitConnected, siteUrl, loadEditable, onProposed }) {
  const [open, setOpen] = useState(false);
  const [editorDirty, setEditorDirty] = useState(false);
  useDraftReport(open && editorDirty);
  const editorId = useId();
  const fixable = FIXABLE.has(finding.fixType);
  const canPropose = fixable && opportunity && gitConnected && (!experiment || CLOSED.has(experiment.status));
  return (
    <li className="finding-row">
      <div className="finding-main">
        <div className="finding-title">
          <span className={`tag ${SEVERITY_TONE[finding.severity] ?? ""}`}>{finding.severity}</span>
          <code>{finding.code}</code>
        </div>
        <p>{finding.message}</p>
        {finding.questions?.length > 0 && (
          <ul className="finding-questions">{finding.questions.map((question) => <li key={question}>{question}</li>)}</ul>
        )}
      </div>
      <div className="finding-action">
        {experiment && !CLOSED.has(experiment.status) ? (
          <>
            <SiteStatusChip status={experiment.status} />
            <Link className="btn" to="/needs-you">Review in Needs You</Link>
          </>
        ) : canPropose ? (
          <button type="button" className="btn" aria-expanded={open} aria-controls={editorId} onClick={() => { if (open && editorDirty && !window.confirm("Discard this unsent fix?")) return; setOpen(!open); setEditorDirty(false); }}>
            {open ? "Close" : experiment ? "Propose again" : "Propose fix"}
          </button>
        ) : fixable && !gitConnected ? (
          <small className="muted"><Link to="/connections">Connect the site repository</Link> to fix this.</small>
        ) : fixable && !opportunity ? (
          <small className="muted">Run the audit again to propose a fix.</small>
        ) : (
          <small className="muted">Fix in the site's code</small>
        )}
      </div>
      {open && canPropose && (
        <FixEditor editorId={editorId} opportunity={opportunity} finding={finding} siteUrl={siteUrl} loadEditable={loadEditable}
                   onDirtyChange={setEditorDirty} onProposed={(result) => { setOpen(false); setEditorDirty(false); onProposed(result, finding); }} />
      )}
    </li>
  );
}

// findings: [{ url, severity, code, message, fixType, category }]
export function FindingGroups({ findings, siteOrigin, opportunities, experiments, gitConnected, siteUrl, loadEditable, onProposed }) {
  const groups = new Map();
  for (const finding of findings) {
    const key = finding.url ?? siteOrigin ?? "";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(finding);
  }
  const order = { high: 0, medium: 1, low: 2 };
  const pages = [...groups.entries()].sort(([left], [right]) => (left === siteOrigin ? -1 : right === siteOrigin ? 1 : left.localeCompare(right)));
  return (
    <div className="finding-groups">
      {pages.map(([page, items]) => (
        <section className="card finding-group" key={page} aria-label={`Findings for ${page === siteOrigin ? "the whole site" : page}`}>
          <h3>{page === siteOrigin ? "Whole site" : routeOf(page)} <small className="muted">{page}</small></h3>
          <ul className="finding-list">
            {[...items].sort((left, right) => (order[left.severity] ?? 3) - (order[right.severity] ?? 3)).map((finding, index) => {
              const opportunity = opportunities.find((item) => item.findingCode === finding.code && item.page === finding.url);
              const experiment = opportunity ? [...experiments].reverse().find((item) => item.opportunityId === opportunity.id) : null;
              return (
                <FindingRow key={`${finding.code}-${index}`} finding={finding} opportunity={opportunity} experiment={experiment}
                            gitConnected={gitConnected} siteUrl={siteUrl} loadEditable={loadEditable} onProposed={onProposed} />
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function SiteChangesList({ experiments }) {
  if (!experiments.length) return null;
  return (
    <section className="section">
      <h2>Website changes</h2>
      <div className="card">
        {experiments.map((item) => (
          <div className="list-row" key={item.id}>
            <div>
              <b>{item.findingCode ?? "Change"}</b> <span className="muted">· {routeOf(item.page)}</span>
              <div className="muted">
                {item.prUrl && <a href={item.prUrl} target="_blank" rel="noreferrer noopener">Pull request #{item.prNumber}</a>}
                {item.previewUrl && <> · <a href={item.previewUrl} target="_blank" rel="noreferrer noopener">Preview</a></>}
              </div>
            </div>
            <SiteStatusChip status={item.status} />
          </div>
        ))}
        <div className="list-row"><span className="muted">Approve, preview, publish or roll back in Needs You.</span><Link className="btn" to="/needs-you">Open Needs You</Link></div>
      </div>
    </section>
  );
}
