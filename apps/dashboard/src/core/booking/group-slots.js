export function groupSlotsByDay(slots, timeZone) {
  const dayLabel = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric", timeZone });
  const groups = [];
  for (const slot of [...slots].sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt))) {
    const day = dayLabel.format(new Date(slot.startAt));
    if (groups.at(-1)?.day === day) groups.at(-1).slots.push(slot);
    else groups.push({ day, slots: [slot] });
  }
  return groups;
}
