import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../services/api.js";
import { FindingGroups, SiteChangesList } from "./SiteFindings.jsx";
import { siteStatusLabel } from "../../components/SiteChange/SiteChange.jsx";
import { VisibilityLog } from "./VisibilityLog.jsx";
import { DraftScope, useDraftScope } from "../../hooks/useUnsavedGuard.js";

// The SEO workspace (plan section 100). Every step is evidence-first: nothing is proposed
// without Search Console data and a real crawl behind it, and nothing reaches the live
// site without the owner approving the exact wording.
//
// Shown as steps because each one genuinely gates the next — the server refuses
// out-of-order calls, so the screen says why a step is not available yet rather than
// letting the owner click into an error message.

function Step({ index, title, blurb, done, blocked, blockedReason, children }) {
  return (
    <section className={`seo-step ${done ? "seo-step-done" : ""} ${blocked ? "seo-step-blocked" : ""}`}>
      <div className="seo-step-mark">{done ? "✓" : index}</div>
      <div className="seo-step-body">
        <h3>{title}</h3>
        <p className="muted">{blurb}</p>
        {blocked ? <p className="notice">{blockedReason}</p> : children}
      </div>
    </section>
  );
}

const fmt = (value, digits = 0) => (typeof value === "number" ? value.toFixed(digits) : "—");

