const labels = {
  "site.git.pr.create": "Website change draft",
  "site.production.merge": "Website publish",
  "wordpress.staging.draft.create": "SEO staging draft",
  "meta_ads.campaign.create": "Meta campaign draft",
  "meta_ads.campaign.activate": "Meta campaign activation",
  "meta_ads.campaign.update": "Meta campaign update",
};

export const systemEventTime = (entry) => entry.timestamp ?? entry.at ?? entry.createdAt ?? null;

export function workflowHistoryEntry(run) {
  const execution = run.execution;
  let status = "Recorded"; let outcome = "No execution receipt recorded"; let tone = "neutral";
  if (run.status === "awaiting-approval") { status = "Needs approval"; outcome = "Waiting for owner decision"; tone = "attention"; }
  else if (run.status === "blocked") { status = "Blocked"; outcome = "Safety policy stopped this request"; tone = "attention"; }
  else if (run.status === "rejected") { status = "Rejected"; outcome = "Owner rejected this request"; tone = "neutral"; }
  else if (execution?.state === "uncertain") { status = "Needs reconciliation"; outcome = "The provider may have acted. Check its result before retrying."; tone = "attention"; }
  else if (execution?.state === "running") { status = "In progress"; outcome = "Execution started; result is pending"; tone = "neutral"; }
  else if (execution?.state === "completed") { status = "Execution recorded"; outcome = "The operation returned. Check the connected service for its live state."; tone = "success"; }
  else if (run.status === "completed" && run.decidedAt) { status = "Approved"; outcome = "Owner approved; execution is not recorded here"; tone = "success"; }
  else if (run.status === "completed") { status = "Completed internally"; outcome = "No external execution receipt recorded"; tone = "success"; }
  const timeline = [{ label: "Requested", at: run.createdAt }];
  if (run.status === "blocked") timeline.push({ label: "Blocked by policy", at: run.updatedAt });
  if (run.decidedAt) timeline.push({ label: run.status === "rejected" ? "Rejected by owner" : "Approved by owner", at: run.decidedAt });
  if (execution?.startedAt) timeline.push({ label: "Execution started", at: execution.startedAt });
  if (execution?.completedAt) timeline.push({ label: "Operation returned", at: execution.completedAt });
  if (execution?.failedAt) timeline.push({ label: "Result uncertain", at: execution.failedAt });
  return { id: run.id, title: run.action || "Workflow request", category: labels[run.capability] || "BusinessOS workflow", status, outcome, tone, timeline };
}
