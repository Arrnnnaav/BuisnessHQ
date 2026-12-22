import assert from "node:assert/strict";
import test from "node:test";
import { buildSocialContentProposal } from "../core/social/social-content-proposal.mjs";

test("builds network-specific copy from verified profile, catalog and search evidence", () => {
  const tenant = {
    profile: {
      businessName: "Asha Studio",
      city: "Jaipur",
      website: "https://asha.example",
      description: "Practical workplace interiors",
    },
    catalog: [
      {
        id: "svc-1",
        name: "Office interior design",
        description: "Planning and design for functional offices",
        active: true,
        updatedAt: "2026-11-20T00:00:00.000Z",
      },
    ],
    searchConsoleImports: [
      {
        id: "sc-1",
        rows: [
          { query: "office interior designer jaipur", impressions: 120 },
          { query: "unrelated", impressions: 999 },
        ],
      },
    ],
  };
  const result = buildSocialContentProposal(tenant, {
    goal: "awareness",
    destinations: [
      { network: "google_business", destinationId: "accounts/a/locations/l" },
      { network: "linkedin", destinationId: "123" },
    ],
  });
  assert.equal(result.destinations.length, 2);
  assert.notEqual(result.destinations[0].text, result.destinations[1].text);
  assert.equal(result.keywords[0].term, "office interior designer jaipur");
  assert.ok(
    result.keywords.every((item) =>
      result.evidence.some((evidence) => evidence.id === item.evidenceId),
    ),
  );
  assert.match(result.imageBrief, /Asha Studio/);
});

test("refuses missing or unsafe source facts instead of inventing content", () => {
  assert.throws(
    () =>
      buildSocialContentProposal(
        { profile: {}, catalog: [] },
        { destinations: [{ network: "facebook", destinationId: "1" }] },
      ),
    /business profile/,
  );
  assert.throws(
    () =>
      buildSocialContentProposal(
        {
          profile: {
            businessName: "X",
            city: "Jaipur",
            website: "https://x.test",
          },
          catalog: [
            {
              id: "1",
              name: "Best cure",
              description: "Guaranteed results",
              active: true,
            },
          ],
        },
        { destinations: [{ network: "facebook", destinationId: "1" }] },
      ),
    /safe active catalog/,
  );
});
