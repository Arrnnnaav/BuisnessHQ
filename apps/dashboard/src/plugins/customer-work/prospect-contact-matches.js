const text = (value) => typeof value === "string" ? value.trim().replace(/\s+/g, " ").toLocaleLowerCase() : "";
const digits = (value) => typeof value === "string" ? value.replace(/\D/g, "") : "";

// Suggestions are not proof of identity and never select a contact automatically.
export function matchingProspectContacts(prospect, contacts) {
  const name = text(prospect.name), email = text(prospect.email), phone = digits(prospect.phone);
  if (!name && !email && phone.length < 7) return [];
  return contacts.filter((contact) => typeof contact?.id === "string" && (
    (name && (text(contact.name) === name || text(contact.company) === name)) ||
    (email && text(contact.email) === email) ||
    (phone.length >= 7 && digits(contact.phone) === phone)
  )).slice(0, 10);
}
