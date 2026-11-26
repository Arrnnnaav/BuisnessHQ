const MODELS = new Set(["jev-1.13.0", "jev-1.14.0"]);
const FIT = ["No clear match to the business's listed services", "Possible match, but the requested service is unclear", "Clearly asks for a listed service"];
const INTENT = ["No stated project or buying need", "Mentions a possible project without a concrete request", "Describes a concrete need or requested work"];

export async function rankLeadsWithJev({ apiKey, business, leads, model = "jev-1.13.0", fetchImpl = fetch }) {
  if (!apiKey) throw Object.assign(new Error("Add your TypeSafe API key in Connections first"), { status: 409 });
  if (!MODELS.has(model)) throw new Error("Choose a supported Jev model");
  if (!Array.isArray(leads) || !leads.length || leads.length > 20) throw new Error("Choose 1 to 20 open leads");
  const state = {
    business: { industry: String(business?.industry ?? "").slice(0, 100), services: (business?.services ?? []).slice(0, 20).map((item) => String(item).slice(0, 100)) },
    leads: leads.map((lead) => ({ title: String(lead.title ?? "").slice(0, 200), detail: String(lead.detail ?? "").slice(0, 1000) })),
  };
  const questions = {};
  state.leads.forEach((_, index) => {
    questions[`fit_${index}`] = { type: "score", instructions: `How closely does leads[${index}] match a service explicitly listed in business.services? Use only the supplied facts.`, criteria: FIT };
    questions[`intent_${index}`] = { type: "score", instructions: `How concrete is the buying need stated in leads[${index}]? Do not infer needs absent from its text.`, criteria: INTENT };
  });
  const response = await fetchImpl("https://api.typesafe.ai/v1/systemone", { method: "POST", headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" }, body: JSON.stringify({ model, state, questions }), signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw Object.assign(new Error(response.status === 401 ? "TypeSafe rejected the API key. Check it in Connections." : `TypeSafe ranking failed (${response.status}). Try again later.`), { status: 502 });
  const data = await response.json();
  const ranked = leads.map((lead, index) => {
    const fit = data.answers?.[`fit_${index}`]; const intent = data.answers?.[`intent_${index}`];
    if (![fit, intent].every((answer) => answer?.type === "score" && Number.isFinite(answer.score) && answer.score >= 0 && answer.score <= 2 && Number.isFinite(answer.confidence) && answer.confidence >= 0 && answer.confidence <= 1)) throw Object.assign(new Error("TypeSafe returned an incomplete ranking"), { status: 502 });
    return { id: lead.id, title: lead.title, status: lead.status, fit: fit.score, intent: intent.score, confidence: Math.min(fit.confidence, intent.confidence), priority: (fit.score + intent.score) / 4 };
  }).sort((a, b) => b.priority - a.priority || String(a.id).localeCompare(String(b.id)));
  return { model: data.model, ranked, evaluated: ranked.length, inputTokens: data.usage?.input_tokens ?? null };
}
