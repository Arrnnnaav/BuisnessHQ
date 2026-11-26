import assert from "node:assert/strict";
import test from "node:test";
import { listWhatsAppTemplates, sendWhatsAppTemplate } from "../integrations/whatsapp/cloud-client.mjs";

test("normalizes provider templates without exposing credentials", async () => {
  let request;
  const templates = await listWhatsAppTemplates({ accessToken: "secret", businessAccountId: "123456", fetchImpl: async (url, options) => { request = { url, options }; return { ok: true, json: async () => ({ data: [{ id: "1", name: "invoice_due", language: "en", category: "UTILITY", status: "APPROVED", components: [{ type: "BODY", text: "Hello {{1}}, bill {{2}}" }] }] }) }; } });
  assert.equal(templates[0].parameterCount, 2);
  assert.match(request.options.headers.authorization, /^Bearer /);
  assert.doesNotMatch(JSON.stringify(templates), /secret/);
});

test("sends the pinned template snapshot and variables", async () => {
  let body;
  const id = await sendWhatsAppTemplate({ accessToken: "secret", phoneNumberId: "123456", message: { phone: "+919876543210", template: { name: "invoice_due", language: "en" }, variables: ["Asha", "B26-27/1"] }, fetchImpl: async (_url, options) => { body = JSON.parse(options.body); return { ok: true, json: async () => ({ messages: [{ id: "wamid.sent" }] }) }; } });
  assert.equal(id, "wamid.sent");
  assert.equal(body.to, "919876543210");
  assert.equal(body.template.components[0].parameters[1].text, "B26-27/1");
});
