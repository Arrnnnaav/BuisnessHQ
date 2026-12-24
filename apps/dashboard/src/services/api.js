// Single place that talks to apps/server.mjs. Every response is JSON; the server answers
// `{ error }` with a 4xx for anything it refuses.
//
// Auth is a bearer token in localStorage under the same key the pre-SPA dashboard used.
// Desktop restarts choose a new loopback port, so the owner normally signs in again.

const TOKEN_KEY = "businessos.session";

export const session = {
  get: () => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } },
  set: (token) => { try { localStorage.setItem(TOKEN_KEY, token); return localStorage.getItem(TOKEN_KEY) === token; } catch { return false; } },
  clear: () => { try { localStorage.removeItem(TOKEN_KEY); return localStorage.getItem(TOKEN_KEY) === null; } catch { return false; } },
};

async function request(path, { method = "GET", body, signal } = {}) {
  const token = session.get();
  const response = await fetch(path, {
    method,
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error ?? `Request failed (${response.status})`);
    error.status = response.status;
    // Refusals such as a failed validation carry structured detail (checks, codes).
    error.code = data.code ?? null;
    error.data = data;
    // A rejected token is a dead token; drop it so the app shows sign-in rather than
    // looping on 401s with a credential that will never work again.
    if (response.status === 401) session.clear();
    throw error;
  }
  return data;
}

async function requestText(path, read = "text") {
  const token = session.get(); const response = await fetch(path, { headers: token ? { authorization: `Bearer ${token}` } : {} });
  const text = response.ok ? await response[read]() : await response.text();
  if (!response.ok) { let message = `Request failed (${response.status})`; try { message = JSON.parse(text).error ?? message; } catch { /* The response is not JSON. */ } const error = new Error(message); error.status = response.status; if (response.status === 401) session.clear(); throw error; }
  return text;
}

