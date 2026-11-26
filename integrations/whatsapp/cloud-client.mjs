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

async function graphJson(url, options, fetchImpl) {
  const response = await fetchImpl(url, { ...options, signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw Object.assign(new Error(`WhatsApp provider rejected the request (${response.status})`), { code: "whatsapp.provider_rejected", status: response.status });
  return response.json();
}

export async function listWhatsAppTemplates({ accessToken, businessAccountId, fetchImpl = fetch }) {
  if (!accessToken || !/^\d{5,30}$/.test(businessAccountId ?? "")) throw new Error("WhatsApp Business Account connection is incomplete");
  const result = await graphJson(`https://graph.facebook.com/v26.0/${businessAccountId}/message_templates?fields=id,name,language,category,status,components&limit=1000`, { headers: { authorization: `Bearer ${accessToken}` } }, fetchImpl);
  return (result.data ?? []).map((template) => ({ id: template.id, name: template.name, language: template.language, category: template.category, status: template.status, parameterCount: (template.components ?? []).filter((component) => component.type === "BODY").flatMap((component) => String(component.text ?? "").match(/{{\d+}}/g) ?? []).length }));
}

export async function sendWhatsAppTemplate({ accessToken, phoneNumberId, message, fetchImpl = fetch }) {
  if (!accessToken || !/^\d{5,30}$/.test(phoneNumberId ?? "") || !/^\+[1-9]\d{7,14}$/.test(message?.phone ?? "") || !message?.template?.name) throw new Error("WhatsApp connection or scheduled message is incomplete");
  const parameters = message.variables.map((text) => ({ type: "text", text }));
  const result = await graphJson(`https://graph.facebook.com/v26.0/${phoneNumberId}/messages`, { method: "POST", headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" }, body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to: message.phone.slice(1), type: "template", template: { name: message.template.name, language: { code: message.template.language }, ...(parameters.length ? { components: [{ type: "body", parameters }] } : {}) } }) }, fetchImpl);
  if (!result.messages?.[0]?.id) throw new Error("WhatsApp provider did not return a message ID");
  return result.messages[0].id;
}
