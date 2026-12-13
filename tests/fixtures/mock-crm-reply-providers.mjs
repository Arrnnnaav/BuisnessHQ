// Test-only provider responses and an event-log failure. No external calls.
import { AuditLog } from "../../core/runtime/audit-log.mjs";
import { appendFileSync } from "node:fs";
import { join } from "node:path";

const originalRecord = AuditLog.prototype.record;
AuditLog.prototype.record = function (event) {
  if (["industry-pack.applied", "external-writes.enabled", "external-writes.disabled", "crm.email-replied", "crm.email-reply-failed", "crm.whatsapp-replied", "crm.whatsapp-reply-failed", "crm.whatsapp-configured", "crm.reply-configured", "crm.intake-key-rotated", "crm.reply-disconnected", "crm.whatsapp-disconnected"].includes(event?.action)) throw new Error("Synthetic event log failure");
  return originalRecord.call(this, event);
};
globalThis.fetch = async (input, options = {}) => {
  const url = new URL(typeof input === "string" ? input : input.url);
  if (!["api.resend.com", "graph.facebook.com"].includes(url.hostname)) throw new Error("Unexpected external request in test");
  const body = JSON.parse(options.body);
  const content = typeof body.text === "string" ? body.text : body.text?.body;
  appendFileSync(join(process.env.BUSINESSOS_DATA_ROOT, "synthetic-provider-calls"), `${url.hostname}\n`);
  if (content === "simulate unknown") throw new Error("Synthetic network interruption");
  if (content === "simulate rejection") return new Response("{}", { status: 400 });
  return new Response(JSON.stringify(url.hostname === "api.resend.com" ? { id: "synthetic-email" } : { messages: [{ id: "synthetic-whatsapp" }] }), { status: 200, headers: { "content-type": "application/json" } });
};
