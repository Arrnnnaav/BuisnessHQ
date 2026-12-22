// Plain-language activity for Home. Internal bookkeeping events (search index, menu,
// scheduler ticks, report views) are hidden; common owner actions get readable names;
// anything else falls back to its action name with punctuation removed.
const HIDDEN = /^(semantic|navigation|scheduler|audit|pointai|sandbox|ai)\.|\.report-viewed$|^click$|^open$|^confirm$/;
const KINDS = { contacts: "a customer", leads: "a lead", appointments: "an appointment", quotes: "a quote", projects: "a project", messages: "a message", whatsapp_messages: "a WhatsApp message", booking_slots: "booking times" };
const VERBS = { post: "Added", put: "Updated", patch: "Updated", delete: "Deleted" };
const NAMED = {
  "task.created": "Added a task", "task.status-changed": "Updated a task", "task.deleted": "Deleted a task",
  "plugin.installed": "Added an app", "plugin.enabled": "Turned on an app", "plugin.disabled": "Turned off an app", "plugin.uninstalled": "Removed an app",
  "receivables.invoice-issued": "Issued an invoice", "receivables.payment-recorded": "Recorded a customer payment", "receivables.credit-issued": "Issued a credit note",
  "payables.bill-recorded": "Recorded a supplier bill", "payables.payment-recorded": "Paid a supplier bill", "payables.supplier-created": "Added a supplier",
  "india-billing.sale-issued": "Issued a bill", "india-billing.configured": "Set up billing",
  "accounting.ledger-initialized": "Set up accounting", "accounting.journal-posted": "Posted a journal entry", "accounting.journal-reversed": "Reversed a journal entry",
  "bank-reconciliation.statement-imported": "Imported a bank statement", "bank-reconciliation.completed": "Finished a bank reconciliation",
  "industry-pack.applied": "Applied a starter pack", "workspace.export-generated": "Downloaded a workspace copy",
};

export function activityLabel(item) {
  const action = String(item?.action ?? "");
  if (NAMED[action]) return NAMED[action];
  const work = action.match(/^customer-work\.(post|put|patch|delete)$/);
  if (work) return `${VERBS[work[1]]} ${KINDS[item.kind] ?? "a record"}`;
  return action ? action.replace(/[._-]+/g, " ").replace(/^./, (first) => first.toUpperCase()) : "Activity";
}

export const visibleActivity = (audit, count = 4) => audit.filter((item) => !HIDDEN.test(String(item?.action ?? ""))).slice(-count).reverse();
