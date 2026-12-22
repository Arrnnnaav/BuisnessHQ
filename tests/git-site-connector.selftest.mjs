import assert from "node:assert/strict";
import { inspect } from "node:util";
import { GitSiteConnector, globMatches, parseManifest, assertInManifest } from "../integrations/git-site/connector.mjs";
import { assertSiteConnector, resolveSiteConnector, siteConnectionSummaries, SITE_CONNECTOR_METHODS } from "../core/integrations/site-connector.mjs";
import { WordPressStagingConnector } from "../integrations/wordpress/connector.mjs";
import { FakeGitHub, MANIFEST, siteFiles } from "./fixtures/fake-github.mjs";

// The git-site connector against an in-memory GitHub (tests/fixtures/fake-github.mjs).
// Everything the connector sends is recorded, so the safety rules are asserted on the
// actual requests: manifest-only paths, bos/ branches only, no force push, token hidden.

const TOKEN = "ghp_test_TOKEN_123";
const make = (files = siteFiles()) => { const github = new FakeGitHub({ token: TOKEN, files }); return { github, connector: new GitSiteConnector({ owner: "acme", repo: "site", token: TOKEN, defaultBranch: "main", siteUrl: "https://example.com", fetchImpl: github.fetch }) }; };
const rejectsCode = async (promise, code) => { await assert.rejects(promise, (error) => { assert.equal(error.code, code, `expected ${code}, got ${error.code}: ${error.message}`); return true; }); };

// ---- glob + manifest --------------------------------------------------------------------
assert.equal(globMatches("content/schema/*.json", "content/schema/org.json"), true);
assert.equal(globMatches("content/schema/*.json", "content/schema/sub/org.json"), false, "* never crosses /");
assert.equal(globMatches("content/schema/*.json", "content/schema/org.txt"), false);
assert.equal(globMatches("public/llms.txt", "public/llms.txt"), true);
assert.throws(() => parseManifest({ version: 1, editable: [{ path: "content/*/x.json", type: "jsonld" }] }), /last segment/);
assert.throws(() => parseManifest({ version: 2, editable: [] }), /version 1/);
assert.throws(() => assertInManifest(MANIFEST, { path: "app/page.tsx", type: "meta" }), (error) => error.code === "site.file.outside_manifest");
assert.throws(() => assertInManifest(MANIFEST, { path: "content/schema/../../app/page.tsx", type: "jsonld" }), (error) => error.code === "site.file.outside_manifest");
assert.throws(() => assertInManifest(MANIFEST, { path: "/content/seo/routes.json", type: "meta" }), (error) => error.code === "site.file.outside_manifest");
assert.throws(() => assertInManifest(MANIFEST, { path: "content/seo/routes.json", type: "jsonld" }), (error) => error.code === "site.file.outside_manifest", "type must match the manifest entry");
assert.throws(() => assertInManifest({ ...MANIFEST, editable: [...MANIFEST.editable, { path: "seo.manifest.json", type: "meta" }] }, { path: "seo.manifest.json", type: "meta" }), (error) => error.code === "site.file.outside_manifest", "the manifest itself is never editable");

// ---- interface ---------------------------------------------------------------------------
{
  const { connector } = make();
  assert.equal(assertSiteConnector(connector), connector);
  for (const name of [...SITE_CONNECTOR_METHODS, "publish"]) assert.equal(typeof connector[name], "function", name);
  assertSiteConnector(new WordPressStagingConnector({ siteUrl: "https://staging.example" }));
  assert.throws(() => assertSiteConnector({ health() {} }), /missing/);
  await assert.rejects(new WordPressStagingConnector({ siteUrl: "https://100.100.100.100", username: "owner", applicationPassword: "secret" }).health(), { code: "hostname_unsafe" }, "a private-network staging target must be blocked before credentials are sent");
  await assert.rejects(new WordPressStagingConnector({ siteUrl: "https://staging.example", fetchImpl: async () => new Response(null, { status: 302, headers: { location: "https://127.0.0.1/" } }) }).health(), /does not follow redirects/);
  await assert.rejects(new WordPressStagingConnector({ siteUrl: "https://staging.example", fetchImpl: async () => new Response(JSON.stringify({ payload: "x".repeat(1_000_001) })) }).health(), { code: "response_too_large" });
}

