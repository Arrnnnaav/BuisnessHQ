import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import { writeJsonAtomically } from "../storage/atomic-json.mjs";
import { quoteLines } from "./quote-money.mjs";
import { quoteReceiptHash } from "./quote-receipt.mjs";
import { parseCsvRows, parseHarveyCsv } from "../../integrations/harvey/import.mjs";
import { customerSnapshotHash } from "../sync/customer-snapshot-hash.mjs";
import { resolveCustomerReconciliation, resolveReviewedCustomerPacket, reviewCustomerPacket, reviewCustomerReconciliationSelections } from "../sync/customer-packet-review.mjs";
import { openCustomerSnapshot, sealCustomerSnapshot } from "../sync/customer-snapshot-envelope.mjs";
import { createCustomerCheckpointProof, verifyCustomerCheckpointProof } from "../sync/customer-checkpoint-proof.mjs";
import { canonicalSyncJson } from "../sync/snapshot-hash.mjs";
import { customerVerificationCode } from "../sync/customer-pair-verification.mjs";

const KINDS = new Set(["contacts", "leads", "appointments", "booking_slots", "projects", "quotes", "messages", "whatsapp_messages"]);
const STATES = { leads: ["new", "qualified", "proposal", "won", "lost"], appointments: ["planned", "confirmed", "completed", "cancelled"], projects: ["planned", "active", "complete", "archived"] };
const LEAD_SOURCES = new Set(["unknown", "website", "referral", "ads", "walk_in", "phone", "partner", "instagram", "whatsapp", "facebook", "other"]);
const ACTIVITY_TYPES = new Set(["note", "call", "email", "meeting"]);
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const text = (value, name, max = 200, required = false) => {
  if (value == null && !required) return "";
  if (typeof value !== "string" || value.trim().length > max || (required && !value.trim())) fail(`Invalid ${name}`);
  return value.trim();
};
const date = (value) => {
  if (!value) return null;
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) fail("Invalid due date");
  // A stray extra digit typed into a date field produced year 12026 on a saved quote.
  const year = new Date(value).getUTCFullYear(); if (year < 2000 || year > 2099) fail("Date must be between the years 2000 and 2099");
  return new Date(value).toISOString();
};
const calendarDate = (value) => {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) fail("Invalid follow-up date; use YYYY-MM-DD");
  return value;
};
const timestamp = (value, label) => {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/.test(value) || !Number.isFinite(Date.parse(value))) fail(`Invalid ${label}; include a timezone`);
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  if (new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10) !== value.slice(0, 10)) fail(`Invalid ${label}`);
  return new Date(value).toISOString();
};
const overlaps = (a, b) => a.startAt < b.endAt && a.endAt > b.startAt;
const activeAppointment = (record) => record.kind === "appointments" && !["completed", "cancelled"].includes(record.status) && !(record.status === "planned" && record.booking?.pending === true);
const BOOKING_CONSENT = "I agree to share my name, email, optional company, phone and message with this business to arrange this appointment.";
const SYNC_KINDS = new Set(["contacts", "leads", "appointments", "quotes"]);
const inCustomerScope = (record, includeProjects) => SYNC_KINDS.has(record.kind) || (includeProjects && record.kind === "projects");
const syncId = (value) => typeof value === "string" && /^[a-zA-Z0-9-]{1,100}$/.test(value);
const syncKeyHash = (key) => {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new Error("A 32-byte pairing key is required");
  return createHash("sha256").update("businessos.customer-sync.key.v1\0").update(key).digest("hex");
};
const validCustomerReceipt = (receipt, pair) => receipt == null || (
  receipt && typeof receipt === "object" && !Array.isArray(receipt) && Number.isSafeInteger(receipt.epoch) && receipt.epoch >= 0 && receipt.epoch <= pair.epoch
  && Number.isSafeInteger(receipt.sequence) && receipt.sequence > 0 && receipt.sequence === pair.lastSequence
  && /^[a-f0-9]{64}$/.test(receipt.packetHash ?? "") && /^[a-f0-9]{64}$/.test(receipt.reviewToken ?? "")
  && Number.isSafeInteger(receipt.count) && receipt.count >= 0 && receipt.count <= 10000
  && (receipt.choices == null || (Array.isArray(receipt.choices) && receipt.choices.length <= 10000))
  && (receipt.relationshipChoices == null || (Array.isArray(receipt.relationshipChoices) && receipt.relationshipChoices.length <= 10000))
  && (receipt.selectionToken == null || /^[a-f0-9]{64}$/.test(receipt.selectionToken))
);

