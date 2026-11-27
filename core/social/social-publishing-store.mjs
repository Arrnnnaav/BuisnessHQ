import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { writeJsonAtomically } from "../storage/atomic-json.mjs";

const clone = structuredClone;
const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};
const hash = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const ownerOf = (owners, ownerId) =>
  owners.find((item) => item.ownerId === ownerId);
const bounded = (value, label, maximum = 500) => {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.trim().length > maximum
  )
    fail(`${label} is invalid`);
  return value.trim();
};
const optional = (value, label, maximum = 500) => {
  if (value === undefined || value === null || value === "") return "";
  return bounded(value, label, maximum);
};
const timestamp = (value, label) => {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value)))
    fail(`${label} is invalid`);
  return new Date(value).toISOString();
};
const networks = new Set([
  "google_business",
  "facebook",
  "instagram",
  "linkedin",
]);
const unsafeClaim = /\b(guarantee[ds]?|100%|best|#1|cure[ds]?|risk[- ]free)\b/i;
const limits = {
  google_business: 1500,
  facebook: 63206,
  instagram: 2200,
  linkedin: 3000,
};
const networkLabels = {
  google_business: "Google Business",
  facebook: "Facebook",
  instagram: "Instagram",
  linkedin: "LinkedIn",
};
const settingsDefault = () => ({ enabled: false, timezone: "Asia/Kolkata" });

function normalizeMedia(input = {}) {
  const kind = input.kind ?? "none";
  if (!new Set(["none", "uploaded", "generated"]).has(kind))
    fail("Media kind is invalid");
  if (kind === "none") return { kind: "none" };
  const sha256 = String(input.sha256 ?? "").toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(sha256)) fail("Media hash is invalid");
  const mimeType = bounded(input.mimeType, "Media type", 100);
  if (!new Set(["image/jpeg", "image/png", "image/webp"]).has(mimeType))
    fail("Choose a supported social image type");
  return {
    kind,
    assetId: bounded(input.assetId, "Media asset", 200),
    sha256,
    mimeType,
    altText: bounded(input.altText, "Image alt text", 500),
    ...(input.publicUrl
      ? { publicUrl: bounded(input.publicUrl, "Public media URL", 2000) }
      : {}),
  };
}

