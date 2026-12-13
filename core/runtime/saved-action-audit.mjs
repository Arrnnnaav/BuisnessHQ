// The business record is already committed when this is called. Do not report
// the operation as failed merely because the separate audit append failed.
export function auditSavedAction(audit, event, result) {
  try { audit.record(event); return result; }
  catch {
    return { ...result, auditWarning: "The data was saved, but the event log could not record this action. Check the event log before continuing." };
  }
}