export class CustomerWorkStore {
  #pending = Promise.resolve();
  #syncPairs = [];
  #syncChallenges = [];
  #canceledSyncInvitations = [];
  constructor({ stateFile } = {}) { this.stateFile = stateFile; this.records = []; }
  async load() {
    if (!this.stateFile) return;
    try {
      const state = JSON.parse(await readFile(this.stateFile, "utf8"));
      const records = Array.isArray(state) ? state : state?.version === 2 && Array.isArray(state.records) && Array.isArray(state.syncPairs) ? state.records : null;
      if (!records) fail("Invalid customer work state");
      const pairs = Array.isArray(state) ? [] : state.syncPairs;
      const challenges = Array.isArray(state) ? [] : (state.syncChallenges ?? []);
      const canceled = Array.isArray(state) ? [] : (state.canceledSyncInvitations ?? []);
      if (!Array.isArray(challenges)) fail("Invalid customer sync challenges");
      if (!Array.isArray(canceled) || canceled.some((item) => !item || !syncId(item.tenantId) || !/^[a-f0-9]{64}$/.test(item.challenge ?? "") || !Number.isSafeInteger(item.expiresAt))) fail("Invalid canceled customer invitations");
      const challenged = new Set();
      for (const challenge of challenges) {
        if (challenge?.includeProjects != null && typeof challenge.includeProjects !== "boolean") fail("Invalid customer sync challenge scope");
        if (!challenge || !syncId(challenge.tenantId) || !syncId(challenge.deviceId) || !syncId(challenge.peerId) || challenge.deviceId === challenge.peerId || !/^[a-f0-9]{64}$/.test(challenge.token ?? "") || !/^[a-f0-9]{64}$/.test(challenge.baseHash ?? "") || !Number.isSafeInteger(challenge.expiresAt) || challenged.has(challenge.tenantId)) fail("Invalid customer sync challenges");
        challenged.add(challenge.tenantId);
      }
      const seen = new Set();
      for (const pair of pairs) {
        if (pair?.verified != null && typeof pair.verified !== "boolean") fail("Invalid customer sync verification state");
        if (pair?.includeProjects != null && typeof pair.includeProjects !== "boolean") fail("Invalid customer sync scope");
        if (!pair || !syncId(pair.tenantId) || !syncId(pair.deviceId) || !syncId(pair.peerId) || pair.deviceId === pair.peerId || !/^[a-f0-9]{64}$/.test(pair.keyHash ?? "") || (pair.keyRef != null && !/^customer_sync_[a-f0-9-]{36}$/.test(pair.keyRef)) || !Number.isSafeInteger(pair.epoch) || pair.epoch < 0 || !Number.isSafeInteger(pair.lastSequence) || pair.lastSequence < 0 || !validCustomerReceipt(pair.lastReceivedSnapshot, pair) || !Number.isSafeInteger(pair.sentSequence ?? 0) || (pair.sentSequence ?? 0) < 0 || typeof pair.received !== "boolean" || (pair.sent != null && typeof pair.sent !== "boolean") || (pair.sent && (!pair.lastSentSnapshot || pair.lastSentSnapshot.sequence !== pair.sentSequence || pair.lastSentSnapshot.epoch !== pair.epoch)) || customerSnapshotHash(pair.tenantId, pair.base, { includeProjects: pair.includeProjects ?? false }) !== pair.baseHash || seen.has(pair.tenantId)) fail("Invalid customer sync state");
        seen.add(pair.tenantId);
      }
      this.records = records; this.#syncPairs = pairs; this.#syncChallenges = challenges; this.#canceledSyncInvitations = canceled.filter((item) => item.expiresAt > Date.now());
    }
    catch (error) { if (error.code !== "ENOENT") throw error; }
  }
  #scope(tenantId, kind) { if (!tenantId || !KINDS.has(kind)) fail("Unknown customer work collection"); }
  list(tenantId, kind) { this.#scope(tenantId, kind); return structuredClone(this.records.filter((item) => item.tenantId === tenantId && item.kind === kind)); }
  // Internal precondition for future sync writes. This validates the same
  // editable fields and references as normal writes; it does not authenticate
  // a packet, validate every historical field, or apply the records.
  validateSyncRecords(tenantId, records, { includeProjects = false } = {}) {
    if (!tenantId || !Array.isArray(records)) fail("Invalid customer sync records");
    if (typeof includeProjects !== "boolean") fail("Invalid customer sync scope");
    const kinds = new Set(["contacts", "leads", "appointments", "quotes"]);
    if (includeProjects) kinds.add("projects");
    const ids = new Set();
    for (const record of records) {
      if (!record || record.tenantId !== tenantId || !kinds.has(record.kind) || typeof record.id !== "string" || !record.id || ids.has(record.id) || !Number.isSafeInteger(record.revision) || record.revision < 1) fail("Invalid customer sync record");
      ids.add(record.id);
    }
    for (const record of records) {
      // Pending requests may coexist with a confirmed appointment and are not
      // themselves reservations, matching activeAppointment().
      const scope = record.kind === "appointments" && record.status === "planned" && record.booking?.pending === true ? records.filter((item) => item.kind !== "appointments" || item.id === record.id) : records;
      const normalized = this.#normalize(scope, tenantId, record.kind, record, record.id);
      // Normal writes save normalized values. Sync must not validate a trimmed
      // or coerced value and then persist the different original value.
      for (const [field, value] of Object.entries(normalized)) {
        if (record.kind === "quotes" && field === "status") continue;
        if (Object.hasOwn(record, field) && !isDeepStrictEqual(record[field], value)) fail(`Invalid unnormalized customer sync field: ${field}`);
      }
      if (record.kind === "leads") {
        if (record.followUpDate != null && (!record.dueAt || !calendarDate(record.followUpDate))) fail("Invalid follow-up date");
        if (record.activities != null && (!Array.isArray(record.activities) || record.activities.length > 500)) fail("Invalid lead activities");
      }
    }
    return true;
  }
  #commit(change) {
    // shortcut: mutations serialize one process, migrate to database transactions before running multiple writers.
    const pending = this.#pending.catch(() => {}).then(async () => {
      const records = structuredClone(this.records), pairs = structuredClone(this.#syncPairs), challenges = structuredClone(this.#syncChallenges), canceled = structuredClone(this.#canceledSyncInvitations.filter((item) => item.expiresAt > Date.now())); const result = change(records, pairs, challenges, canceled);
      if (this.stateFile) await writeJsonAtomically(this.stateFile, pairs.length || challenges.length || canceled.length ? { version: 2, records, syncPairs: pairs, syncChallenges: challenges, canceledSyncInvitations: canceled } : records);
      this.records = records; this.#syncPairs = pairs; this.#syncChallenges = challenges; this.#canceledSyncInvitations = canceled; return structuredClone(result);
    }); this.#pending = pending; return pending;
  }
  // Internal only: caller must verify pairing identity out of band and protect
  // the key. Pairing identity verification is not yet exposed to owners.
  async issueCustomerSyncChallenge(tenantId, peerId, { includeProjects = false } = {}) {
    if (!syncId(tenantId) || !syncId(peerId) || typeof includeProjects !== "boolean") fail("Invalid customer sync pairing");
    return this.#commit((records, pairs, challenges) => {
      if (pairs.some((pair) => pair.tenantId === tenantId)) fail("Customer workspace already paired");
      const base = records.filter((record) => record.tenantId === tenantId && inCustomerScope(record, includeProjects));
      this.validateSyncRecords(tenantId, base, { includeProjects });
      const challenge = { tenantId, peerId, deviceId: randomUUID(), token: randomBytes(32).toString("hex"), baseHash: customerSnapshotHash(tenantId, base, { includeProjects }), expiresAt: Date.now() + 15 * 60_000, ...(includeProjects ? { includeProjects: true } : {}) };
      const index = challenges.findIndex((item) => item.tenantId === tenantId);
      if (index >= 0) challenges.splice(index, 1);
      challenges.push(challenge); return challenge;
    });
  }
  pendingCustomerSyncChallenge(tenantId) { return structuredClone(this.#syncChallenges.find((item) => item.tenantId === tenantId) ?? null); }
  async cancelCustomerSyncChallenge(tenantId, token) {
    return this.#commit((_records, _pairs, challenges) => {
      const index = challenges.findIndex((item) => item.tenantId === tenantId && item.token === token);
      if (index < 0) fail("Customer sync challenge changed or unavailable");
      challenges.splice(index, 1); return { canceled: true };
    });
  }
  async initializeCustomerSyncPair(tenantId, { deviceId, peerId, key, keyRef = null, challengeToken = null, expectedBaseHash = null, pendingInvitation = null, includeProjects = false }) {
    const keyHash = syncKeyHash(key);
    if (!syncId(tenantId) || !syncId(deviceId) || !syncId(peerId) || deviceId === peerId || (keyRef != null && !/^customer_sync_[a-f0-9-]{36}$/.test(keyRef)) || typeof includeProjects !== "boolean") fail("Invalid customer sync pairing");
    pendingInvitation = structuredClone(pendingInvitation);
    return this.#commit((records, pairs, challenges, canceled) => {
      if (pairs.some((pair) => pair.tenantId === tenantId)) fail("Customer workspace already paired");
      const base = records.filter((record) => record.tenantId === tenantId && inCustomerScope(record, includeProjects));
      this.validateSyncRecords(tenantId, base, { includeProjects });
      if (expectedBaseHash != null && (!/^[a-f0-9]{64}$/.test(expectedBaseHash) || customerSnapshotHash(tenantId, base, { includeProjects }) !== expectedBaseHash)) fail("Customer sync baseline changed; begin pairing again");
      if (pendingInvitation) {
        const request = pendingInvitation.request;
        if (!request || request.format !== `businessos.customer-work.request.v${includeProjects ? 2 : 1}` || request.workspace !== tenantId || request.sender !== deviceId || request.recipient !== peerId || request.baseHash !== expectedBaseHash || !/^[a-f0-9]{64}$/.test(request.challenge ?? "") || !Number.isSafeInteger(request.expiresAt) || request.expiresAt <= Date.now() || request.expiresAt > Date.now() + 15 * 60_000 || pendingInvitation.invitation?.scope !== `businessos.customer-work.pair.v${includeProjects ? 2 : 1}` || canceled.some((item) => item.tenantId === tenantId && item.challenge === request.challenge)) fail("Invalid, canceled, or expired customer invitation");
      }
      if (challengeToken == null && challenges.some((item) => item.tenantId === tenantId)) fail("Customer sync challenge must be confirmed or canceled");
      if (challengeToken != null) {
        const index = challenges.findIndex((item) => item.tenantId === tenantId && item.token === challengeToken && item.deviceId === deviceId && item.peerId === peerId && (item.includeProjects ?? false) === includeProjects && item.expiresAt > Date.now() && item.baseHash === customerSnapshotHash(tenantId, base, { includeProjects }));
        if (index < 0) fail("Customer sync challenge changed, expired, or baseline differs");
        challenges.splice(index, 1);
      }
      const pair = { tenantId, deviceId, peerId, keyHash, keyRef, base, baseHash: customerSnapshotHash(tenantId, base, { includeProjects }), epoch: 0, lastSequence: 0, received: false, ...(includeProjects ? { includeProjects: true } : {}), ...(pendingInvitation ? { pendingInvitation } : {}) };
      pairs.push(pair); return { baseHash: pair.baseHash, epoch: pair.epoch };
    });
  }
  customerSyncKeyRef(tenantId, peerId) { return this.#syncPairs.find((pair) => pair.tenantId === tenantId && pair.peerId === peerId)?.keyRef ?? null; }
  // Status is scoped to the owner and deliberately excludes keys, challenges,
  // encrypted packets, baselines, and business records.
  customerSyncStatus(tenantId) {
    if (!syncId(tenantId)) fail("Invalid customer sync workspace");
    const pair = this.#syncPairs.find((item) => item.tenantId === tenantId);
    if (pair) return { state: "paired", deviceId: pair.deviceId, peerId: pair.peerId, includeProjects: pair.includeProjects === true, verified: pair.verified === true, epoch: pair.epoch, sent: pair.sent === true, received: pair.received === true, checkpointPrepared: Boolean(pair.pendingCheckpoint), invitationRetryAvailable: pair.verified !== true && (pair.pendingInvitation?.request?.expiresAt ?? 0) > Date.now() };
    const request = this.#syncChallenges.find((item) => item.tenantId === tenantId);
    if (request) return { state: request.expiresAt > Date.now() ? "request-pending" : "request-expired", deviceId: request.deviceId, peerId: request.peerId, includeProjects: request.includeProjects === true, expiresAt: request.expiresAt };
    return { state: "unpaired" };
  }
  customerSyncVerified(tenantId, peerId) { return this.#syncPairs.find((pair) => pair.tenantId === tenantId && pair.peerId === peerId)?.verified === true; }
  async confirmCustomerSyncVerification(tenantId, { peerId, key, peerCode }) {
    const keyHash = syncKeyHash(key), secret = Buffer.from(key);
    try { return await this.#commit((_records, pairs) => {
      const pair = pairs.find((item) => item.tenantId === tenantId && item.peerId === peerId);
      if (!pair || !timingSafeEqual(Buffer.from(pair.keyHash, "hex"), Buffer.from(keyHash, "hex"))) fail("Customer sync pairing not found");
      const expected = customerVerificationCode(secret, tenantId, pair.deviceId, peerId, pair.includeProjects ?? false);
      if (typeof peerCode !== "string" || !/^[A-F0-9]{4}(?:-[A-F0-9]{4}){2}$/.test(peerCode) || !timingSafeEqual(Buffer.from(peerCode), Buffer.from(expected))) fail("Customer pairing code does not match");
      pair.verified = true; return { verified: true };
    }); } finally { secret.fill(0); }
  }
  customerSyncReviewState(tenantId, peerId) {
    const pair = this.#syncPairs.find((item) => item.tenantId === tenantId && item.peerId === peerId);
    if (!pair) fail("Customer sync pairing not found");
    return structuredClone({ base: pair.base, expected: { workspace: tenantId, sender: peerId, recipient: pair.deviceId, baseHash: pair.baseHash, epoch: pair.epoch, lastSequence: pair.lastSequence, ...(pair.includeProjects ? { includeProjects: true } : {}) }, localRecords: this.records.filter((record) => record.tenantId === tenantId) });
  }
  pendingCustomerSyncInvitation(tenantId, peerId) { return structuredClone(this.#syncPairs.find((pair) => pair.tenantId === tenantId && pair.peerId === peerId)?.pendingInvitation ?? null); }
  async removeCustomerSyncPair(tenantId, peerId, expectedKeyRef) {
    return this.#commit((_records, pairs, _challenges, canceled) => {
      const index = pairs.findIndex((pair) => pair.tenantId === tenantId && pair.peerId === peerId);
      if (index < 0 || !expectedKeyRef || pairs[index].keyRef !== expectedKeyRef) fail("Customer sync pairing changed or unavailable");
      const [pair] = pairs.splice(index, 1);
      if (pair.pendingInvitation?.request?.expiresAt > Date.now()) canceled.push({ tenantId, challenge: pair.pendingInvitation.request.challenge, expiresAt: pair.pendingInvitation.request.expiresAt });
      return { keyRef: pair.keyRef };
    });
  }
  async createCustomerSyncSnapshot(tenantId, { peerId, key, reconcile = false }) {
    const keyHash = syncKeyHash(key), copiedKey = Buffer.from(key);
    try { return await this.#commit((records, pairs) => {
      const pair = pairs.find((item) => item.tenantId === tenantId && item.peerId === peerId);
      if (!pair || !timingSafeEqual(Buffer.from(pair.keyHash, "hex"), Buffer.from(keyHash, "hex"))) fail("Customer sync pairing not found");
      if (!pair.verified) fail("Verify the customer pairing code before syncing");
      if (reconcile ? !pair.sent || !pair.received : pair.sent) fail(reconcile ? "Complete the initial exchange before reconciliation" : "Customer sync round already sent; retry the saved snapshot");
      const includeProjects = pair.includeProjects ?? false;
      const snapshot = records.filter((record) => record.tenantId === tenantId && inCustomerScope(record, includeProjects));
      this.validateSyncRecords(tenantId, snapshot, { includeProjects });
      const sequence = (pair.sentSequence ?? 0) + 1;
      if (!Number.isSafeInteger(sequence)) fail("Customer sync sequence exhausted; pair again");
      const packet = sealCustomerSnapshot(copiedKey, { version: 1, workspace: tenantId, sender: pair.deviceId, recipient: peerId, baseHash: pair.baseHash, epoch: pair.epoch, sequence }, snapshot, { includeProjects });
      pair.sentSequence = sequence; pair.sent = true; pair.lastSentSnapshot = packet; pair.pendingCheckpoint = null;
      return packet;
    }); } finally { copiedKey.fill(0); }
  }
  retryCustomerSyncSnapshot(tenantId, { peerId, key }) {
    const keyHash = syncKeyHash(key), pair = this.#syncPairs.find((item) => item.tenantId === tenantId && item.peerId === peerId);
    if (!pair || !timingSafeEqual(Buffer.from(pair.keyHash, "hex"), Buffer.from(keyHash, "hex"))) fail("Customer sync pairing not found");
    if (!pair.verified) fail("Verify the customer pairing code before syncing");
    const packet = pair.lastSentSnapshot;
    if (!pair.sent || !packet || packet.epoch !== pair.epoch || packet.sequence !== pair.sentSequence) fail("No customer snapshot is available to retry");
    openCustomerSnapshot(key, packet, { workspace: tenantId, sender: pair.deviceId, recipient: peerId, baseHash: pair.baseHash, epoch: pair.epoch, lastSequence: packet.sequence - 1, includeProjects: pair.includeProjects ?? false });
    return structuredClone(packet);
  }
  async prepareCustomerSyncCheckpoint(tenantId, { peerId, key }) {
    const keyHash = syncKeyHash(key), secret = Buffer.from(key);
    try { return await this.#commit((records, pairs) => {
      const pair = pairs.find((item) => item.tenantId === tenantId && item.peerId === peerId);
      if (!pair || !timingSafeEqual(Buffer.from(pair.keyHash, "hex"), Buffer.from(keyHash, "hex"))) fail("Customer sync pairing not found");
      if (!pair.verified) fail("Verify the customer pairing code before syncing");
      if (!pair.sent || !pair.received) fail("Send and receive customer snapshots before checkpoint");
      const includeProjects = pair.includeProjects ?? false;
      const snapshot = records.filter((record) => record.tenantId === tenantId && inCustomerScope(record, includeProjects));
      this.validateSyncRecords(tenantId, snapshot, { includeProjects });
      const nextHash = customerSnapshotHash(tenantId, snapshot, { includeProjects });
      const proof = createCustomerCheckpointProof(secret, { version: 1, workspace: tenantId, sender: pair.deviceId, recipient: peerId, epoch: pair.epoch, baseHash: pair.baseHash, nextHash });
      pair.pendingCheckpoint = { nextHash, proof }; return proof;
    }); } finally { secret.fill(0); }
  }
  async commitCustomerSyncCheckpoint(tenantId, { peerId, key, proof }) {
    const keyHash = syncKeyHash(key), secret = Buffer.from(key), copied = structuredClone(proof);
    try { return await this.#commit((records, pairs) => {
      const pair = pairs.find((item) => item.tenantId === tenantId && item.peerId === peerId);
      if (!pair || !timingSafeEqual(Buffer.from(pair.keyHash, "hex"), Buffer.from(keyHash, "hex"))) fail("Customer sync pairing not found");
      if (!pair.verified) fail("Verify the customer pairing code before syncing");
      if (pair.lastReceivedCheckpointProof && isDeepStrictEqual(copied, pair.lastReceivedCheckpointProof)) return { baseHash: copied.nextHash, epoch: copied.epoch + 1, alreadyApplied: true };
      if (!pair.pendingCheckpoint || !pair.sent || !pair.received) fail("Prepare a customer checkpoint first");
      const includeProjects = pair.includeProjects ?? false;
      const snapshot = records.filter((record) => record.tenantId === tenantId && inCustomerScope(record, includeProjects));
      const nextHash = customerSnapshotHash(tenantId, snapshot, { includeProjects });
      if (nextHash !== pair.pendingCheckpoint.nextHash) fail("Customer records changed after checkpoint preparation");
      verifyCustomerCheckpointProof(secret, copied, { version: 1, workspace: tenantId, sender: peerId, recipient: pair.deviceId, epoch: pair.epoch, baseHash: pair.baseHash, nextHash });
      if (!Number.isSafeInteger(pair.epoch + 1)) fail("Customer sync epoch exhausted; pair again");
      pair.lastCheckpointProof = pair.pendingCheckpoint.proof; pair.lastReceivedCheckpointProof = copied;
      pair.base = snapshot; pair.baseHash = nextHash; pair.epoch++; pair.sent = false; pair.received = false; pair.pendingCheckpoint = null; pair.lastSentSnapshot = null;
      return { baseHash: nextHash, epoch: pair.epoch };
    }); } finally { secret.fill(0); }
  }
  lastCustomerSyncCheckpointProof(tenantId, peerId) { return structuredClone(this.#syncPairs.find((pair) => pair.tenantId === tenantId && pair.peerId === peerId)?.lastCheckpointProof ?? null); }
  async receiveCustomerSyncPacket(tenantId, { peerId, key, packet, reviewToken, choices = null, relationshipChoices = null, selectionToken = null, requireSelectionReview = false, reconcile = false }) {
    const keyHash = syncKeyHash(key), copiedKey = Buffer.from(key);
    const request = structuredClone({ packet, reviewToken, choices, relationshipChoices });
    try { return await this.#commit((records, pairs) => {
      const pair = pairs.find((item) => item.tenantId === tenantId && item.peerId === peerId);
      if (!pair || !timingSafeEqual(Buffer.from(pair.keyHash, "hex"), Buffer.from(keyHash, "hex"))) fail("Customer sync pairing not found");
      if (!pair.verified) fail("Verify the customer pairing code before syncing");
      const packetHash = createHash("sha256").update(canonicalSyncJson(request.packet)).digest("hex");
      const receipt = pair.lastReceivedSnapshot;
      if (pair.received && receipt && (receipt.reconcile ?? false) === reconcile && receipt.epoch === pair.epoch && receipt.sequence === pair.lastSequence && receipt.packetHash === packetHash && receipt.reviewToken === request.reviewToken && isDeepStrictEqual(receipt.choices, request.choices) && isDeepStrictEqual(receipt.relationshipChoices, request.relationshipChoices) && (!requireSelectionReview || (receipt.selectionToken ?? null) === selectionToken)) return { count: receipt.count, sequence: receipt.sequence, alreadyApplied: true };
      if (reconcile ? !pair.sent || !pair.received : pair.received) fail(reconcile ? "Complete the initial exchange before reconciliation" : "Customer sync round already received; checkpoint required");
      if (reconcile && request.relationshipChoices != null) fail("Relationship choices are not supported during reconciliation");
      const expected = { workspace: tenantId, sender: peerId, recipient: pair.deviceId, baseHash: pair.baseHash, epoch: pair.epoch, lastSequence: pair.lastSequence, includeProjects: pair.includeProjects ?? false };
      if (requireSelectionReview && (reconcile || relationshipChoices !== null)) {
        const args = { key: copiedKey, expected, base: pair.base, localRecords: records, ...request };
        const checked = reconcile ? reviewCustomerReconciliationSelections(args) : reviewCustomerPacket(args);
        const checkedToken = reconcile ? checked.selectionToken : checked.relationshipSelectionToken;
        if (!checked.changes || reviewToken !== checked.reviewToken || typeof selectionToken !== "string" || selectionToken !== checkedToken) throw Object.assign(new Error("Customer data or choices changed; review again"), { code: "SYNC_STALE" });
      }
      const result = reconcile ? resolveCustomerReconciliation({ key: copiedKey, expected, base: pair.base, localRecords: records, ...request }) : resolveReviewedCustomerPacket({ key: copiedKey, expected, base: pair.base, localRecords: records, ...request });
      if (!result.merged || result.conflicts?.length) fail("Customer sync conflicts require review");
      const otherIds = new Set(records.filter((record) => record.tenantId !== tenantId).map((record) => record.id));
      if (result.merged.some((record) => otherIds.has(record.id))) fail("Customer sync ID belongs to another workspace");
      for (let i = records.length - 1; i >= 0; i--) if (records[i].tenantId === tenantId && inCustomerScope(records[i], pair.includeProjects ?? false)) records.splice(i, 1);
      records.push(...result.merged); pair.lastSequence = result.sequence; pair.received = true;
      pair.pendingCheckpoint = null;
      pair.lastReceivedSnapshot = { epoch: pair.epoch, sequence: result.sequence, packetHash, reviewToken: request.reviewToken, choices: request.choices, relationshipChoices: request.relationshipChoices, selectionToken, reconcile, count: result.merged.length };
      return { count: result.merged.length, sequence: result.sequence };
    }); } finally { copiedKey.fill(0); }
  }
  #normalize(records, tenantId, kind, input, currentId = null) {
    if (!input || typeof input !== "object" || Array.isArray(input)) fail("Record must be an object");
    if (kind === "contacts") {
      const email = text(input.email, "email", 254);
      if (email && !/^\S+@\S+\.\S+$/.test(email)) fail("Invalid email");
      if (email && records.some((record) => record.tenantId === tenantId && record.kind === "contacts" && record.id !== currentId && record.email?.toLowerCase() === email.toLowerCase())) fail("A contact with this email already exists", 409);
      return { name: text(input.name, "contact name", 200, true), company: text(input.company, "company"), email, phone: text(input.phone, "phone", 50), notes: text(input.notes, "notes", 4000) };
    }
    const contactId = text(input.contactId, "contact reference");
    if ((["leads", "appointments", "quotes"].includes(kind) && !contactId) || (contactId && !records.some((record) => record.id === contactId && record.tenantId === tenantId && record.kind === "contacts"))) fail("Choose a contact in this workspace");
    if (kind === "quotes") {
      const leadId = text(input.leadId, "lead reference");
      if (leadId && !records.some((record) => record.id === leadId && record.tenantId === tenantId && record.kind === "leads" && record.contactId === contactId)) fail("Choose a lead for this customer");
      return { title: text(input.title, "quote title", 200, true), contactId, leadId, terms: text(input.terms, "terms", 4000), validUntil: date(input.validUntil), ...quoteLines(input.lines, input.currency), status: "draft" };
    }
    if (kind === "appointments") {
      const leadId = text(input.leadId, "lead reference");
      if (leadId && !records.some((record) => record.id === leadId && record.tenantId === tenantId && record.kind === "leads" && record.contactId === contactId)) fail("Choose a lead for this customer");
      const startAt = timestamp(input.startAt, "start time"); const endAt = timestamp(input.endAt, "end time");
      if (Date.parse(endAt) <= Date.parse(startAt) || Date.parse(endAt) - Date.parse(startAt) > 24 * 60 * 60_000) fail("Appointment end must follow start within 24 hours");
      const status = input.status ?? "planned";
      if (!STATES.appointments.includes(status)) fail("Invalid appointment status");
      if (!["completed", "cancelled"].includes(status) && records.some((record) => record.tenantId === tenantId && record.id !== currentId && activeAppointment(record) && overlaps(record, { startAt, endAt }))) fail("Another appointment overlaps this time", 409);
      return { title: text(input.title, "appointment title", 200, true), detail: text(input.detail, "appointment detail", 4000), contactId, leadId, startAt, endAt, status };
    }
    const status = input.status ?? STATES[kind][0]; if (!STATES[kind].includes(status)) fail("Invalid status");
    const common = { title: text(input.title, "title", 200, true), detail: text(input.detail, "detail", 4000), contactId, status, dueAt: date(input.dueAt) };
    if (kind !== "leads") return common;
    const source = input.source ?? "unknown"; if (!LEAD_SOURCES.has(source)) fail("Invalid lead source");
    return { ...common, source, sourceDetail: text(input.sourceDetail, "source detail", 200) };
  }
  async create(tenantId, kind, input) {
    this.#scope(tenantId, kind);
    return this.#commit((records) => {
      if (records.filter((item) => item.tenantId === tenantId && item.kind === kind).length >= 10000) fail("Workspace record limit reached");
      const value = this.#normalize(records, tenantId, kind, input);
      const record = { ...value, ...(kind === "leads" ? { activities: [], followUpDate: value.dueAt ? calendarDate(input.followUpDate) : null } : {}), id: randomUUID(), tenantId, kind, revision: 1, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
      records.push(record); return record;
    });
  }
  listBookingSlots(tenantId, { publicOnly = false } = {}) {
    this.#scope(tenantId, "booking_slots");
    const now = Date.now() + 2 * 60 * 60_000;
    const available = (slot) => slot.status === "open" && Date.parse(slot.startAt) >= now && !this.records.some((record) => record.tenantId === tenantId && activeAppointment(record) && overlaps(record, slot));
    return structuredClone(this.records.filter((slot) => slot.tenantId === tenantId && slot.kind === "booking_slots" && (!publicOnly || available(slot))).map((slot) => publicOnly ? { id: slot.id, title: slot.title, startAt: slot.startAt, endAt: slot.endAt } : { ...slot, bookable: available(slot) }));
  }
  async offerBookingSlot(tenantId, input) {
    this.#scope(tenantId, "booking_slots");
    const title = text(input?.title, "booking title", 200, true);
    const startAt = timestamp(input?.startAt, "start time"); const endAt = timestamp(input?.endAt, "end time");
    const duration = Date.parse(endAt) - Date.parse(startAt);
    if (Date.parse(startAt) < Date.now() + 2 * 60 * 60_000 || Date.parse(startAt) > Date.now() + 60 * 24 * 60 * 60_000 || duration < 15 * 60_000 || duration > 4 * 60 * 60_000) fail("Offer a 15-minute to 4-hour slot between 2 hours and 60 days from now");
    return this.#commit((records) => {
      // shortcut: closed slot history remains in JSON; hosted scale needs database retention rules.
      if (records.filter((record) => record.tenantId === tenantId && record.kind === "booking_slots" && record.status === "open" && Date.parse(record.startAt) >= Date.now() + 2 * 60 * 60_000).length >= 1000) fail("Open booking slot limit reached");
      if (records.some((record) => record.tenantId === tenantId && ((record.kind === "booking_slots" && record.status === "open") || activeAppointment(record)) && overlaps(record, { startAt, endAt }))) fail("This time is already offered or booked", 409);
      const now = new Date().toISOString(); const slot = { id: randomUUID(), tenantId, kind: "booking_slots", title, startAt, endAt, status: "open", revision: 1, createdAt: now, updatedAt: now };
      records.push(slot); return slot;
    });
  }
  async withdrawBookingSlot(tenantId, id, revision) {
    this.#scope(tenantId, "booking_slots");
    return this.#commit((records) => {
      const slot = records.find((record) => record.tenantId === tenantId && record.kind === "booking_slots" && record.id === id);
      if (!slot) fail("Booking slot not found", 404);
      if (slot.revision !== revision || slot.status !== "open") fail("Booking slot changed; reload", 409);
      slot.status = "withdrawn"; slot.revision++; slot.updatedAt = new Date().toISOString(); return slot;
    });
  }
  async requestBooking(tenantId, slotId, input) {
    this.#scope(tenantId, "booking_slots");
    const submissionId = text(input?.submissionId, "submission ID", 150, true);
    const name = text(input?.name, "contact name", 200, true);
    const email = text(input?.email, "email", 254, true).toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email)) fail("Invalid email");
    const company = text(input?.company, "company");
    const phone = text(input?.phone, "phone", 50);
    const detail = text(input?.detail, "booking detail", 1000);
    if (input?.consentAccepted !== true) fail("Consent is required to request a booking");
    return this.#commit((records) => {
      const existing = records.find((record) => record.tenantId === tenantId && record.kind === "appointments" && record.booking?.submissionId === submissionId);
      if (existing) {
        if (existing.booking.slotId !== slotId || existing.booking.email !== email || existing.booking.name !== name || (existing.booking.company ?? "") !== company || (existing.booking.phone ?? "") !== phone || existing.detail !== detail) fail("Submission ID was already used", 409);
        return { accepted: true, duplicate: true };
      }
      // A repeated email should not reveal whether that person already requested this time.
      if (records.some((record) => record.tenantId === tenantId && record.kind === "appointments" && record.status === "planned" && record.booking?.pending === true && record.booking.slotId === slotId && record.booking.email === email)) return { accepted: true, duplicate: false };
      const slot = records.find((record) => record.tenantId === tenantId && record.kind === "booking_slots" && record.id === slotId);
      if (!slot || slot.status !== "open" || Date.parse(slot.startAt) < Date.now() + 2 * 60 * 60_000 || records.some((record) => record.tenantId === tenantId && activeAppointment(record) && overlaps(record, slot))) fail("This time is no longer available", 409);
      let contact = records.find((record) => record.tenantId === tenantId && record.kind === "contacts" && record.email?.toLowerCase() === email);
      if (["leads", "appointments"].some((kind) => records.filter((record) => record.tenantId === tenantId && record.kind === kind).length >= 10000) || (!contact && records.filter((record) => record.tenantId === tenantId && record.kind === "contacts").length >= 10000)) fail("Workspace record limit reached");
      const now = new Date().toISOString();
      if (!contact) { contact = { ...this.#normalize(records, tenantId, "contacts", { name, email, company, phone }), id: randomUUID(), tenantId, kind: "contacts", revision: 1, createdAt: now, updatedAt: now }; records.push(contact); }
      const lead = { ...this.#normalize(records, tenantId, "leads", { title: `${slot.title} request`, detail, contactId: contact.id, source: "website", dueAt: slot.startAt }), activities: [], id: randomUUID(), tenantId, kind: "leads", revision: 1, createdAt: now, updatedAt: now };
      records.push(lead);
      const appointment = { ...this.#normalize(records, tenantId, "appointments", { title: slot.title, detail, contactId: contact.id, leadId: lead.id, startAt: slot.startAt, endAt: slot.endAt, status: "planned" }), booking: { submissionId, slotId, email, name, company, phone, consentText: BOOKING_CONSENT, requestedAt: now, pending: true }, id: randomUUID(), tenantId, kind: "appointments", revision: 1, createdAt: now, updatedAt: now };
      records.push(appointment);
      return { accepted: true, duplicate: false };
    });
  }
  async saveResearchProspect(tenantId, input) {
    this.#scope(tenantId, "leads");
    const name = text(input?.name, "business name", 200, true);
    const observation = text(input?.observation, "source observation", 2000, true);
    const observedOn = text(input?.observedOn, "observation date", 10, true);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(observedOn) || !Number.isFinite(Date.parse(`${observedOn}T00:00:00Z`)) || new Date(`${observedOn}T00:00:00Z`).toISOString().slice(0, 10) !== observedOn) fail("Invalid observation date");
    let sourceUrl;
    try { const url = new URL(text(input?.sourceUrl, "source URL", 2000, true)); if (url.protocol !== "https:" || url.username || url.password) throw new Error(); sourceUrl = url.href; }
    catch { fail("Source URL must be an HTTPS link without credentials"); }
    return this.#commit((records) => {
      if (records.some((item) => item.tenantId === tenantId && item.kind === "leads" && item.research?.sourceUrl === sourceUrl && item.research?.name.toLowerCase() === name.toLowerCase())) fail("This prospect and source are already saved", 409);
      const existingContact = input?.contactId ? records.find((item) => item.id === input.contactId && item.tenantId === tenantId && item.kind === "contacts") : null;
      if (input?.contactId && !existingContact) fail("Selected contact was not found");
      if (records.filter((item) => item.tenantId === tenantId && item.kind === "leads").length >= 10000 || (!existingContact && records.filter((item) => item.tenantId === tenantId && item.kind === "contacts").length >= 10000)) fail("Workspace record limit reached");
      const now = new Date().toISOString();
      const contact = existingContact ?? { ...this.#normalize(records, tenantId, "contacts", { name, company: name, email: input?.email, phone: input?.phone }), id: randomUUID(), tenantId, kind: "contacts", revision: 1, createdAt: now, updatedAt: now };
      if (!existingContact) records.push(contact);
      const leadValue = this.#normalize(records, tenantId, "leads", { title: `Research prospect: ${name}`.slice(0, 200), detail: observation, contactId: contact.id, dueAt: input?.dueAt, source: "other", sourceDetail: "Owner-reviewed research" });
      const lead = { ...leadValue, followUpDate: leadValue.dueAt ? calendarDate(input?.followUpDate) : null, research: { name, sourceUrl, observation, observedOn }, activities: [], id: randomUUID(), tenantId, kind: "leads", revision: 1, createdAt: now, updatedAt: now };
      records.push(lead); return { contact, lead };
    });
  }
  async importHarvey(tenantId, csv) {
    this.#scope(tenantId, "contacts");
    const prospects = parseHarveyCsv(csv);
    return this.#commit((records) => {
      const emails = new Set(records.filter((item) => item.tenantId === tenantId && item.kind === "contacts" && item.email).map((item) => item.email.toLowerCase()));
      let imported = 0; let skipped = 0;
      for (const prospect of prospects) {
        const email = prospect.email.toLowerCase();
        if (!email || !["verified", "risky"].includes(prospect.email_status) || emails.has(email)) { skipped++; continue; }
        const name = [prospect.first_name, prospect.last_name].filter(Boolean).join(" ") || prospect.company_name;
        const notes = ["Imported from Harvey CSV", prospect.source && `Source: ${prospect.source}`, prospect.email_status && `Email status: ${prospect.email_status}`, prospect.score && `Score: ${prospect.score}`].filter(Boolean).join("; ");
        const value = this.#normalize(records, tenantId, "contacts", { name, company: prospect.company_name, email, notes });
        if (records.filter((item) => item.tenantId === tenantId && item.kind === "contacts").length >= 10000) fail("Workspace record limit reached");
        records.push({ ...value, id: randomUUID(), tenantId, kind: "contacts", revision: 1, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
        emails.add(email); imported++;
      }
      return { imported, skipped };
    });
  }
  async importContactsCsv(tenantId, csv) {
    this.#scope(tenantId, "contacts");
    const raw = parseCsvRows(csv, { label: "contact CSV", maxRows: 500 });
    if (!raw.length) fail("Contact CSV needs a name column and at least one row");
    const rows = raw.map((row) => {
      const entries = Object.entries(row).map(([key, value]) => [key.trim().toLowerCase(), value]);
      if (new Set(entries.map(([key]) => key)).size !== entries.length) fail("Contact CSV has duplicate column names");
      return Object.fromEntries(entries);
    });
    if (!("name" in rows[0])) fail("Contact CSV needs a name column");
    return this.#commit((records) => {
      const contacts = records.filter((item) => item.tenantId === tenantId && item.kind === "contacts");
      const emails = new Set(contacts.filter((item) => item.email).map((item) => item.email.toLowerCase()));
      const unnamedEmails = new Set(contacts.filter((item) => !item.email).map((item) => JSON.stringify([item.name.trim().toLowerCase(), (item.company ?? "").trim().toLowerCase()])));
      let imported = 0; let skipped = 0;
      for (const row of rows) {
        const name = text(row.name, "contact name", 200, true);
        const company = text(row.company, "company");
        const email = text(row.email, "email", 254).toLowerCase();
        const nameKey = JSON.stringify([name.toLowerCase(), company.toLowerCase()]);
        if (email ? emails.has(email) : unnamedEmails.has(nameKey)) { skipped++; continue; }
        if (contacts.length + imported >= 10000) fail("Workspace record limit reached");
        const value = this.#normalize(records, tenantId, "contacts", { name, company, email, phone: row.phone, notes: row.notes });
        const now = new Date().toISOString();
        records.push({ ...value, id: randomUUID(), tenantId, kind: "contacts", revision: 1, createdAt: now, updatedAt: now });
        if (email) emails.add(email); else unnamedEmails.add(nameKey);
        imported++;
      }
      return { imported, skipped };
    });
  }
  async importLeadCsv(tenantId, csv) {
    this.#scope(tenantId, "leads");
    const rows = parseCsvRows(csv, { label: "CRM lead CSV", maxRows: 500 });
    if (!rows.length || ["contact_name", "email", "lead_title"].some((field) => !(field in rows[0]))) fail("CSV needs contact_name, email and lead_title columns");
    return this.#commit((records) => {
      const known = new Map(records.filter((item) => item.tenantId === tenantId && item.kind === "contacts" && item.email).map((item) => [item.email.toLowerCase(), item]));
      const leadKeys = new Set(records.filter((item) => item.tenantId === tenantId && item.kind === "leads").map((item) => JSON.stringify([item.contactId, item.title.trim().toLowerCase()])));
      let imported = 0; let skipped = 0;
      for (const row of rows) {
        const email = text(row.email, "email", 254, true).toLowerCase();
        const title = text(row.lead_title, "title", 200, true);
        let contact = known.get(email);
        if (contact && leadKeys.has(JSON.stringify([contact.id, title.toLowerCase()]))) { skipped++; continue; }
        if ((!contact && records.filter((item) => item.tenantId === tenantId && item.kind === "contacts").length >= 10000) || records.filter((item) => item.tenantId === tenantId && item.kind === "leads").length >= 10000) fail("Workspace record limit reached");
        if (!contact) {
          const contactValue = this.#normalize(records, tenantId, "contacts", { name: row.contact_name, company: row.company, email });
          contact = { ...contactValue, id: randomUUID(), tenantId, kind: "contacts", revision: 1, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
          records.push(contact); known.set(email, contact);
        }
        const followUpDate = row.follow_up_date?.trim() || null;
        if (followUpDate && (!/^\d{4}-\d{2}-\d{2}$/.test(followUpDate) || !Number.isFinite(Date.parse(followUpDate)) || new Date(followUpDate).toISOString().slice(0, 10) !== followUpDate)) fail("Invalid follow-up date; use YYYY-MM-DD");
        const leadValue = this.#normalize(records, tenantId, "leads", { title, detail: row.detail, contactId: contact.id, status: row.status || "new", source: row.source || "unknown", sourceDetail: row.source_detail, dueAt: followUpDate });
        const now = new Date().toISOString();
        records.push({ ...leadValue, followUpDate, activities: [], id: randomUUID(), tenantId, kind: "leads", revision: 1, createdAt: now, updatedAt: now });
        leadKeys.add(JSON.stringify([contact.id, title.toLowerCase()])); imported++;
      }
      return { imported, skipped };
    });
  }
  async intakeLead(tenantId, input) {
    this.#scope(tenantId, "leads");
    const submissionId = text(input?.submissionId, "submission ID", 150, true);
    const name = text(input?.name, "contact name", 200, true);
    const email = text(input?.email, "email", 254, true).toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email)) fail("Invalid email");
    const title = text(input?.title, "lead title", 200, true);
    const detail = text(input?.detail, "detail", 4000);
    const consentText = text(input?.consentText, "consent text", 500);
    const landingPage = text(input?.landingPage, "landing page", 500);
    if (landingPage && !/^https:\/\/[^\s]+$/i.test(landingPage)) fail("Landing page must be HTTPS");
    const utmSource = text(input?.utmSource, "UTM source", 100);
    const replyAllowed = input?.replyAllowed === true;
    if (replyAllowed && !consentText) fail("Consent text is required when replies are allowed");
    return this.#commit((records) => {
      const existing = records.find((record) => record.tenantId === tenantId && record.kind === "leads" && record.intake?.submissionId === submissionId);
      if (existing) {
        if (existing.intake.email !== email || existing.title !== title || existing.detail !== detail) fail("Submission ID already belongs to a different enquiry", 409);
        return { lead: existing, created: false };
      }
      let contact = records.find((record) => record.tenantId === tenantId && record.kind === "contacts" && record.email?.toLowerCase() === email);
      if (records.filter((record) => record.tenantId === tenantId && record.kind === "leads").length >= 10000 || (!contact && records.filter((record) => record.tenantId === tenantId && record.kind === "contacts").length >= 10000)) fail("Workspace record limit reached");
      const now = new Date().toISOString();
      if (!contact) {
        contact = { ...this.#normalize(records, tenantId, "contacts", { name, email }), id: randomUUID(), tenantId, kind: "contacts", revision: 1, createdAt: now, updatedAt: now };
        records.push(contact);
      }
      const lead = { ...this.#normalize(records, tenantId, "leads", { title, detail, contactId: contact.id, source: "website", sourceDetail: utmSource, dueAt: new Date(Date.now() + 24 * 60 * 60_000).toISOString() }), activities: [], intake: { submissionId, receivedAt: now, landingPage, utmSource, consentText, replyAllowed, email }, acknowledgment: { status: "pending", updatedAt: now }, id: randomUUID(), tenantId, kind: "leads", revision: 1, createdAt: now, updatedAt: now };
      records.push(lead);
      return { lead, created: true };
    });
  }
  async markAcknowledgment(tenantId, leadId, status, providerMessageId = null) {
    if (!["attempting", "sent", "failed", "suppressed"].includes(status)) fail("Invalid acknowledgment status");
    return this.#commit((records) => {
      const lead = records.find((record) => record.tenantId === tenantId && record.kind === "leads" && record.id === leadId && record.intake);
      if (!lead) fail("Intake lead not found", 404);
      const prior = lead.acknowledgment?.status;
      if (!((prior === "pending" && ["attempting", "suppressed"].includes(status)) || (prior === "attempting" && ["sent", "failed"].includes(status)))) fail("Acknowledgment already handled", 409);
      lead.acknowledgment = { status, updatedAt: new Date().toISOString(), ...(providerMessageId ? { providerMessageId } : {}) };
      lead.revision++; lead.updatedAt = lead.acknowledgment.updatedAt;
      return lead;
    });
  }
  async recordEmailDelivery(tenantId, providerMessageId, eventId, status) {
    if (!providerMessageId || !eventId || !["delivered", "bounced", "failed", "complained", "suppressed"].includes(status)) fail("Invalid email delivery event");
    return this.#commit((records) => {
      const lead = records.find((record) => record.tenantId === tenantId && record.kind === "leads" && record.acknowledgment?.providerMessageId === providerMessageId);
      const message = records.find((record) => record.tenantId === tenantId && record.kind === "messages" && record.reply?.providerMessageId === providerMessageId);
      const target = lead?.acknowledgment ?? message?.reply;
      if (!target) return { matched: false };
      if (target.deliveryEvents?.some((event) => event.id === eventId)) return { matched: true, duplicate: true };
      const prior = target.deliveryStatus;
      if (prior === "bounced" || prior === "complained" || prior === "suppressed") return { matched: true, ignored: true };
      target.deliveryStatus = status;
      target.deliveryEvents = [...(target.deliveryEvents ?? []), { id: eventId, status, at: new Date().toISOString() }].slice(-20);
      if (lead) { lead.revision++; lead.updatedAt = new Date().toISOString(); }
      if (message) message.revision++;
      return { matched: true, status };
    });
  }
  async ingestEmail(tenantId, input) {
    this.#scope(tenantId, "messages");
    const providerEmailId = text(input?.providerEmailId, "provider email ID", 150, true);
    const fromEmail = text(input?.fromEmail, "sender email", 254, true).toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(fromEmail)) fail("Invalid sender email");
    const subject = text(input?.subject, "email subject", 300);
    const content = text(input?.content, "email content", 10000);
    const messageId = text(input?.messageId, "message ID", 300);
    return this.#commit((records) => {
      const existing = records.find((record) => record.tenantId === tenantId && record.kind === "messages" && record.providerEmailId === providerEmailId);
      if (existing) return { message: existing, created: false };
      if (records.filter((record) => record.tenantId === tenantId && record.kind === "messages").length >= 10000) fail("Message limit reached");
      const contact = records.find((record) => record.tenantId === tenantId && record.kind === "contacts" && record.email?.toLowerCase() === fromEmail);
      const matches = records.filter((record) => record.tenantId === tenantId && record.kind === "leads" && record.contactId === contact?.id && !["won", "lost"].includes(record.status));
      const message = { id: randomUUID(), tenantId, kind: "messages", providerEmailId, fromEmail, subject, content, messageId, leadId: matches.length === 1 ? matches[0].id : null, status: "open", reply: null, revision: 1, createdAt: new Date().toISOString() };
      records.push(message); return { message, created: true };
    });
  }
  async linkMessage(tenantId, messageId, leadId, revision) {
    return this.#commit((records) => {
      const message = records.find((record) => record.tenantId === tenantId && record.kind === "messages" && record.id === messageId);
      if (!message) fail("Message not found", 404);
      if (message.revision !== revision) fail("Message changed; reload", 409);
      const lead = records.find((record) => record.tenantId === tenantId && record.kind === "leads" && record.id === leadId);
      const contact = records.find((record) => record.tenantId === tenantId && record.kind === "contacts" && record.id === lead?.contactId);
      if (!lead || contact?.email?.toLowerCase() !== message.fromEmail) fail("Choose a lead for this sender");
      message.leadId = lead.id; message.revision++; return message;
    });
  }
  async claimEmailReply(tenantId, messageId, textBody) {
    const content = text(textBody, "reply text", 4000, true);
    return this.#commit((records) => {
      const message = records.find((record) => record.tenantId === tenantId && record.kind === "messages" && record.id === messageId);
      if (!message) fail("Message not found", 404);
      if (message.reply) fail("A reply has already been attempted for this message", 409);
      message.reply = { text: content, status: "attempting", at: new Date().toISOString() };
      message.revision++; return message;
    });
  }
  async finishEmailReply(tenantId, messageId, status, providerMessageId = null) {
    if (!["sent", "failed"].includes(status)) fail("Invalid reply status");
    return this.#commit((records) => {
      const message = records.find((record) => record.tenantId === tenantId && record.kind === "messages" && record.id === messageId);
      if (!message) fail("Message not found", 404);
      if (message.reply?.status !== "attempting") fail("Reply is not awaiting an outcome", 409);
      message.reply = { ...message.reply, status, ...(providerMessageId ? { providerMessageId } : {}), updatedAt: new Date().toISOString() };
      message.revision++; return message;
    });
  }
  async ingestWhatsApp(tenantId, input) {
    this.#scope(tenantId, "whatsapp_messages");
    const providerMessageId = text(input?.providerMessageId, "WhatsApp message ID", 200, true);
    const from = text(input?.from, "WhatsApp sender", 20, true);
    if (!/^\d{6,20}$/.test(from)) fail("Invalid WhatsApp sender");
    const content = text(input?.content, "WhatsApp message", 4000, true);
    const receivedAt = Number(input?.timestamp) * 1000;
    if (!Number.isFinite(receivedAt) || receivedAt < Date.now() - 30 * 24 * 60 * 60_000 || receivedAt > Date.now() + 60_000) fail("Invalid WhatsApp timestamp");
    return this.#commit((records) => {
      const existing = records.find((item) => item.tenantId === tenantId && item.kind === "whatsapp_messages" && item.providerMessageId === providerMessageId);
      if (existing) return { message: existing, created: false };
      if (records.filter((item) => item.tenantId === tenantId && item.kind === "whatsapp_messages").length >= 10000) fail("WhatsApp inbox limit reached");
      const message = { id: randomUUID(), tenantId, kind: "whatsapp_messages", providerMessageId, from, content, receivedAt: new Date(receivedAt).toISOString(), reply: null, revision: 1, createdAt: new Date().toISOString() };
      records.push(message); return { message, created: true };
    });
  }
  async claimWhatsAppReply(tenantId, messageId, textBody) {
    const content = text(textBody, "WhatsApp reply", 4000, true);
    return this.#commit((records) => {
      const message = records.find((item) => item.tenantId === tenantId && item.kind === "whatsapp_messages" && item.id === messageId);
      if (!message) fail("WhatsApp message not found", 404);
      if (message.reply) fail("A reply was already attempted for this message", 409);
      if (Date.now() - Date.parse(message.receivedAt) >= 23 * 60 * 60_000) fail("Customer service window is closing or closed; use an approved template in Meta", 409);
      message.reply = { text: content, status: "attempting", at: new Date().toISOString() }; message.revision++;
      return message;
    });
  }
  async finishWhatsAppReply(tenantId, messageId, status, providerMessageId = null) {
    if (!["sent", "failed"].includes(status)) fail("Invalid WhatsApp reply status");
    return this.#commit((records) => {
      const message = records.find((item) => item.tenantId === tenantId && item.kind === "whatsapp_messages" && item.id === messageId);
      if (!message) fail("WhatsApp message not found", 404);
      if (message.reply?.status !== "attempting") fail("Reply is not awaiting an outcome", 409);
      message.reply = { ...message.reply, status, ...(providerMessageId ? { providerMessageId } : {}), updatedAt: new Date().toISOString() }; message.revision++;
      return message;
    });
  }
  async recordWhatsAppDelivery(tenantId, providerMessageId, status) {
    if (!providerMessageId || !["sent", "delivered", "read", "failed"].includes(status)) fail("Invalid WhatsApp delivery event");
    return this.#commit((records) => {
      const message = records.find((item) => item.tenantId === tenantId && item.kind === "whatsapp_messages" && item.reply?.providerMessageId === providerMessageId);
      if (!message) return { matched: false };
      if (message.reply.deliveryStatus === "failed" || message.reply.deliveryStatus === "read") return { matched: true, ignored: true };
      message.reply.deliveryStatus = status; message.revision++;
      return { matched: true, status };
    });
  }
  async update(tenantId, kind, id, input) {
    this.#scope(tenantId, kind);
    return this.#commit((records) => {
      const index = records.findIndex((record) => record.id === id && record.tenantId === tenantId && record.kind === kind);
      if (index === -1) fail("Record not found", 404);
      const current = records[index]; if (input?.revision !== current.revision) fail("Record changed; reload before saving", 409);
      if (kind === "quotes" && current.status !== "draft") fail("Approved quote content is frozen; create a new draft", 409);
      const value = this.#normalize(records, tenantId, kind, { ...current, ...input }, current.id);
      const record = { ...current, ...value, revision: current.revision + 1, updatedAt: new Date().toISOString() };
      if (kind === "leads" && Object.hasOwn(input, "dueAt")) record.followUpDate = value.dueAt ? calendarDate(input.followUpDate) : null;
      if (kind === "appointments" && current.booking?.pending === true && current.status === "planned" && value.status === "confirmed") {
        const slot = records.find((item) => item.tenantId === tenantId && item.kind === "booking_slots" && item.id === current.booking.slotId);
        if (!slot || slot.status !== "open") fail("This time is no longer available", 409);
        slot.status = "claimed"; slot.appointmentId = current.id; slot.revision++; slot.updatedAt = record.updatedAt;
        record.booking = { ...current.booking, pending: false, confirmedAt: record.updatedAt };
        for (const other of records) {
          if (other.id === current.id || other.tenantId !== tenantId || other.kind !== "appointments" || other.status !== "planned" || other.booking?.pending !== true || other.booking.slotId !== slot.id) continue;
          other.status = "cancelled"; other.booking = { ...other.booking, pending: false, declinedReason: "slot_taken" }; other.revision++; other.updatedAt = record.updatedAt;
        }
      }
      if (kind === "leads" && value.status !== current.status) {
        if ((current.activities?.length ?? 0) >= 500) fail("Lead activity limit reached");
        record.activities = [...(current.activities ?? []), { id: randomUUID(), type: "stage_changed", note: `${current.status} → ${value.status}`, from: current.status, to: value.status, at: record.updatedAt, source: "owner" }];
      }
      records[index] = record; return record;
    });
  }
  async remove(tenantId, kind, id, revision) {
    this.#scope(tenantId, kind);
    return this.#commit((records) => {
      const index = records.findIndex((record) => record.id === id && record.tenantId === tenantId && record.kind === kind);
      if (index === -1) fail("Record not found", 404);
      if (records[index].revision !== revision) fail("Record changed; reload before deleting", 409);
      if (kind === "quotes" && records[index].status !== "draft") fail("Approved quote history cannot be deleted here", 409);
      if (kind === "contacts" && records.some((record) => record.tenantId === tenantId && record.contactId === id)) fail("Contact is referenced by customer work; remove those records first", 409);
      if (kind === "leads" && records.some((record) => record.tenantId === tenantId && ["quotes", "appointments"].includes(record.kind) && record.leadId === id)) fail("Lead is linked to customer work; remove that work first", 409);
      records.splice(index, 1); return { id };
    });
  }
  async logLeadActivity(tenantId, id, { revision, type, note, followUpDueAt, followUpDate } = {}) {
    this.#scope(tenantId, "leads");
    if (!ACTIVITY_TYPES.has(type)) fail("Choose a note, call, email, or meeting");
    const description = text(note, "activity note", 2000, true);
    const dueAt = followUpDueAt === undefined ? undefined : date(followUpDueAt);
    return this.#commit((records) => {
      const lead = records.find((record) => record.id === id && record.tenantId === tenantId && record.kind === "leads");
      if (!lead) fail("Lead not found", 404);
      if (lead.revision !== revision) fail("Lead changed; reload before logging activity", 409);
      if ((lead.activities?.length ?? 0) >= 500) fail("Lead activity limit reached");
      const activity = { id: randomUUID(), type, note: description, at: new Date().toISOString(), source: "owner" };
      lead.activities = [...(lead.activities ?? []), activity];
      if (dueAt !== undefined) { lead.dueAt = dueAt; lead.followUpDate = dueAt ? calendarDate(followUpDate) : null; }
      lead.revision++; lead.updatedAt = activity.at;
      return lead;
    });
  }
  async decideQuote(tenantId, id, { revision, status, acceptanceNote, sellerSnapshot, expectedCustomer }) {
    this.#scope(tenantId, "quotes");
    return this.#commit((records) => {
      const quote = records.find((record) => record.id === id && record.tenantId === tenantId && record.kind === "quotes");
      if (!quote) fail("Quote not found", 404);
      if (quote.revision !== revision) fail("Quote changed; reload before deciding", 409);
      if (!((quote.status === "draft" && status === "approved") || (quote.status === "approved" && ["accepted", "declined"].includes(status)))) fail("Invalid quote transition", 409);
      if (status === "approved") {
        const contact = records.find((record) => record.id === quote.contactId && record.tenantId === tenantId && record.kind === "contacts");
        if (!contact) fail("Quote contact no longer exists", 409);
        if (!expectedCustomer || typeof expectedCustomer !== "object" || ["name", "company", "email", "phone"].some((key) => expectedCustomer[key] !== (contact[key] ?? ""))) throw Object.assign(new Error("Customer details changed; review and approve again"), { status: 409, code: "QUOTE_CUSTOMER_CHANGED" });
        quote.contactSnapshot = { name: contact.name, company: contact.company, email: contact.email, phone: contact.phone };
        if (sellerSnapshot) quote.sellerSnapshot = Object.fromEntries(["businessName", "legalName", "email", "phone", "address", "city", "state", "country", "postalCode"].map((key) => [key, text(sellerSnapshot[key], `business ${key}`, 500)]));
        quote.approvedAt = new Date().toISOString(); quote.approvedBy = tenantId;
        quote.approvedHash = quoteReceiptHash(quote);
      } else {
        quote.acceptanceNote = text(acceptanceNote, "customer decision evidence", 2000, true);
        if (status === "accepted" && quote.leadId) {
          const lead = records.find((record) => record.id === quote.leadId && record.tenantId === tenantId && record.kind === "leads" && record.contactId === quote.contactId);
          if (!lead) fail("Linked lead is missing", 409);
          if ((lead.activities?.length ?? 0) >= 500) fail("Lead activity limit reached");
          const previousStage = lead.status;
          lead.status = "won"; lead.dueAt = null; lead.followUpDate = null; lead.revision++; lead.updatedAt = new Date().toISOString();
          lead.activities = [...(lead.activities ?? []), { id: randomUUID(), type: "quote_accepted", note: `Quote ${quote.title} accepted; evidence: ${quote.acceptanceNote}`, from: previousStage, to: "won", at: lead.updatedAt, source: "owner", quoteId: quote.id }];
        }
      }
      quote.status = status; quote.revision++; quote.updatedAt = new Date().toISOString(); return quote;
    });
  }
  async purge(tenantId, kinds) {
    for (const kind of kinds) this.#scope(tenantId, kind);
    return this.#commit((records) => {
      const removed = records.filter((record) => record.tenantId === tenantId && kinds.includes(record.kind));
      const contactIds = new Set(removed.filter((record) => record.kind === "contacts").map((record) => record.id));
      if (records.some((record) => record.tenantId === tenantId && !kinds.includes(record.kind) && contactIds.has(record.contactId))) fail("Retained projects or quotes reference these contacts; keep CRM data or remove that work first", 409);
      for (let index = records.length - 1; index >= 0; index--) if (records[index].tenantId === tenantId && kinds.includes(records[index].kind)) records.splice(index, 1);
      return { deleted: removed.length };
    });
  }
}
