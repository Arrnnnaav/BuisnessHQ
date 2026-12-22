import { followUpWindow, localCalendarDate } from "../../plugins/customer-work/follow-up-date.js";
import { overdueTaskCount } from "../tasks/task-list.js";

export function homeMetrics(leads, tasks, now = new Date(), timeZone) {
  const today = localCalendarDate(now, timeZone);
  const starts = Array.from({ length: 14 }, (_, index) => {
    const date = new Date(`${today}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + index - 13);
    return date.toISOString().slice(0, 10);
  });
  const leadCounts = starts.map(() => 0);
  const taskCounts = starts.map(() => 0);
  const countByDay = (items, key, counts) => {
    for (const item of items) {
      if (!item[key]) continue;
      const instant = new Date(item[key]);
      if (!Number.isFinite(instant.getTime()) || instant > now) continue;
      const index = starts.indexOf(localCalendarDate(instant, timeZone));
      if (index >= 0) counts[index] += 1;
    }
  };
  countByDay(leads, "createdAt", leadCounts);
  countByDay(tasks, "completedAt", taskCounts);
  const count = (values) => ({ previous: values.slice(0, 7).reduce((sum, value) => sum + value, 0), current: values.slice(7).reduce((sum, value) => sum + value, 0) });
  const sources = [...leads.reduce((map, lead) => {
    const source = lead.source || "unknown";
    map.set(source, (map.get(source) ?? 0) + 1);
    return map;
  }, new Map())].sort((left, right) => right[1] - left[1]);
  const shownSources = sources.length > 4
    ? [...sources.slice(0, 4), ["other_sources", sources.slice(4).reduce((sum, [, count]) => sum + count, 0)]]
    : sources;
  return {
    period: {
      current: [starts[7], today],
      previous: [starts[0], starts[6]],
    },
    leads: count(leadCounts),
    completed: count(taskCounts),
    days: leadCounts.slice(7).map((current, index) => ({ day: starts[index + 7], current, previous: leadCounts[index] })),
    sources: shownSources,
    overdue: leads.filter((lead) => !["won", "lost"].includes(lead.status) && followUpWindow(lead.followUpDate || lead.dueAt, now, timeZone) === "overdue").length,
    tasksOverdue: overdueTaskCount(tasks, now, timeZone),
  };
}
