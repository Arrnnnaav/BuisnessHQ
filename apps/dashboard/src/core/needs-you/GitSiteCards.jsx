import { useState } from "react";
import { api } from "../../services/api.js";
import { FileDiff, SiteStatusChip, ValidationList } from "../../components/SiteChange/SiteChange.jsx";

// Git-site changes in Needs You (spec R7). Two separate owner decisions:
//   1. site.git.pr.create     — approve the exact file changes → BusinessOS opens a PR
//   2. site.production.merge  — after checking the preview → the PR is squash-merged
// Between them the owner refreshes the preview and requests publishing. Every step is a
// button because the server refuses anything out of order and says why.

const LIFECYCLE = [
  ["AWAITING_APPROVAL", "Approve change"],
  ["PR_OPEN", "Pull request"],
  ["PREVIEW_READY", "Preview"],
  ["AWAITING_PUBLISH", "Approve publish"],
  ["PUBLISHED", "Published"],
  ["VERIFIED", "Verified live"],
];
const ACTIVE = new Set(["AWAITING_APPROVAL", "APPROVED", "PR_OPEN", "PREVIEW_READY", "AWAITING_PUBLISH", "PUBLISHED", "VERIFIED", "MEASURING", "STAGING_WRITE_FAILED", "VERIFICATION_FAILED"]);
const ROLLBACKABLE = new Set(["PR_OPEN", "PREVIEW_READY", "AWAITING_PUBLISH", "PUBLISHED", "VERIFIED", "MEASURING", "VERIFICATION_FAILED"]);

const routeOf = (page) => { try { return new URL(page).pathname || "/"; } catch { return page ?? ""; } };
const runById = (runs, id) => (id ? runs.find((run) => run.id === id) : null) ?? null;

function Lifecycle({ status }) {
  const index = LIFECYCLE.findIndex(([state]) => state === (status === "MEASURING" ? "VERIFIED" : status === "APPROVED" ? "AWAITING_APPROVAL" : status));
  if (index === -1) return null;
  return (
    <ol className="site-lifecycle" aria-label="Progress">
      {LIFECYCLE.map(([state, label], position) => (
        <li key={state} className={position < index || (position === index && ["VERIFIED", "MEASURING"].includes(status)) ? "done" : position === index ? "current" : ""}
            aria-current={position === index ? "step" : undefined}>
          {label}
        </li>
      ))}
    </ol>
  );
}

