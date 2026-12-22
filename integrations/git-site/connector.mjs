// Git-site connector (spec R7, docs/superpowers/specs/2026-09-25-git-site-connector-design.md).
//
// Talks to the GitHub REST API with a per-tenant fine-grained PAT. Safety rules enforced here,
// independent of the policy engine:
// - Only paths declared in seo.manifest.json on the default branch are written. The manifest
//   is never taken from the caller. Anything else throws `site.file.outside_manifest`.
// - Only branches under `bos/` are created, updated or deleted. The default branch is only
//   ever changed through a squash-merge of a BusinessOS-owned PR (publish).
// - No force push: ref updates always send force: false.
// - The token is kept in a private field and never appears in errors, logs or JSON.

export const MANIFEST_PATH = "seo.manifest.json";
export const BRANCH_PREFIX = "bos/";
export const PR_LABEL = "businessos";
const API_VERSION = "2022-11-28";
const PREVIEW_HOST = /https:\/\/[^\s)"'<>\]]+\.(?:vercel\.app|pages\.dev|workers\.dev|netlify\.app)[^\s)"'<>\]]*/i;

export class SiteConnectorError extends Error {
  constructor(code, message, { status } = {}) { super(message); this.name = "SiteConnectorError"; this.code = code; if (status) this.status = status; }
}

const fail = (code, message, extra) => { throw new SiteConnectorError(code, message, extra); };
const encodePath = (path) => path.split("/").map(encodeURIComponent).join("/");
const serialize = (content) => typeof content === "string" ? content : `${JSON.stringify(content, null, 2)}\n`;
const decodeBase64 = (value) => Buffer.from(String(value ?? "").replace(/\s+/g, ""), "base64").toString("utf8");
const marker = ({ tenantId, experimentId }) => `<!-- businessos:experiment=${experimentId} tenant=${tenantId} -->`;
const markerOf = (body) => { const found = String(body ?? "").match(/<!-- businessos:experiment=([^\s]+) tenant=([^\s]+) -->/); return found ? { experimentId: found[1], tenantId: found[2] } : { experimentId: null, tenantId: null }; };

// A manifest path may use `*` in its last segment only; `*` never crosses a `/`.
export const normalizeSitePath = (path) => {
  const value = String(path ?? "");
  if (!value || value.startsWith("/") || value.includes("\\") || value.includes("\0") || value.split("/").some((segment) => !segment || segment === "." || segment === "..")) fail("site.file.outside_manifest", `Path '${value}' is not a plain repository path`);
  return value;
};
export const globMatches = (pattern, path) => {
  const patternSegments = String(pattern).split("/"); const pathSegments = String(path).split("/");
  if (patternSegments.length !== pathSegments.length) return false;
  return patternSegments.every((segment, index) => {
    const isLast = index === patternSegments.length - 1;
    if (!segment.includes("*")) return segment === pathSegments[index];
    if (!isLast) return false;
    const regex = new RegExp(`^${segment.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]*")}$`);
    return regex.test(pathSegments[index]);
  });
};
export const parseManifest = (raw) => {
  let manifest; try { manifest = typeof raw === "string" ? JSON.parse(raw) : raw; } catch { fail("site.manifest.invalid", "seo.manifest.json does not parse"); }
  if (manifest?.version !== 1 || !Array.isArray(manifest.editable)) fail("site.manifest.invalid", "seo.manifest.json must have version 1 and an editable list");
  for (const entry of manifest.editable) {
    if (typeof entry?.path !== "string" || typeof entry?.type !== "string") fail("site.manifest.invalid", "Each manifest entry needs a path and a type");
    const segments = entry.path.split("/"); if (segments.slice(0, -1).some((segment) => segment.includes("*")) || entry.path.startsWith("/") || entry.path.includes("..")) fail("site.manifest.invalid", `Manifest path '${entry.path}' may only use * in its last segment`);
  }
  return manifest;
};
export const manifestEntryFor = (manifest, path) => manifest.editable.find((entry) => globMatches(entry.path, path)) ?? null;
// The manifest file itself is never editable, even if a manifest lists it.
export const assertInManifest = (manifest, { path, type }) => {
  const normalized = normalizeSitePath(path);
  if (normalized === MANIFEST_PATH) fail("site.file.outside_manifest", "seo.manifest.json itself cannot be changed by BusinessOS");
  const entry = manifestEntryFor(manifest, normalized);
  if (!entry) fail("site.file.outside_manifest", `'${normalized}' is not declared editable in seo.manifest.json`);
  if (type !== undefined && entry.type !== type) fail("site.file.outside_manifest", `'${normalized}' is declared as '${entry.type}', not '${type}'`);
  return entry;
};

