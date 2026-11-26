import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { writeJsonAtomically } from "../../core/storage/atomic-json.mjs";

const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const text = (value, name, max, required = true) => {
  if (!required && value == null) return "";
  if (typeof value !== "string" || value.trim().length > max || (required && !value.trim())) fail(`Invalid ${name}`);
  return value.trim();
};
const link = (value) => {
  const raw = text(value, "evidence URL", 2000);
  let url; try { url = new URL(raw); } catch { fail("Invalid evidence URL"); }
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) fail("Use an HTTP(S) evidence URL without credentials");
  return url.href;
};
const measured = (value, name) => {
  if (value == null) return null;
  if (typeof value !== "boolean") fail(`${name} must be yes, no or unknown`);
  return value;
};
const comparisonKey = ({ prompt, engine, locale, context }) => createHash("sha256").update(JSON.stringify([prompt, engine, locale, context])).digest("hex");

export class VisibilityStore {
  #pending = Promise.resolve();
  constructor({ stateFile } = {}) { this.stateFile = stateFile; this.records = []; this.prompts = []; }
  async load() {
    if (!this.stateFile) return;
    try {
      const state = JSON.parse(await readFile(this.stateFile, "utf8"));
      if (state.version !== 1 || !Array.isArray(state.records) || (state.prompts != null && !Array.isArray(state.prompts))) fail("Invalid visibility state");
      this.records = state.records; this.prompts = state.prompts ?? [];
    } catch (error) { if (error.code !== "ENOENT") throw error; }
  }
  #scope(tenantId) { if (typeof tenantId !== "string" || !tenantId) fail("An owner is required"); }
  list(tenantId) { this.#scope(tenantId); return structuredClone(this.records.filter((record) => record.tenantId === tenantId)); }
  listPrompts(tenantId) { this.#scope(tenantId); return structuredClone(this.prompts.filter((prompt) => prompt.tenantId === tenantId)); }
  #commit(change) {
    // shortcut: claims serialize one process, use database transactions before multiple server writers.
    const pending = this.#pending.catch(() => {}).then(async () => {
      const state = { version: 1, records: structuredClone(this.records), prompts: structuredClone(this.prompts) }; const result = change(state);
      if (this.stateFile) await writeJsonAtomically(this.stateFile, state);
      this.records = state.records; this.prompts = state.prompts; return structuredClone(result);
    }); this.#pending = pending; return pending;
  }
  async add(tenantId, input) {
    this.#scope(tenantId);
    if (!input || typeof input !== "object" || Array.isArray(input)) fail("An observation is required");
    const prompt = text(input.prompt, "buyer question", 1000);
    const engine = text(input.engine, "engine", 100);
    const locale = text(input.locale, "locale", 100);
    const context = text(input.context, "model and session context", 200);
    const checkedAt = text(input.checkedAt, "measurement timestamp", 50);
    if (!/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(checkedAt) || !Number.isFinite(Date.parse(checkedAt)) || Date.parse(checkedAt) > Date.now() + 300000) fail("Use a measured timestamp with a timezone, not a future date");
    if (!Array.isArray(input.citations) || input.citations.length > 30) fail("Provide at most 30 citation URLs");
    const citations = [...new Set(input.citations.map(link))];
    const sourceUrl = input.sourceUrl ? link(input.sourceUrl) : "";
    const evidence = text(input.evidence, "observation evidence", 5000);
    const record = { id: randomUUID(), tenantId, prompt, engine, locale, context, checkedAt: new Date(checkedAt).toISOString(),
      brandMentioned: measured(input.brandMentioned, "Brand mention"), answerCorrect: measured(input.answerCorrect, "Answer correctness"), citations, sourceUrl, evidence,
      provenance: "owner_recorded", recordedAt: new Date().toISOString() };
    record.comparisonKey = comparisonKey(record);
    return this.#commit((state) => {
      if (state.records.filter((item) => item.tenantId === tenantId).length >= 10000) fail("Workspace observation limit reached");
      state.records.push(record); return record;
    });
  }
  async addPrompt(tenantId, input) {
    this.#scope(tenantId);
    if (!input || typeof input !== "object" || Array.isArray(input)) fail("A buyer question is required");
    const prompt = text(input.prompt, "buyer question", 1000), engine = text(input.engine, "engine", 100);
    const locale = text(input.locale, "locale", 100), context = text(input.context, "model and session context", 200);
    const saved = { id: randomUUID(), tenantId, prompt, engine, locale, context, comparisonKey: comparisonKey({ prompt, engine, locale, context }), createdAt: new Date().toISOString() };
    return this.#commit((state) => {
      if (state.prompts.some((item) => item.tenantId === tenantId && item.comparisonKey === saved.comparisonKey)) fail("This question and context are already saved", 409);
      if (state.prompts.filter((item) => item.tenantId === tenantId).length >= 100) fail("Workspace question limit reached");
      state.prompts.push(saved); return saved;
    });
  }
  async removePrompt(tenantId, id) {
    this.#scope(tenantId);
    return this.#commit((state) => {
      const index = state.prompts.findIndex((item) => item.tenantId === tenantId && item.id === id);
      if (index === -1) fail("Saved question not found", 404);
      state.prompts.splice(index, 1); return { deleted: true };
    });
  }
  async remove(tenantId, id) {
    this.#scope(tenantId);
    return this.#commit((state) => {
      const index = state.records.findIndex((record) => record.tenantId === tenantId && record.id === id);
      if (index === -1) fail("Observation not found", 404);
      state.records.splice(index, 1); return { deleted: true };
    });
  }
}

