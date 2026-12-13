import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { writeJsonAtomically } from "../storage/atomic-json.mjs";
import { compareReplicas, mergeRecordSnapshots, resolveRecordConflicts, resolveReplicaDifferences } from "../sync/record-merge.mjs";
import { canonicalSyncJson, taskSnapshotHash } from "../sync/snapshot-hash.mjs";
import { openSnapshot, sealSnapshot, syncPacketHash } from "../sync/snapshot-envelope.mjs";
import { createCheckpointProof, verifyCheckpointProof } from "../sync/checkpoint-proof.mjs";

// Core tasks and reminders (GrowthOS plan section 101, guide spec section 38).
//
// Tasks are core rather than a plugin: the Guide, Needs You and any installed app all
// create them, and they must outlive the uninstall of whatever suggested them.

const STATUSES = new Set(["open", "done", "dismissed"]);
const pairKey = (tenantId, peerId) => JSON.stringify([tenantId, peerId]);
const identity = (value) => typeof value === "string" && /^[a-zA-Z0-9-]{1,100}$/.test(value);
const validCalendarDate = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
const validSnapshotReceipt = (receipt, pair) => receipt == null || (
  typeof receipt === "object" && !Array.isArray(receipt) && ["first", "reconcile"].includes(receipt.mode)
  && Number.isSafeInteger(receipt.epoch) && receipt.epoch >= 0 && receipt.epoch <= (pair.epoch ?? 0)
  && Number.isSafeInteger(receipt.sequence) && receipt.sequence > 0 && receipt.sequence === pair.lastSequence
  && /^[a-f0-9]{64}$/.test(receipt.packetHash ?? "") && Number.isSafeInteger(receipt.count) && receipt.count >= 0 && receipt.count <= 10000
  && (receipt.reviewToken == null || /^[a-f0-9]{64}$/.test(receipt.reviewToken))
  && (receipt.resolution == null || (typeof receipt.resolution === "object" && !Array.isArray(receipt.resolution) && receipt.resolution.packetHash === receipt.packetHash && Array.isArray(receipt.resolution.choices) && receipt.resolution.choices.length <= 10000))
);
const keyFingerprint = (key) => {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new Error("A 32-byte pairing key is required");
  return createHash("sha256").update("businessos.task-sync.key.v1\0").update(key).digest("hex");
};
// This is a consistency binding, not proof that a person reviewed the data.
const taskReviewToken = (tenantId, mode, packetHash, local, resolution) => createHash("sha256").update(canonicalSyncJson({ format: "businessos.task-review.v1", tenantId, mode, packetHash, localHash: taskSnapshotHash(tenantId, local), resolution })).digest("hex");
const validateTaskReviewToken = (reviewToken) => { if (typeof reviewToken !== "string" || !/^[a-f0-9]{64}$/.test(reviewToken)) throw new Error("Review task changes before applying"); };
const checkTaskReview = (tenantId, mode, packet, local, resolution, reviewToken, requireReview) => {
  if (!requireReview) return;
  validateTaskReviewToken(reviewToken);
  if (taskReviewToken(tenantId, mode, syncPacketHash(packet), local, resolution) !== reviewToken) throw Object.assign(new Error("Task data or choices changed; review again"), { code: "SYNC_STALE" });
};
const verificationCode = (key, tenantId, pair) => createHmac("sha256", key).update(JSON.stringify(["businessos.task-sync.verify.v1", tenantId, ...[pair.deviceId, pair.peerId].sort()])).digest("hex").slice(0, 12).toUpperCase().match(/.{4}/g).join("-");
const validTask = (task) => task != null && typeof task === "object" && !Array.isArray(task) && typeof task.title === "string" && !!task.title.trim() && STATUSES.has(task.status)
  && typeof task.createdAt === "string" && Number.isFinite(Date.parse(task.createdAt))
  && (task.dueAt == null || (typeof task.dueAt === "string" && Number.isFinite(Date.parse(task.dueAt))))
  && (task.dueDate == null || (validCalendarDate(task.dueDate) && task.dueAt != null))
  && (task.completedAt == null || (typeof task.completedAt === "string" && Number.isFinite(Date.parse(task.completedAt))))
  && (task.detail == null || typeof task.detail === "string") && (task.source == null || typeof task.source === "string")
  && (task.pluginId == null || typeof task.pluginId === "string")
  && (task.dedupeKey == null || (typeof task.dedupeKey === "string" && task.dedupeKey.length > 0 && task.dedupeKey.length <= 200));

export class TaskStore {
  #pending = Promise.resolve();
  #pairs = new Map();
  #challenges = new Map();
  #canceledInvitations = new Map();
  constructor({ stateFile } = {}) {
    this.stateFile = stateFile;
    this.tasks = new Map();
  }

