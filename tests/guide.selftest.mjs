import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AuditLog, GuideService, PluginLifecycle, PluginManager, TaskStore } from "../core/runtime/index.mjs";

const dir = await mkdtemp(join(tmpdir(), "businessos-guide-"));
const audit = new AuditLog();
const plugins = new PluginManager({ root: resolve("plugins") });
await plugins.discover();

const lifecycle = new PluginLifecycle({ stateFile: join(dir, "installations.json"), pluginManager: plugins, audit });
await lifecycle.load();
const tasks = new TaskStore({ stateFile: join(dir, "tasks.json") });
await tasks.load();

const TENANT = "owner-1";
await lifecycle.ensureDefaults(TENANT);

// No AI is passed: the Guide must work fully on a machine with nothing configured.
const guide = new GuideService({ lifecycle, tasks, audit, pluginManager: plugins });

// --- Recommendation is deterministic (spec section 11) -----------------------------
// The capability index decides; a model only rewords. Same goal, same answer, every time.
const crm = await guide.recommend(TENANT, "I need to keep track of customer follow-ups");
assert.equal(crm.recommended_plugin, "crm");
assert.equal(crm.already_installed, false);
assert.ok(crm.required_capabilities.length > 0, "recommendation should cite declared capabilities");
const again = await guide.recommend(TENANT, "I need to keep track of customer follow-ups");
assert.deepEqual(again.recommended_plugin, crm.recommended_plugin);

// Goals an owner would actually type, in their words rather than the manifest's.
const cases = [
  ["I want to send quotes to customers", "quotations"],
  ["help me show up on google", "seo"],
  ["what should I charge for brochures", "pricing"],
  ["I need to reply to bad reviews", "google_business"],
];
for (const [goal, expected] of cases) {
  const result = await guide.recommend(TENANT, goal);
  assert.equal(result.recommended_plugin, expected, `"${goal}" should recommend ${expected}, got ${result.recommended_plugin}`);
}

for (const [text, route] of [["post to instagram every week", "/social-publishing"], ["I want to message customers on whatsapp", "/whatsapp-automation"]]) assert.equal((await guide.message(TENANT, { text, route: "/home" })).actions[0]?.route, route, text);

// An app the owner already has is not re-recommended as an install.
const owned = await guide.recommend(TENANT, "manage my product catalog and services");
assert.equal(owned.recommended_plugin, "catalog");
assert.equal(owned.already_installed, true);

// A goal nothing covers gets an honest "no", not a nearest guess.
const nothing = await guide.recommend(TENANT, "xyzzy plugh quuxbaz");
assert.equal(nothing.recommended_plugin, null);
assert.match(nothing.reason, /No installed or available app/);

// --- Actions are validated, never trusted (spec sections 39, 40, 62) ---------------
const actions = guide.actions;
assert.deepEqual(actions.validate(TENANT, { type: "navigation.open", route: "/tasks" }), { type: "navigation.open", route: "/tasks" });
// A route the registry does not know is refused even though it looks plausible.
assert.throws(() => actions.validate(TENANT, { type: "navigation.open", route: "/admin" }), /Unknown route/);
assert.throws(() => actions.validate(TENANT, { type: "navigation.open", route: "/apps/crm" }), /Unknown route/);
assert.throws(() => actions.validate(TENANT, { type: "plugin.install", plugin_id: "not-real" }), /Unknown app/);
assert.throws(() => actions.validate(TENANT, { type: "sql.execute", query: "drop table" }), /cannot perform/);
assert.throws(() => actions.validate(TENANT, { type: "tasks.create", title: "   " }), /needs a title/);

// Installing through the Guide goes through the real lifecycle (spec section 41).
const installed = await actions.execute(TENANT, { type: "plugin.install", plugin_id: "crm" });
assert.equal(installed.plugin_id, "crm");
assert.equal(lifecycle.navigationFor(TENANT).tree().plugins.at(-1).id, "crm", "installed app lands at the bottom of Growth Apps");
// Once installed, its route becomes navigable — the route table follows real state.
assert.deepEqual(actions.validate(TENANT, { type: "navigation.open", route: "/apps/crm" }), { type: "navigation.open", route: "/apps/crm" });

