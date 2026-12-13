import { previewCustomerWorkMerge } from "./customer-work-preview.mjs";

const syncedKinds = new Set(["contacts", "leads", "quotes", "appointments"]);

// Read-only precondition for a future transactional writer. The full local
// workspace must be read again under the same lock used to commit the merge.
export function checkCustomerWorkspaceMerge({ tenantId, localRecords, merged, includeProjects = false }) {
  if (!Array.isArray(localRecords)) throw new Error("A full local customer workspace is required");
  const checked = previewCustomerWorkMerge({ tenantId, base: merged, local: merged, remote: merged, includeProjects });
  if (!checked.merged || checked.conflicts.length) throw new Error("Invalid merged customer records");
  const retained = localRecords.filter((record) => record?.tenantId === tenantId && !syncedKinds.has(record.kind) && !(includeProjects && record.kind === "projects"));
  const all = [...retained, ...checked.merged];
  const byId = new Map();
  for (const record of all) {
    if (!record || typeof record.id !== "string" || !record.id || byId.has(record.id)) throw new Error("Duplicate or invalid customer workspace record ID");
    byId.set(record.id, record);
  }
  const requireReference = (id, kind) => {
    if (id && (typeof id !== "string" || byId.get(id)?.kind !== kind)) throw new Error(`Customer sync would leave an invalid ${kind} reference`);
  };
  for (const record of all) {
    requireReference(record.contactId, "contacts");
    requireReference(record.leadId, "leads");
    if (record.kind === "appointments") {
      requireReference(record.booking?.slotId, "booking_slots");
      if (record.booking?.confirmedAt) {
        const slot = byId.get(record.booking.slotId);
        if (!slot || slot.status !== "claimed" || slot.appointmentId !== record.id) throw new Error("Customer sync would leave a confirmed booking inconsistent with its slot");
      }
    }
    if (record.kind === "booking_slots") {
      requireReference(record.appointmentId, "appointments");
      if (record.status === "claimed" && (!record.appointmentId || byId.get(record.appointmentId)?.booking?.slotId !== record.id)) throw new Error("Customer sync would leave a claimed slot inconsistent with its booking");
    }
  }
  return structuredClone(checked.merged);
}
