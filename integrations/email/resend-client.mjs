export async function sendIntakeAcknowledgment({ apiKey, fromEmail, to, businessName, leadId, fetchImpl = fetch }) {
  if (!apiKey || !/^\S+@\S+\.\S+$/.test(fromEmail ?? "") || !/^\S+@\S+\.\S+$/.test(to ?? "") || !leadId) throw new Error("Email connection is incomplete");
  const response = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json", "Idempotency-Key": `crm-intake/${leadId}` },
    body: JSON.stringify({ from: fromEmail, to: [to], subject: `We received your enquiry${businessName ? ` — ${businessName}` : ""}`, text: `Thank you for contacting ${businessName || "us"}. We received your enquiry and will review it soon.` }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw Object.assign(new Error(`Email provider rejected the acknowledgment (${response.status})`), { code: "email.provider_rejected" });
  const result = await response.json();
  if (!result.id) throw new Error("Email provider did not return a message ID");
  return result.id;
}

export async function getReceivedEmail({ apiKey, emailId, fetchImpl = fetch }) {
  if (!apiKey || !/^[a-zA-Z0-9-]{1,150}$/.test(emailId ?? "")) throw new Error("Invalid received email request");
  const response = await fetchImpl(`https://api.resend.com/emails/receiving/${emailId}`, { headers: { authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error(`Received email lookup failed (${response.status})`);
  return response.json();
}

export function receivedEmailMatchesAddress(event, received, inboundAddress) {
  const address = String(inboundAddress ?? "").trim().toLowerCase();
  const matches = (recipients) => Array.isArray(recipients) && recipients.some((recipient) => typeof recipient === "string" && recipient.trim().toLowerCase() === address);
  if (!address || !matches(event?.data?.to)) return false;
  // The envelope recipient is authoritative when the provider supplies it.
  // A sender can write any visible To header, including another tenant's inbox.
  const envelopeRecipients = received?.received_for;
  return matches(Array.isArray(envelopeRecipients) ? envelopeRecipients : received?.to);
}

export async function sendCustomerReply({ apiKey, fromEmail, message, fetchImpl = fetch }) {
  if (!apiKey || !/^\S+@\S+\.\S+$/.test(fromEmail ?? "") || !message?.reply?.text || !/^\S+@\S+\.\S+$/.test(message.fromEmail ?? "")) throw new Error("Reply connection is incomplete");
  const originalSubject = String(message.subject ?? "").replace(/[\r\n]+/g, " ").trim();
  const subject = /^re:/i.test(originalSubject) ? originalSubject : `Re: ${originalSubject || "Your enquiry"}`;
  const threadingId = /^<[^<>\r\n]{1,290}>$/.test(message.messageId ?? "") ? message.messageId : null;
  const response = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json", "Idempotency-Key": `crm-reply/${message.id}` },
    body: JSON.stringify({ from: fromEmail, to: [message.fromEmail], subject, text: message.reply.text, ...(threadingId ? { headers: { "In-Reply-To": threadingId, References: threadingId } } : {}) }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw Object.assign(new Error(`Email provider rejected the reply (${response.status})`), { code: "email.provider_rejected" });
  const result = await response.json();
  if (!result.id) throw new Error("Email provider did not return a message ID");
  return result.id;
}
