export function formatTaskDate(task, options = {}) {
  if (typeof task.dueDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(task.dueDate)) {
    const date = new Date(`${task.dueDate}T00:00:00Z`);
    if (Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === task.dueDate) return new Intl.DateTimeFormat(undefined, { ...options, timeZone: "UTC" }).format(date);
  }
  const date = new Date(task.dueAt);
  return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat(undefined, options).format(date) : "Date unavailable";
}