// ---- resolveSiteConnector ----------------------------------------------------------------
{
  const store = new Map();
  const vault = { get: (owner, provider) => store.get(`${owner}:${provider}`) ?? null };
  assert.equal(resolveSiteConnector({ userId: "u1", vault }), null);
  store.set("u1:wordpress_staging", JSON.stringify({ siteUrl: "https://staging.example", username: "bos", applicationPassword: "pw" }));
  assert.ok(resolveSiteConnector({ userId: "u1", vault }) instanceof WordPressStagingConnector);
  store.set("u1:git_site", JSON.stringify({ owner: "acme", repo: "site", token: TOKEN, defaultBranch: "main", siteUrl: "https://example.com" }));
  const resolved = resolveSiteConnector({ tenantId: "u1", vault });
  assert.ok(resolved instanceof GitSiteConnector, "git_site wins when both are configured");
  assert.ok(resolveSiteConnector({ userId: "u1", vault, prefer: "wordpress_staging" }) instanceof WordPressStagingConnector);
}

// ---- token hygiene -----------------------------------------------------------------------
{
  const { connector } = make();
  assert.equal(JSON.stringify(connector).includes(TOKEN), false, "JSON never carries the token");
  assert.equal(inspect(connector).includes(TOKEN), false, "console.log never shows the token");
  const bad = new GitSiteConnector({ owner: "acme", repo: "site", token: "ghp_wrong_SECRET", fetchImpl: new FakeGitHub({ token: TOKEN, files: siteFiles() }).fetch });
  await assert.rejects(bad.health(), (error) => { assert.equal(error.code, "site.github.unauthorized"); assert.equal(error.message.includes("ghp_wrong_SECRET"), false, "an echoed token is redacted"); return true; });
}

// ---- health ------------------------------------------------------------------------------
{
  const { github, connector } = make();
  const health = await connector.health();
  assert.equal(health.ok, true); assert.equal(health.manifestPresent, true); assert.equal(health.editable.length, 5); assert.equal(health.canPush, true);
  const call = github.calls[0];
  assert.equal(call.headers.authorization, `Bearer ${TOKEN}`); assert.equal(call.headers["x-github-api-version"], "2022-11-28");
  const files = siteFiles(); delete files["seo.manifest.json"];
  const missing = await make(files).connector.health();
  assert.equal(missing.ok, false); assert.equal(missing.manifestError.code, "site.manifest.missing");
}

// ---- snapshot ----------------------------------------------------------------------------
{
  const { github, connector } = make();
  const single = await connector.snapshot("content/seo/routes.json");
  assert.equal(single.exists, true); assert.equal(JSON.parse(single.content)["/"].title, "Acme — printing"); assert.ok(single.sha); assert.equal(single.commitSha, github.refs.get("heads/main"));
  const many = await connector.snapshot(["public/llms.txt", "content/schema/organization.json"]);
  assert.equal(many.files[0].exists, false); assert.equal(many.files[0].content, null); assert.equal(many.files[1].exists, true);
  assert.equal(github.writes().length, 0, "snapshot reads only");
}

// ---- createDraft: manifest enforcement happens before any write ----------------------------
{
  const { github, connector } = make();
  await rejectsCode(connector.createDraft({ tenantId: "t1", experimentId: "exp-1", changes: [{ path: "app/page.tsx", type: "meta", content: "x" }] }), "site.file.outside_manifest");
  await rejectsCode(connector.createDraft({ tenantId: "t1", experimentId: "exp-1", changes: [{ path: "public/llms.txt", type: "llms_txt", content: "# Acme\n" }, { path: "seo.manifest.json", type: "meta", content: "{}" }] }), "site.file.outside_manifest");
  await rejectsCode(connector.createDraft({ tenantId: "t1", experimentId: "exp-1", changes: [{ path: "content/schema/nested/x.json", type: "jsonld", content: {} }] }), "site.file.outside_manifest");
  await rejectsCode(connector.createDraft({ tenantId: "t1", experimentId: "exp-1", changes: [{ path: "public/llms.txt", type: "llms_txt", content: null }] }), "site.draft.invalid");
  await rejectsCode(connector.createDraft({ tenantId: "t1", experimentId: "../main", changes: [{ path: "public/llms.txt", type: "llms_txt", content: "# A\n" }] }), "site.draft.invalid");
  assert.equal(github.writes().length, 0, "a rejected draft writes nothing to GitHub");
}