// Tasks are core, and record what put them on the list.
const created = await actions.execute(TENANT, { type: "tasks.create", title: "Call the paper supplier" });
assert.equal(created.task.title, "Call the paper supplier");
assert.equal(created.task.source, "guide");
assert.equal(tasks.list(TENANT, { status: "open" }).length, 1);

// --- Page help and context (spec sections 9, 32) -----------------------------------
const explained = guide.explainPage(TENANT, "/needs-you");
assert.equal(explained.known, true);
assert.match(explained.text, /approval/i);
assert.equal(guide.explainPage(TENANT, "/nowhere").known, false);

const context = guide.context(TENANT, { route: "/apps/seo" });
assert.equal(context.route, "/apps/seo");
assert.equal(context.page.title, "SEO Intelligence Suite", "a plugin route describes the plugin");
assert.ok(context.installedApps.includes("seo"));
assert.equal(context.openTasks, 1);

// --- One backend for the panel and the Ask page (spec section 7) -------------------
const pageQuestion = await guide.message(TENANT, { text: "what is this page?", route: "/company-brain" });
assert.equal(pageQuestion.kind, "page-help");
assert.match(pageQuestion.text, /Company Brain/);

const goalMessage = await guide.message(TENANT, { text: "I need to send proposals", route: "/home" });
assert.equal(goalMessage.kind, "recommendation");
assert.equal(goalMessage.recommendation.recommended_plugin, "quotations");
assert.equal(goalMessage.actions[0].type, "plugin.install");

// An already-installed match offers to open it rather than install it again.
const openMessage = await guide.message(TENANT, { text: "I want to manage my product catalog", route: "/home" });
assert.equal(openMessage.actions[0].type, "navigation.open");
assert.equal(openMessage.actions[0].route, "/apps/catalog");
const setupMessage = await guide.message(TENANT, { text: "help me connect Search Console", route: "/connections" });
assert.equal(setupMessage.kind, "setup");
assert.equal(setupMessage.setup.url, "https://search.google.com/search-console");
assert.ok(setupMessage.setup.steps.every((step) => !/(password|secret|token)\s*[:=]\s*\S+/i.test(JSON.stringify(step))));

// A "where is it" question is a pointing question: the answer is a highlight, not prose.
// Classified on the server so the panel and the Ask page cannot drift apart.
const pointing = await guide.message(TENANT, { text: "where do I turn off an app", route: "/apps" });
assert.equal(pointing.kind, "point");
assert.equal(pointing.goal, "where do I turn off an app");
for (const phrase of ["show me the save button", "which button cancels this", "I can't find the settings"]) {
  assert.equal((await guide.message(TENANT, { text: phrase, route: "/apps" })).kind, "point", phrase);
}
// "Where am I" is about the page, not a control, so it stays page help.
assert.equal((await guide.message(TENANT, { text: "where am i?", route: "/apps" })).kind, "page-help");

await assert.rejects(() => guide.message(TENANT, { text: "   " }), /Ask a question first/);

// --- Central assistant: voice-friendly intents and guardrail tiers ------------------
// Owner-only work is refused and pointed at, even when phrased as a polite command.
for (const [phrase, where] of [["pay the supplier 5000", "/payables"], ["send this invoice to Ravi", "/receivables"], ["please delete all journals", "/accounting"], ["can you publish my instagram post", "/social-publishing"], ["approve everything", "/needs-you"]]) {
  const refused = await guide.message(TENANT, { text: phrase, route: "/home" });
  assert.equal(refused.kind, "owner-only", phrase);
  assert.match(refused.text, /only you/);
  assert.deepEqual(refused.actions.map((action) => [action.type, action.route, action.risk]), [["navigation.open", where, "safe"]], phrase);
}
// Asking for help with the same work is not refused.
assert.equal((await guide.message(TENANT, { text: "I need to send proposals", route: "/home" })).kind, "recommendation");

