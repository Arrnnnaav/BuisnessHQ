import { CapabilityRecommender } from "./capability-recommender.mjs";
import { GuideActions } from "./guide-actions.mjs";
import { listSetupPlaybooks, setupPlaybook } from "./pointai/setup-playbooks.mjs";

// The BusinessOS Guide (adopted guide spec; ruling R5 makes it core rather than a plugin).
//
// Two rules shape this file:
//
//  1. The Guide must work on a workspace with nothing installed and no AI configured —
//     that is exactly when an owner needs to be told what to install. So every answer is
//     produced deterministically first, and a model is only ever used to reword it.
//  2. Nothing a model says is executed. Actions are proposals; `GuideActions` validates
//     them before anything happens.

// Page explanations are written here rather than generated, so the description of a screen
// is stable, reviewable, and correct even offline. `how` names the real headings and
// buttons on each screen, so "how do I…" answers point at things the owner can see.
const PAGE_HELP = {
  "/home": {
    title: "Home",
    what: "Your daily summary: what changed, what needs a decision from you, and what to do next.",
    can: ["See what the system did recently", "Pick up anything waiting on you"],
    how: ["Read the cards top to bottom — the first one is the most urgent", "Click a card to open the screen where that work is done"],
  },
  "/company-brain": {
    title: "Company Brain",
    what: "The verified facts about your business that every app and answer is grounded in.",
    can: ["Add a fact about how you work", "Correct something the system learned wrongly"],
    how: ["Add or correct a fact in the list", "Under 'Turn a workflow into a procedure', pick a workflow and press 'Use as draft'"],
  },
  "/needs-you": {
    title: "Needs You",
    what: "Work the system prepared but will not do without your approval.",
    can: ["Approve or reject a proposed action", "See exactly what would change before it happens"],
    how: ["Open an item and read exactly what will change", "Approve to let it run, or reject to stop it — decided items move to 'Recently decided'"],
  },
  "/ask": {
    title: "Ask BusinessOS",
    what: "Ask about your business in plain language, grounded in your own data.",
    can: ["Ask what is working", "Ask what to do next"],
    how: ["Type a question and press 'Ask BusinessOS'", "Under 'Prepare a bounded plan', describe an outcome and press 'Propose plan' — it waits in Needs You for approval"],
  },
  "/business-profile": {
    title: "Business Profile",
    what: "Your company details. Everything else builds on these, so they are worth getting right.",
    can: ["Set your trading name, location and services", "Choose how private your AI should be"],
    how: ["Fill in your details", "Press 'Save profile'", "New here? 'Apply onboarding defaults' fills a sensible starting point"],
  },
  "/tasks": {
    title: "Tasks",
    what: "Your to-do list, including work the system suggests.",
    can: ["Add a reminder", "Mark work done"],
    how: ["Press 'Done' when finished, 'Dismiss' if it no longer matters, 'Reopen' to bring one back", "Or tell the assistant: 'remind me to call the printer on Friday'"],
  },
  "/accounting": {
    title: "Accounting",
    what: "Your books: chart of accounts and double-entry journals. Posted entries cannot be edited, only reversed.",
    can: ["Add an account", "Post a journal", "Reverse a mistake", "Lock a finished period"],
    how: ["First time: 'Set business currency'", "Under 'Chart of accounts', press 'Add' for each account you need", "Under 'Post a journal', enter balanced debit and credit lines and post", "To fix a mistake, press 'Reverse' on the entry, then 'Post reversal'", "When a month is closed, press 'Lock period'"],
  },
  "/financial-reports": {
    title: "Reports",
    what: "Profit & loss, balance sheet and general ledger built from your posted journals.",
    can: ["See profit for a period", "See what you own and owe", "Export to a spreadsheet"],
    how: ["Pick a tab: 'Profit & loss', 'Balance sheet' or 'General ledger'", "Press 'Download CSV' to export the report you are looking at"],
  },
  "/receivables": {
    title: "Invoices",
    what: "Invoices from accepted quotes, customer payments and credit notes.",
    can: ["Issue an invoice", "Record a payment", "Issue a credit note"],
    how: ["Needs accounting first — press 'Set up accounting' if shown", "Under 'Issue accepted quote', pick the quote to invoice", "On an invoice, press 'Record payment' when the customer pays", "Press 'Issue credit' to refund or correct an invoice"],
  },
  "/payables": {
    title: "Bills & Expenses",
    what: "Suppliers, bills you owe and expenses you already paid.",
    can: ["Add a supplier", "Record a bill or expense", "Record paying a bill"],
    how: ["Under 'Add supplier', fill in details and press 'Save supplier'", "Under 'Record bill or paid expense', enter the amount and account", "On a supplier bill, press 'Record payment' once you pay it", "Check 'Posting accounts' once and press 'Save mappings'"],
  },
  "/bank-reconciliation": {
    title: "Bank Reconciliation",
    what: "Check your books against your bank statement, line by line, until they agree.",
    can: ["Import a bank statement", "Match statement lines to your books", "Record bank fees and interest", "Finish a statement with a receipt"],
    how: ["Download your statement as CSV from your bank's website", "Under 'Import a statement', pick the bank account, enter the opening and closing balances, choose the file and press 'Import statement'", "Press 'Accept' on each suggested match, or 'Find match' to pick one yourself", "For fees or interest your books don't have yet, press 'Record in books'", "When every line is matched, press 'Finish reconciliation'"],
  },
  "/billing": {
    title: "Create Bill",
    what: "Make a GST-ready sales bill for a customer and keep your sales history.",
    can: ["Create a bill", "Reuse a bill template", "Look up past sales"],
    how: ["First time: complete 'Set up billing'", "Under 'New bill', add the customer and items", "Save it — it appears in 'Sales history'", "Save frequent bills as 'Bill templates'"],
  },
  "/whatsapp-automation": {
    title: "WhatsApp",
    what: "Approved WhatsApp templates, customer consent and scheduled messages.",
    can: ["Record a customer's consent", "Schedule a message", "Pause automation"],
    how: ["Under 'Record consent', add the customer and press 'Save consent' — no consent, no message", "Under 'Schedule a message', pick an approved template and press 'Schedule'", "Use 'Automation controls' and 'Save controls' to pause or limit sending"],
  },
  "/social-publishing": {
    title: "Social Calendar",
    what: "Draft, approve and schedule posts for your connected social accounts.",
    can: ["Draft a post", "Schedule it after review", "Check which accounts are connected"],
    how: ["Connect an account under 'Publishing connections'", "Write it under 'Create text post draft'", "Check it under 'Review and schedule' — nothing posts until you approve the exact text"],
  },
  "/pointai-guide": {
    title: "PointAI Guide",
    what: "Step-by-step walkthroughs for setting up outside tools like Search Console, WordPress or email.",
    can: ["Follow a setup walkthrough on another website"],
    how: ["Pick a walkthrough", "Follow each highlighted step — PointAI never reads or stores your passwords"],
  },
  "/apps": {
    title: "Apps & Features",
    what: "Everything installed, how it is behaving, and what else you could add.",
    can: ["Turn an app off without losing its data", "Install something new"],
    how: ["Find the app card", "Use its switch to turn it on or off — turning off keeps your data"],
  },
  "/marketplace": {
    title: "Marketplace",
    what: "Capabilities you can add to your business.",
    can: ["Add an app", "Update one you already have"],
    how: ["Browse or search for what you need", "Press add on the app — it then appears under Growth Apps in the sidebar"],
  },
  "/connections": {
    title: "AI & Connections",
    what: "Which AI runs your work, and which of your accounts are connected.",
    can: ["Connect an account", "Choose between private and higher-quality AI"],
    how: ["Under 'AI providers', paste a key and press 'Verify and connect'", "Or press 'Download AI' to keep everything on this computer, free", "Press 'Remove key' to disconnect"],
  },
  "/test-lab": {
    title: "Test Lab",
    what: "Try actions safely. Nothing here leaves your computer.",
    can: ["Rehearse an action before allowing it for real"],
    how: ["Pick an action and run it — results are simulated and stay local"],
  },
  "/activity": {
    title: "Activity",
    what: "Everything the system did, and why.",
    can: ["Check what happened and when"],
    how: ["Scroll the list, newest first", "Open an entry to see who or what made it happen"],
  },
  "/settings": {
    title: "Settings",
    what: "Company, safety, notifications and data.",
    can: ["Control whether anything may be published outside your computer"],
    how: ["'Safety and privacy': control what may leave your computer", "'Encrypted desktop backup': back up or restore", "'Change password' and 'Recovery code' keep your account safe", "'Download workspace data' exports everything"],
  },
};

