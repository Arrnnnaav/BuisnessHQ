const unsafe = /\b(guarantee[ds]?|100%|best|#1|cure[ds]?|risk[- ]free)\b/i;
const networks = new Set([
  "google_business",
  "facebook",
  "instagram",
  "linkedin",
]);
const clean = (value, maximum) =>
  String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maximum);

export function buildSocialContentProposal(tenant, input = {}) {
  const profile = tenant?.profile ?? {};
  const businessName = clean(profile.businessName, 200),
    city = clean(profile.city, 100),
    website = clean(profile.website, 1000);
  if (!businessName || !city || !/^https:\/\//i.test(website))
    throw new Error(
      "Complete the business profile with name, city and HTTPS website first",
    );
  if (
    !Array.isArray(input.destinations) ||
    !input.destinations.length ||
    input.destinations.some(
      (item) =>
        !networks.has(item?.network) ||
        !String(item.destinationId ?? "").trim(),
    )
  )
    throw new Error("Choose valid social destinations first");
  const service = (tenant.catalog ?? []).find(
    (item) =>
      item.active !== false &&
      item.id &&
      clean(item.name, 200) &&
      clean(item.description, 700).length >= 20 &&
      !unsafe.test(`${item.name} ${item.description}`),
  );
  if (!service)
    throw new Error(
      "Add a safe active catalog item with a useful description first",
    );
  const evidence = [
    {
      source: "business-profile",
      id: "profile:identity",
      excerpt: `${businessName} · ${city} · ${website}`,
    },
    {
      source: "catalog",
      id: `catalog:${service.id}`,
      excerpt: `${clean(service.name, 200)}: ${clean(service.description, 700)}`,
    },
  ];
  const tokens = `${service.name} ${city}`
    .toLowerCase()
    .split(/\W+/)
    .filter((token) => token.length >= 4);
  const snapshot = tenant.searchConsoleImports?.[0];
  const rows = (snapshot?.rows ?? [])
    .map((row, index) => ({
      query: clean(row.query ?? row.keys?.[0], 100),
      impressions: Number(row.impressions ?? 0),
      index,
    }))
    .filter(
      (row) =>
        row.query &&
        Number.isFinite(row.impressions) &&
        row.impressions > 0 &&
        tokens.some((token) => row.query.toLowerCase().includes(token)),
    )
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 5);
  const keywords = rows.map((row) => {
    const evidenceId = `search-console:${snapshot.id}:${row.index}`;
    evidence.push({
      source: "search-console",
      id: evidenceId,
      excerpt: `${row.query} · ${row.impressions} impressions in owner-imported snapshot ${snapshot.id}`,
    });
    return { term: row.query, source: "search-console", evidenceId };
  });
  const name = clean(service.name, 200),
    description = clean(service.description, 700);
  const base = `${businessName} provides ${name} in ${city}. ${description}`;
  const hashtag = keywords
    .slice(0, 3)
    .map((item) => `#${item.term.replace(/[^a-z0-9]+/gi, "")}`)
    .filter((item) => item.length > 1)
    .join(" ");
  const copy = {
    google_business: `${base} Learn more: ${website}`,
    facebook: `${base}\n\nExplore the details: ${website}`,
    instagram: `${base}\n\n${hashtag}`.trim(),
    linkedin: `${businessName}: ${name} for businesses in ${city}.\n\n${description}\n\nMore information: ${website}`,
  };
  return {
    title: `${name} · ${city}`,
    goal: clean(input.goal || "awareness", 100),
    evidence,
    keywords,
    imageBrief: `Create an accurate, professional image for ${businessName} showing ${name} in a ${city}-appropriate business setting. Do not add text, logos, prices, awards, people, or claims not present in the verified evidence.`,
    media: { kind: "none" },
    destinations: input.destinations.map((item) => ({
      network: item.network,
      destinationId: String(item.destinationId).trim(),
      text: copy[item.network],
      ctaUrl: item.network === "google_business" ? website : "",
      postType: "standard",
    })),
  };
}