// ---- full draft lifecycle ------------------------------------------------------------------
{
  const { github, connector } = make();
  const mainBefore = github.refs.get("heads/main");
  const llms = "# Acme\n\n> Printing for small businesses.\n";
  const org = { "@context": "https://schema.org", "@type": "Organization", name: "Acme", url: "https://example.com", sameAs: ["https://www.linkedin.com/company/acme"] };
  const draft = await connector.createDraft({ tenantId: "t1", experimentId: "exp-1", title: "Add llms.txt", changes: [{ path: "public/llms.txt", type: "llms_txt", content: llms }, { path: "content/schema/organization.json", type: "jsonld", content: org }] });
  assert.equal(draft.branch, "bos/exp-1"); assert.equal(draft.id, 1); assert.equal(draft.managed, true);
  assert.equal(github.refs.get("heads/main"), mainBefore, "createDraft never touches the default branch");
  assert.equal(github.calls.filter((call) => call.method === "POST" && call.path.endsWith("/git/commits")).length, 1, "exactly one commit");
  assert.deepEqual(github.pulls.get(1).labels, ["businessos"]);
  assert.equal(github.filesAt("bos/exp-1")["public/llms.txt"], llms);
  assert.deepEqual(JSON.parse(github.filesAt("bos/exp-1")["content/schema/organization.json"]), org);
  assert.equal(draft.snapshot.files.find((file) => file.path === "public/llms.txt").exists, false, "snapshot records that llms.txt did not exist");
  await rejectsCode(connector.createDraft({ tenantId: "t1", experimentId: "exp-1", changes: [{ path: "public/llms.txt", type: "llms_txt", content: llms }] }), "site.git.branch_exists");

  // getDraft: no deployment, no status, no comment -> preview null.
  let fetched = await connector.getDraft(1);
  assert.equal(fetched.state, "open"); assert.equal(fetched.previewUrl, null); assert.equal(fetched.experimentId, "exp-1"); assert.equal(fetched.tenantId, "t1");
  assert.deepEqual(fetched.files.map((file) => file.path).sort(), ["content/schema/organization.json", "public/llms.txt"]);
  // Bot comment fallback.
  const headDate = Date.parse(github.commits.get(fetched.headSha).date);
  github.comments.set(1, [{ user: { type: "Bot" }, updated_at: new Date(headDate - 1000).toISOString(), body: "Preview: https://stale.vercel.app" }]);
  assert.equal((await connector.getDraft(1)).previewUrl, null, "a bot comment older than the head commit is ignored");
  github.comments.set(1, [{ user: { type: "Bot" }, updated_at: new Date(headDate + 1000).toISOString(), body: "Preview: [Visit](https://site-git-bos-exp-1-acme.vercel.app)" }]);
  assert.equal((await connector.getDraft(1)).previewUrl, "https://site-git-bos-exp-1-acme.vercel.app");
  // Commit status beats the comment.
  github.commitStatuses.set(fetched.headSha, [{ state: "success", context: "Vercel", target_url: "https://from-status.vercel.app" }]);
  assert.equal((await connector.getDraft(1)).previewUrl, "https://from-status.vercel.app");
  // Deployment status beats both.
  github.deployments.push({ id: 7, sha: fetched.headSha }); github.deploymentStatuses.set(7, [{ state: "success", environment_url: "https://preview.example.workers.dev" }]);
  fetched = await connector.getDraft(1);
  assert.equal(fetched.previewUrl, "https://preview.example.workers.dev"); assert.equal(fetched.previewSource, "deployment");

  // updateOwnedDraft: a new commit on the same branch, fast-forward, never forced.
  await rejectsCode(connector.updateOwnedDraft(1, [{ path: "app/page.tsx", type: "meta", content: "x" }]), "site.file.outside_manifest");
  const updated = await connector.updateOwnedDraft(1, [{ path: "public/llms.txt", type: "llms_txt", content: `${llms}\n## Pages\n` }]);
  assert.equal(updated.previousHeadSha, fetched.headSha); assert.notEqual(updated.headSha, fetched.headSha);
  assert.equal(github.filesAt("bos/exp-1")["public/llms.txt"], `${llms}\n## Pages\n`);
  assert.equal((await connector.getDraft(1)).previewUrl, null, "a new head sha has no preview yet");

  // publish: the approved head sha is pinned.
  await rejectsCode(connector.publish(1, { expectedHeadSha: fetched.headSha }), "site.publish.head_changed");
  // A file outside the manifest pushed straight to the branch blocks publish.
  github.pushDirect("bos/exp-1", { "app/page.tsx": "hacked" });
  const sneaky = (await connector.getDraft(1)).headSha;
  await rejectsCode(connector.publish(1, { expectedHeadSha: sneaky }), "site.file.outside_manifest");
  assert.equal(github.refs.get("heads/main"), mainBefore, "a refused publish leaves main untouched");
  // Clean state again: roll back that stray commit by updating the file back through the fake.
  github.pushDirect("bos/exp-1", { "app/page.tsx": siteFiles()["app/page.tsx"] });
  const approvedHead = (await connector.getDraft(1)).headSha;
  const published = await connector.publish(1, { expectedHeadSha: approvedHead });
  assert.equal(published.merged, true); assert.equal(github.pulls.get(1).mergeMethod, "squash");
  assert.equal(github.mainFiles()["public/llms.txt"], `${llms}\n## Pages\n`);
  assert.equal(github.refs.has("heads/bos/exp-1"), false, "the bos/ branch is deleted after merge");
  assert.equal((await connector.getDraft(1)).state, "merged");

  // rollback after publish: a revert PR restoring the snapshot, never merged.
  await rejectsCode(connector.rollbackOwnedDraft(1), "site.rollback.snapshot_missing");
  const mainAfterPublish = github.refs.get("heads/main");
  const reverted = await connector.rollbackOwnedDraft(1, draft.snapshot);
  assert.equal(reverted.action, "revert_pr_opened"); assert.ok(reverted.revert.branch.startsWith("bos/exp-1-revert-"));
  assert.equal(github.refs.get("heads/main"), mainAfterPublish, "the revert is a PR, not a merge");
  const revertFiles = github.filesAt(reverted.revert.branch);
  assert.equal("public/llms.txt" in revertFiles, false, "a file that did not exist is removed by the revert");
  assert.equal(revertFiles["content/schema/organization.json"], siteFiles()["content/schema/organization.json"]);
  assert.deepEqual(github.pulls.get(reverted.revert.id).labels, ["businessos"]);

  // Safety over every request in this lifecycle.
  const refWrites = github.writes().filter((call) => call.path.includes("/git/refs"));
  assert.ok(refWrites.length > 0);
  for (const call of refWrites) {
    const target = call.body?.ref ?? call.path; assert.match(target, /heads\/bos\//, `ref write outside bos/: ${call.method} ${target}`);
    if (call.method === "PATCH") assert.equal(call.body.force, false, "never force push");
  }
  assert.equal(github.calls.some((call) => call.unexpected), false, "no unexpected GitHub routes");
  assert.equal(github.calls.every((call) => call.headers["x-github-api-version"] === "2022-11-28"), true);
}

// ---- rollback of an open draft, and ownership ---------------------------------------------
{
  const { github, connector } = make();
  await connector.createDraft({ tenantId: "t1", experimentId: "exp-2", changes: [{ path: "public/llms.txt", type: "llms_txt", content: "# Acme\n" }] });
  const rolled = await connector.rollbackOwnedDraft(1);
  assert.equal(rolled.action, "closed"); assert.equal(github.pulls.get(1).state, "closed"); assert.equal(github.refs.has("heads/bos/exp-2"), false);
  assert.equal((await connector.rollbackOwnedDraft(1)).action, "already_closed");
  await rejectsCode(connector.updateOwnedDraft(1, [{ path: "public/llms.txt", type: "llms_txt", content: "# B\n" }]), "site.draft.closed");

  // A human's PR (not bos/, not labelled) is never touched.
  github.refs.set("heads/feature/x", github.refs.get("heads/main"));
  github.pulls.set(9, { number: 9, title: "Human PR", body: "", state: "open", merged: false, head: { ref: "feature/x", sha: github.refs.get("heads/main"), repo: { full_name: "acme/site" } }, base: { ref: "main" }, baseSha: github.refs.get("heads/main"), labels: ["businessos"] });
  const before = github.writes().length;
  await rejectsCode(connector.getDraft(9), "site.git.branch_not_owned");
  await rejectsCode(connector.publish(9), "site.git.branch_not_owned");
  await rejectsCode(connector.rollbackOwnedDraft(9), "site.git.branch_not_owned");
  await rejectsCode(connector.updateOwnedDraft(9, [{ path: "public/llms.txt", type: "llms_txt", content: "# x\n" }]), "site.git.branch_not_owned");
  assert.equal(github.writes().length, before, "no write reaches a PR BusinessOS does not own");
  assert.throws(() => connector.assertOwnedBranch("main"), (error) => error.code === "site.git.branch_not_owned");
}

const siteVault = { get: (ownerId, provider) => ({
  "owner-a:git_site": JSON.stringify({ owner: "acme", repo: "site", defaultBranch: "main", siteUrl: "https://acme.test", token: TOKEN }),
  "owner-a:wordpress_staging": JSON.stringify({ siteUrl: "https://staging.acme.test", username: "editor", applicationPassword: "private-password" }),
})[`${ownerId}:${provider}`] ?? null };
const summaries = siteConnectionSummaries(siteVault, "owner-a");
assert.equal(summaries.length, 2);
assert.equal(summaries[0].repo, "site");
assert.equal(summaries[1].siteUrl, "https://staging.acme.test");
assert.equal(JSON.stringify(summaries).includes(TOKEN), false);
assert.equal(JSON.stringify(summaries).includes("private-password"), false);
assert.deepEqual(siteConnectionSummaries(siteVault, "owner-b"), [], "site export is owner scoped");

console.log("Git-site connector self-test passed (manifest enforcement, bos/ branches, one-commit drafts, preview discovery, pinned squash-merge, revert PRs, token hygiene, safe summaries)");
