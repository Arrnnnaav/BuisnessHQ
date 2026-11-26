import { useState } from "react";

// Shared pieces for git-site changes (spec R7): the lifecycle chip, the per-file diff and
// the validator results. Used by Needs You and the SEO workspace so both screens describe
// a website change the same way.

// AWAITING_APPROVAL → APPROVED → PR_OPEN → PREVIEW_READY → AWAITING_PUBLISH → PUBLISHED →
// VERIFIED → MEASURING, plus the shared failure and terminal states.
const STATUS = {
  CREATED: ["Drafted", ""],
  AWAITING_APPROVAL: ["Waiting for your approval", "warning"],
  APPROVED: ["Approved", ""],
  PR_OPEN: ["Pull request open", ""],
  PREVIEW_READY: ["Preview ready", ""],
  AWAITING_PUBLISH: ["Waiting for publish approval", "warning"],
  PUBLISHED: ["Published, checking live site", ""],
  VERIFIED: ["Live and verified", "green"],
  MEASURING: ["Measuring results", "green"],
  ROLLED_BACK: ["Rolled back", "muted"],
  REJECTED: ["Rejected", "muted"],
  CANCELLED: ["Cancelled", "muted"],
  VALIDATION_FAILED: ["Failed checks", "danger"],
  STAGING_WRITE_FAILED: ["Could not open the pull request", "danger"],
  VERIFICATION_FAILED: ["Live check failed", "danger"],
};

export const siteStatusLabel = (status) => STATUS[status]?.[0] ?? String(status ?? "").replaceAll("_", " ").toLowerCase();

export function SiteStatusChip({ status }) {
  const tone = STATUS[status]?.[1] ?? "";
  return <span className={`tag ${tone}`} title={status}>{siteStatusLabel(status)}</span>;
}

export const SEVERITY_TONE = { high: "danger", medium: "warning", low: "" };

// Longest-common-subsequence line diff. Website data files are small; past the cap the
// caller falls back to side-by-side, which is always correct if less precise.
const DIFF_CAP = 600;
export function lineDiff(before, after) {
  // A final newline ends the last line; it is not an extra empty line.
  const split = (text) => (text == null ? [] : String(text).replace(/\r?\n$/, "").split(/\r?\n/));
  const a = split(before); const b = split(after);
  if (a.length > DIFF_CAP || b.length > DIFF_CAP) return null;
  const table = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const lines = []; let i = 0; let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { lines.push({ kind: "same", text: a[i] }); i += 1; j += 1; }
    else if (table[i + 1][j] >= table[i][j + 1]) { lines.push({ kind: "del", text: a[i] }); i += 1; }
    else { lines.push({ kind: "add", text: b[j] }); j += 1; }
  }
  while (i < a.length) { lines.push({ kind: "del", text: a[i] }); i += 1; }
  while (j < b.length) { lines.push({ kind: "add", text: b[j] }); j += 1; }
  return lines;
}

const MARK = { same: "  ", del: "- ", add: "+ " };

export function FileDiff({ path, type, before, after }) {
  const [sideBySide, setSideBySide] = useState(false);
  const lines = sideBySide ? null : lineDiff(before, after);
  const added = lines?.filter((line) => line.kind === "add").length ?? 0;
  const removed = lines?.filter((line) => line.kind === "del").length ?? 0;
  return (
    <div className="file-diff">
      <div className="file-diff-head">
        <div>
          <code>{path}</code>
          {type && <span className="tag">{type}</span>}
          {before == null && <span className="tag green">new file</span>}
        </div>
        <div className="file-diff-meta">
          {lines && <small className="muted">+{added} −{removed} lines</small>}
          <button type="button" className="btn btn-quiet" aria-pressed={sideBySide} onClick={() => setSideBySide((value) => !value)}>
            {sideBySide ? "Line diff" : "Side by side"}
          </button>
        </div>
      </div>
      {lines ? (
        <pre className="code line-diff" role="region" tabIndex={0} aria-label={`Changes to ${path}: lines starting with plus are added, minus are removed`}>
          {lines.map((line, index) => (
            <span key={index} className={`diff-line diff-line-${line.kind}`}>{MARK[line.kind]}{line.text}</span>
          ))}
        </pre>
      ) : (
        <div className="diff-row diff-changed">
          <div className="diff-before">
            <small className="muted">Now</small>
            {before == null ? <p><em className="muted">This file does not exist yet</em></p> : <pre className="file-diff-pre">{before}</pre>}
          </div>
          <div className="diff-after">
            <small className="muted">Proposed</small>
            <pre className="file-diff-pre">{after}</pre>
          </div>
        </div>
      )}
    </div>
  );
}

export function ValidationList({ validation, onlyFailed = false, title = "Safety checks" }) {
  const checks = validation?.checks ?? [];
  if (!checks.length) return null;
  const shown = onlyFailed ? checks.filter((check) => !check.passed) : checks;
  const failed = checks.filter((check) => !check.passed).length;
  return (
    <div className="validation-list">
      <p className="nav-section-label">
        {title} · {failed ? `${failed} of ${checks.length} failed` : `all ${checks.length} passed`}
      </p>
      <ul>
        {shown.map((check) => (
          <li key={check.code} className={check.passed ? "check-pass" : "check-fail"}>
            <span aria-hidden="true">{check.passed ? "✓" : "✕"}</span>
            <span className="visually-hidden">{check.passed ? "Passed:" : "Failed:"}</span>
            {" "}{check.message} <small className="muted">{check.code}</small>
          </li>
        ))}
      </ul>
    </div>
  );
}