  async load() {
    if (!this.stateFile) return this.list();
    await mkdir(dirname(this.stateFile), { recursive: true });
    try {
      const state = JSON.parse(await readFile(this.stateFile, "utf8"));
      const records = Array.isArray(state) ? state : state?.version === 2 && Array.isArray(state.tasks) && Array.isArray(state.syncPairs) ? state.tasks : null;
      if (!records) throw new Error("Invalid task state");
      const loadedTasks = new Map(); const dedupeKeys = new Set();
      for (const task of records) {
        const dedupe = task?.dedupeKey == null ? null : pairKey(task.tenantId, task.dedupeKey);
        if (!task || !validTask(task) || typeof task.id !== "string" || !task.id || typeof task.tenantId !== "string" || !task.tenantId || loadedTasks.has(task.id) || (dedupe && dedupeKeys.has(dedupe))) throw new Error("Invalid or duplicate task in saved state");
        loadedTasks.set(task.id, task);
        if (dedupe) dedupeKeys.add(dedupe);
      }
      const pairs = new Map();
      for (const pair of state.syncPairs ?? []) {
        if (pair?.verified != null && typeof pair.verified !== "boolean") throw new Error("Invalid task sync verification state");
        if (!identity(pair.tenantId) || !identity(pair.deviceId) || !identity(pair.peerId) || pair.deviceId === pair.peerId || !/^[a-f0-9]{64}$/.test(pair.keyFingerprint ?? "") || (pair.keyRef != null && !/^task_sync_[a-f0-9-]{36}$/.test(pair.keyRef)) || !Number.isSafeInteger(pair.lastSequence) || pair.lastSequence < 0 || !Number.isSafeInteger(pair.sentSequence ?? 0) || (pair.sentSequence ?? 0) < 0 || !Number.isSafeInteger(pair.epoch ?? 0) || (pair.epoch ?? 0) < 0 || (pair.roundReceived != null && typeof pair.roundReceived !== "boolean") || (pair.roundSent != null && typeof pair.roundSent !== "boolean") || !validSnapshotReceipt(pair.lastAppliedSnapshot, pair) || taskSnapshotHash(pair.tenantId, pair.base) !== pair.baseHash || pairs.has(pairKey(pair.tenantId, pair.peerId))) throw new Error("Invalid task sync state");
        pairs.set(pairKey(pair.tenantId, pair.peerId), pair);
      }
      const challenges = new Map();
      if (state.syncChallenges != null && !Array.isArray(state.syncChallenges)) throw new Error("Invalid pairing challenges");
      for (const challenge of state.syncChallenges ?? []) {
        if (!identity(challenge.tenantId) || !identity(challenge.deviceId) || !identity(challenge.peerId) || challenge.deviceId === challenge.peerId || !/^[a-f0-9]{64}$/.test(challenge.token ?? "") || !/^[a-f0-9]{64}$/.test(challenge.baseHash ?? "") || !Number.isSafeInteger(challenge.expiresAt) || challenges.has(challenge.tenantId)) throw new Error("Invalid pairing challenge");
        challenges.set(challenge.tenantId, challenge);
      }
      const canceled = new Map();
      if (state.canceledSyncInvitations != null && !Array.isArray(state.canceledSyncInvitations)) throw new Error("Invalid canceled invitations");
      for (const item of state.canceledSyncInvitations ?? []) {
        if (!identity(item.tenantId) || !/^[a-f0-9]{64}$/.test(item.challenge ?? "") || !Number.isSafeInteger(item.expiresAt)) throw new Error("Invalid canceled invitation");
        if (item.expiresAt > Date.now()) canceled.set(pairKey(item.tenantId, item.challenge), item);
      }
      this.tasks = loadedTasks; this.#pairs = pairs; this.#challenges = challenges; this.#canceledInvitations = canceled;
    } catch (error) { if (error.code !== "ENOENT") throw error; }
    return this.list();
  }

  async save() {
    if (this.stateFile) await writeJsonAtomically(this.stateFile, this.#serialize(this.tasks, this.#pairs, this.#challenges, this.#canceledInvitations));
  }

  #serialize(tasks, pairs, challenges, canceled) { return pairs.size || challenges.size || canceled.size ? { version: 2, tasks: [...tasks.values()], syncPairs: [...pairs.values()], syncChallenges: [...challenges.values()], canceledSyncInvitations: [...canceled.values()] } : [...tasks.values()]; }

  #commit(change) {
    // shortcut: task mutations serialize one process, use database transactions before multiple server writers.
    const pending = this.#pending.catch(() => {}).then(async () => {
      const tasks = structuredClone(this.tasks), pairs = structuredClone(this.#pairs), challenges = structuredClone(this.#challenges), canceled = structuredClone(this.#canceledInvitations);
      for (const [key, item] of canceled) if (item.expiresAt <= Date.now()) canceled.delete(key);
      const result = change(tasks, pairs, challenges, canceled);
      if (this.stateFile) await writeJsonAtomically(this.stateFile, this.#serialize(tasks, pairs, challenges, canceled));
      this.tasks = tasks; this.#pairs = pairs; this.#challenges = challenges; this.#canceledInvitations = canceled; return structuredClone(result);
    }); this.#pending = pending; return pending;
  }

