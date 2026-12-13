import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { startLocalServer } from "../apps/desktop/server-lifecycle.mjs";
import { CustomerWorkStore } from "../core/data/customer-work-store.mjs";

test("customer reply outcomes survive a failed event log without duplicate sends", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-reply-audit-"));
  const options = { executable: process.execPath, script: resolve("apps/server.mjs"), appRoot: process.cwd(), dataRoot: root,
    spawnProcess: (exe, args, settings) => spawn(exe, ["--import", pathToFileURL(resolve("tests/fixtures/mock-crm-reply-providers.mjs")).href, ...args], settings) };
  let server;
  try {
    server = await startLocalServer(options);
    const call = async (path, method, body, token) => fetch(`${server.url}${path}`, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
    const registration = await call("/api/auth/register", "POST", { name: "Owner", email: "owner@example.test", password: "synthetic-password-123" });
    assert.equal(registration.status, 201);
    const account = await registration.json(); const token = account.session.token; const ownerId = account.user.id;
    const packResponse = await call("/api/industry-packs/printing/apply", "POST", { confirmation: "APPLY PACK" }, token);
    assert.equal(packResponse.status, 200);
    const packResult = await packResponse.json();
    assert.equal(packResult.profile.industryPack.id, "printing");
    assert.match(packResult.auditWarning, /event log/i);
    assert.equal((await call("/api/apps/crm/install", "POST", {}, token)).status, 201);
    const firstKeyResponse = await call("/api/crm/replies/intake-key", "POST", {}, token);
    assert.equal(firstKeyResponse.status, 201);
    const firstKey = await firstKeyResponse.json();
    assert.match(firstKey.auditWarning, /event log/i);
    const secondKeyResponse = await call("/api/crm/replies/intake-key", "POST", {}, token);
    assert.equal(secondKeyResponse.status, 201);
    const secondKey = await secondKeyResponse.json();
    assert.match(secondKey.auditWarning, /event log/i);
    assert.notEqual(firstKey.key, secondKey.key);
    const enquiry = { submissionId: "synthetic-form", name: "Visitor", email: "visitor@example.test", title: "Enquiry", replyAllowed: false };
    assert.equal((await call(firstKey.endpoint, "POST", enquiry, firstKey.key)).status, 401);
    assert.equal((await call(secondKey.endpoint, "POST", enquiry, secondKey.key)).status, 201);
    for (const enabled of [true, false, true]) {
      const safety = await call("/api/safety", "PUT", { externalWritesEnabled: enabled, confirmation: "ENABLE EXTERNAL WRITES" }, token);
      assert.equal(safety.status, 200);
      const result = await safety.json();
      assert.equal(result.externalWritesEnabled, enabled);
      assert.match(result.auditWarning, /event log/i);
      const state = await fetch(`${server.url}/api/state`, { headers: { authorization: `Bearer ${token}` } });
      assert.equal((await state.json()).profile.externalWritesEnabled, enabled);
    }
    const emailConfigResponse = await call("/api/crm/replies/config", "PUT", { fromEmail: "owner@example.test", apiKey: "synthetic", enabled: true }, token);
    assert.equal(emailConfigResponse.status, 200);
    assert.match((await emailConfigResponse.json()).auditWarning, /event log/i);
    const configResponse = await call("/api/crm/whatsapp/config", "PUT", { phoneNumberId: "1234567890", accessToken: "synthetic", appSecret: "synthetic", verifyToken: "synthetic" }, token);
    assert.equal(configResponse.status, 200);
    assert.match((await configResponse.json()).auditWarning, /event log/i);
    await server.stop(); server = null;
    const store = new CustomerWorkStore({ stateFile: join(root, "customer-work.json") }); await store.load();
    const cases = [];
    for (const mode of ["sent", "rejection", "unknown"]) {
      const email = await store.ingestEmail(ownerId, { providerEmailId: `email-${mode}`, fromEmail: "buyer@example.test", subject: "Enquiry", content: "Hello" });
      const whatsapp = await store.ingestWhatsApp(ownerId, { providerMessageId: `wa-${mode}`, from: "1234567890", content: "Hello", timestamp: Math.floor(Date.now() / 1000) });
      cases.push({ mode, email: email.message.id, whatsapp: whatsapp.message.id });
    }
    server = await startLocalServer(options);
    for (const item of cases) for (const channel of ["email", "whatsapp"]) {
      const path = channel === "email" ? `/api/crm/messages/${item.email}/reply` : `/api/crm/whatsapp/messages/${item.whatsapp}/reply`;
      const text = item.mode === "sent" ? "synthetic reply" : `simulate ${item.mode}`;
      const response = await call(path, "POST", { text }, token);
      assert.equal(response.status, item.mode === "sent" ? 200 : 202);
      const result = await response.json();
      assert.equal(item.mode === "sent" ? result.reply.status : result.status, item.mode === "rejection" ? "failed" : item.mode);
      assert.match(result.auditWarning, /event log/i);
      assert.equal((await call(path, "POST", { text }, token)).status, 409, "an attempted reply cannot be sent twice");
    }
    assert.equal((await readFile(join(root, "synthetic-provider-calls"), "utf8")).trim().split("\n").length, 6);
    for (const [path, field] of [["/api/crm/replies/config", "emailConfigured"], ["/api/crm/whatsapp/config", "configured"]]) {
      const disconnected = await call(path, "DELETE", undefined, token);
      assert.equal(disconnected.status, 200);
      const body = await disconnected.json();
      assert.equal(body[field], false);
      assert.match(body.auditWarning, /event log/i);
      const current = await fetch(`${server.url}${path}`, { headers: { authorization: `Bearer ${token}` } });
      assert.equal((await current.json())[field], false);
    }
    await server.stop(); server = await startLocalServer(options);
    for (const [channel, path] of [["email", "/api/crm/messages"], ["whatsapp", "/api/crm/whatsapp/messages"]]) {
      const response = await fetch(`${server.url}${path}`, { headers: { authorization: `Bearer ${token}` } });
      assert.equal(response.status, 200);
      const messages = await response.json();
      for (const item of cases) {
        const message = messages.find((candidate) => candidate.id === item[channel]);
        assert.equal(message.reply.status, item.mode === "rejection" ? "failed" : item.mode === "unknown" ? "attempting" : "sent");
      }
    }
  } finally { if (server) await server.stop().catch(() => {}); await rm(root, { recursive: true, force: true }); }
});
