export class AuthAttemptLimiter {
  constructor({ clock = () => Date.now() } = {}) { this.clock = clock; this.attempts = new Map(); }
  check(address) {
    const now = this.clock();
    let entry = this.attempts.get(address);
    if (!entry || entry.expiresAt <= now) {
      for (const [key, item] of this.attempts) if (item.expiresAt <= now) this.attempts.delete(key);
      if (this.attempts.size >= 10000) this.#refuse(60);
      entry = { count: 0, expiresAt: now + 60000 };
      this.attempts.set(address, entry);
    }
    if (entry.count >= 20) this.#refuse(Math.max(1, Math.ceil((entry.expiresAt - now) / 1000)));
    entry.count++;
  }
  #refuse(retryAfter) {
    // shortcut: limits are local to one process, enforce shared limits at the edge before running multiple API workers.
    throw Object.assign(new Error("Too many sign-in attempts. Please try again shortly."), { status: 429, code: "auth.rate_limited", retryAfter });
  }
}
