import { localCalendarDate } from "../../plugins/customer-work/follow-up-date.js";

const validDate = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
export function validTaskList(value) {
  return Array.isArray(value) && value.every((task) => task && typeof task === "object" && !Array.isArray(task)
    && typeof task.id === "string" && task.id.length > 0 && typeof task.title === "string"
    && ["open", "done", "dismissed"].includes(task.status)
    && [task.detail, task.source, task.pluginId, task.dueAt, task.dueDate].every((field) => field == null || typeof field === "string")
    && (task.dueAt == null || Number.isFinite(Date.parse(task.dueAt)))
    && (task.dueDate == null || (validDate(task.dueDate) && task.dueAt != null)));
}

export function overdueTaskCount(tasks, now, timeZone) {
  const today = localCalendarDate(now, timeZone);
  return tasks.filter((task) => task.status === "open" && task.dueAt && (validDate(task.dueDate) ? task.dueDate < today : Date.parse(task.dueAt) <= now.getTime())).length;
}