export function compareVisibility(records) {
  const groups = new Map();
  for (const record of records) {
    const group = groups.get(record.comparisonKey) ?? []; group.push(record); groups.set(record.comparisonKey, group);
  }
  return [...groups.values()].map((group) => {
    group.sort((left, right) => left.checkedAt.localeCompare(right.checkedAt) || left.recordedAt.localeCompare(right.recordedAt));
    const latest = group.at(-1), previous = group.at(-2) ?? null;
    return { comparisonKey: latest.comparisonKey, prompt: latest.prompt, engine: latest.engine, locale: latest.locale, context: latest.context, samples: group.length,
      latest, previous, mentionChange: previous?.brandMentioned != null && latest.brandMentioned != null ? Number(latest.brandMentioned) - Number(previous.brandMentioned) : null };
  });
}

export function visibilityReport(records, { asOf = new Date().toISOString(), days = 7 } = {}) {
  const end = Date.parse(asOf);
  if (!Number.isFinite(end) || !Number.isInteger(days) || days < 1 || days > 90) fail("Invalid report window");
  const span = days * 86_400_000;
  const latest = new Map(), previous = new Map();
  for (const record of records) {
    const checked = Date.parse(record.checkedAt);
    const group = checked >= end - span && checked <= end ? latest : checked >= end - 2 * span && checked < end - span ? previous : null;
    if (group && (!group.has(record.comparisonKey) || group.get(record.comparisonKey).checkedAt < record.checkedAt)) group.set(record.comparisonKey, record);
  }
  const summary = (group) => {
    const values = [...group.values()];
    return { questions: values.length, mentioned: values.filter((item) => item.brandMentioned === true).length,
      notMentioned: values.filter((item) => item.brandMentioned === false).length, mentionUnknown: values.filter((item) => item.brandMentioned == null).length,
      correct: values.filter((item) => item.answerCorrect === true).length, incorrect: values.filter((item) => item.answerCorrect === false).length,
      correctnessUnknown: values.filter((item) => item.answerCorrect == null).length, recordedCitations: values.reduce((total, item) => total + item.citations.length, 0) };
  };
  const matched = [...latest.values()].filter((item) => previous.has(item.comparisonKey)).map((item) => ({
    prompt: item.prompt, engine: item.engine, locale: item.locale, context: item.context,
    latest: item.brandMentioned, previous: previous.get(item.comparisonKey).brandMentioned,
    mentionChange: item.brandMentioned == null || previous.get(item.comparisonKey).brandMentioned == null ? null : Number(item.brandMentioned) - Number(previous.get(item.comparisonKey).brandMentioned),
  }));
  return { window: { from: new Date(end - span).toISOString(), to: new Date(end).toISOString(), days }, current: summary(latest), previous: summary(previous), matched };
}
