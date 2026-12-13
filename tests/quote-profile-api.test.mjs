import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { access, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { startLocalServer } from "../apps/desktop/server-lifecycle.mjs";

test("a profile change cannot overtake approval of a reviewed quote", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-quote-profile-"));
  let server;
  try {
    server = await startLocalServer({ executable: process.execPath, script: resolve("apps/server.mjs"), appRoot: process.cwd(), dataRoot: root,
      spawnProcess: (exe, args, settings) => spawn(exe, ["--import", pathToFileURL(resolve("tests/fixtures/pause-quote-approval.mjs")).href, ...args], settings) });
    const call = (path, method, input, token) => fetch(`${server.url}${path}`, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(input ? { body: JSON.stringify(input) } : {}), signal: AbortSignal.timeout(10000) });
    const registration = await call("/api/auth/register", "POST", { name: "Owner", email: "owner@example.test", password: "synthetic-password-123" });
    const token = (await registration.json()).session.token;
    for (const app of ["crm", "quotations"]) assert.equal((await call(`/api/apps/${app}/install`, "POST", {}, token)).status, 201);
    assert.equal((await call("/api/profile", "PUT", { legalName: "Original" }, token)).status, 200);
    const profile = (await (await call("/api/state", "GET", null, token)).json()).profile;
    const seller = Object.fromEntries(["businessName", "legalName", "email", "phone", "address", "city", "state", "country", "postalCode"].map((key) => [key, String(profile[key] ?? "").trim()]));
    const contact = await (await call("/api/customer-work/contacts", "POST", { name: "Customer" }, token)).json();
    const quote = await (await call("/api/customer-work/quotes", "POST", { title: "Signs", contactId: contact.id, currency: "USD", lines: [{ description: "Design", quantity: 1, unitPrice: "10" }] }, token)).json();
    const customer = Object.fromEntries(["name", "company", "email", "phone"].map((key) => [key, contact[key]]));
    const approval = call(`/api/customer-work/quotes/${quote.id}/decision`, "POST", { revision: quote.revision, status: "approved", expectedSeller: seller, expectedCustomer: customer }, token);
    const waitFor = async (name) => { for (let i = 0; i < 500; i++) { try { await access(join(root, name)); return; } catch { await new Promise((resolve) => setTimeout(resolve, 10)); } } throw new Error(`Missing synthetic marker: ${name}`); };
    await waitFor("quote-waiting");
    let updateFinished = false;
    const update = call("/api/profile", "PUT", { legalName: "Changed" }, token).then((response) => { updateFinished = true; return response; });
    await waitFor("profile-update-entered");
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(updateFinished, false, "profile update must wait for the approved quote write");
    await writeFile(join(root, "quote-release"), "release");
    const approved = await approval; assert.equal(approved.status, 200); assert.equal((await approved.json()).sellerSnapshot.legalName, "Original");
    assert.equal((await update).status, 200);
    assert.equal((await (await call("/api/state", "GET", null, token)).json()).profile.legalName, "Changed");
  } finally { await writeFile(join(root, "quote-release"), "release").catch(() => {}); if (server) await server.stop().catch(() => {}); await rm(root, { recursive: true, force: true }); }
});
