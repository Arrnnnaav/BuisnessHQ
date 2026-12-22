const procedures = {
  "site.git.pr.create": { name: "Review a website change draft", steps: ["Check the proposed files and supporting evidence.", "Approve or reject the pull request draft.", "Inspect the preview before requesting a separate publish approval."] },
  "site.production.merge": { name: "Publish an approved website change", steps: ["Compare the preview with the pinned change.", "Approve the exact publish request.", "Check the live result and reconcile any uncertain provider response before retrying."] },
  "wordpress.staging.draft.create": { name: "Review an SEO staging draft", steps: ["Check the proposed SEO text and its validation evidence.", "Approve the staging draft.", "Inspect the draft before any separate production publish."] },
};

export function procedureDraftForWorkflow(run) {
  const template = procedures[run?.capability];
  if (!template || run.status !== "completed" || !run.decidedAt || !/^[0-9a-f-]{36}$/i.test(run.id ?? "")) return null;
  const observed = (run.checkpoints ?? []).map((item) => item.status).filter((status) => ["created", "completed"].includes(status));
  return {
    key: template.name,
    value: `${template.steps.map((step, index) => `${index + 1}. ${step}`).join("\n")}\n\nObserved workflow states: ${observed.join(" → ") || "completed"}.`,
    source: `workflow:${run.id}`,
  };
}