function Links({ experiment, previewUrl }) {
  // A preview only matters while the change is still unpublished.
  const preview = previewUrl ?? (["PR_OPEN", "PREVIEW_READY", "AWAITING_PUBLISH"].includes(experiment?.status) ? experiment?.previewUrl : null);
  if (!experiment?.prUrl && !preview) return null;
  return (
    <p className="site-links">
      {experiment?.prUrl && <a href={experiment.prUrl} target="_blank" rel="noreferrer noopener">Pull request #{experiment.prNumber}</a>}
      {preview && <a className="btn" href={preview} target="_blank" rel="noreferrer noopener">Open preview</a>}
    </p>
  );
}

function Files({ changes, open = true }) {
  if (!changes?.length) return null;
  return (
    <details className="site-files" open={open}>
      <summary>{changes.length === 1 ? "1 file changes" : `${changes.length} files change`}</summary>
      {changes.map((change) => <FileDiff key={change.path} {...change} />)}
    </details>
  );
}

// Explains a refused step using what the server sent back.
const reason = (cause) => {
  const data = cause?.data ?? {};
  if (data.status === "VALIDATION_FAILED") return `The approved change failed its checks again: ${(data.validation?.checks ?? []).filter((check) => !check.passed).map((check) => check.message).join("; ") || "see the checks below"}.`;
  if (data.status === "STAGING_WRITE_FAILED") return `The pull request could not be opened: ${data.failure ?? cause.message}`;
  return cause?.message ?? "Something went wrong.";
};

// Each step reports to the page, not the card: a decision usually removes the card it was
// made on, and the outcome (or the refusal) must still be announced.
function useStep(report) {
  const [busy, setBusy] = useState(null);
  const run = async (name, action, describe) => {
    setBusy(name); report({ message: "Working…" }, { reload: false });
    let feedback;
    try { feedback = { message: describe(await action()) }; }
    catch (cause) { feedback = { error: cause }; }
    setBusy(null);
    await report(feedback);
  };
  return { busy, run };
}

export function StepFeedback({ feedback }) {
  return (
    <>
      <p className="visually-hidden" aria-live="polite">{feedback?.message ?? ""}</p>
      {feedback?.message && <p className="notice" aria-hidden="true">{feedback.message}</p>}
      {feedback?.error && <p className="auth-error" role="alert">{reason(feedback.error)}</p>}
      {feedback?.error?.data?.validation && <ValidationList validation={feedback.error.data.validation} onlyFailed />}
    </>
  );
}

const describePublish = (next) => next.status === "VERIFIED"
  ? "Published and verified: the live site serves the approved change."
  : "Published. The live site does not show the change yet; deploys can take a few minutes. Check again shortly.";

// An awaiting-approval run for a git-site capability.
export function GitSiteApproval({ run, runs, experiments, onChanged }) {
  const [comment, setComment] = useState("");
  const { busy, run: step } = useStep(onChanged);
  const experimentId = run.input?.experimentId;
  const experiment = experiments.find((item) => item.id === experimentId) ?? null;
  const publishing = run.capability === "site.production.merge";
  const prRun = publishing ? runById(runs, experiment?.approvalWorkflowId) : run;
  const changes = prRun?.preview?.changes ?? [];
  const validation = prRun?.preview?.validation ?? null;
  const opportunity = prRun?.preview?.opportunity ?? null;

  const approve = () => step("approve", async () => {
    await api.decide(run.id, "approved", comment, run.updatedAt);
    return publishing ? api.gitStep(experimentId, "publish") : api.gitOpenDraft(experimentId);
  }, (next) => (publishing ? describePublish(next) : `Approved. Pull request #${next.prNumber} is open; its preview appears below once the host builds it.`));
  const reject = () => step("reject", () => api.decide(run.id, "rejected", comment, run.updatedAt),
    () => (publishing ? "Publishing rejected. The pull request stays open until you roll it back." : "Rejected. Nothing was changed."));

  return (
    <article className="card approval-card site-approval" aria-label={publishing ? "Publish website change" : "Website change"}>
      <div className="approval-head">
        <div>
          <b>{publishing ? "Publish this website change?" : "Open a pull request for this website change?"}</b>
          <p className="muted">
            {opportunity?.findingCode ?? experiment?.findingCode ?? "Change"} · {routeOf(opportunity?.page ?? experiment?.page)}
          </p>
        </div>
        <div className="site-approval-badges">
          {experiment && <SiteStatusChip status={experiment.status} />}
          <span className={`badge badge-${publishing ? "warn" : "off"}`}>{publishing ? "Changes your live site" : "Live site unchanged"}</span>
        </div>
      </div>

      {experiment && <Lifecycle status={experiment.status} />}
      <p className="muted">{run.expectedEffect}</p>
      {publishing && <Links experiment={experiment} previewUrl={run.preview?.previewUrl} />}
      {publishing && run.preview?.files?.length > 0 && (
        <p className="muted">Files in the pull request: {run.preview.files.map((file) => file.path).join(", ")}</p>
      )}
      <Files changes={changes} open={!publishing} />
      <ValidationList validation={validation} />
      {opportunity?.evidence && (
        <details>
          <summary>Why is this being suggested?</summary>
          <pre className="code">{JSON.stringify(opportunity.evidence, null, 2)}</pre>
        </details>
      )}
      {run.status === "blocked" && <p className="auth-error">{run.policy?.reason ?? "Blocked by policy."}</p>}

      <div className="approval-actions">
        <input value={comment} onChange={(event) => setComment(event.target.value)} placeholder="Add a note (optional)" aria-label="Decision note" />
        <button type="button" className="btn" disabled={busy !== null} onClick={reject}>{busy === "reject" ? "Rejecting…" : "Reject"}</button>
        <button type="button" className="btn btn-primary" disabled={busy !== null} onClick={approve}>
          {busy === "approve" ? (publishing ? "Publishing…" : "Opening pull request…") : publishing ? "Approve and publish" : "Approve and open pull request"}
        </button>
      </div>
    </article>
  );
}

function ExperimentCard({ experiment, runs, onChanged }) {
  const [confirming, setConfirming] = useState(false);
  const { busy, run: step } = useStep(onChanged);
  const prRun = runById(runs, experiment.approvalWorkflowId);
  const publishRun = runById(runs, experiment.publishWorkflowId);
  const id = experiment.id; const status = experiment.status;
  const disabled = busy !== null;

  const refresh = () => step("refresh", () => api.gitStep(id, "refresh"), (next) => (next.status === "PREVIEW_READY"
    ? "Preview is ready. Open it and check the change before requesting publish."
    : "No preview yet. The host is still building it, or has not reported a preview address. Try again in a minute."));
  const openDraft = () => step("draft", () => api.gitOpenDraft(id), (next) => `Pull request #${next.prNumber} is open.`);
  const requestPublish = () => step("request", () => api.gitStep(id, "request-publish"), () => "Publish approval requested. Approve it above to go live.");
  const publish = () => step("publish", () => api.gitStep(id, "publish"), describePublish);
  const verify = () => step("verify", () => api.gitStep(id, "verify"), describePublish);
  const rollback = () => { setConfirming(false); step("rollback", () => api.gitStep(id, "rollback"), (next) => (next.rollback?.action === "revert_pr_opened"
    ? `Revert pull request #${next.rollback.revert?.number} opened. Merging it restores the previous files.`
    : "Rolled back: the pull request is closed and its branch deleted. The live site was never changed.")); };

  let actions = null;
  if (status === "AWAITING_APPROVAL" && prRun?.status === "completed") actions = <button type="button" className="btn btn-primary" disabled={disabled} onClick={openDraft}>{busy === "draft" ? "Opening…" : "Open the pull request"}</button>;
  else if (status === "AWAITING_APPROVAL") actions = <small className="muted">Waiting for your decision above.</small>;
  else if (status === "PR_OPEN") actions = <button type="button" className="btn" disabled={disabled} onClick={refresh}>{busy === "refresh" ? "Checking…" : "Refresh preview"}</button>;
  else if (status === "PREVIEW_READY") actions = (
    <>
      <button type="button" className="btn" disabled={disabled} onClick={refresh}>{busy === "refresh" ? "Checking…" : "Refresh preview"}</button>
      <button type="button" className="btn btn-primary" disabled={disabled} onClick={requestPublish}>{busy === "request" ? "Requesting…" : "Request publish"}</button>
    </>
  );
  else if (status === "AWAITING_PUBLISH" && publishRun?.status === "completed") actions = <button type="button" className="btn btn-primary" disabled={disabled} onClick={publish}>{busy === "publish" ? "Publishing…" : "Publish"}</button>;
  else if (status === "AWAITING_PUBLISH" && publishRun?.status === "rejected") actions = <small className="muted">You rejected publishing. Roll back to close the pull request.</small>;
  else if (status === "AWAITING_PUBLISH") actions = <small className="muted">Approve publishing above.</small>;
  else if (status === "PUBLISHED") actions = <button type="button" className="btn" disabled={disabled} onClick={verify}>{busy === "verify" ? "Checking…" : "Check live site again"}</button>;

  return (
    <article className="card approval-card site-experiment" aria-label={`Website change ${experiment.findingCode ?? ""} on ${routeOf(experiment.page)}`}>
      <div className="approval-head">
        <div>
          <b>{experiment.findingCode ?? "Website change"}</b>
          <p className="muted">{routeOf(experiment.page)} · updated {new Date(experiment.updatedAt).toLocaleString()}</p>
        </div>
        <SiteStatusChip status={status} />
      </div>
      <Lifecycle status={status} />
      <Links experiment={experiment} />
      {experiment.failure && <p className="auth-error">{experiment.failure}</p>}
      {experiment.rollback?.revert?.url && (
        <p><a href={experiment.rollback.revert.url} target="_blank" rel="noreferrer noopener">Revert pull request #{experiment.rollback.revert.number}</a></p>
      )}
      {experiment.verification && <ValidationList validation={experiment.verification} title="Live site checks" />}
      <Files changes={prRun?.preview?.changes} open={false} />

      <div className="approval-actions">
        {actions}
        {ROLLBACKABLE.has(status) && experiment.prNumber && (confirming ? (
          <>
            <span className="muted">{["PUBLISHED", "VERIFIED", "MEASURING"].includes(status) ? "Open a revert pull request?" : "Close the pull request and delete its branch?"}</span>
            <button type="button" className="btn btn-danger" disabled={disabled} onClick={rollback}>Confirm roll back</button>
            <button type="button" className="btn btn-quiet" onClick={() => setConfirming(false)}>Cancel</button>
          </>
        ) : (
          <button type="button" className="btn btn-danger" disabled={disabled} onClick={() => setConfirming(true)}>{busy === "rollback" ? "Rolling back…" : "Roll back"}</button>
        ))}
      </div>
    </article>
  );
}

// Every git-site change still moving through the lifecycle, newest first.
export function GitSiteChanges({ experiments, runs, onChanged }) {
  const active = experiments
    // A rollback after publish opens a revert PR; keep it listed so its link is not lost.
    .filter((item) => item.channel === "git" && (ACTIVE.has(item.status) || (item.status === "ROLLED_BACK" && item.rollback?.revert?.url)))
    // A change waiting on its first approval is already shown as an approval card.
    .filter((item) => !(item.status === "AWAITING_APPROVAL" && runById(runs, item.approvalWorkflowId)?.status === "awaiting-approval"))
    .sort((left, right) => String(right.updatedAt).localeCompare(String(left.updatedAt)));
  if (!active.length) return null;
  return (
    <section className="section" aria-labelledby="site-changes-title">
      <h2 id="site-changes-title">Website changes in progress</h2>
      <div className="app-list">
        {active.map((item) => <ExperimentCard key={item.id} experiment={item} runs={runs} onChanged={onChanged} />)}
      </div>
    </section>
  );
}
