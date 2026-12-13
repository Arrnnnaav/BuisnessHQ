import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { writeJsonAtomically } from "../storage/atomic-json.mjs";

const KNOWLEDGE_TYPES = new Set(["fact", "policy", "procedure", "decision", "learning", "metric"]);
const STATUSES = new Set(["verified", "fresh", "possibly-stale", "stale", "conflicting", "inferred", "suggested", "retired"]);

const tokens = (value) => String(value ?? "").toLowerCase().match(/[a-z0-9]+/g) ?? [];
const text = (record) => [record.key, record.value, record.type, ...(record.tags ?? [])].join(" ");

export class CompanyBrain {
  #pending = Promise.resolve();
  constructor({ stateFile, seed = [] } = {}) {
    this.stateFile = stateFile;
    this.seed = seed;
    this.records = new Map();
    this.skills = new Map();
  }

  async load() {
    if (!this.stateFile) return this.snapshot();
    try {
      const state = JSON.parse(await readFile(this.stateFile, "utf8"));
      for (const record of state.records ?? []) this.records.set(record.id, record);
      for (const skill of state.skills ?? []) this.skills.set(skill.id, skill);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      for (const sourceRecord of this.seed) {
        const id = sourceRecord.id ?? randomUUID();
        this.records.set(id, { ...sourceRecord, id, createdAt: sourceRecord.createdAt ?? new Date().toISOString(), updatedAt: sourceRecord.updatedAt ?? new Date().toISOString() });
      }
      await this.save();
    }
    return this.snapshot();
  }

  async save() {
    if (!this.stateFile) return;
    await writeJsonAtomically(this.stateFile, this.snapshot());
  }

