import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { dirname } from "node:path";

const freePort = () => new Promise((done, fail) => {
  const probe = createServer().once("error", fail);
  probe.listen(0, "127.0.0.1", () => { const { port } = probe.address(); probe.close(() => done(port)); });
});

// Tried in order. The whole model on the graphics card is about 3 times faster than letting
// the engine keep its usual 1 GB free; a card too small for that gets part of it, and the
// processor always works.
const PLACEMENTS = [["-ngl", "99"], [], ["--device", "none"]];

// Runs the bundled llama.cpp server (pinned in scripts/fetch-ai-engine.mjs), one process per
// model, started on first use and stopped when idle so it does not hold memory all day.
// It listens on this computer only and needs a random key, so web pages and other programs
// cannot use it. Windows ends it with BusinessOS, even after a crash: Node puts children in
// a kill-on-close job.
export class LocalEngine {
  constructor({ executable, spawnImpl = spawn, fetchImpl = fetch, idleMs = 10 * 60_000, startMs = 3 * 60_000 } = {}) {
    Object.assign(this, { executable, spawn: spawnImpl, fetch: fetchImpl, idleMs, startMs });
    this.running = new Map();
    this.children = new Set();
    this.placement = new Map();
  }

  get available() { return Boolean(this.executable && existsSync(this.executable)); }

  async #launch(file, args) {
    const port = await freePort(); const key = randomBytes(24).toString("hex");
    const child = this.spawn(this.executable, ["-m", file, "--host", "127.0.0.1", "--port", String(port), "--offline", "--no-webui", "-np", "1", ...PLACEMENTS[this.placement.get(file) ?? 0], ...args], { cwd: dirname(this.executable), env: { ...process.env, LLAMA_API_KEY: key }, windowsHide: true, stdio: "ignore" });
    this.children.add(child);
    const server = { child, url: `http://127.0.0.1:${port}`, key, dead: false };
    const gone = new Promise((done) => { child.once("exit", done); child.once("error", done); }).then(() => { server.dead = true; this.children.delete(child); });
    const deadline = Date.now() + this.startMs;
    while (!server.dead && Date.now() < deadline) {
      try { if ((await this.fetch(`${server.url}/health`, { signal: AbortSignal.timeout(2000) })).ok) return server; } catch { /* still loading */ }
      await Promise.race([gone, new Promise((done) => setTimeout(done, 250))]);
    }
    child.kill();
    throw new Error("The built-in AI could not start. Close other programs to free memory and try again.");
  }

  async #server(file, args) {
    let entry = this.running.get(file);
    if (!entry) {
      entry = { active: 0, timer: null };
      const launch = () => this.#launch(file, args).catch((error) => { if (this.stopped || !this.#nextPlacement(file)) throw error; return launch(); });
      entry.ready = launch();
      this.running.set(file, entry);
      entry.ready.then((server) => { server.child.once("exit", () => this.#forget(file, entry)); if (server.dead) this.#forget(file, entry); if (this.stopped) server.child.kill(); }, () => this.#forget(file, entry));
    }
    return entry;
  }

  #nextPlacement(file) { const next = (this.placement.get(file) ?? 0) + 1; if (next >= PLACEMENTS.length) return false; this.placement.set(file, next); return true; }

  #forget(file, entry) { clearTimeout(entry.timer); if (this.running.get(file) === entry) this.running.delete(file); }

  async request(file, args, path, body) {
    if (this.stopped) throw new Error("BusinessOS is closing.");
    const entry = await this.#server(file, args);
    entry.active += 1; clearTimeout(entry.timer);
    let server;
    try {
      server = await entry.ready;
      const { url, key } = server;
      const response = await this.fetch(`${url}${path}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` }, body: JSON.stringify(body), signal: AbortSignal.timeout(5 * 60_000) });
      if (!response.ok) throw new Error(`Built-in AI failed: ${response.status} ${(await response.text()).slice(0, 300)}`);
      return await response.json();
    } catch (error) {
      // Died while answering, usually out of graphics memory: the next try uses less of it.
      if (server?.dead && !this.stopped) this.#nextPlacement(file);
      throw error;
    } finally {
      entry.active -= 1;
      if (!entry.active) { entry.timer = setTimeout(() => { this.stop(file); }, this.idleMs); entry.timer.unref(); }
    }
  }

  // Windows cannot delete a model file while it is in use, so callers wait for the exit.
  async stop(file) {
    await Promise.all([...this.running].filter(([name]) => !file || name === file).map(async ([name, entry]) => {
      this.#forget(name, entry);
      const server = await entry.ready.catch(() => null);
      if (server && !server.dead) { const exited = new Promise((done) => server.child.once("exit", done)); server.child.kill(); await exited; }
    }));
  }

  // For shutdown: nothing may start afterwards.
  close() { this.stopped = true; for (const child of this.children) child.kill(); }
}
