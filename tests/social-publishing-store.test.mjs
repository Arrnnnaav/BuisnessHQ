import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { SocialPublishingStore } from "../core/social/social-publishing-store.mjs";

const owner = "social-owner";
const destination = (network, text, extra = {}) => ({
  network,
  destinationId: `${network}-page`,
  text,
  ...extra,
});
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "bos-social-"));
  const stateFile = join(root, "social.json");
  const store = new SocialPublishingStore({ stateFile });
  await store.load();
  return { root, stateFile, store };
}

test("freezes exact network content, evidence, keywords and media on approval", async () => {
  const { root, store } = await fixture();
  try {
    const draft = await store.createDraft(owner, {
      title: "Jaipur design week",
      goal: "awareness",
      evidence: [
        {
          source: "catalog",
          id: "service-1",
          excerpt: "Verified design service",
        },
        {
          source: "search-console",
          id: "sc-1",
          excerpt: "Owner-imported query evidence",
        },
      ],
      keywords: [
        {
          term: "interior designer jaipur",
          source: "search-console",
          evidenceId: "sc-1",
        },
      ],
      media: {
        kind: "uploaded",
        assetId: "asset-1",
        sha256: "a".repeat(64),
        mimeType: "image/jpeg",
        altText: "A finished Jaipur office interior",
      },
      destinations: [
        destination("facebook", "A verified update."),
        destination("instagram", "A verified update. #Jaipur"),
      ],
    });
    const approved = await store.approve(owner, draft.id, {
      expectedRevision: 1,
      expectedContentHash: draft.contentHash,
      approver: "owner",
    });
    assert.equal(approved.status, "approved");
    await assert.rejects(
      () => store.revise(owner, draft.id, { ...draft, title: "Changed" }),
      /approved/,
    );
    await assert.rejects(
      () => store.deleteDraft(owner, draft.id),
      /audit trail/,
    );
    assert.equal(approved.approvedContentHash, draft.contentHash);
    assert.equal(approved.revisions[0].media.sha256, "a".repeat(64));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("validates provider-specific content and requires media for Instagram", async () => {
  const { root, store } = await fixture();
  try {
    const base = {
      title: "Post",
      goal: "awareness",
      evidence: [{ source: "profile", id: "p1", excerpt: "Verified" }],
      keywords: [],
      media: { kind: "none" },
    };
    await assert.rejects(
      () =>
        store.createDraft(owner, {
          ...base,
          destinations: [destination("instagram", "Caption")],
        }),
      /Instagram requires/,
    );
    await assert.rejects(
      () =>
        store.createDraft(owner, {
          ...base,
          destinations: [
            destination("google_business", "Best guaranteed results"),
          ],
        }),
      /unsupported promotional claim/,
    );
    await assert.rejects(
      () =>
        store.createDraft(owner, {
          ...base,
          destinations: [destination("linkedin", "x".repeat(3001))],
        }),
      /LinkedIn text/,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("claims each approved destination once and marks uncertain provider outcomes", async () => {
  let now = "2026-11-27T10:00:00.000Z";
  const root = await mkdtemp(join(tmpdir(), "bos-social-"));
  try {
    const store = new SocialPublishingStore({
      stateFile: join(root, "social.json"),
      clock: () => now,
    });
    await store.load();
    await store.configure(owner, { enabled: true, timezone: "Asia/Kolkata" });
    const draft = await store.createDraft(owner, {
      title: "Update",
      goal: "awareness",
      evidence: [{ source: "profile", id: "p1", excerpt: "Verified" }],
      keywords: [],
      media: { kind: "none" },
      destinations: [
        destination("facebook", "Verified update"),
        destination("linkedin", "Verified update"),
      ],
    });
    await store.approve(owner, draft.id, {
      expectedRevision: 1,
      expectedContentHash: draft.contentHash,
      approver: "owner",
    });
    await store.schedule(owner, draft.id, {
      publishAt: "2026-11-28T10:00:00.000Z",
    });
    assert.deepEqual(
      await store.claimDue(owner, { now: "2026-11-28T09:59:59.000Z" }),
      [],
    );
    const claims = await store.claimDue(owner, {
      now: "2026-11-28T10:00:01.000Z",
    });
    assert.equal(claims.length, 2);
    assert.deepEqual(
      await store.claimDue(owner, { now: "2026-11-28T10:00:02.000Z" }),
      [],
    );
    now = "2026-11-28T10:00:03.000Z";
    await store.markSubmitted(
      owner,
      claims[0].jobId,
      claims[0].claimToken,
      "provider-1",
    );
    await store.markAttemptUnknown(
      owner,
      claims[1].jobId,
      claims[1].claimToken,
      "Network timeout after submission",
    );
    assert.deepEqual(
      store
        .list(owner)[0]
        .jobs.map((item) => item.status)
        .sort(),
      ["submitted", "unknown"],
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
