import { createHash } from "node:crypto";

// An in-memory GitHub REST API, just large enough for the git-site connector: refs, the git
// data API (blobs/trees/commits), contents, pulls, labels, merges, deployments, statuses and
// comments. It is injected as `fetchImpl`, so nothing touches the network. Every request is
// recorded so tests can assert on exactly what was sent.

let counter = 0;
const sha = (seed) => createHash("sha1").update(`${seed}:${counter += 1}`).digest("hex");
const json = (status, data) => new Response(status === 204 ? null : JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

export class FakeGitHub {
  constructor({ owner = "acme", repo = "site", token = "ghp_test_TOKEN_123", files = {}, defaultBranch = "main" } = {}) {
    this.owner = owner; this.repo = repo; this.token = token; this.defaultBranch = defaultBranch;
    this.blobs = new Map(); this.trees = new Map(); this.commits = new Map(); this.refs = new Map(); this.pulls = new Map(); this.comments = new Map();
    this.deployments = []; this.deploymentStatuses = new Map(); this.commitStatuses = new Map(); this.calls = []; this.nextPull = 1;
    const tree = {}; for (const [path, content] of Object.entries(files)) tree[path] = this.blob(content);
    const root = this.commit(this.tree(tree), []); this.refs.set(`heads/${defaultBranch}`, root);
    this.fetch = this.fetch.bind(this);
  }
  // Blobs are content-addressed, as in git, so restoring a file restores its blob id.
  blob(content) { const id = createHash("sha1").update(`blob:${content}`).digest("hex"); this.blobs.set(id, content); return id; }
  tree(entries) { const id = sha(JSON.stringify(entries)); this.trees.set(id, { ...entries }); return id; }
  // Commit dates advance a minute per commit so "newer than the head commit" is deterministic.
  commit(treeSha, parents, message = "") { const id = sha(treeSha); this.commits.set(id, { tree: treeSha, parents, message, date: new Date(Date.UTC(2026, 0, 1) + counter * 60_000).toISOString() }); return id; }
  resolve(ref) { if (this.commits.has(ref)) return ref; return this.refs.get(`heads/${ref}`) ?? null; }
  filesAt(ref) { const commit = this.commits.get(this.resolve(ref)); const tree = this.trees.get(commit.tree); return Object.fromEntries(Object.entries(tree).map(([path, blob]) => [path, this.blobs.get(blob)])); }
  mainFiles() { return this.filesAt(this.defaultBranch); }
  // Test hook: someone pushes straight to a branch (outside BusinessOS).
  pushDirect(branch, changes) { const head = this.refs.get(`heads/${branch}`); const tree = { ...this.trees.get(this.commits.get(head).tree) }; for (const [path, content] of Object.entries(changes)) tree[path] = this.blob(content); this.refs.set(`heads/${branch}`, this.commit(this.tree(tree), [head])); }
  writes() { return this.calls.filter((call) => call.method !== "GET"); }

  pullView(pr) {
    const head = this.refs.get(`heads/${pr.head.ref}`) ?? pr.head.sha;
    return { ...pr, head: { ...pr.head, sha: pr.merged ? pr.head.sha : head }, labels: pr.labels.map((name) => ({ name })) };
  }
  pullFiles(pr) {
    const base = this.trees.get(this.commits.get(pr.baseSha).tree); const head = this.trees.get(this.commits.get(this.pullView(pr).head.sha).tree);
    const paths = new Set([...Object.keys(base), ...Object.keys(head)]); const files = [];
    for (const path of paths) { if (base[path] === head[path]) continue; files.push({ filename: path, status: !base[path] ? "added" : !head[path] ? "removed" : "modified", sha: head[path] ?? null }); }
    return files;
  }

  async fetch(url, options = {}) {
    const method = options.method ?? "GET"; const parsed = new URL(url); const headers = Object.fromEntries(Object.entries(options.headers ?? {}).map(([key, value]) => [key.toLowerCase(), value]));
    const body = options.body ? JSON.parse(options.body) : undefined;
    this.calls.push({ method, path: parsed.pathname, search: parsed.search, headers, body });
    if (headers.authorization !== `Bearer ${this.token}`) return json(401, { message: `Bad credentials for ${headers.authorization}` });
    if (!headers["x-github-api-version"]) return json(400, { message: "missing api version" });
    const prefix = `/repos/${this.owner}/${this.repo}`; if (!parsed.pathname.startsWith(prefix)) return json(404, { message: "Not Found" });
    const path = decodeURIComponent(parsed.pathname.slice(prefix.length)); const query = parsed.searchParams; let m;
    if (path === "" && method === "GET") return json(200, { full_name: `${this.owner}/${this.repo}`, default_branch: this.defaultBranch, private: true, permissions: { push: true } });
    if ((m = path.match(/^\/git\/ref\/heads\/(.+)$/)) && method === "GET") { const ref = this.refs.get(`heads/${m[1]}`); return ref ? json(200, { ref: `refs/heads/${m[1]}`, object: { sha: ref } }) : json(404, { message: "Not Found" }); }
    if ((m = path.match(/^\/contents\/(.+)$/)) && method === "GET") { const commit = this.resolve(query.get("ref") ?? this.defaultBranch); const tree = this.trees.get(this.commits.get(commit).tree); const blob = tree[m[1]]; if (!blob) return json(404, { message: "Not Found" }); return json(200, { type: "file", path: m[1], sha: blob, encoding: "base64", content: Buffer.from(this.blobs.get(blob)).toString("base64").replace(/(.{60})/g, "$1\n") }); }
    if ((m = path.match(/^\/git\/commits\/([0-9a-f]+)$/)) && method === "GET") { const commit = this.commits.get(m[1]); return commit ? json(200, { sha: m[1], committer: { date: commit.date }, tree: { sha: commit.tree }, parents: commit.parents.map((item) => ({ sha: item })) }) : json(404, { message: "Not Found" }); }
    if (path === "/git/blobs" && method === "POST") return json(201, { sha: this.blob(body.content) });
    if (path === "/git/trees" && method === "POST") { const tree = { ...this.trees.get(body.base_tree) }; for (const entry of body.tree) { if (entry.sha === null) delete tree[entry.path]; else tree[entry.path] = entry.sha; } return json(201, { sha: this.tree(tree) }); }
    if (path === "/git/commits" && method === "POST") return json(201, { sha: this.commit(body.tree, body.parents, body.message) });
    if (path === "/git/refs" && method === "POST") { const name = body.ref.replace(/^refs\//, ""); if (this.refs.has(name)) return json(422, { message: "Reference already exists" }); this.refs.set(name, body.sha); return json(201, { ref: body.ref, object: { sha: body.sha } }); }
    if ((m = path.match(/^\/git\/refs\/(heads\/.+)$/)) && method === "PATCH") { const old = this.refs.get(m[1]); if (!old) return json(422, { message: "Reference does not exist" }); if (!body.force && !this.commits.get(body.sha).parents.includes(old)) return json(422, { message: "Update is not a fast forward" }); this.refs.set(m[1], body.sha); return json(200, { object: { sha: body.sha } }); }
    if ((m = path.match(/^\/git\/refs\/(heads\/.+)$/)) && method === "DELETE") { if (!this.refs.delete(m[1])) return json(422, { message: "Reference does not exist" }); return json(204); }
    if (path === "/pulls" && method === "POST") { const head = this.refs.get(`heads/${body.head}`); if (!head) return json(422, { message: "head missing" }); const number = this.nextPull++; this.pulls.set(number, { number, title: body.title, body: body.body, state: "open", merged: false, merged_at: null, merge_commit_sha: null, mergeable: true, html_url: `https://github.com/${this.owner}/${this.repo}/pull/${number}`, head: { ref: body.head, sha: head, repo: { full_name: `${this.owner}/${this.repo}` } }, base: { ref: body.base }, baseSha: this.refs.get(`heads/${body.base}`), labels: [] }); return json(201, this.pullView(this.pulls.get(number))); }
    if ((m = path.match(/^\/issues\/(\d+)\/labels$/)) && method === "POST") { const pr = this.pulls.get(Number(m[1])); pr.labels = [...new Set([...pr.labels, ...body.labels])]; return json(200, pr.labels.map((name) => ({ name }))); }
    if ((m = path.match(/^\/issues\/(\d+)\/comments$/)) && method === "GET") return json(200, this.comments.get(Number(m[1])) ?? []);
    if ((m = path.match(/^\/pulls\/(\d+)$/)) && method === "GET") { const pr = this.pulls.get(Number(m[1])); return pr ? json(200, this.pullView(pr)) : json(404, { message: "Not Found" }); }
    if ((m = path.match(/^\/pulls\/(\d+)$/)) && method === "PATCH") { const pr = this.pulls.get(Number(m[1])); if (body.state) pr.state = body.state; return json(200, this.pullView(pr)); }
    if ((m = path.match(/^\/pulls\/(\d+)\/files$/)) && method === "GET") return json(200, this.pullFiles(this.pulls.get(Number(m[1]))));
    if ((m = path.match(/^\/pulls\/(\d+)\/merge$/)) && method === "PUT") {
      const pr = this.pulls.get(Number(m[1])); const view = this.pullView(pr);
      if (pr.state !== "open") return json(405, { message: "Pull Request is not mergeable" });
      if (body.sha && body.sha !== view.head.sha) return json(409, { message: "Head branch was modified. Review and try the merge again." });
      const main = this.refs.get(`heads/${pr.base.ref}`); const tree = { ...this.trees.get(this.commits.get(main).tree) }; const headTree = this.trees.get(this.commits.get(view.head.sha).tree); const baseTree = this.trees.get(this.commits.get(pr.baseSha).tree);
      for (const path of new Set([...Object.keys(baseTree), ...Object.keys(headTree)])) { if (baseTree[path] === headTree[path]) continue; if (headTree[path]) tree[path] = headTree[path]; else delete tree[path]; }
      const squash = this.commit(this.tree(tree), [main], body.commit_title); this.refs.set(`heads/${pr.base.ref}`, squash);
      Object.assign(pr, { state: "closed", merged: true, merged_at: new Date().toISOString(), merge_commit_sha: squash, head: { ...pr.head, sha: view.head.sha }, mergeMethod: body.merge_method });
      return json(200, { merged: true, sha: squash, message: "Pull Request successfully merged" });
    }
    if (path === "/deployments" && method === "GET") return json(200, this.deployments.filter((item) => item.sha === query.get("sha")));
    if ((m = path.match(/^\/deployments\/(\d+)\/statuses$/)) && method === "GET") return json(200, this.deploymentStatuses.get(Number(m[1])) ?? []);
    if ((m = path.match(/^\/commits\/([^/]+)\/status$/)) && method === "GET") return json(200, { state: "pending", statuses: this.commitStatuses.get(m[1]) ?? [] });
    this.calls.at(-1).unexpected = true;
    return json(404, { message: `Fake GitHub has no route for ${method} ${path}` });
  }
}

export const MANIFEST = { version: 1, site: { url: "https://example.com", defaultBranch: "main" }, editable: [
  { path: "content/seo/routes.json", type: "meta" }, { path: "content/schema/*.json", type: "jsonld" }, { path: "content/faq/*.json", type: "faq" },
  { path: "public/llms.txt", type: "llms_txt" }, { path: "content/seo/crawlers.json", type: "crawler_policy" },
] };

export const siteFiles = () => ({
  "seo.manifest.json": JSON.stringify(MANIFEST, null, 2),
  "content/seo/routes.json": JSON.stringify({ "/": { title: "Acme — printing", description: "Old description.", canonical: "/", robots: "index,follow" } }, null, 2),
  "content/schema/organization.json": JSON.stringify({ "@context": "https://schema.org", "@type": "Organization", name: "Acme", url: "https://example.com", sameAs: [] }, null, 2),
  "content/seo/crawlers.json": JSON.stringify({ default: true, bots: { GPTBot: true, CCBot: false }, disallowPaths: ["/styleguide"] }, null, 2),
  "app/page.tsx": "export default function Page() { return null; }\n",
});