// "How do I…" topics mapped to the core screen where that work is done.
const TOPICS = [
  [/\binvoice|receivable|credit note|customer (paid|payment)/i, "/receivables"],
  [/\bgst\b|\bcreate (a )?bill\b|\bsales? bill|\bbilling\b/i, "/billing"],
  [/\bsupplier|expense|payable|vendor/i, "/payables"],
  [/\bbank statement|reconcil|bank fee|bank charge/i, "/bank-reconciliation"],
  [/\bjournal|ledger|chart of accounts|accounting|lock (the |a )?period|currency/i, "/accounting"],
  [/\breports?\b|profit|balance sheet|p ?& ?l\b/i, "/financial-reports"],
  [/\bwhatsapp|consent/i, "/whatsapp-automation"],
  [/\bsocial|instagram|facebook|linkedin\b/i, "/social-publishing"],
  [/\btasks?\b|reminder|to-?do/i, "/tasks"],
  [/\bapprov|needs you/i, "/needs-you"],
  [/\bbusiness profile|business name|company details/i, "/business-profile"],
  [/\bbackup|restore|password|recovery code|sign out|export/i, "/settings"],
  [/\bapi key|ai provider|ollama|gemini|openai|local model/i, "/connections"],
  [/\bcompany brain|\bfacts?\b|knowledge/i, "/company-brain"],
  [/\bactivity|history|audit/i, "/activity"],
];
const topicRoute = (text) => TOPICS.find(([pattern]) => pattern.test(text))?.[1] ?? null;