  async create(tenantId, { title, detail = "", dueAt = null, dueDate = null, source = "owner", pluginId = null } = {}) {
    const trimmed = String(title ?? "").trim();
    if (!trimmed) throw new Error("A task needs a title");
    if (dueDate != null && (!validCalendarDate(dueDate) || typeof dueAt !== "string" || !Number.isFinite(Date.parse(dueAt)))) throw new Error("Invalid task due date");
    const task = structuredClone({
      id: randomUUID(), tenantId, title: trimmed, detail,
      dueAt: dueAt ?? null, ...(dueDate ? { dueDate } : {}), status: "open",
      // Recorded so the owner can always see what put a task on their list — a task that
      // appears with no explanation is indistinguishable from noise.
      source, pluginId,
      createdAt: new Date().toISOString(), completedAt: null,
    });
    if (!validTask(task) || typeof tenantId !== "string" || !tenantId) throw new Error("Invalid task fields");
    return this.#commit((tasks) => { tasks.set(task.id, task); return task; });
  }

  async ensure(tenantId, { dedupeKey, title, detail = "", dueAt = null, dueDate = null, source = "owner", pluginId = null } = {}) {
    if (typeof dedupeKey !== "string" || !dedupeKey.trim() || dedupeKey.trim().length > 200) throw new Error("A bounded task dedupe key is required");
    const trimmed = String(title ?? "").trim(); if (!trimmed) throw new Error("A task needs a title");
    if (dueDate != null && (!validCalendarDate(dueDate) || typeof dueAt !== "string" || !Number.isFinite(Date.parse(dueAt)))) throw new Error("Invalid task due date");
    const task = { id: randomUUID(), tenantId, title: trimmed, detail, dueAt: dueAt ?? null, ...(dueDate ? { dueDate } : {}), status: "open", source, pluginId, dedupeKey: dedupeKey.trim(), createdAt: new Date().toISOString(), completedAt: null };
    if (!validTask(task) || typeof tenantId !== "string" || !tenantId) throw new Error("Invalid task fields");
    return this.#commit((tasks) => {
      const existing = [...tasks.values()].find((item) => item.tenantId === tenantId && item.dedupeKey === task.dedupeKey);
      if (existing) return existing;
      tasks.set(task.id, task); return task;
    });
  }

  async setStatus(tenantId, id, status) {
    if (!STATUSES.has(status)) throw new Error(`Unknown task status: ${status}`);
    return this.#commit((tasks) => {
      const task = tasks.get(id);
      if (!task || task.tenantId !== tenantId) throw new Error("Task not found");
      task.status = status;
      task.completedAt = status === "done" ? new Date().toISOString() : null;
      return task;
    });
  }

  async remove(tenantId, id) {
    return this.#commit((tasks) => {
      const task = tasks.get(id);
      if (!task || task.tenantId !== tenantId) throw new Error("Task not found");
      tasks.delete(id); return { id };
    });
  }

  // Internal foundation only: callers must establish and authenticate the common
  // baseline. No network endpoint or owner-facing sync uses this yet.
  async applySyncSnapshot(tenantId, { base, remote, expectedLocal }) {
    ({ base, remote, expectedLocal } = structuredClone({ base, remote, expectedLocal }));
    const sorted = (records) => [...records].sort((a, b) => a.id.localeCompare(b.id));
    return this.#commit((tasks, pairs) => {
      if ([...pairs.values()].some((pair) => pair.tenantId === tenantId)) throw new Error("Paired workspaces require authenticated sync");
      const local = [...tasks.values()].filter((task) => task.tenantId === tenantId);
      // Validate tenant and duplicate IDs in every snapshot before comparison.
      mergeRecordSnapshots({ tenantId, base, local: expectedLocal, remote });
      if (!isDeepStrictEqual(sorted(local), sorted(expectedLocal))) throw Object.assign(new Error("Tasks changed since sync preview; review again"), { code: "SYNC_STALE" });
      const result = mergeRecordSnapshots({ tenantId, base, local, remote });
      if (result.conflicts.length) throw Object.assign(new Error("Tasks have sync conflicts; review before applying"), { code: "SYNC_CONFLICT", conflicts: result.conflicts });
      for (const task of result.merged) {
        if (!validTask(task)) throw new Error("Invalid synced task");
        const existing = tasks.get(task.id);
        if (existing && existing.tenantId !== tenantId) throw new Error("Synced task ID belongs to another workspace");
      }
      for (const task of local) tasks.delete(task.id);
      for (const task of result.merged) tasks.set(task.id, task);
      return { count: result.merged.length };
    });
  }

  // Internal only. Pairing must be authenticated out of band before this call.
  async issueSyncChallenge(tenantId, peerId, { preventReplace = false } = {}) {
    if (!identity(tenantId) || !identity(peerId)) throw new Error("Invalid sync pairing");
    return this.#commit((tasks, pairs, challenges) => {
      if (pairs.has(pairKey(tenantId, peerId))) throw new Error("Sync pairing already exists");
      if (preventReplace && challenges.has(tenantId)) throw new Error("Cancel the current task pairing request first");
      const baseHash = taskSnapshotHash(tenantId, [...tasks.values()].filter((task) => task.tenantId === tenantId));
      const challenge = { tenantId, deviceId: randomUUID(), peerId, token: randomBytes(32).toString("hex"), baseHash, expiresAt: Date.now() + 15 * 60_000 };
      challenges.set(tenantId, challenge); return challenge;
    });
  }

  pendingSyncChallenge(tenantId) { return structuredClone(this.#challenges.get(tenantId) ?? null); }

  // Owner-scoped status only: no keys, challenge tokens, baselines or task data.
  taskSyncStatus(tenantId) {
    if (!identity(tenantId)) throw new Error("Invalid sync workspace");
    const now = Date.now(), challenge = this.#challenges.get(tenantId);
    const request = challenge ? { state: challenge.expiresAt > now ? "pending" : "expired", deviceId: challenge.deviceId, peerId: challenge.peerId, expiresAt: challenge.expiresAt } : null;
    const pairs = [...this.#pairs.values()].filter((pair) => pair.tenantId === tenantId).sort((a, b) => a.peerId < b.peerId ? -1 : a.peerId > b.peerId ? 1 : 0).map((pair) => ({
      deviceId: pair.deviceId, peerId: pair.peerId, verified: pair.verified === true, epoch: pair.epoch ?? 0,
      sent: pair.roundSent === true, received: pair.roundReceived ?? pair.lastSequence > 0,
      checkpointPrepared: Boolean(pair.pendingCheckpoint), lastCheckpointAvailable: Boolean(pair.lastCheckpointProof),
      invitationRetryAvailable: pair.verified !== true && (pair.pendingInvitation?.request?.expiresAt ?? 0) > now,
    }));
    return { request, pairs };
  }

  async cancelSyncChallenge(tenantId, token) {
    return this.#commit((_tasks, _pairs, challenges) => {
      const challenge = challenges.get(tenantId);
      if (!challenge || challenge.token !== token) throw new Error("Pairing request changed or was already canceled");
      challenges.delete(tenantId);
      return { canceled: true };
    });
  }

  async initializeSyncPair(tenantId, { deviceId, peerId, base, key, keyRef = null, challengeToken = null, pendingInvitation = null }) {
    base = structuredClone(base);
    pendingInvitation = structuredClone(pendingInvitation);
    const fingerprint = keyFingerprint(key);
    if (!identity(tenantId) || !identity(deviceId) || !identity(peerId) || deviceId === peerId || (keyRef != null && !/^task_sync_[a-f0-9-]{36}$/.test(keyRef))) throw new Error("Invalid sync pairing");
    const baseHash = taskSnapshotHash(tenantId, base);
    return this.#commit((tasks, pairs, challenges, canceled) => {
      if (pairs.has(pairKey(tenantId, peerId))) throw new Error("Sync pairing already exists");
      if (pendingInvitation && canceled.has(pairKey(tenantId, pendingInvitation.request?.challenge))) throw new Error("Invitation was canceled; request a new pairing file");
      const local = [...tasks.values()].filter((task) => task.tenantId === tenantId);
      if (taskSnapshotHash(tenantId, local) !== baseHash) throw new Error("Pairing baseline does not match local tasks");
      if (challengeToken != null) {
        const challenge = challenges.get(tenantId);
        if (!challenge || challenge.token !== challengeToken || challenge.deviceId !== deviceId || challenge.peerId !== peerId || challenge.baseHash !== baseHash || challenge.expiresAt <= Date.now()) throw new Error("Pairing challenge is invalid, expired, or already used");
        challenges.delete(tenantId);
      }
      pairs.set(pairKey(tenantId, peerId), { tenantId, deviceId, peerId, base, baseHash, keyFingerprint: fingerprint, keyRef, pendingInvitation, lastSequence: 0, sentSequence: 0, epoch: 0, roundReceived: false, roundSent: false });
      return { baseHash };
    });
  }

  syncPairKeyRef(tenantId, peerId) { return this.#pairs.get(pairKey(tenantId, peerId))?.keyRef ?? null; }
  syncPairVerified(tenantId, peerId) { return this.#pairs.get(pairKey(tenantId, peerId))?.verified === true; }
  syncVerificationCode(tenantId, peerId, key) {
    const fingerprint = keyFingerprint(key), pair = this.#pairs.get(pairKey(tenantId, peerId));
    if (!pair || !timingSafeEqual(Buffer.from(pair.keyFingerprint, "hex"), Buffer.from(fingerprint, "hex"))) throw new Error("Sync pairing key does not match");
    return verificationCode(key, tenantId, pair);
  }
  async confirmSyncVerification(tenantId, peerId, key, peerCode) {
    const fingerprint = keyFingerprint(key), secret = Buffer.from(key);
    try { return await this.#commit((_tasks, pairs) => {
      const pair = pairs.get(pairKey(tenantId, peerId));
      if (!pair || !timingSafeEqual(Buffer.from(pair.keyFingerprint, "hex"), Buffer.from(fingerprint, "hex"))) throw new Error("Sync pairing key does not match");
      const expected = verificationCode(secret, tenantId, pair);
      if (typeof peerCode !== "string" || !/^[A-F0-9]{4}(?:-[A-F0-9]{4}){2}$/.test(peerCode) || !timingSafeEqual(Buffer.from(peerCode), Buffer.from(expected))) throw new Error("Task pairing code does not match");
      pair.verified = true; return { verified: true };
    }); } finally { secret.fill(0); }
  }
  pendingSyncInvitation(tenantId, peerId) { return structuredClone(this.#pairs.get(pairKey(tenantId, peerId))?.pendingInvitation ?? null); }

  async cancelPendingSyncInvitation(tenantId, peerId, expectedChallenge, expectedKeyRef) {
    return this.#commit((_tasks, pairs, _challenges, canceled) => {
      const pair = pairs.get(pairKey(tenantId, peerId));
      if (!pair?.pendingInvitation || pair.pendingInvitation.request?.challenge !== expectedChallenge || !expectedKeyRef || pair.keyRef !== expectedKeyRef) throw new Error("Pending invitation changed or is unavailable");
      if (pair.sentSequence || pair.lastSequence || pair.roundReceived || pair.pendingCheckpoint || (pair.epoch ?? 0) > 0) throw new Error("Pairing has been used; disconnect it instead");
      if (canceled.size >= 1000) throw new Error("Too many canceled invitations; try again after they expire");
      if (pair.pendingInvitation.request.expiresAt > Date.now()) canceled.set(pairKey(tenantId, expectedChallenge), { tenantId, challenge: expectedChallenge, expiresAt: pair.pendingInvitation.request.expiresAt });
      pairs.delete(pairKey(tenantId, peerId));
      return { keyRef: pair.keyRef };
    });
  }

  async removeSyncPair(tenantId, peerId, expectedKeyRef) {
    return this.#commit((_tasks, pairs, _challenges, canceled) => {
      const pair = pairs.get(pairKey(tenantId, peerId));
      if (!pair) throw new Error("Sync pairing not found");
      if (!expectedKeyRef || pair.keyRef !== expectedKeyRef) throw new Error("Sync pairing changed; review before disconnecting");
      const request = pair.pendingInvitation?.request;
      // Disconnect must revoke a still-valid invitation too, even if the pair
      // was used. Never prevent disconnection because the cancellation cache is full.
      if (/^[a-f0-9]{64}$/.test(request?.challenge ?? "") && Number.isSafeInteger(request.expiresAt) && request.expiresAt > Date.now()) canceled.set(pairKey(tenantId, request.challenge), { tenantId, challenge: request.challenge, expiresAt: request.expiresAt });
      pairs.delete(pairKey(tenantId, peerId));
      return { keyRef: pair.keyRef };
    });
  }

  async createSyncSnapshot(tenantId, peerId, key, { requireRoundState = false, reconcile = false } = {}) {
    const fingerprint = keyFingerprint(key), secret = Buffer.from(key);
    try { return await this.#commit((tasks, pairs) => {
      const pair = pairs.get(pairKey(tenantId, peerId));
      if (!pair) throw new Error("Sync pairing not found");
      if (!timingSafeEqual(Buffer.from(pair.keyFingerprint, "hex"), Buffer.from(fingerprint, "hex"))) throw new Error("Sync pairing key does not match");
      if (!pair.verified) throw new Error("Verify the task pairing code before syncing");
      if (requireRoundState && (reconcile ? !pair.roundSent || !(pair.roundReceived ?? pair.lastSequence > 0) : pair.roundSent)) throw new Error(reconcile ? "Complete the initial exchange before reconciliation" : "Task sync round already sent; retry the saved snapshot");
      const records = [...tasks.values()].filter((task) => task.tenantId === tenantId);
      if (records.some((task) => !validTask(task))) throw new Error("Invalid task cannot be synced");
      const sequence = (pair.sentSequence ?? 0) + 1;
      if (!Number.isSafeInteger(sequence)) throw new Error("Sync sequence exhausted; pair again");
      const envelope = sealSnapshot(secret, { version: 1, workspace: tenantId, sender: pair.deviceId, recipient: peerId, baseHash: pair.baseHash, epoch: pair.epoch ?? 0, sequence }, records);
      pair.sentSequence = sequence; pair.roundSent = true; pair.lastSentSnapshot = envelope;
      return envelope;
    }); } finally { secret.fill(0); }
  }

  retrySyncSnapshot(tenantId, peerId, key) {
    const fingerprint = keyFingerprint(key);
    const pair = this.#pairs.get(pairKey(tenantId, peerId));
    if (!pair || !timingSafeEqual(Buffer.from(pair.keyFingerprint, "hex"), Buffer.from(fingerprint, "hex"))) throw new Error("Sync pairing key does not match");
    if (!pair.verified) throw new Error("Verify the task pairing code before syncing");
    const envelope = pair.lastSentSnapshot;
    if (!envelope || !pair.roundSent || envelope.epoch !== (pair.epoch ?? 0) || envelope.sequence !== pair.sentSequence) throw new Error("No current snapshot is available to retry");
    // Authenticate persisted bytes before exporting them again.
    openSnapshot(key, envelope, { workspace: tenantId, sender: pair.deviceId, recipient: peerId, baseHash: pair.baseHash, epoch: pair.epoch ?? 0, lastSequence: envelope.sequence - 1 });
    return structuredClone(envelope);
  }

  // Read-only review. Applying still checks the packet and the entire local
  // snapshot again inside the store transaction.
  reviewSyncSnapshot(tenantId, peerId, key, envelope, { mode, choices = null }) {
    if (!["first", "reconcile"].includes(mode)) throw new Error("Choose the sync review mode");
    const fingerprint = keyFingerprint(key), pair = this.#pairs.get(pairKey(tenantId, peerId));
    if (!pair || !timingSafeEqual(Buffer.from(pair.keyFingerprint, "hex"), Buffer.from(fingerprint, "hex"))) throw new Error("Sync pairing key does not match");
    if (!pair.verified) throw new Error("Verify the task pairing code before syncing");
    const receivedRound = pair.roundReceived ?? pair.lastSequence > 0;
    if (mode === "first" && receivedRound) throw Object.assign(new Error("Sync sequence already received; baseline acknowledgment is required before another exchange"), { code: "SYNC_BASELINE_ACK_REQUIRED" });
    if (mode === "reconcile" && !receivedRound) throw new Error("Receive the initial snapshot before reconciliation");
    const received = openSnapshot(key, envelope, { workspace: tenantId, sender: peerId, recipient: pair.deviceId, baseHash: pair.baseHash, epoch: pair.epoch ?? 0, lastSequence: pair.lastSequence });
    const local = [...this.tasks.values()].filter((task) => task.tenantId === tenantId);
    if (received.records.some((task) => !validTask(task) || (this.tasks.has(task.id) && this.tasks.get(task.id).tenantId !== tenantId))) throw new Error("Invalid synced task");
    const packetHash = syncPacketHash(envelope);
    const first = mode === "first" ? mergeRecordSnapshots({ tenantId, base: pair.base, local, remote: received.records }) : null;
    const differences = mode === "reconcile" ? compareReplicas({ tenantId, local, remote: received.records }) : [];
    const merged = mode === "first"
      ? (choices === null ? first.merged : resolveRecordConflicts({ tenantId, base: pair.base, local, remote: received.records, choices }))
      : (choices === null ? (differences.length ? null : local) : resolveReplicaDifferences({ tenantId, local, remote: received.records, choices }));
    if (merged && merged.some((task) => !validTask(task))) throw new Error("Invalid synced task");
    const resolution = choices === null ? null : { packetHash, choices };
    return structuredClone({ sequence: received.sequence, packetHash, expectedLocal: local, conflicts: first?.conflicts ?? [], differences, changes: merged ? compareReplicas({ tenantId, local, remote: merged }) : null, resolution, reviewToken: merged ? taskReviewToken(tenantId, mode, packetHash, local, resolution) : null });
  }

  async acceptSyncSnapshot(tenantId, peerId, key, envelope, expectedLocal, resolution = null, { reviewToken = null, requireReview = false } = {}) {
    const fingerprint = keyFingerprint(key); const secret = Buffer.from(key); envelope = structuredClone(envelope); expectedLocal = structuredClone(expectedLocal); resolution = structuredClone(resolution);
    try { return await this.#commit((tasks, pairs) => {
      const pair = pairs.get(pairKey(tenantId, peerId));
      if (!pair) throw new Error("Sync pairing not found");
      if (!timingSafeEqual(Buffer.from(pair.keyFingerprint, "hex"), Buffer.from(fingerprint, "hex"))) throw new Error("Sync pairing key does not match");
      if (!pair.verified) throw new Error("Verify the task pairing code before syncing");
      if (requireReview && expectedLocal === undefined) validateTaskReviewToken(reviewToken);
      else checkTaskReview(tenantId, "first", envelope, expectedLocal, resolution, reviewToken, requireReview);
      const receipt = pair.lastAppliedSnapshot;
      if (receipt?.mode === "first" && receipt.epoch === (pair.epoch ?? 0) && receipt.sequence === envelope?.sequence && receipt.packetHash === syncPacketHash(envelope) && isDeepStrictEqual(receipt.resolution ?? null, resolution) && (!requireReview || receipt.reviewToken === reviewToken)) return { count: receipt.count, sequence: receipt.sequence, alreadyApplied: true };
      // Reusing an old baseline after a completed exchange can misclassify a
      // later reversion as unchanged. Stop until a future acknowledgment protocol
      // can establish the next shared baseline on both devices.
      if (pair.roundReceived ?? pair.lastSequence > 0) throw Object.assign(new Error("Sync sequence already received; baseline acknowledgment is required before another exchange"), { code: "SYNC_BASELINE_ACK_REQUIRED" });
      const received = openSnapshot(secret, envelope, { workspace: tenantId, sender: peerId, recipient: pair.deviceId, baseHash: pair.baseHash, epoch: pair.epoch ?? 0, lastSequence: pair.lastSequence });
      const local = [...tasks.values()].filter((task) => task.tenantId === tenantId);
      if (requireReview && expectedLocal === undefined) { expectedLocal = local; checkTaskReview(tenantId, "first", envelope, local, resolution, reviewToken, true); }
      const sort = (items) => [...items].sort((a, b) => a.id.localeCompare(b.id));
      mergeRecordSnapshots({ tenantId, base: pair.base, local: expectedLocal, remote: received.records });
      if (!isDeepStrictEqual(sort(local), sort(expectedLocal))) throw Object.assign(new Error("Tasks changed since sync preview; review again"), { code: "SYNC_STALE" });
      const result = mergeRecordSnapshots({ tenantId, base: pair.base, local, remote: received.records });
      const packetHash = syncPacketHash(envelope);
      if (result.conflicts.length && !resolution) throw Object.assign(new Error("Tasks have sync conflicts; review before applying"), { code: "SYNC_CONFLICT", conflicts: result.conflicts, packetHash });
      if (resolution && resolution.packetHash !== packetHash) throw new Error("Sync packet changed since conflict review");
      const merged = resolution ? resolveRecordConflicts({ tenantId, base: pair.base, local, remote: received.records, choices: resolution.choices }) : result.merged;
      for (const task of merged) {
        if (!validTask(task)) throw new Error("Invalid synced task");
        if (tasks.has(task.id) && tasks.get(task.id).tenantId !== tenantId) throw new Error("Synced task ID belongs to another workspace");
      }
      for (const task of local) tasks.delete(task.id);
      for (const task of merged) tasks.set(task.id, task);
      pair.lastSequence = received.sequence;
      pair.roundReceived = true;
      pair.lastAppliedSnapshot = { mode: "first", epoch: pair.epoch ?? 0, sequence: received.sequence, packetHash, count: merged.length, resolution, reviewToken: requireReview ? reviewToken : null };
      return { count: merged.length, sequence: received.sequence };
    }); } finally { secret.fill(0); }
  }

  async reconcileSyncSnapshot(tenantId, peerId, key, envelope, expectedLocal, resolution = null, { reviewToken = null, requireReview = false } = {}) {
    const fingerprint = keyFingerprint(key), secret = Buffer.from(key);
    envelope = structuredClone(envelope); expectedLocal = structuredClone(expectedLocal); resolution = structuredClone(resolution);
    try { return await this.#commit((tasks, pairs) => {
      const pair = pairs.get(pairKey(tenantId, peerId));
      if (!pair || !timingSafeEqual(Buffer.from(pair.keyFingerprint, "hex"), Buffer.from(fingerprint, "hex"))) throw new Error("Sync pairing key does not match");
      if (!pair.verified) throw new Error("Verify the task pairing code before syncing");
      if (requireReview && expectedLocal === undefined) validateTaskReviewToken(reviewToken);
      else checkTaskReview(tenantId, "reconcile", envelope, expectedLocal, resolution, reviewToken, requireReview);
      const receipt = pair.lastAppliedSnapshot;
      if (receipt?.mode === "reconcile" && receipt.epoch === (pair.epoch ?? 0) && receipt.sequence === envelope?.sequence && receipt.packetHash === syncPacketHash(envelope) && isDeepStrictEqual(receipt.resolution ?? null, resolution) && (!requireReview || receipt.reviewToken === reviewToken)) return { count: receipt.count, sequence: receipt.sequence, alreadyApplied: true };
      if (!(pair.roundReceived ?? pair.lastSequence > 0)) throw new Error("Receive the initial snapshot before reconciliation");
      const received = openSnapshot(secret, envelope, { workspace: tenantId, sender: peerId, recipient: pair.deviceId, baseHash: pair.baseHash, epoch: pair.epoch ?? 0, lastSequence: pair.lastSequence });
      const local = [...tasks.values()].filter((task) => task.tenantId === tenantId);
      if (requireReview && expectedLocal === undefined) { expectedLocal = local; checkTaskReview(tenantId, "reconcile", envelope, local, resolution, reviewToken, true); }
      const sort = (items) => [...items].sort((a, b) => a.id.localeCompare(b.id));
      compareReplicas({ tenantId, local: expectedLocal, remote: received.records });
      if (!isDeepStrictEqual(sort(local), sort(expectedLocal))) throw Object.assign(new Error("Tasks changed since sync review; review again"), { code: "SYNC_STALE" });
      const differences = compareReplicas({ tenantId, local, remote: received.records });
      const packetHash = syncPacketHash(envelope);
      if (differences.length && !resolution) throw Object.assign(new Error("Review every remaining task difference"), { code: "SYNC_RECONCILE", differences, packetHash });
      if (resolution && resolution.packetHash !== packetHash) throw new Error("Sync packet changed since conflict review");
      const merged = differences.length ? resolveReplicaDifferences({ tenantId, local, remote: received.records, choices: resolution.choices }) : local;
      if (!differences.length && resolution?.choices?.length) throw new Error("No sync differences to resolve");
      for (const task of merged) {
        if (!validTask(task)) throw new Error("Invalid synced task");
        if (tasks.has(task.id) && tasks.get(task.id).tenantId !== tenantId) throw new Error("Synced task ID belongs to another workspace");
      }
      for (const task of local) tasks.delete(task.id);
      for (const task of merged) tasks.set(task.id, task);
      pair.lastSequence = received.sequence; pair.pendingCheckpoint = null;
      pair.lastAppliedSnapshot = { mode: "reconcile", epoch: pair.epoch ?? 0, sequence: received.sequence, packetHash, count: merged.length, resolution, reviewToken: requireReview ? reviewToken : null };
      return { count: merged.length, sequence: received.sequence };
    }); } finally { secret.fill(0); }
  }

  // Both peers first create a proof for identical local content, then exchange
  // and commit the peer proof. Persist the local proof to allow delivery retry.
  async prepareSyncCheckpoint(tenantId, peerId, key) {
    const fingerprint = keyFingerprint(key), secret = Buffer.from(key);
    try { return await this.#commit((tasks, pairs) => {
      const pair = pairs.get(pairKey(tenantId, peerId));
      if (!pair || !timingSafeEqual(Buffer.from(pair.keyFingerprint, "hex"), Buffer.from(fingerprint, "hex"))) throw new Error("Sync pairing key does not match");
      if (!pair.verified) throw new Error("Verify the task pairing code before syncing");
      if (!(pair.roundReceived ?? pair.lastSequence > 0) || !pair.roundSent) throw new Error("Both sending and receiving are required before checkpoint");
      const records = [...tasks.values()].filter((task) => task.tenantId === tenantId);
      const nextHash = taskSnapshotHash(tenantId, records);
      const proof = createCheckpointProof(secret, { version: 1, workspace: tenantId, sender: pair.deviceId, recipient: peerId, epoch: pair.epoch ?? 0, baseHash: pair.baseHash, nextHash });
      pair.pendingCheckpoint = { nextHash, proof };
      return proof;
    }); } finally { secret.fill(0); }
  }

  async commitSyncCheckpoint(tenantId, peerId, key, proof) {
    const fingerprint = keyFingerprint(key), secret = Buffer.from(key); proof = structuredClone(proof);
    try { return await this.#commit((tasks, pairs) => {
      const pair = pairs.get(pairKey(tenantId, peerId));
      if (!pair || !timingSafeEqual(Buffer.from(pair.keyFingerprint, "hex"), Buffer.from(fingerprint, "hex"))) throw new Error("Sync pairing key does not match");
      if (!pair.verified) throw new Error("Verify the task pairing code before syncing");
      // A lost acknowledgement can cause the last successfully applied proof to
      // arrive again. Only that exact authenticated proof is idempotent; it must
      // never advance the baseline a second time or replace current work.
      if (pair.lastReceivedCheckpointProof && isDeepStrictEqual(proof, pair.lastReceivedCheckpointProof)) return { baseHash: proof.nextHash, epoch: proof.epoch + 1, alreadyApplied: true };
      if (!pair.pendingCheckpoint) throw new Error("Prepare a local checkpoint first");
      const records = [...tasks.values()].filter((task) => task.tenantId === tenantId);
      const nextHash = taskSnapshotHash(tenantId, records);
      if (nextHash !== pair.pendingCheckpoint.nextHash) throw new Error("Tasks changed after checkpoint preparation");
      verifyCheckpointProof(secret, proof, { version: 1, workspace: tenantId, sender: peerId, recipient: pair.deviceId, epoch: pair.epoch ?? 0, baseHash: pair.baseHash, nextHash });
      if (!Number.isSafeInteger((pair.epoch ?? 0) + 1)) throw new Error("Sync epoch exhausted; pair again");
      pair.lastCheckpointProof = pair.pendingCheckpoint.proof;
      pair.lastReceivedCheckpointProof = proof;
      pair.pendingCheckpoint = null; pair.base = records; pair.baseHash = nextHash; pair.epoch = (pair.epoch ?? 0) + 1; pair.roundReceived = false; pair.roundSent = false;
      return { baseHash: nextHash, epoch: pair.epoch };
    }); } finally { secret.fill(0); }
  }

  lastSyncCheckpointProof(tenantId, peerId) { return structuredClone(this.#pairs.get(pairKey(tenantId, peerId))?.lastCheckpointProof ?? null); }

  list(tenantId, { status } = {}) {
    return structuredClone([...this.tasks.values()])
      .filter((task) => !tenantId || task.tenantId === tenantId)
      .filter((task) => !status || task.status === status)
      .sort((left, right) => {
        // Calendar-day tasks sort by their selected day, independently of the
        // device offset that produced dueAt. Older timed tasks sort by instant.
        const key = (task) => validCalendarDate(task.dueDate) ? Date.parse(`${task.dueDate}T00:00:00Z`) : Date.parse(task.dueAt);
        const a = key(left), b = key(right);
        if (Number.isFinite(a) && Number.isFinite(b) && a !== b) return a - b;
        if (Number.isFinite(a) && !Number.isFinite(b)) return -1;
        if (!Number.isFinite(a) && Number.isFinite(b)) return 1;
        return left.createdAt.localeCompare(right.createdAt);
      });
  }

  dueCount(tenantId, { now = new Date(), timeZone } = {}) {
    const instant = new Date(now);
    if (!Number.isFinite(instant.getTime())) throw new Error("Invalid current time");
    const parts = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "2-digit", day: "2-digit", ...(timeZone ? { timeZone } : {}) }).formatToParts(instant);
    const part = (type) => parts.find((item) => item.type === type).value;
    const today = `${part("year")}-${part("month")}-${part("day")}`;
    const timestamp = instant.getTime();
    return this.list(tenantId, { status: "open" }).filter((task) => typeof task.dueAt === "string" && (validCalendarDate(task.dueDate) ? task.dueDate < today : Date.parse(task.dueAt) <= timestamp)).length;
  }
}
