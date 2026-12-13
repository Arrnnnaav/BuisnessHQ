export function localAppointmentTime(value, timeZone) {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: timeZone || undefined, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const part = (type) => parts.find((item) => item.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}`;
}

// Sample offsets around the selected day, then keep only instants that round-trip.
export function appointmentChoices(value, timeZone) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return [];
  const wall = Date.parse(`${value}:00Z`);
  if (!Number.isFinite(wall) || new Date(wall).toISOString().slice(0, 16) !== value) return [];
  const offsets = new Set();
  for (let hours = -48; hours <= 48; hours += 6) {
    const instant = wall + hours * 3_600_000;
    const local = localAppointmentTime(instant, timeZone);
    offsets.add((Date.parse(`${local}:00Z`) - instant) / 60_000);
  }
  return [...offsets].map((offset) => new Date(wall - offset * 60_000).toISOString()).filter((instant) => localAppointmentTime(instant, timeZone) === value).sort();
}

export function appointmentInstant(value, original, choice, timeZone) {
  const options = appointmentChoices(value, timeZone);
  if (!options.length) throw new Error("This time does not exist in the selected time zone. Choose another time.");
  if (choice && options.includes(choice)) return choice;
  if (!choice && original && value === localAppointmentTime(original, timeZone)) return original;
  if (options.length > 1) throw new Error("This time occurs twice. Choose which occurrence you mean.");
  return options[0];
}