export const api = {
  health: () => request("/api/health"),
  authStatus: ({ signal } = {}) => request("/api/auth/status", { signal }),
  pullAiModel: (model) => request("/api/ai/pull", { method: "POST", body: { model } }),
  connectAi: (provider, secret) => request("/api/credentials", { method: "POST", body: { provider, secret } }),
  disconnectAi: (provider) => request(`/api/credentials/${encodeURIComponent(provider)}`, { method: "DELETE" }),
  openaiAdsConnection: () => request("/api/openai-ads/connection"),
  connectOpenaiAds: (apiKey) => request("/api/openai-ads/connection", { method: "POST", body: { apiKey } }),
  disconnectOpenaiAds: () => request("/api/openai-ads/connection", { method: "DELETE" }),
  openaiAdsCampaigns: () => request("/api/openai-ads/campaigns"),
  metaAdAccounts: () => request("/api/meta/adaccounts"),
  metaCampaigns: (accountId) => request(`/api/meta/campaigns?accountId=${encodeURIComponent(accountId)}`),
  startMetaOAuth: (input) => request("/api/meta/oauth/start", { method: "POST", body: input }),
  login: (input, { signal } = {}) => request("/api/auth/login", { method: "POST", body: input, signal }),
  register: (input, { signal } = {}) => request("/api/auth/register", { method: "POST", body: input, signal }),
  logout: () => request("/api/auth/logout", { method: "POST" }),
  changePassword: (input) => request("/api/auth/password", { method: "POST", body: input }),
  issueRecoveryCode: (currentPassword) => request("/api/auth/recovery-code", { method: "POST", body: { currentPassword } }),
  recoverWithCode: (input, { signal } = {}) => request("/api/auth/recover", { method: "POST", body: input, signal }),

  navigation: ({ includeHidden = true } = {}) => request(`/api/navigation?includeHidden=${includeHidden}`),
  state: () => request("/api/state"),
  customerSyncCapabilities: () => request("/api/customer-sync/capabilities"),
  taskSyncCapabilities: () => request("/api/task-sync/capabilities"),
  taskSyncStatus: () => request("/api/task-sync/status"),
  taskSyncAction: (action, input = {}) => request(`/api/task-sync/${action}`, { method: "POST", body: input }),
  customerSyncStatus: () => request("/api/customer-sync/status"),
  customerSyncAction: (action, input = {}) => request(`/api/customer-sync/${action}`, { method: "POST", body: input }),
  setExternalWrites: (enabled) => request("/api/safety", { method: "PUT", body: { externalWritesEnabled: enabled, confirmation: enabled ? "ENABLE EXTERNAL WRITES" : undefined } }),
  gbpStatus: () => request("/api/google-business/status"),
  gbpConnect: () => request("/api/google-business/connect", { method: "POST" }),
  gbpLocations: () => request("/api/google-business/locations"),
  gbpEnable: (location) => request("/api/google-business/enable", { method: "POST", body: { location } }),
  gbpDisable: () => request("/api/google-business/disable", { method: "POST" }),
  gbpDisconnect: () => request("/api/google-business/disconnect", { method: "POST" }),
  gbpCheck: () => request("/api/google-business/check", { method: "POST" }),
  gbpReviews: (location) => request(`/api/google-business/reviews?location=${encodeURIComponent(location)}`),
  gbpReplyToReview: (name, comment) => request("/api/google-business/reviews/reply", { method: "POST", body: { name, comment } }),
  workspaceExport: () => request("/api/workspace/export"),
  accountingAccounts: ({ includeInactive = false } = {}) => request(`/api/accounting/accounts?includeInactive=${includeInactive}`),
  initializeAccounting: (accounts) => request("/api/accounting/ledger", { method: "POST", body: { accounts } }),
  createAccountingAccount: (input) => request("/api/accounting/accounts", { method: "POST", body: input }),
  setAccountingAccountStatus: (id, isActive) => request(`/api/accounting/accounts/${encodeURIComponent(id)}/status`, { method: "POST", body: { isActive } }),
  accountingEntries: ({ cursor = 0, limit = 100 } = {}) => request(`/api/accounting/entries?cursor=${cursor}&limit=${limit}`),
  postAccountingEntry: (input) => request("/api/accounting/entries", { method: "POST", body: input }),
  reverseAccountingEntry: (id, input) => request(`/api/accounting/entries/${encodeURIComponent(id)}/reverse`, { method: "POST", body: input }),
  accountingTrialBalance: (through) => request(`/api/accounting/trial-balance${through ? `?through=${encodeURIComponent(through)}` : ""}`),
  lockAccountingPeriod: (input) => request("/api/accounting/periods/lock", { method: "POST", body: input }),
  accountingIntegrity: () => request("/api/accounting/integrity"),
  financialReports: ({ from, to, cash = [] }) => request(`/api/accounting/reports?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&cash=${encodeURIComponent(cash.join(","))}`),
  gstSummary: ({ from, to }) => request(`/api/accounting/reports/gst?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
  exportGstSummary: ({ from, to }) => requestText(`/api/accounting/reports/gst/export?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
  exportFinancialReport: ({ type, from, to, cash = [] }) => requestText(`/api/accounting/reports/export?type=${encodeURIComponent(type)}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&cash=${encodeURIComponent(cash.join(","))}`),
  receivablesSettings: () => request("/api/receivables/settings"),
  configureReceivables: (input) => request("/api/receivables/settings", { method: "PUT", body: input }),
  receivablesInvoices: ({ cursor = 0, limit = 100 } = {}) => request(`/api/receivables/invoices?cursor=${cursor}&limit=${limit}`),
  receivablesInvoice: (id) => request(`/api/receivables/invoices/${encodeURIComponent(id)}`),
  issueInvoiceFromQuote: (quoteId, input) => request(`/api/receivables/invoices/from-quote/${encodeURIComponent(quoteId)}`, { method: "POST", body: input }),
  recordReceivablePayment: (invoiceId, input) => request(`/api/receivables/invoices/${encodeURIComponent(invoiceId)}/payments`, { method: "POST", body: input }),
  issueReceivableCredit: (invoiceId, input) => request(`/api/receivables/invoices/${encodeURIComponent(invoiceId)}/credits`, { method: "POST", body: input }),
  reverseReceivablePayment: (invoiceId, paymentId, input) => request(`/api/receivables/invoices/${encodeURIComponent(invoiceId)}/payments/${encodeURIComponent(paymentId)}/reverse`, { method: "POST", body: input }),
  reverseReceivableCredit: (invoiceId, creditId, input) => request(`/api/receivables/invoices/${encodeURIComponent(invoiceId)}/credits/${encodeURIComponent(creditId)}/reverse`, { method: "POST", body: input }),
  receivablesAging: (asOf) => request(`/api/receivables/aging?asOf=${encodeURIComponent(asOf)}`),
  createReceivablesOverdueTasks: (asOf) => request("/api/receivables/overdue-tasks", { method: "POST", body: { asOf } }),
  printableInvoice: (invoiceId) => requestText(`/api/receivables/invoices/${encodeURIComponent(invoiceId)}/print`),
  bankStatements: () => request("/api/bank-reconciliation/statements"),
  importBankStatement: (input) => request("/api/bank-reconciliation/statements", { method: "POST", body: input }),
  bankStatement: (id) => request(`/api/bank-reconciliation/statements/${encodeURIComponent(id)}`),
  bankLineCandidates: (id, lineId) => request(`/api/bank-reconciliation/statements/${encodeURIComponent(id)}/lines/${encodeURIComponent(lineId)}/candidates`),
  matchBankLine: (id, lineId, entryId) => request(`/api/bank-reconciliation/statements/${encodeURIComponent(id)}/lines/${encodeURIComponent(lineId)}/match`, { method: "POST", body: { entryId } }),
  bankLineGroupCandidates: (id, lineId) => request(`/api/bank-reconciliation/statements/${encodeURIComponent(id)}/lines/${encodeURIComponent(lineId)}/group-candidates`),
  matchBankLineGroup: (id, lineId, entryIds) => request(`/api/bank-reconciliation/statements/${encodeURIComponent(id)}/lines/${encodeURIComponent(lineId)}/match-group`, { method: "POST", body: { entryIds } }),
  unmatchBankLine: (id, lineId) => request(`/api/bank-reconciliation/statements/${encodeURIComponent(id)}/lines/${encodeURIComponent(lineId)}/unmatch`, { method: "POST" }),
  recordBankAdjustment: (id, lineId, input) => request(`/api/bank-reconciliation/statements/${encodeURIComponent(id)}/lines/${encodeURIComponent(lineId)}/adjustment`, { method: "POST", body: input }),
  completeBankStatement: (id) => request(`/api/bank-reconciliation/statements/${encodeURIComponent(id)}/complete`, { method: "POST" }),
  payablesSettings: () => request("/api/payables/settings"),
  configurePayables: (input) => request("/api/payables/settings", { method: "PUT", body: input }),
  payablesSuppliers: () => request("/api/payables/suppliers"),
  createPayablesSupplier: (input) => request("/api/payables/suppliers", { method: "POST", body: input }),
  payablesBills: ({ cursor = 0, limit = 100 } = {}) => request(`/api/payables/bills?cursor=${cursor}&limit=${limit}`),
  payablesBill: (id) => request(`/api/payables/bills/${encodeURIComponent(id)}`),
  recordPayablesBill: (input) => request("/api/payables/bills", { method: "POST", body: input }),
  savePayablesBillFile: (billId, file) => request(`/api/payables/bills/${encodeURIComponent(billId)}/file`, { method: "POST", body: file }),
  payablesBillFile: (billId) => requestText(`/api/payables/bills/${encodeURIComponent(billId)}/file`, "blob"),
  removePayablesBillFile: (billId) => request(`/api/payables/bills/${encodeURIComponent(billId)}/file`, { method: "DELETE" }),
  recurring: () => request("/api/recurring"),
  repeatMonthly: (kind, sourceId) => request("/api/recurring", { method: "POST", body: { kind, sourceId } }),
  skipRecurring: (id, month) => request(`/api/recurring/${encodeURIComponent(id)}/skip`, { method: "POST", body: { month } }),
  stopRecurring: (id) => request(`/api/recurring/${encodeURIComponent(id)}`, { method: "DELETE" }),
  recordPayablesPayment: (billId, input) => request(`/api/payables/bills/${encodeURIComponent(billId)}/payments`, { method: "POST", body: input }),
  reversePayablesPayment: (paymentId, input) => request(`/api/payables/payments/${encodeURIComponent(paymentId)}/reverse`, { method: "POST", body: input }),
  reversePayablesBill: (billId, input) => request(`/api/payables/bills/${encodeURIComponent(billId)}/reverse`, { method: "POST", body: input }),
  payablesAging: (asOf) => request(`/api/payables/aging?asOf=${encodeURIComponent(asOf)}`),
  createPayablesOverdueTasks: (asOf) => request("/api/payables/overdue-tasks", { method: "POST", body: { asOf } }),
  indiaBillingSettings: () => request("/api/india-billing/settings"),
  configureIndiaBilling: (input) => request("/api/india-billing/settings", { method: "PUT", body: input }),
  indiaBillTemplates: () => request("/api/india-billing/templates"),
  saveIndiaBillTemplate: (input) => request("/api/india-billing/templates", { method: "POST", body: input }),
  updateIndiaBillTemplate: (id, input) => request(`/api/india-billing/templates/${encodeURIComponent(id)}`, { method: "PUT", body: input }),
  deleteIndiaBillTemplate: (id) => request(`/api/india-billing/templates/${encodeURIComponent(id)}`, { method: "DELETE" }),
  indiaSales: () => request("/api/india-billing/sales"),
  issueIndiaSale: (input) => request("/api/india-billing/sales", { method: "POST", body: input }),
  recordIndiaSalePayment: (id, input) => request(`/api/india-billing/sales/${encodeURIComponent(id)}/receipts`, { method: "POST", body: input }),
  printableIndiaSale: (id) => requestText(`/api/india-billing/sales/${encodeURIComponent(id)}/print`),
  profile: () => request("/api/profile"),
  updateProfile: (input) => request("/api/profile", { method: "PUT", body: input }),
  industryPacks: () => request("/api/industry-packs"),
  applyIndustryPack: (id) => request(`/api/industry-packs/${id}/apply`, { method: "POST", body: { confirmation: "APPLY PACK" } }),
  customerWork: (kind) => request(`/api/customer-work/${kind}`),
  bookingSlots: () => request("/api/crm/booking-slots"),
  offerBookingSlot: (input) => request("/api/crm/booking-slots", { method: "POST", body: input }),
  withdrawBookingSlot: (id, revision) => request(`/api/crm/booking-slots/${encodeURIComponent(id)}`, { method: "DELETE", body: { revision } }),
  rankLeadsWithJev: (model) => request("/api/jev/leads/rank", { method: "POST", body: { model } }),
  logLeadActivity: (id, input) => request(`/api/crm/leads/${encodeURIComponent(id)}/activities`, { method: "POST", body: input }),
  importLeadCsv: (csv) => request("/api/crm/leads/import", { method: "POST", body: { csv } }),
  importContactsCsv: (csv) => request("/api/crm/contacts/import", { method: "POST", body: { csv } }),
  saveResearchProspect: (input) => request("/api/crm/research-prospects", { method: "POST", body: input }),
  searchResearch: (query) => request("/api/crm/research-search", { method: "POST", body: { query } }),
  crmReplyConfig: () => request("/api/crm/replies/config"),
  saveCrmReplyConfig: (input) => request("/api/crm/replies/config", { method: "PUT", body: input }),
  disconnectCrmReplies: () => request("/api/crm/replies/config", { method: "DELETE" }),
  rotateCrmIntakeKey: () => request("/api/crm/replies/intake-key", { method: "POST" }),
  crmMessages: () => request("/api/crm/messages"),
  linkCrmMessage: (id, input) => request(`/api/crm/messages/${encodeURIComponent(id)}/link`, { method: "POST", body: input }),
  replyCrmMessage: (id, text) => request(`/api/crm/messages/${encodeURIComponent(id)}/reply`, { method: "POST", body: { text } }),
  draftCrmMessage: (id) => request(`/api/crm/messages/${encodeURIComponent(id)}/draft`, { method: "POST", body: {} }),
  crmWhatsAppConfig: () => request("/api/crm/whatsapp/config"),
  saveCrmWhatsAppConfig: (input) => request("/api/crm/whatsapp/config", { method: "PUT", body: input }),
  disconnectCrmWhatsApp: () => request("/api/crm/whatsapp/config", { method: "DELETE" }),
  crmWhatsAppMessages: () => request("/api/crm/whatsapp/messages"),
  replyCrmWhatsApp: (id, text) => request(`/api/crm/whatsapp/messages/${encodeURIComponent(id)}/reply`, { method: "POST", body: { text } }),
  whatsAppAutomation: () => request("/api/whatsapp-automation"),
  configureWhatsAppAutomation: (input) => request("/api/whatsapp-automation/settings", { method: "PUT", body: input }),
  syncWhatsAppTemplates: () => request("/api/whatsapp-automation/templates/sync", { method: "POST", body: {} }),
  recordWhatsAppConsent: (input) => request("/api/whatsapp-automation/consents", { method: "POST", body: input }),
  optOutWhatsAppRecipient: (input) => request("/api/whatsapp-automation/opt-outs", { method: "POST", body: input }),
  scheduleWhatsAppTemplate: (input) => request("/api/whatsapp-automation/messages", { method: "POST", body: input }),
  runWhatsAppAutomation: () => request("/api/whatsapp-automation/run", { method: "POST", body: {} }),
  socialPublishing: () => request("/api/social-publishing"),
  proposeSocialContent: (input) => request("/api/social-publishing/proposal", { method: "POST", body: input }),
  socialMedia: () => request("/api/social-publishing/media"),
  uploadSocialMedia: (input) => request("/api/social-publishing/media", { method: "POST", body: input }),
  deleteSocialMedia: (id) => request(`/api/social-publishing/media/${encodeURIComponent(id)}`, { method: "DELETE" }),
  socialPublishingConnections: () => request("/api/social-publishing/connections"),
  connectLinkedInPublishing: (input) => request("/api/social-publishing/connections/linkedin", { method: "PUT", body: input }),
  disconnectLinkedInPublishing: () => request("/api/social-publishing/connections/linkedin", { method: "DELETE" }),
  configureSocialPublishing: (input) => request("/api/social-publishing/settings", { method: "PUT", body: input }),
  createSocialDraft: (input) => request("/api/social-publishing/drafts", { method: "POST", body: input }),
  reviseSocialDraft: (id, input) => request(`/api/social-publishing/${encodeURIComponent(id)}`, { method: "PUT", body: input }),
  deleteSocialDraft: (id) => request(`/api/social-publishing/${encodeURIComponent(id)}`, { method: "DELETE" }),
  approveSocialDraft: (id, input) => request(`/api/social-publishing/${encodeURIComponent(id)}/approve`, { method: "POST", body: input }),
  scheduleSocialPost: (id, input) => request(`/api/social-publishing/${encodeURIComponent(id)}/schedule`, { method: "POST", body: input }),
  runSocialPublishing: () => request("/api/social-publishing/run", { method: "POST", body: {} }),
  visibility: () => request("/api/seo/visibility"),
  recordVisibility: (input) => request("/api/seo/visibility", { method: "POST", body: input }),
  deleteVisibility: (id) => request(`/api/seo/visibility/${encodeURIComponent(id)}`, { method: "DELETE" }),
  saveVisibilityPrompt: (input) => request("/api/seo/visibility/prompts", { method: "POST", body: input }),
  deleteVisibilityPrompt: (id) => request(`/api/seo/visibility/prompts/${encodeURIComponent(id)}`, { method: "DELETE" }),
  createCustomerWork: (kind, input) => request(`/api/customer-work/${kind}`, { method: "POST", body: input }),
  updateCustomerWork: (kind, id, input) => request(`/api/customer-work/${kind}/${id}`, { method: "PUT", body: input }),
  deleteCustomerWork: (kind, id, revision) => request(`/api/customer-work/${kind}/${id}`, { method: "DELETE", body: { revision } }),
  decideQuote: (id, input) => request(`/api/customer-work/quotes/${id}/decision`, { method: "POST", body: input }),
  auditIntegrity: () => request("/api/audit/integrity"),
  importHarvey: (csv) => request("/api/customer-work/harvey/import", { method: "POST", body: { csv } }),
  addBrain: (input) => request("/api/brain", { method: "POST", body: input }),
  reviseBrain: (id, input) => request(`/api/brain/${encodeURIComponent(id)}/revise`, { method: "POST", body: input }),
  retireBrain: (id) => request(`/api/brain/${encodeURIComponent(id)}/retire`, { method: "POST" }),
  askWebSearch: (query) => request("/api/ask/web-search", { method: "POST", body: { query } }),
  askWebAnswer: (query, results) => request("/api/ask/web-answer", { method: "POST", body: { query, results } }),
  aiChat: (input) => request("/api/ai/chat", { method: "POST", body: input }),
  agentPlans: () => request("/api/agent/plans"),
  proposeAgentPlan: (input) => request("/api/agent/plan", { method: "POST", body: input }),
  decideAgentPlan: (id, decision, comment) => request(`/api/agent/plans/${id}/decision`, { method: "POST", body: { decision, comment } }),

  // Plugin lifecycle (plan section 96). Uninstall always states the data decision
  // explicitly; the server rejects the call without it.
  apps: () => request("/api/apps"),
  install: (id) => request(`/api/apps/${id}/install`, { method: "POST" }),
  enable: (id) => request(`/api/apps/${id}/enable`, { method: "POST" }),
  disable: (id) => request(`/api/apps/${id}/disable`, { method: "POST" }),
  update: (id) => request(`/api/apps/${id}/update`, { method: "POST" }),
  uninstall: (id, { keepData }) => request(`/api/apps/${id}/uninstall`, { method: "POST", body: { keepData } }),
  catalogWorkbook: () => request("/api/catalog/workbook"),
  catalogWorkbookOperation: (operation) => request("/api/catalog/workbook", { method: "POST", body: operation }),
  catalogWorkbookExport: () => request("/api/catalog/workbook/export"),
  catalogWorkbookPreview: ({ tables = [], files = [] } = {}) => request("/api/catalog/workbook/preview", { method: "POST", body: { tables, files } }),
  catalogWorkbookImport: ({ tables = [], files = [], reviewToken } = {}) => request("/api/catalog/workbook/import", { method: "POST", body: { tables, files, reviewToken } }),
  pricingStage: () => request("/api/pricing/stage", { method: "POST", body: {} }),
  controlPlaneMarketplace: () => request("/api/marketplace/control-plane"),
  installRemote: (id) => request(`/api/marketplace/control-plane/${id}/install`, { method: "POST" }),
  marketplacePackages: () => request("/api/marketplace/packages"),
  installedPackages: () => request("/api/marketplace/packages/installed"),
  installPackage: (type, id) => request(`/api/marketplace/packages/${type}/${id}/install`, { method: "POST" }),
  setPackageState: (type, id, state) => request(`/api/marketplace/packages/${type}/${id}/${state}`, { method: "POST" }),
  updateRemote: (id) => request(`/api/marketplace/control-plane/${id}/update`, { method: "POST" }),
  rollbackRemote: (id, version) => request(`/api/marketplace/control-plane/${id}/rollback`, { method: "POST", body: { version } }),

  // BusinessOS Guide. Actions returned by the server are proposals; sending one back to
  // /api/guide/action is what makes it happen, and core validates it again there.
  guideContext: (route) => request(`/api/guide/context?route=${encodeURIComponent(route)}`),
  guideSuggestions: () => request("/api/guide/suggestions"),
  guideMessage: ({ text, route }) => request("/api/guide/message", { method: "POST", body: { text, route } }),
  guideAction: (action) => request("/api/guide/action", { method: "POST", body: action }),
  builtInAiStatus: () => request("/api/built-in-ai"),
  installBuiltInAi: () => request("/api/built-in-ai", { method: "POST" }),
  removeBuiltInAi: () => request("/api/built-in-ai", { method: "DELETE" }),
  voiceModelStatus: () => request("/api/voice-model"),
  installVoiceModel: () => request("/api/voice-model", { method: "POST" }),
  removeVoiceModel: () => request("/api/voice-model", { method: "DELETE" }),
  guideTranscribe: ({ audio, mimeType }) => request("/api/guide/transcribe", { method: "POST", body: { audio, mimeType } }),
  // Only labels are sent. `extractElements` never collects field values.
  pointaiMatch: ({ goal, elements, host, stepContext }) =>
    request("/api/guide/pointai/match", { method: "POST", body: { goal, elements, host, stepContext } }),
  setupPlaybooks: () => request("/api/guide/setup-playbooks"),
  setupPlaybook: (id) => request(`/api/guide/setup-playbooks/${encodeURIComponent(id)}`),
  externalGuideStart: (input) => request("/api/guide/external/start", { method: "POST", body: input }),
  externalGuideObserve: (id, input) => request(`/api/guide/external/${id}/observe`, { method: "POST", body: input }),

  workflows: () => request("/api/workflows"),
  decide: (id, decision, comment, expectedUpdatedAt) => request(`/api/approvals/${id}`, { method: "POST", body: { decision, comment, expectedUpdatedAt } }),

  // SEO vertical (plan section 100). Each call is refused by the server unless the step
  // before it has produced real evidence.
  seoAudit: (input) => request("/api/seo/audit", { method: "POST", body: input ?? {} }),
  searchConsoleImport: (snapshot) => request("/api/search-console/import", { method: "POST", body: snapshot }),
  seoDiscover: () => request("/api/seo/opportunities/discover", { method: "POST", body: {} }),
  seoPropose: (opportunityId) => request("/api/seo/proposals", { method: "POST", body: { opportunityId } }),
  seoPublishStaging: (experimentId) => request("/api/seo/publish-staging", { method: "POST", body: { experimentId } }),

  // Git-site connector (spec R7). The access token is sent once, on connect, and is never
  // returned by any of these calls.
  sites: () => request("/api/sites"),
  connectSite: (input) => request("/api/sites", { method: "POST", body: input }),
  siteHealth: () => request("/api/sites/health"),
  siteFile: (path) => request(`/api/sites/file?path=${encodeURIComponent(path)}`),
  siteAudit: ({ maxPages } = {}) => request(`/api/sites/audit${maxPages ? `?maxPages=${maxPages}` : ""}`),
  gitPropose: (opportunityId, changes) => request("/api/seo/git/proposals", { method: "POST", body: { opportunityId, changes } }),
  gitOpenDraft: (experimentId) => request("/api/seo/git/draft", { method: "POST", body: { experimentId } }),
  // step: refresh | request-publish | publish | verify | rollback
  gitStep: (experimentId, step) => request(`/api/seo/git/${encodeURIComponent(experimentId)}/${step}`, { method: "POST", body: {} }),

  tasks: (status) => request(`/api/tasks${status ? `?status=${status}` : ""}`),
  createTask: (input) => request("/api/tasks", { method: "POST", body: input }),
  setTaskStatus: (id, status) => request(`/api/tasks/${id}`, { method: "POST", body: { status } }),
  sandboxRun: (input) => request("/api/sandbox/run", { method: "POST", body: input }),

  // Ad-platform agent teams. These run the strategy → copy → creative → campaign →
  // approval cycle and return the launch plan and workflow id for Needs You.
  metaAdsRunTeam: (input = {}) => request("/api/meta/team/run", { method: "POST", body: input }),
  openaiAdsRunTeam: (input = {}) => request("/api/openai-ads/team/run", { method: "POST", body: input }),

  // Scheduler: run due ad-agent cycles (daily optimizer + weekly analysis) on demand.
  schedulerTick: () => request("/api/scheduler/tick", { method: "POST", body: {} }),
  schedulerDue: () => request("/api/scheduler/due"),

  // Honest ad attribution (UTM/lead-source-attributed revenue).
  attributionLead: (input) => request("/api/attribution/lead", { method: "POST", body: input }),
  attributionCustomer: (input) => request("/api/attribution/customer", { method: "POST", body: input }),
  attributionRevenue: (input) => request("/api/attribution/revenue", { method: "POST", body: input }),
  attributionReport: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/attribution/report${qs ? `?${qs}` : ""}`);
  },

  // PointAI External Guide
  pointaiExternalStart: (input) => request("/api/pointai/external/start", { method: "POST", body: input }),
  pointaiExternalObserve: (sessionId, input) => request(`/api/pointai/external/observe`, { method: "POST", body: { ...input, sessionId } }),
  pointaiExternalAdvance: (sessionId) => request("/api/pointai/external/advance", { method: "POST", body: { sessionId } }),
  pointaiExternalComplete: (sessionId) => request("/api/pointai/external/complete", { method: "POST", body: { sessionId } }),
  pointaiSetupPlaybooks: () => request("/api/guide/setup-playbooks"),
  pointaiSetupPlaybook: (id) => request(`/api/guide/setup-playbooks/${encodeURIComponent(id)}`),
  pointaiExternalSessions: () => request("/api/pointai/external/sessions"),
  pointaiBookmarklet: () => request("/api/pointai/bookmarklet"),
};

export { request };