function normalizeRevision(input, revision, now) {
  if (
    !Array.isArray(input?.evidence) ||
    !input.evidence.length ||
    input.evidence.length > 50
  )
    fail("Add verified evidence for this post");
  const evidence = input.evidence.map((item) => ({
    source: bounded(item?.source, "Evidence source", 100),
    id: bounded(item?.id, "Evidence ID", 200),
    excerpt: bounded(item?.excerpt, "Evidence excerpt", 1000),
  }));
  const evidenceIds = new Set(evidence.map((item) => item.id));
  if (evidenceIds.size !== evidence.length) fail("Evidence IDs must be unique");
  if (!Array.isArray(input.keywords) || input.keywords.length > 50)
    fail("Keywords are invalid");
  const keywords = input.keywords.map((item) => {
    const keyword = {
      term: bounded(item?.term, "Keyword", 100),
      source: bounded(item?.source, "Keyword source", 100),
      evidenceId: bounded(item?.evidenceId, "Keyword evidence", 200),
    };
    if (!evidenceIds.has(keyword.evidenceId))
      fail("Every keyword must reference included evidence");
    return keyword;
  });
  const media = normalizeMedia(input.media);
  if (
    !Array.isArray(input.destinations) ||
    !input.destinations.length ||
    input.destinations.length > 4
  )
    fail("Choose at least one destination");
  const seen = new Set();
  const destinations = input.destinations.map((item) => {
    const network = item?.network;
    if (!networks.has(network) || seen.has(network))
      fail("Each supported network can appear once");
    seen.add(network);
    const text = bounded(
      item.text,
      `${networkLabels[network]} text`,
      limits[network],
    );
    if (unsafeClaim.test(text))
      fail("Post contains an unsupported promotional claim");
    if (network === "instagram" && media.kind === "none")
      fail("Instagram requires approved image media");
    const destinationId = bounded(item.destinationId, "Destination ID", 300);
    const ctaUrl = optional(item.ctaUrl, "CTA URL", 2000);
    if (ctaUrl && !/^https:\/\//i.test(ctaUrl)) fail("CTA URL must use HTTPS");
    const postType =
      network === "google_business"
        ? (item.postType ?? "standard")
        : "standard";
    if (!new Set(["standard", "event", "offer"]).has(postType))
      fail("Google Business post type is invalid");
    return { network, destinationId, text, ctaUrl, postType };
  });
  const content = {
    revision,
    title: bounded(input.title, "Calendar title", 200),
    goal: bounded(input.goal, "Post goal", 100),
    evidence,
    keywords,
    imageBrief: optional(input.imageBrief, "Image brief", 2000),
    media,
    destinations,
    createdAt: now,
  };
  return { ...content, contentHash: hash(content) };
}

export class SocialPublishingStore {
  #pending = Promise.resolve();
  constructor({
    stateFile,
    writeState = writeJsonAtomically,
    clock = () => new Date().toISOString(),
  } = {}) {
    this.stateFile = stateFile;
    this.writeState = writeState;
    this.clock = clock;
    this.owners = [];
  }
  async load() {
    try {
      const state = JSON.parse(await readFile(this.stateFile, "utf8"));
      if (
        state?.schemaVersion !== 1 ||
        !Array.isArray(state.owners) ||
        state.owners.some(
          (owner) =>
            typeof owner?.ownerId !== "string" ||
            !owner.settings ||
            !Array.isArray(owner.records),
        )
      )
        fail("Invalid social publishing state");
      this.owners = clone(state.owners);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    return clone(this.owners);
  }
  #commit(change) {
    const operation = this.#pending
      .catch(() => {})
      .then(async () => {
        const owners = clone(this.owners);
        const result = change(owners);
        await this.writeState(this.stateFile, { schemaVersion: 1, owners });
        this.owners = owners;
        return clone(result);
      });
    this.#pending = operation;
    return operation;
  }
  #ensure(owners, ownerId) {
    let owner = ownerOf(owners, ownerId);
    if (!owner) {
      owner = { ownerId, settings: settingsDefault(), records: [] };
      owners.push(owner);
    }
    return owner;
  }
  settings(ownerId) {
    return clone(ownerOf(this.owners, ownerId)?.settings ?? settingsDefault());
  }
  async configure(ownerId, input) {
    const timezone = bounded(input?.timezone, "Timezone", 100);
    try {
      new Intl.DateTimeFormat("en", { timeZone: timezone }).format(new Date());
    } catch {
      fail("Timezone is invalid");
    }
    const settings = { enabled: input?.enabled === true, timezone };
    return this.#commit((owners) => {
      this.#ensure(owners, ownerId).settings = settings;
      return settings;
    });
  }
  async createDraft(ownerId, input) {
    const now = this.clock();
    const revision = normalizeRevision(input, 1, now);
    return this.#commit((owners) => {
      const record = {
        id: randomUUID(),
        ownerId,
        status: "draft",
        currentRevision: 1,
        contentHash: revision.contentHash,
        revisions: [revision],
        jobs: [],
        createdAt: now,
        updatedAt: now,
      };
      this.#ensure(owners, ownerId).records.push(record);
      return record;
    });
  }
  async revise(ownerId, recordId, input) {
    return this.#commit((owners) => {
      const record = ownerOf(owners, ownerId)?.records.find(
        (item) => item.id === recordId,
      );
      if (!record) fail("Social post not found", 404);
      if (record.status !== "draft")
        fail(
          "An approved post is immutable; duplicate it to make changes",
          409,
        );
      const revision = normalizeRevision(
        input,
        record.currentRevision + 1,
        this.clock(),
      );
      record.currentRevision = revision.revision;
      record.contentHash = revision.contentHash;
      record.revisions.push(revision);
      record.updatedAt = this.clock();
      return record;
    });
  }
  async deleteDraft(ownerId, recordId) {
    return this.#commit((owners) => {
      const owner = ownerOf(owners, ownerId);
      const index =
        owner?.records.findIndex((item) => item.id === recordId) ?? -1;
      if (index < 0) fail("Social post not found", 404);
      if (owner.records[index].status !== "draft")
        fail(
          "Approved or scheduled posts must be retained for the audit trail",
          409,
        );
      owner.records.splice(index, 1);
      return { deleted: true, id: recordId };
    });
  }
  async approve(ownerId, recordId, input) {
    return this.#commit((owners) => {
      const record = ownerOf(owners, ownerId)?.records.find(
        (item) => item.id === recordId,
      );
      if (!record) fail("Social post not found", 404);
      if (record.status !== "draft") fail("Only a draft can be approved", 409);
      if (
        input?.expectedRevision !== record.currentRevision ||
        input.expectedContentHash !== record.contentHash
      )
        fail("Post changed; review the exact content again", 409);
      record.status = "approved";
      record.approvedRevision = record.currentRevision;
      record.approvedContentHash = record.contentHash;
      record.approvedBy = bounded(input.approver, "Approver", 200);
      record.approvedAt = this.clock();
      record.updatedAt = this.clock();
      return record;
    });
  }
  async schedule(ownerId, recordId, input) {
    const publishAt = timestamp(input?.publishAt, "Publish time");
    return this.#commit((owners) => {
      const record = ownerOf(owners, ownerId)?.records.find(
        (item) => item.id === recordId,
      );
      if (!record) fail("Social post not found", 404);
      if (record.status !== "approved")
        fail("Approve the exact post before scheduling", 409);
      const revision = record.revisions.find(
        (item) => item.revision === record.approvedRevision,
      );
      record.status = "scheduled";
      record.publishAt = publishAt;
      record.jobs = revision.destinations.map((destination) => ({
        jobId: randomUUID(),
        network: destination.network,
        destinationId: destination.destinationId,
        contentHash: record.approvedContentHash,
        status: "scheduled",
        claimToken: null,
        providerPostId: null,
        history: [],
        updatedAt: this.clock(),
      }));
      record.updatedAt = this.clock();
      return record;
    });
  }
  async claimDue(ownerId, { now, limit = 20 } = {}) {
    const through = timestamp(now, "Claim time");
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100)
      fail("Claim limit is invalid");
    return this.#commit((owners) => {
      const owner = this.#ensure(owners, ownerId);
      if (!owner.settings.enabled) return [];
      const claims = [];
      for (const record of owner.records) {
        if (record.status !== "scheduled" || record.publishAt > through)
          continue;
        const revision = record.revisions.find(
          (item) => item.revision === record.approvedRevision,
        );
        for (const job of record.jobs) {
          if (job.status !== "scheduled" || claims.length >= limit) continue;
          job.status = "claimed";
          job.claimToken = randomUUID();
          job.claimedAt = through;
          job.updatedAt = this.clock();
          const destination = revision.destinations.find(
            (item) => item.network === job.network,
          );
          claims.push({
            recordId: record.id,
            jobId: job.jobId,
            claimToken: job.claimToken,
            contentHash: record.approvedContentHash,
            publishAt: record.publishAt,
            destination,
            media: revision.media,
          });
        }
      }
      return claims;
    });
  }
  async markSubmitted(ownerId, jobId, claimToken, providerPostId) {
    return this.#finish(ownerId, jobId, claimToken, "submitted", {
      providerPostId: bounded(providerPostId, "Provider post ID", 500),
    });
  }
  async markAttemptUnknown(ownerId, jobId, claimToken, reason) {
    return this.#finish(ownerId, jobId, claimToken, "unknown", {
      reason: bounded(reason, "Unknown outcome reason", 1000),
    });
  }
  async markFailed(ownerId, jobId, claimToken, reason) {
    return this.#finish(ownerId, jobId, claimToken, "failed", {
      reason: bounded(reason, "Provider failure reason", 1000),
    });
  }
  async #finish(ownerId, jobId, claimToken, status, detail) {
    return this.#commit((owners) => {
      const record = ownerOf(owners, ownerId)?.records.find((item) =>
        item.jobs.some((job) => job.jobId === jobId),
      );
      const job = record?.jobs.find((item) => item.jobId === jobId);
      if (!job || job.status !== "claimed" || job.claimToken !== claimToken)
        fail("Social publication claim is invalid", 409);
      Object.assign(job, detail, { status, updatedAt: this.clock() });
      job.history.push({ status, at: this.clock() });
      if (
        record.jobs.every((item) =>
          ["submitted", "failed", "unknown"].includes(item.status),
        )
      )
        record.status = record.jobs.every((item) => item.status === "submitted")
          ? "submitted"
          : "attention_required";
      record.updatedAt = this.clock();
      return job;
    });
  }
  list(ownerId) {
    return clone(ownerOf(this.owners, ownerId)?.records ?? []);
  }
  exportData(ownerId) {
    return { settings: this.settings(ownerId), records: this.list(ownerId) };
  }
}
