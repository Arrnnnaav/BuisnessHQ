import { randomUUID } from "node:crypto";
import { sanitizeElements } from "./sensitive-fields.mjs";
import { setupPlaybook } from "./setup-playbooks.mjs";

const ALLOWED_HOSTS = new Set(["search.google.com", "wordpress.com", "www.wordpress.com"]);

export function validateExternalGuideUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error("External guide URL must be valid HTTPS"); }
  if (url.protocol !== "https:" || !ALLOWED_HOSTS.has(url.hostname.toLowerCase())) throw new Error("External guide can open only an allowlisted HTTPS provider page");
  return url.href;
}

export class ExternalGuideSession {
  // `workflowEngine` is optional; when provided, every started session also creates an
  // approval workflow so the in-progress guide shows up in the owner's "Needs You" inbox,
  // and completing the session resolves that workflow. `tenantIdFn(session)` maps a session
  // to the owning tenant (defaults to the tenantId captured at start).
  constructor({ matcher, audit, workflowEngine, tenantIdFn } = {}) { this.matcher = matcher; this.audit = audit; this.workflowEngine = workflowEngine; this.tenantIdFn = tenantIdFn; this.sessions = new Map(); }

  async start({ playbookId, url, tenantId }) {
    const playbook = setupPlaybook(playbookId);
    const safeUrl = validateExternalGuideUrl(url ?? playbook.url);
    const session = { id: randomUUID(), playbookId, tenantId, url: safeUrl, step: 0, status: "active", createdAt: new Date().toISOString() };
    this.sessions.set(session.id, session); this.audit?.record({ action: "pointai.external-session-started", sessionId: session.id, playbookId, tenantId });

    // Surface the in-progress guide in the owner's approval inbox. Completing the guide
    // resolves the workflow so it no longer waits on the owner.
    if (this.workflowEngine) {
      try {
        const workflow = await this.workflowEngine.request({
          tenantId: tenantId ?? this.tenantIdFn?.(session),
          name: `Continue guided setup: ${playbook.title}`,
          capability: "pointai.guide-session",
          risk: "medium",
          input: { sessionId: session.id, playbookId, url: safeUrl },
          preview: { step: session.step, totalSteps: playbook.steps.length, action: playbook.steps[session.step]?.action ?? "open" },
          evidence: [`External guide session ${session.id}`, playbook.title],
          expectedEffect: "Complete connecting the external provider so BusinessOS can read the account.",
          idempotencyKey: `pointai-guide:${session.id}`,
        });
        session.workflowId = workflow.id;
      } catch (error) {
        // A guide session should still open even if workflow creation fails (e.g. no
        // workflow engine wired). Sessions remain visible via /api/pointai/external/sessions.
        this.audit?.record({ action: "pointai.external-session-workflow-failed", sessionId: session.id, reason: error.message });
      }
    }

    return { ...session, playbook: { title: playbook.title, steps: playbook.steps } };
  }

  // Mark a step complete AND advance. Added for richer progress tracking in Needs You.
  async step(id, tenantId) { return this.advance(id, tenantId); }

  get(id, tenantId) {
    const session = this.sessions.get(id);
    if (!session || (tenantId !== undefined && session.tenantId !== tenantId)) throw Object.assign(new Error("External guide session not found"), { status: 404 });
    return session;
  }

  async observe(id, { elements = [], goal = "", host, tenantId } = {}) {
    const session = this.get(id, tenantId);
    const safeElements = sanitizeElements(elements).map(({ value, ...element }) => element);
    const result = this.matcher ? await this.matcher.match(session.tenantId, { goal, elements: safeElements, host: new URL(session.url).hostname, stepContext: session.playbookId }) : { index: null, confidence: "low", reasoning: "A browser guide adapter is not connected." };
    return { sessionId: id, step: session.step, elements: safeElements, match: result };
  }

  async advance(id, tenantId) {
    const session = this.get(id, tenantId);
    if (session.status === "completed") return session;
    session.step += 1;
    // When the owner completes the final step, resolve the approval workflow.
    const playbook = setupPlaybook(session.playbookId);
    if (session.step >= playbook.steps.length && session.status === "active") {
      session.status = "completed";
      session.completedAt = new Date().toISOString();
      if (this.workflowEngine && session.workflowId) {
        try { await this.workflowEngine.decide(session.workflowId, "approved", { tenantId: session.tenantId, comment: "Completed guided setup" }); }
        catch (error) { this.audit?.record({ action: "pointai.external-session-workflow-resolve-failed", sessionId: session.id, reason: error.message }); }
      }
    }
    return session;
  }

  async complete(id, tenantId) {
    const session = this.get(id, tenantId);
    if (session.status === "completed") return session;
    session.step = setupPlaybook(session.playbookId).steps.length - 1;
    return this.advance(id, tenantId);
  }

  // List sessions, optionally filtered by tenant. `includeCompleted` defaults to showing
  // active + just-completed so the owner's "Needs You" inbox and guide page stay useful.
  list({ tenantId, status } = {}) {
    return [...this.sessions.values()]
      .filter((s) => (!tenantId || s.tenantId === tenantId) && (!status || s.status === status))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
}
