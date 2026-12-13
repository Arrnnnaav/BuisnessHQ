import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

let baseUrl = process.env.BUSINESSOS_URL ?? "http://127.0.0.1:4173";
const requireAi = process.env.BUSINESSOS_E2E_REQUIRE_AI === "1";
// By default the smoke test owns a temporary server and data directory. Supplying a
// BUSINESSOS_URL targets an already-running deployment instead.
const isolated = process.env.BUSINESSOS_E2E_ISOLATED !== "0" && !process.env.BUSINESSOS_URL;
const credentials = { name: "Demo Owner", email: "demo.owner@businessos.local", password: "DemoBusinessOS!2026" };
let child = null;
let isolatedRoot = null;
let serverOutput = "";

const request = async (path, { token, method = "GET", body } = {}) => {
  let response;
  try { response = await fetch(`${baseUrl}${path}`, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined }); }
  catch (error) { throw new Error(`${path}: network request failed${serverOutput ? `\nServer output:\n${serverOutput}` : ""}`, { cause: error }); }
  const result = await response.json();
  if (!response.ok) throw new Error(`${path}: ${result.error ?? response.status}`);
  return result;
};

const expectRejected = async (path, { token, method = "POST", body } = {}) => {
  const response = await fetch(`${baseUrl}${path}`, { method, headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
  const result = await response.json();
  if (response.ok) throw new Error(`${path}: expected the release gate to reject this request`);
  return result;
};

const freePort = () => new Promise((accept, reject) => {
  const probe = createServer();
  probe.once("error", reject);
  probe.listen(0, "127.0.0.1", () => { const { port } = probe.address(); probe.close(() => accept(port)); });
});

async function startIsolatedServer() {
  isolatedRoot = await mkdtemp(join(tmpdir(), "businessos-e2e-"));
  const port = await freePort();
  baseUrl = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, [resolve("apps/server.mjs")], {
    cwd: resolve("."),
    windowsHide: true,
    env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", BUSINESSOS_DATA_ROOT: isolatedRoot, BUSINESSOS_DEVELOPER_MODE: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (chunk) => { serverOutput += chunk; });
  child.stderr.on("data", (chunk) => { serverOutput += chunk; });
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (child.exitCode != null) throw new Error(`Isolated server exited with ${child.exitCode}\n${serverOutput}`);
    try { await request("/api/health"); return; }
    catch { await new Promise((accept) => setTimeout(accept, 100)); }
  }
  throw new Error(`Isolated server did not become ready\n${serverOutput}`);
}

async function run() {
  if (isolated) await startIsolatedServer();
  const status = await request("/api/auth/status");
  const account = status.initialized ? await request("/api/auth/login", { method: "POST", body: credentials }) : await request("/api/auth/register", { method: "POST", body: credentials });
  const token = account.session.token;
  let state = await request("/api/state", { token });
  const apps = await request("/api/apps", { token });
  const catalogApp = apps.find((item) => item.id === "catalog");
  const crmApp = apps.find((item) => item.id === "crm");
  const plannedEmail = apps.find((item) => item.id === "email");
  if (!catalogApp?.installable || !crmApp?.installable || plannedEmail?.installable !== false) throw new Error("Marketplace readiness labels are incorrect");
  const rejectedInstall = await expectRejected("/api/apps/email/install", { token });
  if (!/cannot be installed/i.test(rejectedInstall.error ?? "")) throw new Error("Planned app installation was not rejected by the server release gate");
  if (state.profile.businessName !== "ABizCreator Demo") await request("/api/demo/seed", { token, method: "POST", body: {} });
  await request("/api/apps/crm/install", { token, method: "POST" });
  await request("/api/apps/projects/install", { token, method: "POST" });
  await request("/api/apps/quotations/install", { token, method: "POST" });
  const prospect = await request("/api/crm/research-prospects", { token, method: "POST", body: { name: "Synthetic research prospect", sourceUrl: "https://example.test/business", observation: "Public business listing", observedOn: "2026-11-05" } });
  if (prospect.contact.email || prospect.lead.research.sourceUrl !== "https://example.test/business") throw new Error("Research prospect evidence was not saved");
  const contact = await request("/api/customer-work/contacts", { token, method: "POST", body: { name: "Synthetic buyer", email: "buyer@example.test" } });
  const lead = await request("/api/customer-work/leads", { token, method: "POST", body: { title: "Synthetic brochure enquiry", contactId: contact.id } });
  const appointment = await request("/api/customer-work/appointments", { token, method: "POST", body: { title: "Synthetic design call", contactId: contact.id, leadId: lead.id, startAt: "2026-11-02T10:00:00Z", endAt: "2026-11-02T10:30:00Z" } });
  const bookingStart = new Date(Date.now() + 4 * 60 * 60_000); const bookingEnd = new Date(bookingStart.getTime() + 30 * 60_000);
  const offered = await request("/api/crm/booking-slots", { token, method: "POST", body: { title: "Synthetic public call", startAt: bookingStart.toISOString(), endAt: bookingEnd.toISOString() } });
  const available = await request(`/api/crm/booking/${account.user.id}`);
  if (!available.slots.some((slot) => slot.id === offered.id)) throw new Error("Public booking slot was not offered");
  const booking = await request(`/api/crm/booking/${account.user.id}/${offered.id}`, { method: "POST", body: { submissionId: "synthetic-public-booking-1", name: "Synthetic visitor", email: "visitor@example.test", detail: "Needs a quote", consentText: "Agreed to share contact details for booking", consentAccepted: true } });
  if (!booking.accepted || !(await request(`/api/crm/booking/${account.user.id}`)).slots.some((slot) => slot.id === offered.id)) throw new Error("Pending booking request was not accepted");
  const appointments = await request("/api/customer-work/appointments", { token });
  const pendingBooking = appointments.find((item) => item.booking?.submissionId === "synthetic-public-booking-1");
  if (!pendingBooking?.booking.pending) throw new Error("Booking request was not recorded for owner confirmation");
  const confirmedBooking = await request(`/api/customer-work/appointments/${pendingBooking.id}`, { token, method: "PUT", body: { revision: pendingBooking.revision, status: "confirmed" } });
  if (confirmedBooking.status !== "confirmed" || confirmedBooking.booking.pending || (await request(`/api/crm/booking/${account.user.id}`)).slots.some((slot) => slot.id === offered.id)) throw new Error("Owner booking confirmation failed");
  const project = await request("/api/customer-work/projects", { token, method: "POST", body: { title: "Synthetic brochure job", contactId: contact.id } });
  const quote = await request("/api/customer-work/quotes", { token, method: "POST", body: { title: "Synthetic brochure quote", contactId: contact.id, currency: "INR", lines: [{ description: "Brochure print", quantity: 2, unitPrice: "10.50" }] } });
  const profileAtApproval = (await request("/api/state", { token })).profile;
  const expectedSeller = Object.fromEntries(["businessName", "email", "phone", "address", "city", "state", "country", "postalCode"].map((key) => [key, String(profileAtApproval[key] ?? "").trim()]));
  const expectedCustomer = Object.fromEntries(["name", "company", "email", "phone"].map((key) => [key, contact[key] ?? ""]));
  const approvedQuote = await request(`/api/customer-work/quotes/${quote.id}/decision`, { token, method: "POST", body: { revision: quote.revision, status: "approved", expectedSeller, expectedCustomer } });
  if (approvedQuote.totalMinor !== 2100 || !lead.id || !project.id || !appointment.id) throw new Error("Customer work flow failed");
  const question = await request("/api/seo/visibility/prompts", { token, method: "POST", body: { prompt: "Who prints brochures locally?", engine: "Synthetic search", locale: "en-IN Jaipur", context: "Synthetic signed-out session" } });
  // Keep the synthetic sample inside the report window across process clock jitter.
  const observation = await request("/api/seo/visibility", { token, method: "POST", body: { prompt: question.prompt, engine: question.engine, locale: question.locale, context: question.context, checkedAt: new Date(Date.now() - 60_000).toISOString(), brandMentioned: null, answerCorrect: null, citations: [], evidence: "Synthetic owner-recorded answer" } });
  const visibility = await request("/api/seo/visibility", { token });
  if (visibility.prompts[0]?.id !== question.id || visibility.records[0]?.id !== observation.id || visibility.report.current.questions !== 1) throw new Error("Visibility evidence flow failed");
  const workspace = await request("/api/workspace/export", { token });
  if (workspace.data.customerWork.quotes[0]?.id !== quote.id || workspace.data.customerWork.appointments[0]?.id !== appointment.id || workspace.data.customerWork.booking_slots[0]?.id !== offered.id || workspace.data.visibility.questions[0]?.id !== question.id || workspace.excluded.length < 1) throw new Error("Workspace data export failed");
  await request("/api/profile", { token, method: "PUT", body: { localModel: "qwen3:4b-instruct", aiMode: "private" } });
  state = await request("/api/state", { token });
  const approval = state.approvals[0];
  if (approval) {
    await assert.rejects(request(`/api/approvals/${approval.id}`, { token, method: "POST", body: { decision: "approved", expectedUpdatedAt: "stale" } }), /Approval changed/);
    await request(`/api/approvals/${approval.id}`, { token, method: "POST", body: { decision: "approved", comment: "Approved during isolated local demo validation", expectedUpdatedAt: approval.updatedAt } });
  }
  const semantic = await request("/api/semantic/reindex", { token, method: "POST", body: {} });
  const ai = requireAi
    ? await request("/api/ai/chat", { token, method: "POST", body: { prompt: "Using only the company context, name two verified services and one safe local SEO priority. Keep it concise.", requiresPrivate: true } })
    : { provider: "skipped", model: "not-required", usage: { outputTokens: 0 }, text: "AI generation not required; set BUSINESSOS_E2E_REQUIRE_AI=1 to test Ollama" };
  state = await request("/api/state", { token });
  if (state.profile.externalWritesEnabled !== false) throw new Error("Demo safety invariant failed: external writes must remain disabled");
  if (state.catalog.length < 1 || state.brain.length < 1) throw new Error("Demo seed invariant failed: catalog and Company Brain must contain data");
  await request("/api/auth/logout", { token, method: "POST" });
  const revoked = await fetch(`${baseUrl}/api/state`, { headers: { authorization: `Bearer ${token}` } });
  if (revoked.status !== 401) throw new Error("Signed-out session still has access");
  const signedInAgain = await request("/api/auth/login", { method: "POST", body: { email: credentials.email, password: credentials.password } });
  const restoredWork = await request("/api/customer-work/quotes", { token: signedInAgain.session.token });
  if (!restoredWork.some((item) => item.id === quote.id && item.status === "approved")) throw new Error("Customer work was not available after signing in again");
  console.log(JSON.stringify({ owner: account.user.email, business: state.profile.businessName, environment: state.profile.environment, isolated, externalWritesEnabled: state.profile.externalWritesEnabled, catalogItems: state.catalog.length, brainRecords: state.brain.length, marketplace: { installable: apps.filter((item) => item.installable).length, plannedInstallRejected: true }, customerWork: { contact: Boolean(contact.id), lead: Boolean(lead.id), appointment: Boolean(appointment.id), project: Boolean(project.id), approvedQuoteMinor: approvedQuote.totalMinor }, visibility: { savedQuestions: visibility.prompts.length, recordedObservations: visibility.records.length, currentQuestionContexts: visibility.report.current.questions }, workspaceExport: { formatVersion: workspace.formatVersion, excludesCredentials: workspace.excluded.includes("API keys and OAuth tokens") }, semanticDocuments: semantic.indexed, semanticDeferred: state.audit.some((entry) => entry.action === "semantic.index-deferred"), pendingApprovals: state.approvals.length, workflowRuns: state.workflows.length, ai: { provider: ai.provider, model: ai.model, outputTokens: ai.usage.outputTokens, response: ai.text } }, null, 2));
}

try { await run(); }
finally {
  if (child && child.exitCode == null) child.kill();
  if (isolatedRoot) await rm(isolatedRoot, { recursive: true, force: true });
}