  #commit(change) {
    const pending = this.#pending.catch(() => {}).then(async () => {
      const records = new Map([...this.records].map(([id, record]) => [id, structuredClone(record)]));
      const skills = new Map([...this.skills].map(([id, skill]) => [id, structuredClone(skill)]));
      const result = change(records, skills);
      if (this.stateFile) await writeJsonAtomically(this.stateFile, { records: [...records.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), skills: [...skills.values()] });
      this.records = records;
      this.skills = skills;
      return structuredClone(result);
    });
    this.#pending = pending;
    return pending;
  }

  list({ type, status } = {}) {
    return [...this.records.values()]
      .filter((record) => (!type || record.type === type) && (!status || record.status === status))
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  }

  async add(input, { verifiedBy = null } = {}) {
    if (!KNOWLEDGE_TYPES.has(input.type ?? "fact")) throw new Error("Unsupported knowledge type");
    if (!String(input.key ?? "").trim() || !String(input.value ?? "").trim()) throw new Error("Knowledge key and value are required");
    if (input.status && !STATUSES.has(input.status)) throw new Error("Unsupported knowledge status");
    return this.#commit((records) => {
      const timestamp = new Date().toISOString();
      const record = {
        id: randomUUID(), type: input.type ?? "fact", key: input.key.trim(), value: input.value.trim(),
        source: String(input.source ?? "owner input").trim() || "owner input", confidence: Number.isFinite(Number(input.confidence)) ? Number(input.confidence) : 1,
        status: input.status ?? "verified", tags: [...new Set((input.tags ?? []).map((tag) => String(tag).trim()).filter(Boolean))],
        verifiedBy, evidence: input.evidence ?? [], validFrom: input.validFrom ?? timestamp, validTo: input.validTo ?? null,
        createdAt: timestamp, updatedAt: timestamp,
        ...(input.type === "procedure" ? { version: 1, lastVerifiedAt: timestamp } : {}),
      };
      records.set(record.id, record);
      this.#markConflicts(record, records);
      return record;
    });
  }

  async addSkill(input) {
    if (!String(input.name ?? "").trim() || !Array.isArray(input.steps) || input.steps.length === 0) throw new Error("A skill name and at least one step are required");
    return this.#commit((_records, skills) => {
      const timestamp = new Date().toISOString();
      const skill = { id: randomUUID(), name: input.name.trim(), description: input.description?.trim() || "", requiredContext: input.requiredContext ?? [], guardrails: input.guardrails ?? [], steps: input.steps, createdAt: timestamp, updatedAt: timestamp };
      skills.set(skill.id, skill);
      return skill;
    });
  }

  async retire(id, { verifiedBy = null } = {}) {
    return this.#commit((records) => {
      const record = records.get(id);
      if (!record) throw Object.assign(new Error("Knowledge record not found"), { status: 404 });
      if (record.type !== "procedure") throw Object.assign(new Error("Only procedures can be retired here"), { status: 409 });
      if (record.status === "retired") return record;
      record.status = "retired";
      record.validTo = new Date().toISOString();
      record.updatedAt = record.validTo;
      record.retiredBy = verifiedBy;
      return record;
    });
  }

  async reviseProcedure(id, input, { verifiedBy = null } = {}) {
    if (!String(input.key ?? "").trim() || !String(input.value ?? "").trim()) throw new Error("Procedure name and steps are required");
    if (!input.expectedUpdatedAt) throw new Error("Expected procedure revision is required");
    return this.#commit((records) => {
      const previous = records.get(id);
      if (!previous) throw Object.assign(new Error("Knowledge record not found"), { status: 404 });
      if (previous.type !== "procedure" || previous.status !== "verified") throw Object.assign(new Error("Only a current verified procedure can be revised"), { status: 409 });
      if (previous.updatedAt !== input.expectedUpdatedAt) throw Object.assign(new Error("Procedure changed; reload before revising"), { status: 409 });
      const timestamp = new Date().toISOString();
      const record = {
        id: randomUUID(), type: "procedure", key: input.key.trim(), value: input.value.trim(),
        source: String(input.source ?? previous.source).trim() || "owner input", confidence: 1,
        status: "verified", tags: previous.tags ?? [], verifiedBy, evidence: previous.evidence ?? [],
        validFrom: timestamp, validTo: null, createdAt: timestamp, updatedAt: timestamp,
        version: (previous.version ?? 1) + 1, lastVerifiedAt: timestamp, supersedes: id,
      };
      previous.status = "retired";
      previous.validTo = timestamp;
      previous.updatedAt = timestamp;
      previous.supersededBy = record.id;
      records.set(record.id, record);
      this.#markConflicts(record, records);
      return record;
    });
  }

  resolve(query, { limit = 8, types } = {}) {
    const queryTokens = new Set(tokens(query));
    const now = new Date().toISOString();
    const eligible = this.list().filter((record) => record.status !== "retired" && (!record.validFrom || record.validFrom <= now) && (!record.validTo || record.validTo > now) && (!types || types.includes(record.type)));
    const ranked = eligible.map((record) => {
      const haystack = new Set(tokens(text(record)));
      const matches = [...queryTokens].filter((token) => haystack.has(token)).length;
      const statusBoost = record.status === "verified" ? 0.5 : record.status === "fresh" ? 0.25 : 0;
      return { ...record, relevance: matches + record.confidence + statusBoost };
    }).filter((record) => record.relevance > 0).sort((left, right) => right.relevance - left.relevance).slice(0, limit);
    return { query, records: ranked, skills: [...this.skills.values()].filter((skill) => tokens(`${skill.name} ${skill.description}`).some((token) => queryTokens.has(token))).slice(0, limit) };
  }

  async recordOutcome({ observation, classification = "learning", evidence = [], confidence = 0.6 }) {
    if (!KNOWLEDGE_TYPES.has(classification)) throw new Error("Unsupported outcome classification");
    return this.add({ type: classification, key: "agent_outcome", value: observation, source: "agent outcome", evidence, confidence, status: "suggested", tags: ["outcome"] });
  }

  snapshot() { return { records: this.list(), skills: [...this.skills.values()] }; }

  #markConflicts(record, records) {
    const conflicts = [...records.values()].filter((candidate) => candidate.id !== record.id && candidate.type === record.type && candidate.key.toLowerCase() === record.key.toLowerCase() && candidate.value.toLowerCase() !== record.value.toLowerCase() && !candidate.validTo);
    if (!conflicts.length) return;
    record.status = "conflicting";
    for (const conflict of conflicts) conflict.status = "conflicting";
  }
}
