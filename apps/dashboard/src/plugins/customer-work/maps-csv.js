import { parseCsvRows } from "../../../../../integrations/harvey/import.mjs";

export function parseMapsCsv(contents) {
  const rows = parseCsvRows(contents, { label: "maps CSV", maxRows: 500 });
  if (!rows.length || !("title" in rows[0])) throw new Error("The maps CSV needs a title column and at least one row.");
  return rows.map((row) => {
    if (row.title.length > 200 || (row.phone ?? "").length > 50 || (row.website ?? "").length > 2000 || (row.category ?? "").length + (row.address ?? "").length > 1800) throw new Error("A maps listing has a field that is too long to review.");
    const details = [row.category && `Category: ${row.category}`, row.address && `Address: ${row.address}`].filter(Boolean).join("; ");
    let sourceUrl = "";
    const website = (row.website ?? "").trim();
    // The kit may export a bare domain. Offer HTTPS as a link for the owner to
    // verify; it is not proof the site supports HTTPS or supports the claim.
    const candidate = /^[a-zA-Z0-9.-]+(?::\d+)?(?:[/?#][^\s]*)?$/.test(website) && website.split(/[/?#]/)[0].includes(".") ? `https://${website}` : website;
    try { const url = new URL(candidate); if (url.protocol === "https:" && !url.username && !url.password) sourceUrl = url.href; } catch { /* Owner can supply a source after checking it. */ }
    const placeId = (row.place_id ?? "").trim();
    if (row.title.trim() && /^[A-Za-z0-9_-]{1,512}$/.test(placeId)) {
      const listing = new URL("https://www.google.com/maps/search/");
      listing.searchParams.set("api", "1");
      listing.searchParams.set("query", row.title.trim());
      listing.searchParams.set("query_place_id", placeId);
      if (listing.href.length <= 2000) sourceUrl = listing.href;
    }
    return { name: row.title, phone: row.phone ?? "", email: "", sourceUrl, observation: details ? `Listing says ${details}` : "", observedOn: "" };
  });
}
