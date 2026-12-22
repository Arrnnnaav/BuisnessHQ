const originalFetch = globalThis.fetch;
const endpoint = "https://api.resend.com/emails/receiving/";

globalThis.fetch = (input, options) => {
  const url = typeof input === "string" ? input : input?.url;
  if (!url?.startsWith(endpoint)) return originalFetch(input, options);
  const id = url.slice(endpoint.length);
  if (!["synthetic-envelope-other", "synthetic-envelope-owner"].includes(id)) return Promise.resolve(new Response(null, { status: 404 }));
  return Promise.resolve(Response.json({
    id,
    from: "Customer <customer@example.test>",
    to: ["reply@example.test"],
    received_for: [id === "synthetic-envelope-owner" ? "reply@example.test" : "other@example.test"],
    subject: "Synthetic enquiry",
    text: "Please send a quote.",
    message_id: `<${id}@example.test>`,
  }));
};
