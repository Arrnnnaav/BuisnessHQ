import { renderSVG } from "uqr";

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

// The standard UPI payment link every Indian payment app understands.
export function upiLink({ upiId, name, amountMinor, reference }) {
  const amount = `${Math.floor(amountMinor / 100)}.${String(amountMinor % 100).padStart(2, "0")}`;
  return `upi://pay?pa=${encodeURIComponent(upiId).replace("%40", "@")}&pn=${encodeURIComponent(name)}&am=${amount}&cu=INR&tn=${encodeURIComponent(reference)}`;
}

// Printed only while rupees are still owed and the owner has saved a UPI ID. BusinessOS is
// never told about the payment, so the owner records it after checking their bank.
export function upiPayBlock({ profile, currency, amountMinor, reference }) {
  if (!profile?.upiId || currency !== "INR" || !Number.isSafeInteger(amountMinor) || amountMinor <= 0) return "";
  const name = profile.legalName || profile.businessName || profile.upiId;
  const svg = renderSVG(upiLink({ upiId: profile.upiId, name, amountMinor, reference }), { ecc: "M", border: 4 });
  return `<section style="break-inside:avoid;margin:1.5rem 0"><div style="width:170px" role="img" aria-label="UPI payment QR code">${svg}</div><p><strong>Scan to pay ₹${(amountMinor / 100).toFixed(2)} by UPI</strong><br>${escapeHtml(name)} · ${escapeHtml(profile.upiId)}</p></section>`;
}
