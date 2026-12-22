import { systemEventTime } from "./workflow-history.js";

const allowed = new Set([
  "auth.password-changed", "auth.recovery-code-issued", "auth.recovered-with-code",
  "customer-sync.request", "customer-sync.invite", "customer-sync.accept", "customer-sync.confirm",
  "customer-sync.send", "customer-sync.receive", "customer-sync.checkpoint", "customer-sync.commit",
  "customer-sync.pairing-failed", "customer-sync.exchange-failed",
  "customer-sync.cancel-request", "customer-sync.disconnect", "customer-sync.retry-invitation",
  "task-sync.request", "task-sync.invite", "task-sync.accept", "task-sync.confirm",
  "task-sync.send", "task-sync.receive", "task-sync.checkpoint", "task-sync.commit",
  "task-sync.pairing-failed", "task-sync.exchange-failed",
  "task-sync.cancel-request", "task-sync.disconnect", "task-sync.retry-invitation",
  "semantic.index-deferred", "semantic.remove-deferred", "crm.research-searched", "ask.web-searched", "ask.web-search-unavailable", "ask.web-search-invalid-response", "crm.research-prospect-saved", "crm.research-search-unavailable", "crm.research-search-invalid-response",
  "crm.acknowledgment-failed", "crm.follow-up-task-failed", "crm.email-task-failed", "crm.whatsapp-task-failed",
  "crm.reply-configured", "crm.reply-disconnected", "crm.whatsapp-configured", "crm.whatsapp-disconnected",
  "gbp.oauth-connected", "meta.oauth-connected", "workspace.export-generated",
]);

export function supportDiagnostics(entries, generatedAt = new Date().toISOString(), integrity = null) {
  const events = (Array.isArray(entries) ? entries : []).slice(-100).flatMap((entry) => {
    if (!entry || !allowed.has(entry.action)) return [];
    const value = systemEventTime(entry);
    if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) return [];
    return [{ action: entry.action, time: new Date(value).toISOString() }];
  });
  const logConsistency = ["consistent", "inconsistent", "unavailable"].includes(integrity) ? integrity : "not-checked";
  return { formatVersion: 1, generatedAt: new Date(generatedAt).toISOString(), scope: "Log consistency status and allowlisted events from the last 100 workspace events; no error details", logConsistency, eventsStatus: Array.isArray(entries) ? "available" : "unavailable", events };
}
