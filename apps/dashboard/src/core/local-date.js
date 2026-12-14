// Today's calendar date on this computer (YYYY-MM-DD), optionally shifted by whole days.
// Never toISOString(): that is the UTC date, which is yesterday in India before 05:30.
export const localDate = (offset = 0) => { const date = new Date(); date.setDate(date.getDate() + offset); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; };
