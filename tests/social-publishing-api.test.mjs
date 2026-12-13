import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("social publishing API isolates and freezes approved scheduled revisions", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-social-api-"));
  const child = spawn(process.execPath, ["apps/server.mjs"], {
    env: {
      ...process.env,
      BUSINESSOS_DATA_ROOT: root,
      BUSINESSOS_STORAGE: "json",
      HOST: "127.0.0.1",
      PORT: "0",
    },
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  try {
    const origin = await new Promise((resolve, reject) => {
      let output = "";
      const timer = setTimeout(
        () => reject(new Error("Server startup timeout")),
        15000,
      );
      child.stdout.on("data", (chunk) => {
        output += chunk;
        const match = output.match(
          /BusinessOS dashboard: (http:\/\/127\.0\.0\.1:\d+)/,
        );
        if (match) {
          clearTimeout(timer);
          resolve(match[1]);
        }
      });
      child.once("exit", () => reject(new Error("Server exited")));
    });
    const call = async (path, { method = "GET", input, token } = {}) => {
      const response = await fetch(`${origin}${path}`, {
        method,
        headers: {
          ...(input ? { "content-type": "application/json" } : {}),
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        ...(input ? { body: JSON.stringify(input) } : {}),
      });
      return { status: response.status, data: await response.json() };
    };
    const register = async (email) =>
      call("/api/auth/register", {
        method: "POST",
        input: { name: email, email, password: "Synthetic-social-2026" },
      });
    const first = await register("social-one@example.test"),
      second = await register("social-two@example.test");
    const token = first.data.session.token,
      other = second.data.session.token;
    const pixel =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    const media = await call("/api/social-publishing/media", {
      method: "POST",
      token,
      input: {
        dataBase64: pixel,
        mimeType: "image/png",
        altText: "One pixel sample",
      },
    });
    assert.equal(media.status, 201);
    assert.equal(media.data.publicUrl, null);
    assert.equal(
      (await call("/api/social-publishing/media", { token: other })).data
        .length,
      0,
    );
    const linkedIn = await call("/api/social-publishing/connections/linkedin", {
      method: "PUT",
      token,
      input: { organizationId: "123456", accessToken: "secret-linkedin-token" },
    });
    assert.equal(linkedIn.status, 200);
    const connections = await call("/api/social-publishing/connections", {
      token,
    });
    assert.equal(connections.data.linkedIn, true);
    assert.doesNotMatch(
      JSON.stringify(connections.data),
      /secret-linkedin-token/,
    );
    const input = {
      title: "Verified update",
      goal: "awareness",
      evidence: [{ source: "catalog", id: "s1", excerpt: "Verified service" }],
      keywords: [],
      media: { kind: "none" },
      destinations: [
        {
          network: "linkedin",
          destinationId: "org-1",
          text: "A verified service update.",
        },
      ],
    };
    const draft = await call("/api/social-publishing/drafts", {
      method: "POST",
      token,
      input,
    });
    assert.equal(draft.status, 201);
    assert.equal(
      (await call("/api/social-publishing", { token: other })).data.records
        .length,
      0,
    );
    assert.equal(
      (
        await call(`/api/social-publishing/${draft.data.id}/approve`, {
          method: "POST",
          token,
          input: { expectedRevision: 1, expectedContentHash: "0".repeat(64) },
        })
      ).status,
      409,
    );
    const approved = await call(
      `/api/social-publishing/${draft.data.id}/approve`,
      {
        method: "POST",
        token,
        input: {
          expectedRevision: 1,
          expectedContentHash: draft.data.contentHash,
        },
      },
    );
    assert.equal(approved.data.status, "approved");
    const scheduled = await call(
      `/api/social-publishing/${draft.data.id}/schedule`,
      {
        method: "POST",
        token,
        input: { publishAt: "2026-12-01T10:00:00.000Z" },
      },
    );
    assert.equal(scheduled.data.jobs.length, 1);
    assert.equal(
      (await call("/api/workspace/export", { token })).data.data
        .socialPublishing.records.length,
      1,
    );
  } finally {
    if (child.exitCode === null)
      await new Promise((resolve) => {
        child.once("exit", resolve);
        child.send({ type: "businessos.shutdown" });
      });
    await rm(root, { recursive: true, force: true });
  }
});
