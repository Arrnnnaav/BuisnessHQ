import { acceptTaskPairInvitationBytes, createTaskPairInvitationBytes, createTaskPairRequestBytes, inspectTaskPairRequestBytes } from "../core/sync/task-pair-workflow.mjs";
import { confirmTaskPairVerification, disconnectTaskPair, taskPairVerificationCode } from "../core/sync/pair-key-store.mjs";
import { exportTaskCheckpointBytes, exportTaskSnapshotBytes, importTaskCheckpointBytes, importTaskSnapshotBytes, reviewTaskSnapshotBytes } from "../core/sync/task-file-workflow.mjs";
import { encodeSyncTransfer } from "../core/sync/file-transfer.mjs";

const fields = {
  request: ["peerId", "retry"], inspect: ["deviceId", "transfer"], invite: ["deviceId", "transfer", "password"],
  accept: ["transfer", "password"], "cancel-request": ["deviceId", "peerId"],
  code: ["peerId"], confirm: ["peerId", "code"], disconnect: ["peerId", "deviceId"],
  "retry-invitation": ["peerId", "deviceId", "password"], send: ["peerId", "retry", "reconcile"],
  review: ["peerId", "transfer", "mode", "choices"], receive: ["peerId", "transfer", "mode", "expectedLocal", "resolution", "reviewToken"],
  checkpoint: ["peerId", "retry"], commit: ["peerId", "transfer"],
};
const bool = (input, key) => {
  const value = input[key] ?? false;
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

// Called only after the local desktop, feature switch, origin and session gates.
export async function taskSyncAction({ action, ownerId, tasks, vault, input }) {
  if (!Object.hasOwn(fields, action) || !input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some((key) => !fields[action].includes(key))) throw new Error("Invalid task sync request");
  const base = { tasks, tenantId: ownerId, vault };
  if (action === "request") return output(await createTaskPairRequestBytes({ ...base, peerId: input.peerId, retry: bool(input, "retry"), preventReplace: true }));
  if (action === "inspect") return inspectTaskPairRequestBytes({ ...base, deviceId: input.deviceId }, transferBytes(input.transfer));
  if (action === "invite") return output(await createTaskPairInvitationBytes({ ...base, deviceId: input.deviceId, password: input.password }, transferBytes(input.transfer)));
  const status = tasks.taskSyncStatus(ownerId);
  if (action === "cancel-request") {
    if (!status.request || status.request.deviceId !== input.deviceId || status.request.peerId !== input.peerId) throw new Error("Task pairing request changed; review it again");
    const challenge = tasks.pendingSyncChallenge(ownerId);
    if (!challenge || challenge.deviceId !== input.deviceId || challenge.peerId !== input.peerId) throw new Error("Task pairing request changed; review it again");
    return tasks.cancelSyncChallenge(ownerId, challenge.token);
  }
  if (action === "accept") {
    if (status.request?.state !== "pending") throw new Error("Task pairing request is unavailable or expired");
    return acceptTaskPairInvitationBytes({ ...base, peerId: status.request.peerId, password: input.password }, transferBytes(input.transfer));
  }
  const pair = status.pairs.find((item) => item.peerId === input.peerId);
  if (!pair) throw new Error("Task sync pairing is unavailable");
  const context = { ...base, peerId: pair.peerId };
  if (action === "retry-invitation") {
    if (!pair.invitationRetryAvailable || pair.deviceId !== input.deviceId) throw new Error("Task invitation changed or is unavailable");
    const pending = tasks.pendingSyncInvitation(ownerId, pair.peerId);
    if (!pending) throw new Error("Task invitation is unavailable");
    return output(await createTaskPairInvitationBytes({ ...base, deviceId: pair.deviceId, password: input.password }, encodeSyncTransfer({ type: "pair-request", message: pending.request })));
  }
  if (action === "disconnect") {
    if (pair.deviceId !== input.deviceId) throw new Error("Task sync pairing changed; review it again");
    return disconnectTaskPair(context);
  }
  if (action === "code") return { code: taskPairVerificationCode(context) };
  if (action === "confirm") return confirmTaskPairVerification(context, input.code);
  if (action === "send") return output(await exportTaskSnapshotBytes(context, { retry: bool(input, "retry"), reconcile: bool(input, "reconcile"), requireRoundState: true }));
  if (action === "review") {
    if (input.choices != null && !Array.isArray(input.choices)) throw new Error("Invalid task choices");
    const { expectedLocal: _expectedLocal, ...review } = reviewTaskSnapshotBytes(context, transferBytes(input.transfer), { mode: input.mode, choices: input.choices ?? null });
    return review;
  }
  if (action === "receive") {
    if ((input.expectedLocal !== undefined && !Array.isArray(input.expectedLocal)) || typeof input.reviewToken !== "string") throw new Error("Review task changes before applying");
    return importTaskSnapshotBytes(context, transferBytes(input.transfer), { mode: input.mode, expectedLocal: input.expectedLocal, resolution: input.resolution ?? null, reviewToken: input.reviewToken, requireReview: true });
  }
  if (action === "checkpoint") return output(await exportTaskCheckpointBytes(context, { retry: bool(input, "retry") }));
  return importTaskCheckpointBytes(context, transferBytes(input.transfer));
}
