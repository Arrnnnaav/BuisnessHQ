// Follow-up controls select a calendar day, not a precise appointment time.
export function localCalendarDate(value, timeZone) {
  if (!value) return "";
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  if (timeZone) {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
    const part = (type) => parts.find((item) => item.type === type)?.value;
    return `${part("year")}-${part("month")}-${part("day")}`;
  }
  const pad = (part) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function followUpWindow(value, now = new Date(), timeZone) {
  const due = localCalendarDate(value, timeZone);
  if (!due) return "unplanned";
  const today = localCalendarDate(now, timeZone);
  const last = new Date(`${today}T00:00:00Z`);
  last.setUTCDate(last.getUTCDate() + 7);
  if (due < today) return "overdue";
  return due <= last.toISOString().slice(0, 10) ? "upcoming" : "later";
}

export function validBusinessTimeZone(value) {
  if (typeof value !== "string") return false;
  if (!value) return true;
  try { new Intl.DateTimeFormat("en-US", { timeZone: value }); return true; } catch { return false; }
}

export function localDateToInstant(value) {
  return value ? new Date(`${value}T12:00:00`).toISOString() : null;
}