export class GitSiteConnector {
  #token;
  kind = "git_site";

  constructor({ owner, repo, token, defaultBranch = "main", siteUrl = null, fetchImpl = fetch, apiBase = "https://api.github.com" } = {}) {
    if (!/^[A-Za-z0-9_.-]+$/.test(String(owner ?? "")) || !/^[A-Za-z0-9_.-]+$/.test(String(repo ?? ""))) throw new SiteConnectorError("site.config.invalid", "GitHub owner and repo are required");
    if (!String(token ?? "").trim()) throw new SiteConnectorError("site.config.invalid", "A GitHub token is required");
    if (!/^https:\/\//.test(apiBase)) throw new SiteConnectorError("site.config.invalid", "GitHub API base must use HTTPS");
    this.owner = owner; this.repo = repo; this.defaultBranch = defaultBranch; this.siteUrl = siteUrl ? String(siteUrl).replace(/\/$/, "") : null; this.fetch = fetchImpl; this.apiBase = apiBase.replace(/\/$/, ""); this.#token = String(token).trim();
  }

  toJSON() { return { kind: this.kind, owner: this.owner, repo: this.repo, defaultBranch: this.defaultBranch, siteUrl: this.siteUrl, token: "[redacted]" }; }
  [Symbol.for("nodejs.util.inspect.custom")]() { return this.toJSON(); }

  get repoPath() { return `/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}`; }

  async request(method, path, body, { allowStatus = [] } = {}) {
    let response;
    try {
      response = await this.fetch(`${this.apiBase}${path}`, { method, headers: { accept: "application/vnd.github+json", authorization: `Bearer ${this.#token}`, "x-github-api-version": API_VERSION, "user-agent": "BusinessOS-GitSiteConnector/1.0", ...(body === undefined ? {} : { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
    } catch (error) { fail("site.github.unreachable", `GitHub could not be reached (${error?.name ?? "error"})`); }
    if (allowStatus.includes(response.status)) return { status: response.status, data: null };
    const textBody = response.status === 204 ? "" : await response.text();
    let data = null; try { data = textBody ? JSON.parse(textBody) : null; } catch { data = null; }
    if (!response.ok) {
      // GitHub's message only; the request (and its Authorization header) is never echoed.
      const reason = String(data?.message ?? `HTTP ${response.status}`).replaceAll(this.#token, "[redacted]").slice(0, 300);
      const code = response.status === 401 ? "site.github.unauthorized" : response.status === 403 ? "site.github.forbidden" : response.status === 404 ? "site.github.not_found" : response.status === 409 || response.status === 405 ? "site.github.conflict" : response.status === 422 ? "site.github.unprocessable" : "site.github.error";
      fail(code, `GitHub ${method} failed: ${response.status} ${reason}`, { status: response.status });
    }
    return { status: response.status, data };
  }
  async get(path, options) { return (await this.request("GET", path, undefined, options)).data; }

  // ---- ref guards -------------------------------------------------------------------
  branchFor(experimentId) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(String(experimentId ?? ""))) fail("site.draft.invalid", "experimentId must be a short slug or UUID");
    return `${BRANCH_PREFIX}${experimentId}`;
  }
  assertOwnedBranch(branch) {
    if (!String(branch ?? "").startsWith(BRANCH_PREFIX) || String(branch).includes("..")) fail("site.git.branch_not_owned", `Refusing to touch branch '${branch}': only ${BRANCH_PREFIX}* branches are BusinessOS-owned`);
    return branch;
  }
  async headSha(branch) { return (await this.get(`${this.repoPath}/git/ref/heads/${encodePath(branch)}`)).object.sha; }
  async createBranch(branch, sha) { this.assertOwnedBranch(branch); return (await this.request("POST", `${this.repoPath}/git/refs`, { ref: `refs/heads/${branch}`, sha })).data; }
  async moveBranch(branch, sha) { this.assertOwnedBranch(branch); return (await this.request("PATCH", `${this.repoPath}/git/refs/heads/${encodePath(branch)}`, { sha, force: false })).data; }
  async deleteBranch(branch) { this.assertOwnedBranch(branch); return (await this.request("DELETE", `${this.repoPath}/git/refs/heads/${encodePath(branch)}`, undefined, { allowStatus: [404, 422] })).status; }

  // ---- manifest & files -------------------------------------------------------------
  async readFile(path, ref) {
    const data = await this.get(`${this.repoPath}/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`, { allowStatus: [404] });
    if (!data) return { path, exists: false, sha: null, content: null };
    if (Array.isArray(data) || data.type !== "file") fail("site.file.invalid", `'${path}' is not a file`);
    return { path, exists: true, sha: data.sha, content: data.encoding === "base64" ? decodeBase64(data.content) : String(data.content ?? "") };
  }
  async loadManifest() {
    const base = await this.headSha(this.defaultBranch);
    const file = await this.readFile(MANIFEST_PATH, base);
    if (!file.exists) fail("site.manifest.missing", `${MANIFEST_PATH} is missing from ${this.defaultBranch}`);
    return { manifest: parseManifest(file.content), baseSha: base };
  }
  assertChanges(manifest, changes, { allowDelete = false } = {}) {
    if (!Array.isArray(changes) || !changes.length) fail("site.draft.invalid", "At least one change is required");
    const seen = new Set();
    for (const change of changes) {
      assertInManifest(manifest, change);
      if (seen.has(change.path)) fail("site.draft.invalid", `'${change.path}' is changed twice`); seen.add(change.path);
      if (change.content == null && !(allowDelete && change.delete === true)) fail("site.draft.invalid", `'${change.path}' has no content; BusinessOS never deletes files`);
    }
  }

  // ---- interface --------------------------------------------------------------------
  async health() {
    const repo = await this.get(this.repoPath);
    const defaultBranch = this.defaultBranch || repo.default_branch;
    let manifest = null; let manifestError = null;
    try { manifest = (await this.loadManifest()).manifest; } catch (error) { manifestError = { code: error.code ?? "site.manifest.invalid", message: error.message }; }
    const canPush = repo.permissions ? repo.permissions.push === true : null;
    return { ok: Boolean(manifest) && canPush !== false, kind: this.kind, tokenValid: true, repo: repo.full_name ?? `${this.owner}/${this.repo}`, private: repo.private ?? null, defaultBranch, repoDefaultBranch: repo.default_branch ?? null, canPush, manifestPresent: Boolean(manifest), editable: manifest?.editable ?? [], manifestSiteUrl: manifest?.site?.url ?? null, manifestError };
  }

  // Contents and blob sha at the default-branch HEAD. Accepts a path or a list of paths.
  async snapshot(target) {
    const paths = [target].flat().map(normalizeSitePath);
    const commitSha = await this.headSha(this.defaultBranch);
    const files = []; for (const path of paths) files.push(await this.readFile(path, commitSha));
    const capturedAt = new Date().toISOString();
    return Array.isArray(target) ? { commitSha, files, capturedAt } : { ...files[0], commitSha, capturedAt };
  }

  async commitChanges({ parentSha, changes, message }) {
    const parent = await this.get(`${this.repoPath}/git/commits/${parentSha}`);
    const tree = [];
    for (const change of changes) {
      if (change.delete === true) { tree.push({ path: change.path, mode: "100644", type: "blob", sha: null }); continue; }
      const blob = (await this.request("POST", `${this.repoPath}/git/blobs`, { content: serialize(change.content), encoding: "utf-8" })).data;
      tree.push({ path: change.path, mode: "100644", type: "blob", sha: blob.sha });
    }
    const newTree = (await this.request("POST", `${this.repoPath}/git/trees`, { base_tree: parent.tree.sha, tree })).data;
    return (await this.request("POST", `${this.repoPath}/git/commits`, { message, tree: newTree.sha, parents: [parentSha] })).data;
  }

  async openPullRequest({ branch, title, body }) {
    const pr = (await this.request("POST", `${this.repoPath}/pulls`, { title, head: branch, base: this.defaultBranch, body, maintainer_can_modify: false })).data;
    await this.request("POST", `${this.repoPath}/issues/${pr.number}/labels`, { labels: [PR_LABEL] });
    return pr;
  }

  async createDraft({ tenantId, experimentId, changes, title, description = "" }) {
    const branch = this.branchFor(experimentId);
    const { manifest, baseSha } = await this.loadManifest();
    this.assertChanges(manifest, changes);
    const existing = await this.get(`${this.repoPath}/git/ref/heads/${encodePath(branch)}`, { allowStatus: [404] });
    if (existing) fail("site.git.branch_exists", `Branch ${branch} already exists; update the existing draft instead`);
    const snapshot = []; for (const change of changes) snapshot.push(await this.readFile(change.path, baseSha));
    const commit = await this.commitChanges({ parentSha: baseSha, changes, message: `BusinessOS: ${title ?? `SEO fix ${experimentId}`}\n\nExperiment: ${experimentId}` });
    await this.createBranch(branch, commit.sha);
    const body = `${description ? `${description}\n\n` : ""}Changed files:\n${changes.map((change) => `- \`${change.path}\` (${change.type})`).join("\n")}\n\nOpened by BusinessOS after owner approval. Publishing needs a separate approval.\n\n${marker({ tenantId, experimentId })}`;
    const pr = await this.openPullRequest({ branch, title: `BusinessOS: ${title ?? `SEO fix ${experimentId}`}`, body });
    return { id: pr.number, number: pr.number, url: pr.html_url ?? null, state: "open", merged: false, branch, headSha: commit.sha, baseSha, tenantId, experimentId, managed: true, snapshot: { commitSha: baseSha, files: snapshot } };
  }

  async ownedPull(id) {
    const number = Number(id); if (!Number.isInteger(number) || number <= 0) fail("site.draft.invalid", "Draft id must be a PR number");
    const pr = await this.get(`${this.repoPath}/pulls/${number}`);
    const labelled = (pr.labels ?? []).some((label) => (label?.name ?? label) === PR_LABEL);
    const sameRepo = !pr.head?.repo?.full_name || pr.head.repo.full_name.toLowerCase() === `${this.owner}/${this.repo}`.toLowerCase();
    if (!String(pr.head?.ref ?? "").startsWith(BRANCH_PREFIX) || !labelled || !sameRepo) fail("site.git.branch_not_owned", `PR #${number} is not a BusinessOS-owned draft`);
    if (pr.base?.ref && pr.base.ref !== this.defaultBranch) fail("site.git.branch_not_owned", `PR #${number} does not target ${this.defaultBranch}`);
    return pr;
  }

  // Preview URL for the head sha: deployment statuses first, then commit statuses, then a
  // host bot's PR comment. Absent all three, null.
  async previewFor(sha, number) {
    const deployments = await this.get(`${this.repoPath}/deployments?sha=${encodeURIComponent(sha)}&per_page=10`, { allowStatus: [404] }) ?? [];
    let pending = false;
    for (const deployment of deployments) {
      const statuses = await this.get(`${this.repoPath}/deployments/${deployment.id}/statuses?per_page=10`, { allowStatus: [404] }) ?? [];
      const success = statuses.find((status) => status.state === "success" && (status.environment_url || status.target_url));
      if (success) return { url: success.environment_url || success.target_url, state: "ready", source: "deployment" };
      if (statuses.some((status) => ["pending", "queued", "in_progress"].includes(status.state))) pending = true;
    }
    const combined = await this.get(`${this.repoPath}/commits/${encodeURIComponent(sha)}/status`, { allowStatus: [404] });
    const hosted = (combined?.statuses ?? []).find((status) => status.state === "success" && /^https:\/\//.test(status.target_url ?? "") && /vercel|cloudflare|pages|workers|preview|deploy/i.test(`${status.context} ${status.target_url}`));
    if (hosted) return { url: hosted.target_url, state: "ready", source: "commit-status" };
    if ((combined?.statuses ?? []).some((status) => status.state === "pending")) pending = true;
    // Comments are not tied to a commit, so a bot comment only counts when it was written
    // (or edited) after the head commit; otherwise it may describe an older preview.
    const comments = await this.get(`${this.repoPath}/issues/${number}/comments?per_page=30`, { allowStatus: [404] }) ?? [];
    const headCommit = comments.length ? await this.get(`${this.repoPath}/git/commits/${sha}`, { allowStatus: [404] }) : null;
    const headAt = Date.parse(headCommit?.committer?.date ?? "") || Infinity;
    for (const comment of [...comments].reverse()) { if (comment?.user?.type !== "Bot") continue; if (!(Date.parse(comment.updated_at ?? comment.created_at ?? "") >= headAt)) continue; const found = String(comment.body ?? "").match(PREVIEW_HOST); if (found) return { url: found[0], state: "ready", source: "comment" }; }
    return { url: null, state: pending ? "pending" : "absent", source: null };
  }

  async getDraft(id) {
    const pr = await this.ownedPull(id);
    const files = (await this.get(`${this.repoPath}/pulls/${pr.number}/files?per_page=100`) ?? []).map((file) => ({ path: file.filename, status: file.status, sha: file.sha ?? null }));
    const preview = pr.state === "open" ? await this.previewFor(pr.head.sha, pr.number) : { url: null, state: "absent", source: null };
    const { experimentId, tenantId } = markerOf(pr.body);
    return { id: pr.number, number: pr.number, url: pr.html_url ?? null, state: pr.merged || pr.merged_at ? "merged" : pr.state, merged: Boolean(pr.merged || pr.merged_at), mergeCommitSha: pr.merge_commit_sha ?? null, mergeable: pr.mergeable ?? null, branch: pr.head.ref, headSha: pr.head.sha, files, previewUrl: preview.url, previewState: preview.state, previewSource: preview.source, managed: true, experimentId, tenantId };
  }

  async updateOwnedDraft(id, changes) {
    const pr = await this.ownedPull(id);
    if (pr.state !== "open" || pr.merged) fail("site.draft.closed", `PR #${pr.number} is not open`);
    const branch = this.assertOwnedBranch(pr.head.ref);
    const { manifest } = await this.loadManifest();
    this.assertChanges(manifest, changes);
    const head = await this.headSha(branch);
    const commit = await this.commitChanges({ parentSha: head, changes, message: `BusinessOS: update draft #${pr.number}` });
    await this.moveBranch(branch, commit.sha);
    return { id: pr.number, number: pr.number, branch, headSha: commit.sha, previousHeadSha: head, state: "open", managed: true };
  }

  // Open (unmerged) PR: close it and delete its bos/ branch. Merged PR: open a revert PR that
  // restores the snapshot taken at draft time (it is never merged automatically).
  async rollbackOwnedDraft(id, snapshot) {
    const pr = await this.ownedPull(id);
    const branch = this.assertOwnedBranch(pr.head.ref);
    if (!(pr.merged || pr.merged_at)) {
      if (pr.state === "open") await this.request("PATCH", `${this.repoPath}/pulls/${pr.number}`, { state: "closed" });
      await this.deleteBranch(branch);
      return { id: pr.number, action: pr.state === "open" ? "closed" : "already_closed", branchDeleted: branch };
    }
    const files = snapshot?.files ?? (Array.isArray(snapshot) ? snapshot : null);
    if (!files?.length) fail("site.rollback.snapshot_missing", `PR #${pr.number} is merged; a draft-time snapshot is required to open a revert PR`);
    const { manifest, baseSha } = await this.loadManifest();
    const changes = files.map((file) => file.exists === false ? { path: file.path, delete: true } : { path: file.path, content: file.content });
    for (const change of changes) assertInManifest(manifest, { path: change.path });
    this.assertChanges(manifest, changes, { allowDelete: true });
    const { experimentId, tenantId } = markerOf(pr.body);
    const revertBranch = this.assertOwnedBranch(`${branch}-revert-${Date.now().toString(36)}`);
    const commit = await this.commitChanges({ parentSha: baseSha, changes, message: `BusinessOS: revert #${pr.number}` });
    await this.createBranch(revertBranch, commit.sha);
    const revert = await this.openPullRequest({ branch: revertBranch, title: `BusinessOS: revert #${pr.number}`, body: `Restores the files changed by #${pr.number} to their state before it was published. Merging this needs owner approval.\n\n${marker({ tenantId: tenantId ?? "unknown", experimentId: `${experimentId ?? pr.number}-revert` })}` });
    return { id: pr.number, action: "revert_pr_opened", revert: { id: revert.number, number: revert.number, url: revert.html_url ?? null, branch: revertBranch, headSha: commit.sha } };
  }

  // Squash-merge of an owned, open PR. The approved head sha is pinned: a commit pushed after
  // the owner approved makes GitHub refuse the merge. Files are re-checked against the
  // manifest on the default branch immediately before merging.
  async publish(id, { expectedHeadSha } = {}) {
    const pr = await this.ownedPull(id);
    if (pr.state !== "open" || pr.merged) fail("site.draft.closed", `PR #${pr.number} is not open`);
    if (expectedHeadSha && pr.head.sha !== expectedHeadSha) fail("site.publish.head_changed", `PR #${pr.number} changed after it was approved`);
    const { manifest } = await this.loadManifest();
    const files = await this.get(`${this.repoPath}/pulls/${pr.number}/files?per_page=100`) ?? [];
    for (const file of files) { if (file.status === "removed") fail("site.file.outside_manifest", `PR #${pr.number} deletes '${file.filename}'`); assertInManifest(manifest, { path: file.filename }); if (file.previous_filename) assertInManifest(manifest, { path: file.previous_filename }); }
    const merged = (await this.request("PUT", `${this.repoPath}/pulls/${pr.number}/merge`, { merge_method: "squash", sha: expectedHeadSha ?? pr.head.sha, commit_title: `${pr.title} (#${pr.number})` })).data;
    if (!merged?.merged) fail("site.publish.failed", `GitHub did not merge PR #${pr.number}`);
    await this.deleteBranch(pr.head.ref).catch(() => null);
    return { id: pr.number, merged: true, mergeCommitSha: merged.sha, publishedAt: new Date().toISOString() };
  }
}
