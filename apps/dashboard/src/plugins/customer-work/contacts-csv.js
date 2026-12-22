const columns = [["name", "Name"], ["company", "Company"], ["email", "Email"], ["phone", "Phone"], ["notes", "Notes"]];
import { localCalendarDate } from "./follow-up-date.js";

// Prefix potentially executable spreadsheet cells before CSV quoting. The
// apostrophe is intentionally part of the export, not of the saved contact.
const cell = (value) => {
  let text = String(value ?? "");
  if (/^[\s\p{Cc}]*[=+\-@]/u.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
};

function csv(rows) {
  rows = rows.map((row) => row.map(cell));
  return `\uFEFF${rows.map((row) => row.join(",")).join("\r\n")}\r\n`;
}

export function contactsCsv(contacts) {
  return csv([columns.map(([, label]) => label), ...contacts.map((contact) => columns.map(([key]) => contact[key]))]);
}

export function leadsCsv(leads, contacts, timeZone) {
  const people = new Map(contacts.map((contact) => [contact.id, contact]));
  const headers = ["Lead", "Stage", "Contact", "Company", "Email", "Phone", "Follow-up date", "Source", "Source details", "Lead details", "Research source", "Research checked", "Research observation"];
  return csv([headers, ...leads.map((lead) => {
    const contact = people.get(lead.contactId) ?? {};
    return [lead.title, lead.status, contact.name, contact.company, contact.email, contact.phone, lead.followUpDate || localCalendarDate(lead.dueAt, timeZone), lead.source, lead.sourceDetail, lead.detail, lead.research?.sourceUrl, lead.research?.observedOn, lead.research?.observation];
  })]);
}
