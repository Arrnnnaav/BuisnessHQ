import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { access, mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

test("authenticated research endpoint rejects overlapping searches and recovers", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-search-api-"));
  const marker = join(root, "running");
  const child = spawn(process.execPath, ["--import", pathToFileURL(join(process.cwd(), "tests/fixtures/mock-agent-reach.mjs")).href, "apps/server.mjs"], { env: { ...process.env, BUSINESSOS_DATA_ROOT: root, BUSINESSOS_STORAGE: "json", BUSINESSOS_DESKTOP_MODE: "1", BUSINESSOS_TEST_SEARCH_MARKER: marker, HOST: "127.0.0.1", PORT: "0" }, stdio: ["ignore", "pipe", "pipe"] });
  try {
    const origin = await new Promise((resolve, reject) => {
      let output = "";
      const timer = setTimeout(() => reject(new Error(`Server startup timed out: ${output}`)), 15000);
      child.stderr.on("data", (chunk) => { output += chunk; });
      child.stdout.on("data", (chunk) => { output += chunk; const url = output.match(/BusinessOS dashboard: (http:\/\/127\.0\.0\.1:\d+)/)?.[1]; if (url) { clearTimeout(timer); resolve(url); } });
      child.once("exit", (code) => { clearTimeout(timer); reject(new Error(`Server exited: ${code}`)); });
    });
    const call = (path, token, data) => fetch(`${origin}${path}`, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(data), signal: AbortSignal.timeout(10000) });
    assert.equal((await call("/api/crm/contacts/import", null, { csv: "Name\nOwner\n" })).status, 401);
    const registration = await call("/api/auth/register", null, { name: "Owner", email: "search@example.test", password: "synthetic-password-123" });
    assert.equal(registration.status, 201);
    const token = (await registration.json()).session.token;
    assert.equal((await call("/api/apps/crm/install", token, {})).status, 201);
    assert.equal((await call("/api/apps/quotations/install", token, {})).status, 201);
    const profile = (await (await fetch(`${origin}/api/state`, { headers: { authorization: `Bearer ${token}` } })).json()).profile;
    const expectedSeller = Object.fromEntries(["businessName", "legalName", "email", "phone", "address", "city", "state", "country", "postalCode"].map((key) => [key, String(profile[key] ?? "").trim()]));
    const initialTask = await (await call("/api/tasks", token, { title: "Private task content" })).json();
    const audit = (await (await fetch(`${origin}/api/state`, { headers: { authorization: `Bearer ${token}` } })).json()).audit;
    const taskEvent = audit.find((event) => event.action === "task.created" && event.taskId === initialTask.id);
    assert.ok(taskEvent); assert.doesNotMatch(JSON.stringify(taskEvent), /Private task content/);
    const first = call("/api/crm/research-search", token, { query: "first" });
    for (let i = 0; ; i++) {
      try { await access(marker); break; } catch { if (i >= 100) throw new Error("Search did not start"); await new Promise((resolve) => setTimeout(resolve, 10)); }
    }
    const overlap = await call("/api/crm/research-search", token, { query: "second" });
    assert.equal(overlap.status, 429);
    assert.match((await overlap.json()).error, /already running/);
    const result = await first;
    assert.equal(result.status, 200);
    assert.equal((await result.json()).results[0].url, "https://example.test/source");
    assert.equal((await call("/api/crm/research-search", token, { query: "later" })).status, 200);
    await rename(join(root, "audit.jsonl"), join(root, "preserved-audit.jsonl"));
    await mkdir(join(root, "audit.jsonl"));
    const searchWithoutLog = await call("/api/crm/research-search", token, { query: "shops" });
    assert.equal(searchWithoutLog.status, 200);
    const searchWithoutLogBody = await searchWithoutLog.json();
    assert.equal(searchWithoutLogBody.results[0].url, "https://example.test/source");
    assert.match(searchWithoutLogBody.auditWarning, /event log/i);
    const contactsImport = await call("/api/crm/contacts/import", token, { csv: "Name,Email\nImported,imported@example.test\n" });
    assert.equal(contactsImport.status, 201); assert.match((await contactsImport.json()).auditWarning, /event log/i);
    const updatedTask = await call(`/api/tasks/${initialTask.id}`, token, { status: "done" });
    assert.equal(updatedTask.status, 200); const updatedBody = await updatedTask.json();
    assert.equal(updatedBody.status, "done"); assert.match(updatedBody.auditWarning, /data was saved.*event log/i);
    const newTask = await call("/api/tasks", token, { title: "Saved despite log failure" });
    assert.equal(newTask.status, 201); assert.match((await newTask.json()).auditWarning, /event log/i);
    const imported = await call("/api/crm/leads/import", token, { csv: "contact_name,email,lead_title\nOwner,customer@example.test,Signs\n" });
    assert.equal(imported.status, 201, "saved leads must not be reported as a failed import");
    const importedBody = await imported.json();
    assert.equal(importedBody.imported, 1);
    assert.match(importedBody.auditWarning, /data was saved.*event log/i);
    const saved = await call("/api/crm/research-prospects", token, { name: "Prospect", sourceUrl: "https://example.test/source", observedOn: "2026-11-05", observation: "Public listing" });
    assert.equal(saved.status, 201);
    const savedBody = await saved.json();
    assert.match(savedBody.auditWarning, /data was saved.*event log/i);
    const leads = await (await fetch(`${origin}/api/customer-work/leads`, { headers: { authorization: `Bearer ${token}` } })).json();
    assert.ok(leads.some((lead) => lead.title === "Signs"));
    assert.ok(leads.some((lead) => lead.title === "Research prospect: Prospect"));
    const activity = await call(`/api/crm/leads/${savedBody.lead.id}/activities`, token, { revision: savedBody.lead.revision, type: "call", note: "Called customer" });
    assert.equal(activity.status, 201); assert.match((await activity.json()).auditWarning, /event log/i);
    const createdContact = await call("/api/customer-work/contacts", token, { name: "Quote customer", email: "quote@example.test" });
    assert.equal(createdContact.status, 201);
    const person = await createdContact.json(); assert.match(person.auditWarning, /event log/i);
    const quote = await call("/api/customer-work/quotes", token, { title: "Audit test quote", contactId: person.id, currency: "INR", lines: [{ description: "Design", quantity: 1, unitPrice: "10.00" }] });
    assert.equal(quote.status, 201); const quoteBody = await quote.json(); assert.match(quoteBody.auditWarning, /event log/i);
    const expectedCustomer = Object.fromEntries(["name", "company", "email", "phone"].map((key) => [key, person[key]]));
    const approved = await call(`/api/customer-work/quotes/${quoteBody.id}/decision`, token, { revision: quoteBody.revision, status: "approved", expectedSeller, expectedCustomer });
    assert.equal(approved.status, 200); const approvedBody = await approved.json(); assert.equal(approvedBody.status, "approved"); assert.match(approvedBody.auditWarning, /event log/i);
    const issued = await call("/api/auth/recovery-code", token, { currentPassword: "synthetic-password-123" });
    assert.equal(issued.status, 200);
    const issuedBody = await issued.json();
    assert.ok(issuedBody.code);
    assert.match(issuedBody.auditWarning, /data was saved.*event log/i);
    const recovery = await call("/api/auth/recover", null, { email: "search@example.test", code: issuedBody.code, newPassword: "new-synthetic-password-456" });
    assert.equal(recovery.status, 200);
    const recoveredBody = await recovery.json();
    assert.ok(recoveredBody.replacementCode);
    assert.notEqual(recoveredBody.replacementCode, issuedBody.code);
    assert.match(recoveredBody.auditWarning, /data was saved.*event log/i);
    const login = await call("/api/auth/login", null, { email: "search@example.test", password: "new-synthetic-password-456" });
    assert.equal(login.status, 200);
    const newToken = (await login.json()).session.token;
    const changed = await call("/api/auth/password", newToken, { currentPassword: "new-synthetic-password-456", newPassword: "final-synthetic-password-789" });
    assert.equal(changed.status, 200); assert.match((await changed.json()).auditWarning, /data was saved.*event log/i);
    assert.equal((await call("/api/auth/login", null, { email: "search@example.test", password: "final-synthetic-password-789" })).status, 200);
  } finally {
    if (child.exitCode === null && child.signalCode === null) { const exited = new Promise((resolve) => child.once("exit", resolve)); child.kill(); await exited; }
    await rm(root, { recursive: true, force: true });
  }
});