// Guardrail tiers. `safe` actions only change what the owner is looking at, so the
// assistant may run them straight away (including by voice). `confirm` actions change
// the workspace and need an explicit yes. Anything that moves money, speaks for the
// business or destroys data is owner-only: the assistant never does it, whatever a model
// or a misheard transcript says — it shows the owner where to do it themselves.
const RISK = { "navigation.open": "safe", "external.open": "confirm", "tasks.create": "confirm", "plugin.install": "confirm" };
const withRisk = (action) => ({ ...action, risk: RISK[action.type] ?? "confirm" });
const OWNER_ONLY = /^\s*(please\s+)?((can|could|would|will) you\s+)?(pay|transfer|refund|send|publish|post|delete|remove|approve|reject|reverse|lock|wipe|reset|share|change (my |the )?password|record (a )?payment|issue)\b/i;
const HOW_TO = /\b(how (do|can|should|would) (i|we)|how to|steps to|walk me through|teach me|explain how)\b/i;
const NAVIGATE = /^\s*(please\s+)?(open|go to|go back to|take me to|switch to|navigate to)\s+(?:the\s+|my\s+)?(.+?)(?:\s+(?:page|screen|tab))?[\s.!?]*$/i;
// Same calendar rules as the dashboard's follow-up inbox (plugins/customer-work/follow-up-date.js),
// copied because the packaged desktop app ships only the built dashboard, not its source.
function localCalendarDate(value, timeZone) {
  if (!value) return "";
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value); if (!Number.isFinite(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date); const part = (type) => parts.find((item) => item.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}
function followUpWindow(value, now, timeZone) {
  const due = localCalendarDate(value, timeZone); if (!due) return "unplanned";
  const today = localCalendarDate(now, timeZone); const last = new Date(`${today}T00:00:00Z`); last.setUTCDate(last.getUTCDate() + 7);
  return due < today ? "overdue" : due <= last.toISOString().slice(0, 10) ? "upcoming" : "later";
}

// Questions about the owner's own records, answered from those records without an AI model.
const FOLLOW_UPS = /\b(overdue|follow[- ]?ups?|chase|who (do|should) i (call|contact|follow up|chase))\b/i;
const APPOINTMENTS = /\b(appointments?|bookings?|schedule|diary)\b/i;
const MONEY = {
  owe: /\b(?:(?:what|who|how much|whom)\b.*\b(?:do|should) (?:i|we) (?:owe|pay|need to pay)|(?:i|we) owe\b|(?:unpaid|overdue|outstanding|open)\b.*\b(?:supplier|vendor)|(?:supplier|vendor) bills?\b.*\b(?:unpaid|overdue|due|outstanding|open))/i,
  owed: /\b(?:(?:who|which customers?|anyone|customers?)\b.*\b(?:owes?|has(?:n'?t| not) paid|have(?:n'?t| not) paid)|how much\b.*\b(?:owed?\b|outstanding|receivable)|(?:unpaid|overdue|outstanding|open) (?:invoices?|bills?|payments?)|(?:invoices?|bills?|payments?)\b.*\b(?:unpaid|overdue|outstanding|late))/i,
  cash: /\b(?:how much (?:cash|money)\b.*\b(?:have|got|left|bank)|(?:cash|bank) balance)\b/i,
  month: /\b(?:sales?|revenue|profit|expenses?|spen[dt]|earn(?:ed|ings)?|made)\b.*\bthis month\b|\bthis month'?s? (?:sales?|revenue|profit|expenses?)\b/i,
};
const REMIND = /^\s*(?:please\s+)?(?:remind me to|add (?:a )?(?:task|reminder|to-?do)(?: to)?:?)\s+(.+?)[\s.!?]*$/i;

// Words that mean "I want to do a thing" rather than "explain this screen".
const GOAL_HINTS = /\b(need|want|how do i|help me|track|manage|start|set up|setup|grow|find|get more|stop|reduce|increase)\b/i;

// "Where is the button?" is a pointing question, answered by PointAI highlighting a real
// control rather than by prose. Intent is classified here rather than in the browser so
// the panel and the Ask page cannot drift apart (spec section 7).
const POINTING_HINTS = /\b(where|which button|show me|point me|find the|can'?t find|cannot find|how do i turn|how do i change)\b/i;
const SETUP_HINTS = [{ id: "search-console", terms: /search console|google search/i }, { id: "wordpress", terms: /wordpress|staging site/i }, { id: "email", terms: /email|mailbox/i }];

export class GuideService {
  constructor({ lifecycle, tasks, ai, audit, pluginManager, records = null, money = null, timeZoneFor = () => undefined } = {}) {
    this.records = records; this.money = money; this.timeZoneFor = timeZoneFor;
    this.lifecycle = lifecycle;
    this.tasks = tasks;
    this.ai = ai;
    this.audit = audit;
    this.recommender = new CapabilityRecommender({ pluginManager }).build();
    this.actions = new GuideActions({ lifecycle, tasks, audit });
  }

  // Counts and names from the owner's CRM. Read-only; null when the question is not about
  // follow-ups or appointments or when the CRM is not available.
  recordsAnswer(tenantId, text) { return this.#moneyAnswer(tenantId, text) ?? this.#crmAnswer(tenantId, text); }

  // Exact totals from the owner's books, worked out here so an AI model can neither get them
  // wrong nor see them.
  #moneyAnswer(tenantId, text) {
    if (!this.money || text.length > 120 || HOW_TO.test(text)) return null;
    const kind = Object.keys(MONEY).find((key) => MONEY[key].test(text)); if (!kind) return null;
    const currency = this.money(tenantId, "currency"); if (!currency) return null;
    const digits = new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits;
    const amount = (minor) => new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(minor / 10 ** digits);
    const today = localCalendarDate(new Date(), this.timeZoneFor(tenantId)); const open = (route, label) => [withRisk({ type: "navigation.open", route, label })];
    if (kind === "cash" || kind === "month") {
      const from = `${today.slice(0, 7)}-01`; const report = this.money(tenantId, "report")(from, today);
      if (kind === "month") { const { totalRevenueMinor, totalExpenseMinor, netProfitMinor } = report.profitAndLoss; return { kind: "answer", text: `This month so far: sales ${amount(totalRevenueMinor)}, expenses ${amount(totalExpenseMinor)}, ${netProfitMinor < 0 ? "loss" : "profit"} ${amount(Math.abs(netProfitMinor))}.`, actions: open("/financial-reports", "Open reports") }; }
      const { cashAccounts, closingCashMinor } = report.cashFlow;
      return { kind: "answer", text: cashAccounts.length ? `${amount(closingCashMinor)} in ${cashAccounts.map((account) => account.name).join(", ")}, according to your books. Your bank may differ until you reconcile.` : "Your books have no cash or bank account yet.", actions: open("/bank-reconciliation", "Open bank reconciliation") };
    }
    const overdueOnly = /overdue|late|past due/i.test(text); const items = this.money(tenantId, kind).filter((item) => !overdueOnly || item.dueDate < today); const byName = new Map();
    for (const item of items) { const row = byName.get(item.name) ?? { name: item.name, amountMinor: 0, lateMinor: 0 }; row.amountMinor += item.amountMinor; if (item.dueDate < today) row.lateMinor += item.amountMinor; byName.set(item.name, row); }
    const rows = [...byName.values()].sort((left, right) => right.amountMinor - left.amountMinor); const sum = (key) => rows.reduce((total, row) => total + row[key], 0); const customer = kind === "owed";
    const listed = rows.slice(0, 5).map((row) => `${row.name} ${amount(row.amountMinor)}${row.lateMinor && !overdueOnly ? row.lateMinor === row.amountMinor ? " (overdue)" : ` (${amount(row.lateMinor)} overdue)` : ""}`).join(", ") + (rows.length > 5 ? ` and ${rows.length - 5} more` : "");
    const actions = open(customer ? "/receivables" : "/payables", customer ? "Open invoices" : "Open supplier bills");
    if (!rows.length) return { kind: "answer", text: customer ? `No customer has an ${overdueOnly ? "overdue" : "unpaid"} invoice or bill.` : `You have no ${overdueOnly ? "overdue" : "unpaid"} supplier bills.`, actions };
    const late = sum("lateMinor"); const total = `${amount(sum("amountMinor"))}${overdueOnly ? " overdue" : ""}`;
    return { kind: "answer", text: `${customer ? `Customers owe you ${total}` : `You owe suppliers ${total}`}${late && !overdueOnly ? late === sum("amountMinor") ? ", all of it overdue" : `, of which ${amount(late)} is overdue` : ""}: ${listed}.`, actions };
  }

  #crmAnswer(tenantId, text) {
    if (!this.records) return null;
    const list = (kind) => { try { return this.records(tenantId, kind) ?? null; } catch { return null; } };
    const timeZone = this.timeZoneFor(tenantId); const now = new Date(); const people = new Map((list("contacts") ?? []).map((person) => [person.id, person.name])); const nameOf = (item) => people.get(item.contactId) ?? item.contactSnapshot?.name ?? item.title; const names = (items, pick) => items.slice(0, 5).map(pick).join(", ") + (items.length > 5 ? ` and ${items.length - 5} more` : "");
    if (APPOINTMENTS.test(text)) {
      const appointments = list("appointments"); if (!appointments) return null;
      const tomorrow = /tomorrow/i.test(text); const day = localCalendarDate(new Date(now.getTime() + (tomorrow ? 86400000 : 0)), timeZone); const label = tomorrow ? "tomorrow" : "today";
      const due = appointments.filter((item) => !["cancelled", "completed"].includes(item.status) && localCalendarDate(item.startAt, timeZone) === day).sort((left, right) => left.startAt.localeCompare(right.startAt));
      const time = (item) => `${new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone }).format(new Date(item.startAt))} ${nameOf(item)}`;
      return { kind: "answer", text: due.length ? `${due.length} appointment${due.length === 1 ? "" : "s"} ${label}: ${names(due, time)}.` : `No appointments ${label}.`, actions: [withRisk({ type: "navigation.open", route: "/apps/crm?view=appointments", label: "Open appointments" })] };
    }
    if (FOLLOW_UPS.test(text)) {
      const leads = list("leads"); if (!leads) return null;
      const open = leads.filter((lead) => !["won", "lost"].includes(lead.status));
      const overdue = open.filter((lead) => followUpWindow(lead.followUpDate || lead.dueAt, now, timeZone) === "overdue");
      const todayKey = localCalendarDate(now, timeZone); const dueOf = (lead) => localCalendarDate(lead.followUpDate || lead.dueAt, timeZone);
      const upcoming = open.filter((lead) => followUpWindow(lead.followUpDate || lead.dueAt, now, timeZone) === "upcoming").sort((left, right) => dueOf(left).localeCompare(dueOf(right)));
      const dueToday = upcoming.filter((lead) => dueOf(lead) === todayKey); const later = upcoming.filter((lead) => dueOf(lead) !== todayKey);
      const who = nameOf; const day = (lead) => new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${dueOf(lead)}T12:00:00Z`));
      const parts = [
        overdue.length ? `${overdue.length} overdue: ${names(overdue, who)}.` : "Nothing overdue.",
        dueToday.length ? `Due today: ${names(dueToday, who)}.` : "",
        later.length ? `Next 7 days: ${names(later, (lead) => `${who(lead)} (${day(lead)})`)}.` : "",
      ].filter(Boolean);
      const text2 = overdue.length || upcoming.length ? parts.join(" ") : "Nothing overdue and nothing due in the next 7 days.";
      return { kind: "answer", text: text2, actions: [withRisk({ type: "navigation.open", route: overdue.length ? "/apps/crm?view=leads&followup=overdue" : "/apps/crm?view=leads", label: "Open follow-ups" })] };
    }
    return null;
  }

  // The context package (spec section 32). Deliberately small: what page the owner is on,
  // what they have installed, and what is waiting on them. No page content, no field
  // values.
  context(tenantId, { route = "/home" } = {}) {
    const installed = this.lifecycle.list(tenantId);
    const page = PAGE_HELP[route] ?? null;
    const pluginRoute = route.startsWith("/apps/") ? route.split("/")[2] : null;
    const plugin = pluginRoute ? this.lifecycle.catalog(tenantId).find((app) => app.id === pluginRoute) : null;

    return {
      route,
      page: page ?? (plugin ? { title: plugin.name, what: plugin.description, can: [] } : null),
      installedApps: installed.map((record) => record.pluginId),
      needsSetup: this.lifecycle.catalog(tenantId)
        .filter((app) => app.installed && app.health?.status === "attention")
        .map((app) => app.id),
      openTasks: this.tasks?.list(tenantId, { status: "open" }).length ?? 0,
    };
  }

  // Suggestions must be evidence-backed and never "recommend a plugin because it exists"
  // (spec section 35). Each one names the observation that produced it.
  suggestions(tenantId) {
    const out = [];
    const catalog = this.lifecycle.catalog(tenantId);

    for (const app of catalog) {
      if (!app.installed) continue;
      const health = this.lifecycle.health(tenantId, app.id);
      if (health.status === "attention") {
        out.push({
          id: `setup:${app.id}`,
          text: `${app.name} needs ${health.missing.join(", ")} turned on before it can work.`,
          evidence: `dependency ${health.missing.join(", ")} is off`,
          action: { type: "navigation.open", route: "/apps" },
        });
      }
      if (app.updateAvailable) {
        out.push({
          id: `update:${app.id}`,
          text: `${app.name} has an update available.`,
          evidence: `installed ${app.installedVersion}, available ${app.version}`,
          action: { type: "navigation.open", route: `/apps/${app.id}` },
        });
      }
    }

    return out;
  }

  explainPage(tenantId, route) {
    const context = this.context(tenantId, { route });
    if (!context.page) {
      return { route, known: false, text: "This screen does not have a description yet." };
    }
    return {
      route,
      known: true,
      title: context.page.title,
      text: context.page.what,
      canDo: context.page.can,
    };
  }

  // A goal produces a recommendation from the capability index. The model is offered the
  // matched terms and asked to reword — it is never asked which app to choose, and if it
  // is unavailable or answers badly the deterministic sentence is what the owner sees.
  // `generate(messages)` is supplied per request by the server so the model and privacy
  // mode follow the owner's settings. Without it every answer stays deterministic.
  async recommend(tenantId, goal, { generate } = {}) {
    const installedIds = this.lifecycle.list(tenantId).map((record) => record.pluginId);
    const result = this.recommender.recommend(goal, { installedIds });
    this.audit?.record({ action: "guide.recommendation", tenantId, goal, pluginId: result.recommended_plugin });

    if (!result.recommended_plugin) return { ...result, explanation: result.reason };

    const explanation = await this.#explain(goal, result, generate);
    return { ...result, explanation };
  }

  async #explain(goal, result, generate) {
    const deterministic = result.already_installed
      ? `You already have ${result.recommended_name}. It handles ${result.matched_terms.slice(0, 3).join(", ")}.`
      : `${result.recommended_name} is the closest match — it covers ${result.matched_terms.slice(0, 3).join(", ")}.`;

    if (!generate) return deterministic;
    try {
      const answer = await generate([{ role: "user", content: `A small business owner said: "${goal}". The system has already chosen ${result.recommended_name} because it covers: ${result.matched_terms.join(", ")}. Write one plain sentence telling the owner why this app fits. Do not suggest a different app. Do not mention capabilities, manifests or matching.` }]);
      const text = String(answer?.text ?? "").trim();
      // A model that rambles or goes off-topic loses to the deterministic sentence.
      return text && text.length < 400 ? text : deterministic;
    } catch {
      return deterministic;
    }
  }

  #title(tenantId, route) {
    const tree = this.lifecycle.navigationFor(tenantId).tree();
    return [...tree.core, ...tree.plugins, ...tree.platform].find((item) => item.route === route)?.title ?? PAGE_HELP[route]?.title ?? route;
  }

  #howTo(tenantId, route, lead) {
    const help = PAGE_HELP[route];
    const title = this.#title(tenantId, route);
    return {
      kind: "how-to",
      text: `${lead ?? `Here is how, on ${title}.`} ${help?.what ?? ""}`.trim(),
      steps: help?.how ?? [],
      actions: route ? [withRisk({ type: "navigation.open", route, label: `Open ${title}` })] : [],
    };
  }

  // "open invoices" → a nav entry. Titles come from the registry so installed Growth Apps
  // are reachable by voice too; topic words cover the owner's own phrasing.
  #findRoute(tenantId, target) {
    const wanted = target.toLowerCase().replace(/[^a-z0-9& ]/g, " ").replace(/\s+/g, " ").trim();
    if (!wanted) return null;
    const tree = this.lifecycle.navigationFor(tenantId).tree();
    const items = [...tree.core, ...tree.plugins.filter((item) => item.active), ...tree.platform];
    const exact = items.find((item) => item.title.toLowerCase() === wanted || item.id === wanted.replace(/ /g, "-"));
    if (exact) return exact.route;
    // Whole words only (singular or plural), so "app" never lands on WhatsApp and "it"
    // never lands on Activity. Navigation runs without confirmation, so a weak guess is
    // worse than no answer.
    const stem = (word) => word.replace(/s$/, "");
    const words = wanted.split(" ").filter((word) => word.length >= 3 && !["the", "and", "page", "screen", "tab", "my"].includes(word)).map(stem);
    if (!words.length) return null;
    const topic = topicRoute(wanted);
    if (topic) return topic;
    const titleWords = (item) => new Set(item.title.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map(stem));
    const scored = items.map((item) => ({ item, hits: words.filter((word) => titleWords(item).has(word)).length })).filter((entry) => entry.hits === words.length);
    // Ties go to the title using the owner's exact word ("bill" → Create Bill, not Bills).
    const exactWords = (item) => wanted.split(" ").filter((word) => item.title.toLowerCase().split(/[^a-z0-9]+/).includes(word)).length;
    return scored.sort((a, b) => exactWords(b.item) - exactWords(a.item) || titleWords(a.item).size - titleWords(b.item).size)[0]?.item.route ?? null;
  }

  // Free-form answer for anything the rules above did not catch. The model sees only the
  // screen map, never data, and may suggest routes — each one is validated against the
  // registry before it becomes a button. Nothing it says is executed.
  async #aiAnswer(tenantId, text, route, generate) {
    const map = Object.entries(PAGE_HELP).map(([path, page]) => `${path} (${page.title}): ${page.what} Steps: ${(page.how ?? []).join("; ")}`).join("\n");
    const answer = await generate([
      { role: "system", content: `You are the BusinessOS assistant inside a small-business app. Answer in at most 4 short sentences or numbered steps, in plain words a busy owner can follow by voice. Only describe screens and buttons from this map; if something is not on the map, say you are not sure. You cannot pay, send, publish, post, delete or approve anything — tell the owner which screen to do it on. Never claim you performed an action. Mention the route (like /receivables) of the screen you point to.\nThe owner is on ${route}.\nScreens:\n${map}` },
      { role: "user", content: text },
    ]);
    const reply = String(answer?.text ?? "").trim();
    if (!reply || reply.length > 1500) return null;
    const routes = [...new Set(reply.match(/\/[a-z][a-z0-9-]*(?:\/[a-z0-9_-]+)?/g) ?? [])];
    const actions = routes.flatMap((candidate) => {
      try { this.actions.validate(tenantId, { type: "navigation.open", route: candidate }); return [withRisk({ type: "navigation.open", route: candidate, label: `Open ${this.#title(tenantId, candidate)}` })]; }
      catch { return []; }
    }).slice(0, 2);
    return { kind: "answer", text: reply, actions, provider: answer.provider };
  }

  // Single entry point for the panel, voice and the Ask page — spec section 7 requires
  // them to share one backend. Every action returned carries a `risk` tier; the client
  // may only auto-run `safe` ones, and /api/guide/action validates again regardless.
  async message(tenantId, { text, route = "/home" } = {}, { generate } = {}) {
    const trimmed = String(text ?? "").trim();
    if (!trimmed) throw new Error("Ask a question first");
    if (trimmed.length > 2000) throw new Error("Keep the question under 2000 characters");
    this.audit?.record({ action: "guide.message", tenantId, route });

    const asksAboutPage = /\b(this page|this screen|where am i|what is this|what does this do|what can i do here)\b/i.test(trimmed);
    if (asksAboutPage) {
      const explained = this.explainPage(tenantId, route);
      return {
        kind: "page-help",
        text: explained.known ? `${explained.title}: ${explained.text}` : explained.text,
        canDo: explained.canDo ?? [],
        steps: PAGE_HELP[route]?.how ?? [],
        actions: [],
      };
    }

    // Owner-only work is refused before anything else can interpret it.
    if (OWNER_ONLY.test(trimmed)) {
      const target = topicRoute(trimmed) ?? (route in PAGE_HELP ? route : "/needs-you");
      this.audit?.record({ action: "guide.owner_only", tenantId, route: target });
      return { ...this.#howTo(tenantId, target, `I can't do that for you — it moves money, speaks for your business, or can't be undone, so only you can do it. Here is where.`), kind: "owner-only" };
    }

    if (POINTING_HINTS.test(trimmed)) {
      return { kind: "point", goal: trimmed, text: "Let me show you where.", actions: [] };
    }

    const navigate = trimmed.match(NAVIGATE);
    if (navigate) {
      const target = this.#findRoute(tenantId, navigate[3]);
      if (target) {
        const title = this.#title(tenantId, target);
        return { kind: "navigate", text: `Opening ${title}.`, actions: [withRisk({ type: "navigation.open", route: target, label: `Open ${title}` })] };
      }
    }

    const remind = trimmed.match(REMIND);
    if (remind) {
      const action = withRisk({ type: "tasks.create", title: remind[1].slice(0, 200), label: "Add task" });
      this.actions.validate(tenantId, action);
      return { kind: "confirm", text: `Add "${action.title}" to your tasks? Say yes or press Add task.`, actions: [action] };
    }

    const answer = this.recordsAnswer(tenantId, trimmed);
    if (answer) return answer;

    const setup = SETUP_HINTS.find((item) => item.terms.test(trimmed));
    if (setup && /connect|setup|set up|configure|guide|help/i.test(trimmed)) {
      const playbook = setupPlaybook(setup.id);
      return { kind: "setup", text: `${playbook.title}. I will guide you one step at a time. PointAI does not read or store credentials.`, setup: playbook, actions: playbook.url ? [withRisk({ type: "external.open", url: playbook.url, label: `Open ${playbook.host}` })] : [] };
    }

    if (HOW_TO.test(trimmed) && topicRoute(trimmed)) return this.#howTo(tenantId, topicRoute(trimmed));

    // Social posting and WhatsApp are built-in screens, not apps to add.
    if (/\b(whatsapp|instagram|facebook|linkedin|social)\b/i.test(trimmed) && !/\b(ads?|adverts?|campaigns?)\b/i.test(trimmed)) return this.#howTo(tenantId, topicRoute(trimmed) ?? "/social-publishing");

    if (GOAL_HINTS.test(trimmed) || this.recommender.score(trimmed).length > 0) {
      const result = await this.recommend(tenantId, trimmed, { generate });
      if (result.recommended_plugin) {
        const actions = result.already_installed
          ? [{ type: "navigation.open", route: `/apps/${result.recommended_plugin}`, label: `Open ${result.recommended_name}` }]
          : [{ type: "plugin.install", plugin_id: result.recommended_plugin, label: `Add ${result.recommended_name}` }];
        return { kind: "recommendation", text: result.explanation, recommendation: result, actions: actions.map(withRisk) };
      }
    }

    if (topicRoute(trimmed)) return this.#howTo(tenantId, topicRoute(trimmed));

    if (generate) {
      try {
        const answered = await this.#aiAnswer(tenantId, trimmed, route, generate);
        if (answered) return answered;
      } catch { /* fall through to the deterministic answer */ }
    }

    const context = this.context(tenantId, { route });
    return {
      kind: "fallback",
      text: context.page
        ? `I can explain this screen, open any screen, add a reminder, or tell you how to do something. ${context.page.title}: ${context.page.what}`
        : "I can explain a screen, open any screen, add a reminder, or tell you how to do something.",
      actions: [],
    };
  }
}

export { PAGE_HELP, OWNER_ONLY, RISK };
