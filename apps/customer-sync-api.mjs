import { createCustomerPairRequestBytes, inspectCustomerPairRequestBytes, createCustomerPairInvitationBytes, acceptCustomerPairInvitationBytes } from "../core/sync/customer-pair-file-workflow.mjs";
import { customerPairVerificationCode, confirmCustomerPairVerification, disconnectCustomerPair } from "../core/sync/customer-pair-key-store.mjs";
import { exportCustomerSnapshotBytes, reviewCustomerSnapshotBytes, importCustomerSnapshotBytes, exportCustomerCheckpointBytes, importCustomerCheckpointBytes } from "../core/sync/customer-file-workflow.mjs";
import { encodeSyncTransfer } from "../core/sync/file-transfer.mjs";

const fields = {
  request: ["peerId", "includeProjects", "retry"], inspect: ["deviceId", "transfer"],
  invite: ["deviceId", "transfer", "password", "includeProjects"], accept: ["transfer", "password"],
  code: [], confirm: ["code"], send: ["retry", "reconcile"], review: ["transfer", "reconcile", "choices", "relationshipChoices"],
  receive: ["transfer", "reviewToken", "selectionToken", "choices", "relationshipChoices", "reconcile"],
  checkpoint: ["retry"], commit: ["transfer"],
  "cancel-request": ["deviceId", "peerId"], disconnect: ["deviceId", "peerId"],
  "retry-invitation": ["deviceId", "peerId", "password"],
};
const bool = (input, key, defaultValue = false) => {
  const value = input[key] ?? defaultValue;
  if (typeof value !== "boolean") throw new Error(`Invalid ${key}`);
  return value;
};
const transferBytes = (value) => {
  if (typeof value !== "string" || value.length > Math.ceil(1_400_000 / 3) * 4 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) throw new Error("Invalid sync transfer data");
  const bytes = Buffer.from(value, "base64");
  if (bytes.length > 1_400_000 || bytes.toString("base64") !== value) throw new Error("Invalid sync transfer data");
  return bytes;
};
const output = ({ bytes, ...metadata }) => ({ ...metadata, transfer: bytes.toString("base64") });

// Called only after desktop mode, feature-switch and session checks. No caller
// can supply a data-root path or a tenant ID, and transfers remain bounded.
export async function customerSyncAction({ action, ownerId, customers, vault, input }) {
  if (!Object.hasOwn(fields, action)) throw new Error("Unknown sync action");
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some((key) => !fields[action].includes(key))) throw new Error("Invalid sync request");
  const base = { customers, tenantId: ownerId, vault };
  if (action === "request") return output(await createCustomerPairRequestBytes({ ...base, peerId: input.peerId, includeProjects: bool(input, "includeProjects"), retry: bool(input, "retry") }));
  if (action === "inspect") return inspectCustomerPairRequestBytes({ ...base, deviceId: input.deviceId }, transferBytes(input.transfer));
  if (action === "invite") return output(await createCustomerPairInvitationBytes({ ...base, deviceId: input.deviceId, password: input.password, includeProjects: bool(input, "includeProjects") }, transferBytes(input.transfer)));
  const status = customers.customerSyncStatus(ownerId);
  if (action === "cancel-request") {
    if (!["request-pending", "request-expired"].includes(status.state) || status.deviceId !== input.deviceId || status.peerId !== input.peerId) throw new Error("Customer pairing request changed; review it again");
    const challenge = customers.pendingCustomerSyncChallenge(ownerId);
    if (!challenge || challenge.deviceId !== input.deviceId || challenge.peerId !== input.peerId) throw new Error("Customer pairing request changed; review it again");
    return customers.cancelCustomerSyncChallenge(ownerId, challenge.token);
  }
  if (action === "accept") {
    if (status.state !== "request-pending") throw new Error("Customer pairing request is unavailable or expired");
    return acceptCustomerPairInvitationBytes({ ...base, peerId: status.peerId, password: input.password }, transferBytes(input.transfer));
  }
  if (status.state !== "paired") throw new Error("Customer sync pairing is unavailable");
  const context = { ...base, peerId: status.peerId };
  if (action === "retry-invitation") {
    if (!status.invitationRetryAvailable || status.deviceId !== input.deviceId || status.peerId !== input.peerId) throw new Error("Customer invitation changed or is unavailable");
    const pending = customers.pendingCustomerSyncInvitation(ownerId, status.peerId);
    if (!pending) throw new Error("Customer invitation is unavailable");
    const request = encodeSyncTransfer({ type: "customer-pair-request", message: pending.request });
    return output(await createCustomerPairInvitationBytes({ ...base, deviceId: status.deviceId, password: input.password, includeProjects: status.includeProjects }, request));
  }
  if (action === "disconnect") {
    if (status.deviceId !== input.deviceId || status.peerId !== input.peerId) throw new Error("Customer sync pairing changed; review it again");
    return disconnectCustomerPair(context);
  }
  if (action === "code") return { code: customerPairVerificationCode(context) };
  if (action === "confirm") return confirmCustomerPairVerification(context, input.code);
  if (action === "send") {
    const retry = bool(input, "retry"), reconcile = bool(input, "reconcile");
    if (retry && reconcile) throw new Error("Choose retry or reconciliation");
    return output(await exportCustomerSnapshotBytes(context, { retry, reconcile }));
  }
  if (action === "review") {
    const reconcile = bool(input, "reconcile");
    if (reconcile && input.relationshipChoices != null) throw new Error("Relationship choices are not supported during reconciliation");
    return reviewCustomerSnapshotBytes(context, transferBytes(input.transfer), { reconcile, choices: input.choices ?? null, relationshipChoices: input.relationshipChoices ?? null });
  }
  if (action === "receive") {
    const bytes = transferBytes(input.transfer), reconcile = bool(input, "reconcile");
    if (reconcile) {
      if (!Array.isArray(input.choices) || typeof input.selectionToken !== "string") throw new Error("Review reconciliation choices before applying");
      if (input.relationshipChoices != null) throw new Error("Relationship choices are not supported during reconciliation");
    } else if (input.relationshipChoices != null) {
      if (!Array.isArray(input.relationshipChoices) || typeof input.selectionToken !== "string") throw new Error("Review linked-record choices before applying");
    } else if (input.selectionToken != null) throw new Error("Unexpected selection");
    return importCustomerSnapshotBytes(context, bytes, { reviewToken: input.reviewToken, choices: input.choices ?? null, relationshipChoices: input.relationshipChoices ?? null, selectionToken: input.selectionToken ?? null, requireSelectionReview: true, reconcile });
  }
  if (action === "checkpoint") return output(await exportCustomerCheckpointBytes(context, { retry: bool(input, "retry") }));
  return importCustomerCheckpointBytes(context, transferBytes(input.transfer));
}
