// Test-only: deny non-loopback fetches and TCP connections in the server process.
import net from "node:net";
import { writeFile } from "node:fs/promises";

const local = new Set(["127.0.0.1", "::1", "localhost"]);
const originalFetch = globalThis.fetch;
globalThis.fetch = (input, options) => {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  if (!local.has(url.hostname)) return Promise.reject(new Error("Test network unavailable"));
  return originalFetch(input, options);
};
const originalConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host = first && typeof first === "object" ? first.host : typeof args[1] === "string" ? args[1] : null;
  if (host && !local.has(host)) {
    queueMicrotask(() => this.emit("error", Object.assign(new Error("Test network unavailable"), { code: "ENETUNREACH" })));
    return this;
  }
  return originalConnect.apply(this, args);
};
try { await fetch("https://example.invalid/"); throw new Error("Offline fixture failed"); }
catch (error) { if (error.message !== "Test network unavailable") throw error; }
await new Promise((resolve, reject) => {
  const socket = net.connect({ host: "203.0.113.1", port: 443 });
  socket.once("connect", () => { socket.destroy(); reject(new Error("Offline TCP fixture failed")); });
  socket.once("error", (error) => { socket.destroy(); if (error.code === "ENETUNREACH") resolve(); else reject(error); });
});
if (process.env.BUSINESSOS_TEST_OFFLINE_MARKER) await writeFile(process.env.BUSINESSOS_TEST_OFFLINE_MARKER, "external fetch and TCP blocked");