// "open X" resolves to a registry route and is the only auto-runnable tier.
const opened = await guide.message(TENANT, { text: "open invoices", route: "/home" });
assert.equal(opened.kind, "navigate");
assert.deepEqual(opened.actions.map((action) => [action.route, action.risk]), [["/receivables", "safe"]]);
assert.equal((await guide.message(TENANT, { text: "go to the reports page", route: "/home" })).actions[0].route, "/financial-reports");
assert.equal((await guide.message(TENANT, { text: "take me to settings.", route: "/home" })).actions[0].route, "/settings");
// Whole-word matching only: short or generic words never land on an unrelated screen.
assert.equal((await guide.message(TENANT, { text: "open the app", route: "/home" })).actions?.[0]?.route ?? null, "/apps");
assert.equal((await guide.message(TENANT, { text: "open bill", route: "/home" })).actions[0].route, "/billing");
assert.notEqual((await guide.message(TENANT, { text: "open it", route: "/home" })).kind, "navigate");


// A reminder is proposed, never created, until the owner confirms.
const before = tasks.list(TENANT).length;
const remind = await guide.message(TENANT, { text: "remind me to call the printer on Friday", route: "/home" });
assert.equal(remind.kind, "confirm");
assert.deepEqual(remind.actions.map((action) => [action.type, action.title, action.risk]), [["tasks.create", "call the printer on Friday", "confirm"]]);
assert.equal(tasks.list(TENANT).length, before);

// "How do I…" names the real buttons on the screen where the work is done.
const how = await guide.message(TENANT, { text: "how do I record a supplier bill?", route: "/home" });
assert.equal(how.kind, "how-to");
assert.equal(how.actions[0].route, "/payables");
assert.ok(how.steps.some((step) => /Record payment/.test(step)));
const here = await guide.message(TENANT, { text: "what can I do here?", route: "/accounting" });
assert.ok(here.steps.length > 0, "page help includes steps");

// A model answer only ever becomes buttons for routes the registry knows.
const generate = async () => ({ text: "Go to /receivables and press Record payment. Or try /admin or /apps/not-installed.", provider: "stub" });
const answered = await guide.message(TENANT, { text: "what should I do first this morning", route: "/home" }, { generate });
assert.equal(answered.kind, "answer");
assert.deepEqual(answered.actions.map((action) => action.route), ["/receivables"]);
const broken = await guide.message(TENANT, { text: "what should I do first this morning", route: "/home" }, { generate: async () => { throw new Error("offline"); } });
assert.equal(broken.kind, "fallback");

// --- Suggestions are evidence-backed (spec section 35) -----------------------------
// Nothing is wrong yet, so nothing is suggested. "Recommend because it exists" is exactly
// what the spec forbids.
assert.deepEqual(guide.suggestions(TENANT), []);
await lifecycle.disable(TENANT, "pricing");
await lifecycle.disable(TENANT, "catalog");
await lifecycle.enable(TENANT, "pricing");
const suggestions = guide.suggestions(TENANT);
assert.ok(suggestions.length > 0, "a broken dependency should produce a suggestion");
assert.ok(suggestions.every((item) => item.evidence), "every suggestion names its evidence");
assert.match(suggestions.find((item) => item.id === "setup:pricing").text, /catalog/);

// Guide activity is attributable (spec section 49).
assert.ok(audit.list({ action: "guide.recommendation" }).length > 0);
assert.ok(audit.list({ action: "guide.action" }).length > 0);

await rm(dir, { recursive: true, force: true });
console.log(`guide self-test passed (${guide.recommender.index.size} apps indexed)`);

