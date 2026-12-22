import { createHash, randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { readFile } from "node:fs/promises";
import { writeJsonAtomically } from "../storage/atomic-json.mjs";

const scrypt = promisify(scryptCallback);
const normalizeEmail = (email) => String(email ?? "").trim().toLowerCase();
const tokenHash = (token) => createHash("sha256").update(token).digest("hex");
const recoveryHash = (code) => tokenHash(code.replaceAll("-", "").toLowerCase());
const newRecoveryCode = () => randomBytes(16).toString("hex").toUpperCase().match(/.{4}/g).join("-");
const failure = (message, status = 400) => Object.assign(new Error(message), { status });
const validPassword = (password) => typeof password === "string" && password.length >= 12 && Buffer.byteLength(password) <= 1024;
const credentials = ({ name, email, password }) => {
  if (typeof name !== "string" || !name.trim() || name.length > 100) throw failure("Use an owner name between 1 and 100 characters");
  if (typeof email !== "string" || email.length > 254 || !/^\S+@\S+\.\S+$/.test(normalizeEmail(email))) throw failure("A valid email address is required");
  if (!validPassword(password)) throw failure("Use a password with at least 12 characters and at most 1024 bytes");
  return { name: name.trim(), email: normalizeEmail(email) };
};

export class AuthService {
  #pending = Promise.resolve();
  // singleOwner: the desktop app is one owner's workspace; refuse further accounts.
  constructor({ stateFile, singleOwner = false } = {}) { this.stateFile = stateFile; this.singleOwner = singleOwner; this.users = new Map(); this.sessions = new Map(); }

  async load() {
    if (!this.stateFile) return;
    try {
      const state = JSON.parse(await readFile(this.stateFile, "utf8"));
      if (!state || typeof state !== "object" || Array.isArray(state) || !Array.isArray(state.users) || (state.sessions !== undefined && !Array.isArray(state.sessions))) throw new Error("Invalid authentication state");
      const ids = new Set(); const emails = new Set();
      for (const user of state.users) {
        if (!user || typeof user.id !== "string" || !user.id || typeof user.email !== "string" || !user.email || typeof user.salt !== "string" || !user.salt || typeof user.passwordHash !== "string" || !/^[a-f0-9]{128}$/i.test(user.passwordHash) || ids.has(user.id) || emails.has(normalizeEmail(user.email))) throw new Error("Invalid authentication state");
        ids.add(user.id); emails.add(normalizeEmail(user.email));
      }
      for (const user of state.users) this.users.set(user.id, user);
      for (const session of state.sessions ?? []) {
        if (session && typeof session === "object" && !Array.isArray(session) && typeof session.tokenHash === "string" && /^[a-f0-9]{64}$/.test(session.tokenHash) && this.users.has(session.userId) && Number.isFinite(session.expiresAt) && session.expiresAt > Date.now()) this.sessions.set(session.tokenHash, session);
      }
    } catch (error) { if (error.code !== "ENOENT") throw error; await this.save(); }
  }

  async save() { if (this.stateFile) await writeJsonAtomically(this.stateFile, { users: [...this.users.values()], sessions: [...this.sessions.values()] }); }

  #commit(mutate) {
    // shortcut: auth transactions serialize one server process, use database transactions for multiple writers.
    const operation = this.#pending.catch(() => {}).then(async () => {
      const state = { users: new Map(structuredClone([...this.users])), sessions: new Map(structuredClone([...this.sessions])) };
      const result = mutate(state);
      if (this.stateFile) await writeJsonAtomically(this.stateFile, { users: [...state.users.values()], sessions: [...state.sessions.values()] });
      this.users = state.users; this.sessions = state.sessions;
      return result;
    });
    this.#pending = operation;
    return operation;
  }

  hasUsers() { return this.users.size > 0; }

  async register({ name, email, password }) {
    const identity = credentials({ name, email, password });
    const salt = randomBytes(16).toString("hex");
    const passwordHash = (await scrypt(password, salt, 64)).toString("hex");
    return this.#commit((state) => {
      // Checked inside the commit so two simultaneous registrations cannot both win.
      if (this.singleOwner && state.users.size > 0) throw failure("This workspace already has an owner. Sign in instead.", 403);
      if ([...state.users.values()].some((user) => user.email === identity.email)) throw failure("An account already exists for this email", 409);
      const user = { id: randomUUID(), ...identity, passwordHash, salt, createdAt: new Date().toISOString() };
      state.users.set(user.id, user);
      return { user: this.publicUser(user), session: this.#createSession(state.sessions, user.id) };
    });
  }

  async login({ email, password }) {
    if (typeof email !== "string" || email.length > 254 || typeof password !== "string" || Buffer.byteLength(password) > 1024) throw failure("Invalid email or password", 401);
    const user = [...this.users.values()].find((candidate) => candidate.email === normalizeEmail(email));
    if (!user) throw failure("Invalid email or password", 401);
    const candidateHash = Buffer.from(await scrypt(password, user.salt, 64));
    const storedHash = Buffer.from(user.passwordHash, "hex");
    if (candidateHash.length !== storedHash.length || !timingSafeEqual(candidateHash, storedHash)) throw failure("Invalid email or password", 401);
    return this.#commit((state) => {
      const current = state.users.get(user.id);
      if (!current || current.passwordHash !== user.passwordHash) throw failure("Invalid email or password", 401);
      return { user: this.publicUser(current), session: this.#createSession(state.sessions, current.id) };
    });
  }

  async resetOwner({ name, email, password }) {
    const identity = credentials({ name, email, password });
    const current = this.users.values().next().value;
    if (!current) return this.register({ name, email: identity.email, password });
    const salt = randomBytes(16).toString("hex");
    const passwordHash = (await scrypt(password, salt, 64)).toString("hex");
    return this.#commit((state) => {
      if (state.users.size !== 1 || !state.users.has(current.id)) throw failure("Owner reset is only available for a single-owner installation", 409);
      const user = { ...current, ...identity, passwordHash, salt, recoveryCodeHash: null };
      state.users.set(user.id, user); state.sessions.clear();
      return { user: this.publicUser(user) };
    });
  }

  async changePassword(userId, { currentPassword, newPassword }) {
    const user = this.users.get(userId);
    if (!user) throw new Error("Owner account not found");
    if (typeof currentPassword !== "string" || Buffer.byteLength(currentPassword) > 1024) throw failure("Current password is incorrect");
    const candidateHash = Buffer.from(await scrypt(currentPassword, user.salt, 64));
    const storedHash = Buffer.from(user.passwordHash, "hex");
    if (candidateHash.length !== storedHash.length || !timingSafeEqual(candidateHash, storedHash)) throw new Error("Current password is incorrect");
    if (!validPassword(newPassword)) throw failure("Use a new password with at least 12 characters and at most 1024 bytes");
    const salt = randomBytes(16).toString("hex");
    const passwordHash = (await scrypt(newPassword, salt, 64)).toString("hex");
    return this.#commit((state) => {
      const current = state.users.get(userId);
      if (!current || current.passwordHash !== user.passwordHash || current.recoveryCodeHash !== user.recoveryCodeHash) throw failure("Account changed; sign in again", 409);
      state.users.set(userId, { ...current, passwordHash, salt });
      for (const [hash, session] of state.sessions) if (session.userId === userId) state.sessions.delete(hash);
      return this.publicUser(current);
    });
  }

  async issueRecoveryCode(userId, currentPassword) {
    const user = this.users.get(userId);
    if (!user) throw failure("Account no longer exists", 401);
    if (typeof currentPassword !== "string" || Buffer.byteLength(currentPassword) > 1024) throw failure("Current password is incorrect", 400);
    const candidate = await scrypt(currentPassword, user.salt, 64);
    const stored = Buffer.from(user.passwordHash, "hex");
    if (candidate.length !== stored.length || !timingSafeEqual(candidate, stored)) throw failure("Current password is incorrect", 400);
    const code = newRecoveryCode();
    await this.#commit((state) => {
      const current = state.users.get(userId);
      if (!current || current.passwordHash !== user.passwordHash || current.recoveryCodeHash !== user.recoveryCodeHash) throw failure("Account changed; sign in again", 409);
      state.users.set(userId, { ...current, recoveryCodeHash: recoveryHash(code) });
    });
    return { code };
  }

  async recoverWithCode({ email, code, newPassword }) {
    if (typeof email !== "string" || email.length > 254 || typeof code !== "string" || !/^[a-fA-F0-9]{4}(?:-?[a-fA-F0-9]{4}){7}$/.test(code)) throw failure("Invalid recovery details", 401);
    if (!validPassword(newPassword)) throw failure("Use a new password with at least 12 characters and at most 1024 bytes");
    const user = [...this.users.values()].find((item) => item.email === normalizeEmail(email));
    const candidate = Buffer.from(recoveryHash(code), "hex");
    const stored = Buffer.from(/^[a-f0-9]{64}$/.test(user?.recoveryCodeHash ?? "") ? user.recoveryCodeHash : "0".repeat(64), "hex");
    if (!user?.recoveryCodeHash || !timingSafeEqual(candidate, stored)) throw failure("Invalid recovery details", 401);
    const salt = randomBytes(16).toString("hex");
    const passwordHash = (await scrypt(newPassword, salt, 64)).toString("hex");
    const replacementCode = newRecoveryCode();
    await this.#commit((state) => {
      const current = state.users.get(user.id);
      if (!current || current.recoveryCodeHash !== user.recoveryCodeHash) throw failure("Invalid recovery details", 401);
      state.users.set(user.id, { ...current, passwordHash, salt, recoveryCodeHash: recoveryHash(replacementCode) });
      for (const [hash, session] of state.sessions) if (session.userId === user.id) state.sessions.delete(hash);
    });
    return { userId: user.id, replacementCode };
  }

  authenticate(token) {
    if (typeof token !== "string" || !/^[a-zA-Z0-9_-]{43}$/.test(token)) return null;
    const session = this.sessions.get(tokenHash(token));
    if (!session || session.expiresAt <= Date.now()) return null;
    const user = this.users.get(session.userId);
    return user ? this.publicUser(user) : null;
  }

  async logout(token) {
    if (typeof token !== "string") return;
    return this.#commit((state) => { state.sessions.delete(tokenHash(token)); });
  }
  publicUser(user) { return { id: user.id, name: user.name, email: user.email, createdAt: user.createdAt, recoveryCodeConfigured: typeof user.recoveryCodeHash === "string" && /^[a-f0-9]{64}$/.test(user.recoveryCodeHash) }; }
  #createSession(sessions, userId) {
    for (const [hash, session] of sessions) if (session.expiresAt <= Date.now()) sessions.delete(hash);
    const owned = [...sessions.values()].filter((session) => session.userId === userId);
    while (owned.length >= 20) sessions.delete(owned.shift().tokenHash);
    const token = randomBytes(32).toString("base64url");
    const expiresAt = Date.now() + 1000 * 60 * 60 * 12;
    const hash = tokenHash(token);
    sessions.set(hash, { tokenHash: hash, userId, expiresAt });
    return { token, expiresAt: new Date(expiresAt).toISOString() };
  }
}
