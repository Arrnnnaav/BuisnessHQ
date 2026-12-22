import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import { writeJsonAtomically } from "../storage/atomic-json.mjs";

export class WorkflowEngine {
  #pending = Promise.resolve();
  constructor({ policyEngine, eventBus, audit, stateFile } = {}) {
    this.policyEngine = policyEngine;
    this.eventBus = eventBus;
    this.audit = audit;
    this.stateFile = stateFile;
    this.runs = new Map();
  }

  async load() {
    if (!this.stateFile) return this.list();
    try { for (const run of JSON.parse(await readFile(this.stateFile, "utf8"))) this.runs.set(run.id, run); }
    catch (error) { if (error.code !== "ENOENT") throw error; await this.save(); }
    return this.list();
  }

  async save() { if (this.stateFile) await writeJsonAtomically(this.stateFile, this.list()); }

  #commit(change) {
    // shortcut: decisions serialize one process, use database transactions for shared hosted workers.
    const pending = this.#pending.catch(() => {}).then(async () => {
      const runs = new Map(structuredClone([...this.runs])); const result = change(runs);
      if (this.stateFile) await writeJsonAtomically(this.stateFile, [...runs.values()]);
      this.runs = runs; return structuredClone(result);
    }); this.#pending = pending; return pending;
  }

  async request(action) {
    if (!action?.name) throw new Error("Action name is required");
    if (!action.tenantId) throw new Error("Workflow tenantId is required");
    action = JSON.parse(JSON.stringify(action));
    const outcome = await this.#commit((runs) => {
      if (action.idempotencyKey) {
        const existing = [...runs.values()].find((run) => run.tenantId === action.tenantId && run.idempotencyKey === action.idempotencyKey && !["failed", "rejected"].includes(run.status));
        if (existing) {
          if (existing.capability !== (action.capability ?? null) || !isDeepStrictEqual(existing.input, action.input ?? {})) throw Object.assign(new Error("Idempotency key already refers to a different action"), { status: 409 });
          return { run: existing, created: false };
        }
      }
    const decision = this.policyEngine.evaluate(action);
    const timestamp = new Date().toISOString();
    const run = { id: randomUUID(), tenantId: action.tenantId, action: action.name, capability: action.capability ?? null, input: action.input ?? {}, preview: action.preview ?? null, evidence: action.evidence ?? [], expectedEffect: action.expectedEffect ?? null, oldValue: action.oldValue ?? null, newValue: action.newValue ?? null, idempotencyKey: action.idempotencyKey ?? randomUUID(), risk: decision.risk, policy: decision, status: decision.allowed ? (decision.requiresApproval ? "awaiting-approval" : "completed") : "blocked", attempts: 0, checkpoints: [{ status: "created", at: timestamp }], createdAt: timestamp, updatedAt: timestamp };
      runs.set(run.id, run); return { run, created: true };
    });
    const { run } = outcome;
    if (!outcome.created) return run;
    this.audit?.record({ action: `workflow.${run.status}`, ownerId: run.tenantId, workflowId: run.id, risk: run.risk, capability: run.capability });
    await this.eventBus?.emit({ type: `workflow.${run.status}`, workflow: run });
    return run;
  }

  async decide(id, decision, { tenantId, comment = "", editedInput, expectedUpdatedAt } = {}) {
    if (!tenantId) throw new Error("Decision tenantId is required");
    if (!["approved", "rejected"].includes(decision)) throw new Error("Decision must be approved or rejected");
    if (typeof comment !== "string" || comment.length > 4000) throw new Error("Invalid approval comment");
    editedInput = editedInput === undefined ? undefined : JSON.parse(JSON.stringify(editedInput));
    const run = await this.#commit((runs) => {
    const run = runs.get(id);
    if (!run || run.status !== "awaiting-approval") throw new Error("Workflow is not awaiting approval");
    if (tenantId && run.tenantId !== tenantId) throw new Error("Workflow does not belong to this tenant");
    if (expectedUpdatedAt !== undefined && run.updatedAt !== expectedUpdatedAt) throw Object.assign(new Error("Approval changed; refresh before deciding"), { status: 409 });
    if (editedInput !== undefined && !isDeepStrictEqual(run.input, editedInput)) {
      const seoEdit = decision === "approved" && run.capability === "wordpress.staging.draft.create";
      const exactInput = editedInput && typeof editedInput === "object" && !Array.isArray(editedInput) && isDeepStrictEqual(Object.keys(editedInput).sort(), ["experimentId", "proposalVersion", "proposed"]);
      const exactProposal = exactInput && editedInput.proposed && typeof editedInput.proposed === "object" && !Array.isArray(editedInput.proposed) && isDeepStrictEqual(Object.keys(editedInput.proposed).sort(), ["metaDescription", "title"]);
      if (!seoEdit || !exactProposal || editedInput.experimentId !== run.input.experimentId || editedInput.proposalVersion !== run.input.proposalVersion + 1 || typeof editedInput.proposed.title !== "string" || typeof editedInput.proposed.metaDescription !== "string") throw Object.assign(new Error("Approval content is pinned; create a new proposal to change it"), { status: 409 });
      run.inputVersions = [...(run.inputVersions ?? []), { input: run.input, at: new Date().toISOString() }];
      run.input = editedInput;
    }
    run.status = decision === "approved" ? "completed" : "rejected";
    run.decidedAt = new Date().toISOString();
    run.updatedAt = run.decidedAt; run.comment = comment;
    run.checkpoints.push({ status: run.status, at: run.decidedAt });
      return run;
    });
    this.audit?.record({ action: `workflow.${run.status}`, ownerId: run.tenantId, workflowId: run.id });
    await this.eventBus?.emit({ type: `workflow.${run.status}`, workflow: run });
    return run;
  }

  list({ tenantId, status } = {}) { return structuredClone([...this.runs.values()].filter((run) => (!tenantId || run.tenantId === tenantId) && (!status || run.status === status)).sort((left, right) => right.createdAt.localeCompare(left.createdAt))); }

  async executeOnce(id, { tenantId, operation }) {
    if (!tenantId || typeof operation !== "function") throw new Error("Execution requires an owner and operation");
    const claim = await this.#commit((runs) => {
      const run = runs.get(id);
      if (!run || run.tenantId !== tenantId || run.status !== "completed" || !run.policy.allowed || (run.policy.requiresApproval && !run.decidedAt)) throw new Error("An approved workflow is required for execution");
      if (run.execution?.state === "completed") return { claimed: false, result: run.execution.result };
      if (run.execution) throw Object.assign(new Error("Execution is running or uncertain; reconcile the provider result before retrying"), { status: 409, code: "workflow.execution_uncertain" });
      run.execution = { state: "running", startedAt: new Date().toISOString() }; run.attempts++;
      return { claimed: true, run };
    });
    if (!claim.claimed) return claim.result;
    try {
      const result = JSON.parse(JSON.stringify(await operation(claim.run)));
      await this.#commit((runs) => { const run = runs.get(id); run.execution = { ...run.execution, state: "completed", completedAt: new Date().toISOString(), result }; return run; });
      return result;
    } catch (error) {
      // A failed/aborted provider call may have succeeded remotely; never retry it automatically.
      await this.#commit((runs) => { const run = runs.get(id); run.execution = { ...run.execution, state: "uncertain", failedAt: new Date().toISOString(), code: typeof error.code === "string" ? error.code : null }; return run; }).catch(() => {});
      throw error;
    }
  }
}