// Data questions are answered from the owner's CRM records without an AI model.
{
  const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
  const records = { contacts: [{ id: "c1", name: "Sana" }, { id: "c2", name: "Priya" }, { id: "c3", name: "Neha" }], leads: [{ id: "l1", contactId: "c1", title: "Facial", status: "new", followUpDate: day(-2) }, { id: "l2", contactId: "c2", title: "Bridal", status: "qualified", followUpDate: day(3) }, { id: "l3", contactId: "c2", title: "Won", status: "won", followUpDate: day(-5) }, { id: "l4", contactId: "c3", title: "Today", status: "new", followUpDate: day(0) }], appointments: [{ id: "a1", contactId: "c1", title: "Haircut", status: "planned", startAt: new Date(Date.now() + 3600000).toISOString() }] };
  const dataGuide = new GuideService({ lifecycle, tasks, audit, pluginManager: plugins, records: (_tenant, kind) => records[kind], timeZoneFor: () => "UTC" });
  const overdue = await dataGuide.message("tenant-data", { text: "Which leads are overdue?", route: "/home" });
  assert.equal(overdue.kind, "answer"); assert.match(overdue.text, /^1 overdue: Sana\. Due today: Neha\. Next 7 days: Priya \(.+\)\.$/);
  const today = await dataGuide.message("tenant-data", { text: "What appointments do I have today?", route: "/home" });
  assert.equal(today.kind, "answer"); assert.match(today.text, /1 appointment today: .*Sana/);
  const noCrm = new GuideService({ lifecycle, tasks, audit, pluginManager: plugins, records: () => null });
  assert.notEqual((await noCrm.message("tenant-data", { text: "Which leads are overdue?", route: "/home" })).kind, "answer", "without the CRM the assistant falls back to its usual help");
  console.log("guide data answers self-test passed (overdue follow-ups and today's appointments from records)");
}

// Money questions use the owner's books and exact arithmetic, never a model.
{
  const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
  const money = { currency: "INR", owed: [{ name: "Asha", dueDate: day(-9), amountMinor: 1000050 }, { name: "Asha", dueDate: day(9), amountMinor: 100000 }, { name: "Ravi", dueDate: day(9), amountMinor: 200000 }], owe: [{ name: "Paper Mart", dueDate: day(3), amountMinor: 50000 }],
    report: () => ({ profitAndLoss: { totalRevenueMinor: 500000, totalExpenseMinor: 700000, netProfitMinor: -200000 }, cashFlow: { cashAccounts: [{ name: "Bank" }], closingCashMinor: 123400 } }) };
  const books = new GuideService({ lifecycle, tasks, audit, pluginManager: plugins, money: (_tenant, kind) => money[kind], timeZoneFor: () => "UTC" });
  const says = (text) => books.recordsAnswer("tenant-data", text)?.text.replaceAll("\u00a0", " ") ?? null;
  assert.equal(says("Who owes me money?"), "Customers owe you ₹13,000.50, of which ₹10,000.50 is overdue: Asha ₹11,000.50 (₹10,000.50 overdue), Ravi ₹2,000.00.");
  assert.equal(says("which invoices are overdue"), "Customers owe you ₹10,000.50 overdue: Asha ₹10,000.50.");
  for (const text of ["What do I owe?", "how much do we owe suppliers", "unpaid supplier bills", "who should I pay"]) assert.equal(says(text), "You owe suppliers ₹500.00: Paper Mart ₹500.00.", text);
  assert.match(says("how much cash do I have"), /^₹1,234\.00 in Bank/);
  assert.equal(says("How much profit this month?"), "This month so far: sales ₹5,000.00, expenses ₹7,000.00, loss ₹2,000.00.");
  for (const text of ["how do I record a supplier bill", "write a polite reminder", "what should I charge for brochures", "Which leads are overdue?", "make a sales plan"]) assert.equal(says(text), null, text);
  assert.equal(new GuideService({ lifecycle, tasks, audit, pluginManager: plugins, money: () => null }).recordsAnswer("x", "who owes me money"), null, "no books yet");
  console.log("guide money answers self-test passed");
}