// The Search Console + WordPress staging pipeline, unchanged; shown under the SEO tab.
function SearchConsoleSteps() {
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null);
  const [notice, setNotice] = useState(null);

  const reload = useCallback(async () => {
    try { setState(await api.state()); setError(null); }
    catch (cause) { setError(cause); }
  }, []);

  useEffect(() => { reload(); }, [reload]);

  const run = async (name, action) => {
    setBusy(name); setError(null); setNotice(null);
    try {
      const result = await action();
      await reload();
      return result;
    } catch (cause) { setError(cause); return null; }
    finally { setBusy(null); }
  };

  if (!state) return <p className="notice">Loading…</p>;

  const audit = state.seoAudits?.[0] ?? null;
  const evidence = state.searchConsoleImports?.[0] ?? null;
  const opportunities = state.seoOpportunities ?? [];
  const experiments = state.seoExperiments ?? [];
  const website = state.profile?.website;

  return (
    <div className="seo-workspace">
      {error && <p className="auth-error" role="alert">{error.message}</p>}
      {notice && <p className="notice">{notice}</p>}

      <Step
        index={1}
        title="Crawl your public website"
        blurb="Reads your pages the way a search engine sees them. Nothing is changed."
        done={Boolean(audit)}
        blocked={!website}
        blockedReason={<>Add your website address to the <Link to="/business-profile">Business Profile</Link> first.</>}
      >
        {audit && (
          <p className="muted">
            {audit.pagesAudited} pages · average score {fmt(audit.averageScore)}
          </p>
        )}
        <button className="btn btn-primary" disabled={busy === "audit"}
                onClick={() => run("audit", () => api.seoAudit({}))}>
          {busy === "audit" ? "Crawling…" : audit ? "Crawl again" : "Crawl my site"}
        </button>
      </Step>

      <Step
        index={2}
        title="Add Search Console evidence"
        blurb="Real search data decides what is worth changing. Without it, nothing is proposed."
        done={Boolean(evidence)}
      >
        {evidence && <p className="muted">{evidence.rows?.length ?? evidence.rowCount ?? 0} rows imported.</p>}
        <label className="btn file-btn">
          Upload a Search Analytics export
          <input
            type="file" accept="application/json,.json" hidden
            onChange={async (event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              try {
                const parsed = JSON.parse(await file.text());
                await run("import", () => api.searchConsoleImport(parsed));
                setNotice("Evidence imported.");
              } catch {
                setError(new Error("That file is not valid Search Console JSON."));
              }
              event.target.value = "";
            }}
          />
        </label>
      </Step>

      <Step
        index={3}
        title="Find what is worth fixing"
        blurb="Pages people already see but do not click. Each one cites its own numbers."
        done={opportunities.length > 0}
        blocked={!audit || !evidence}
        blockedReason="Finish the crawl and import evidence first."
      >
        <button className="btn" disabled={busy === "discover"}
                onClick={() => run("discover", () => api.seoDiscover())}>
          {busy === "discover" ? "Looking…" : "Find opportunities"}
        </button>

        {opportunities.length > 0 && (
          <div className="seo-list">
            {opportunities.map((item) => (
              <div className="seo-opportunity" key={item.id}>
                <div>
                  <b>{item.evidence?.query ?? item.type}</b>
                  <p className="muted">{item.page}</p>
                  {/* The numbers are the argument, so they are shown rather than summarised away. */}
                  <small className="muted">
                    {item.evidence?.impressions} impressions · {item.evidence?.clicks} clicks · CTR{" "}
                    {fmt((item.evidence?.ctr ?? 0) * 100, 2)}% · position {fmt(item.evidence?.position, 1)}
                  </small>
                </div>
                <button className="btn btn-primary" disabled={busy === item.id}
                        onClick={() => run(item.id, async () => {
                          await api.seoPropose(item.id);
                          setNotice("Draft written and sent to Needs You for your approval.");
                        })}>
                  {busy === item.id ? "Drafting…" : "Draft a fix"}
                </button>
              </div>
            ))}
          </div>
        )}
      </Step>

      <Step
        index={4}
        title="Approve the exact wording"
        blurb="Drafts wait in Needs You. Publishing uses the text you approved, not the text that was drafted."
        done={experiments.some((item) => ["APPROVED", "ACTIVE", "VERIFICATION_PENDING"].includes(item.status))}
        blocked={experiments.length === 0}
        blockedReason="Nothing is drafted yet."
      >
        <Link className="btn" to="/needs-you">Open Needs You</Link>
      </Step>

      <Step
        index={5}
        title="Publish to staging and verify"
        blurb="Writes a draft to your staging site, then checks your live site is untouched."
        done={experiments.some((item) => item.status === "ACTIVE")}
        blocked={!experiments.some((item) => ["AWAITING_APPROVAL", "APPROVED"].includes(item.status))}
        blockedReason="Approve a draft first."
      >
        {experiments
          .filter((item) => ["APPROVED", "AWAITING_APPROVAL"].includes(item.status))
          .map((item) => (
            <div className="seo-opportunity" key={item.id}>
              <div>
                <b>{item.page}</b>
                <p className="muted">{item.status.replaceAll("_", " ").toLowerCase()}</p>
              </div>
              <button className="btn btn-primary" disabled={busy === item.id}
                      onClick={() => run(item.id, () => api.seoPublishStaging(item.id))}>
                {busy === item.id ? "Publishing…" : "Publish to staging"}
              </button>
            </div>
          ))}
      </Step>

      {experiments.length > 0 && (
        <section className="section">
          <h2>Experiments</h2>
          <div className="card">
            {experiments.map((item) => (
              <div className="list-row" key={item.id}>
                <div>
                  <b>{item.page}</b>
                  <div className="muted">{item.proposalVersions?.at(-1)?.proposed?.title}</div>
                </div>
                <span className={`tag ${item.status === "ACTIVE" ? "green" : item.status.includes("FAILED") ? "warning" : ""}`}>
                  {item.status.replaceAll("_", " ").toLowerCase()}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

// SEO / AEO / GEO tabs (spec R7). The site audit covers all three: classic SEO checks per
// page plus answer-engine (AEO) and generative-engine (GEO) signals. Each tab shows the
// findings of its own category; fixable ones can be proposed as a git-site change.
const TABS = [
  ["seo", "SEO", "Search fundamentals: indexable pages, useful titles and descriptions, valid structured data and a discoverable sitemap."],
  ["aeo", "AEO", "Clear answers for readers. FAQ markup is optional and does not create Google FAQ rich results."],
  ["geo", "GEO", "AI discovery evidence and crawler policy. llms.txt is optional and does not improve Google Search visibility."],
];

export function SeoWorkspace() {
  const [tab, setTabNow] = useState("seo");
  const drafts = useDraftScope("Discard your unsaved site fixes or visibility check and leave this page?");
  const setTab = (next) => {
    if (next === tab || (drafts.unsaved && !window.confirm("Discard your unsaved site fixes or visibility check and switch tabs?"))) return false;
    setTabNow(next); return true;
  };
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [auditVersion, setAuditVersion] = useState(0);
  const editable = useRef(null);
  const tabRefs = useRef({});

  const reload = useCallback(async () => {
    try {
      const [state, sites] = await Promise.all([api.state(), api.sites().catch(() => [])]);
      setData({ state, sites }); setError(null);
    } catch (cause) { setError(cause); }
  }, []);

  useEffect(() => { reload(); }, [reload]);

  // Editable manifest paths are read from the repository once per visit, when first needed.
  const loadEditable = useCallback(() => {
    if (!editable.current) editable.current = api.siteHealth().then((health) => health.editable ?? []).catch((cause) => { editable.current = null; throw cause; });
    return editable.current;
  }, []);

  const runAudit = async () => {
    setBusy(true); setError(null); setStatus("Auditing your site. This reads each page and can take a minute…");
    try {
      const result = await api.siteAudit();
      await reload(); setAuditVersion((value) => value + 1);
      setStatus(`Audit finished: ${result.pagesAudited} pages, ${result.aeoGeoFindings?.length ?? 0} AEO/GEO findings, ${result.opportunities?.length ?? 0} fixable.`);
    } catch (cause) { setError(cause); setStatus(""); }
    finally { setBusy(false); }
  };

  const onProposed = async (result, finding) => {
    const blocked = result.approval?.status === "blocked";
    setStatus(blocked
      ? `The ${finding.code} fix passed its checks but is blocked: ${result.approval?.policy?.reason ?? "external writes are switched off"}.`
      : `The ${finding.code} fix passed its checks and is ${siteStatusLabel(result.status).toLowerCase()} in Needs You.`);
    await reload();
  };

  const onTabKey = (event, index) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = TABS[(index + step + TABS.length) % TABS.length][0];
    if (setTab(next)) tabRefs.current[next]?.focus();
  };

  if (!data) return error ? <p className="auth-error" role="alert">{error.message}</p> : <p className="notice">Loading…</p>;

  const { state, sites } = data;
  const git = sites.find((item) => item.kind === "git_site") ?? null;
  const siteUrl = git?.siteUrl ?? state.profile?.website ?? null;
  const audit = (state.seoAudits ?? []).find((item) => Array.isArray(item.aeoGeoFindings)) ?? null;
  const opportunities = (state.seoOpportunities ?? []).filter((item) => audit && item.evidence?.auditId === audit.id);
  const gitExperiments = (state.seoExperiments ?? []).filter((item) => item.channel === "git");
  const typeOf = (experiment) => (state.seoOpportunities ?? []).find((item) => item.id === experiment.opportunityId)?.type;
  const categoryOf = (experiment) => ({ aeo_gap: "aeo", geo_gap: "geo" })[typeOf(experiment)] ?? "seo";

  // Classic page findings (titles, descriptions, headings) belong to SEO and are fixed in code.
  const classic = (audit?.pages ?? []).flatMap((page) => (page.findings ?? []).map((item) => ({ ...item, url: page.url, category: "seo", fixType: item.fixType ?? "manual" })));
  const findingsFor = (category) => [...(audit?.aeoGeoFindings ?? []).filter((item) => item.category === category), ...(category === "seo" ? classic : [])];
  const current = TABS.find(([id]) => id === tab);
  const findings = findingsFor(tab);

  return (
    <DraftScope.Provider value={drafts.report}><div className="seo-workspace">
      <section className="card site-audit-bar" aria-labelledby="site-audit-title">
        <div>
          <h2 id="site-audit-title">Site audit</h2>
          <p className="muted">
            {audit
              ? <>Last run {new Date(audit.createdAt).toLocaleString()} · {audit.pagesAudited} pages · heuristic SEO checks {audit.averageScore} · heuristic AEO/GEO checks {audit.aeoGeoScore}</>
              : siteUrl ? <>Checks {siteUrl} for SEO, AEO and GEO issues. Nothing on the site is changed.</>
                : <>Connect your <Link to="/connections">website repository</Link> or add your website to the <Link to="/business-profile">Business Profile</Link> first.</>}
          </p>
          {!git && siteUrl && <p className="muted"><Link to="/connections">Connect the site repository</Link> to turn findings into fixes you can approve.</p>}
        </div>
        <button type="button" className="btn btn-primary" disabled={busy || !siteUrl} onClick={runAudit}>
          {busy ? "Auditing…" : audit ? "Run site audit again" : "Run site audit"}
        </button>
      </section>

      <p className="visually-hidden" aria-live="polite">{status}</p>
      {status && <p className="notice" aria-hidden="true">{status}</p>}
      {error && <p className="auth-error" role="alert">{error.message}</p>}

      <div className="tabs" role="tablist" aria-label="Search, answer and generative engines">
        {TABS.map(([id, label], index) => {
          const count = findingsFor(id).length;
          return (
            <button key={id} id={`seo-tab-${id}`} type="button" role="tab" aria-selected={tab === id} aria-controls={`seo-panel-${id}`}
                    tabIndex={tab === id ? 0 : -1} ref={(node) => { tabRefs.current[id] = node; }}
                    className={`tab ${tab === id ? "tab-active" : ""}`} onClick={() => setTab(id)} onKeyDown={(event) => onTabKey(event, index)}>
              {label}
              {audit && count > 0 && <i className="nav-badge" aria-label={`${count} findings`}>{count}</i>}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" id={`seo-panel-${tab}`} aria-labelledby={`seo-tab-${tab}`} className="seo-tab-panel">
        <p className="muted">{current[2]}</p>
        {tab === "geo" && <VisibilityLog />}
        {audit && (findings.length ? (
          <FindingGroups findings={findings} siteOrigin={audit.site?.origin} opportunities={opportunities} experiments={gitExperiments}
                         gitConnected={Boolean(git)} siteUrl={siteUrl} loadEditable={loadEditable} onProposed={onProposed} />
        ) : <p className="notice">No {current[1]} findings in the last audit.</p>)}
        <SiteChangesList experiments={gitExperiments.filter((item) => categoryOf(item) === tab)} />
        {tab === "seo" && (
          <section className="section">
            <h2>Search Console and WordPress</h2>
            <SearchConsoleSteps key={auditVersion} />
          </section>
        )}
      </div>
    </div></DraftScope.Provider>
  );
}
