export async function sendWhatsAppReply({ accessToken, phoneNumberId, message, fetchImpl = fetch }) {
  if (!accessToken || !/^\d{5,30}$/.test(phoneNumberId ?? "") || !/^\d{6,20}$/.test(message?.from ?? "") || !message?.reply?.text || !message.providerMessageId) throw new Error("WhatsApp connection is incomplete");
  const response = await fetchImpl(`https://graph.facebook.com/v26.0/${phoneNumberId}/messages`, {
    method: "POST", headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to: message.from, type: "text", text: { body: message.reply.text }, context: { message_id: message.providerMessageId } }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw Object.assign(new Error(`WhatsApp provider rejected the reply (${response.status})`), { code: "whatsapp.provider_rejected" });
  const result = await response.json();
  if (!result.messages?.[0]?.id) throw new Error("WhatsApp provider did not return a message ID");
  return result.messages[0].id;
}
