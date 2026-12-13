import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { SocialMediaStore } from "../core/social/social-media-store.mjs";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);

test("stores immutable owner media with a random public token and hash", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-social-media-"));
  try {
    const store = new SocialMediaStore({
      stateFile: join(root, "index.json"),
      mediaRoot: join(root, "files"),
      publicOrigin: "https://media.example.test",
    });
    await store.load();
    const asset = await store.save("owner", {
      dataBase64: png.toString("base64"),
      mimeType: "image/png",
      altText: "One pixel sample",
    });
    assert.match(asset.sha256, /^[a-f0-9]{64}$/);
    assert.match(
      asset.publicUrl,
      /^https:\/\/media\.example\.test\/api\/social-media\/[a-f0-9]{64}$/,
    );
    assert.equal(store.get("other", asset.id), null);
    assert.equal(
      store.resolvePublic(new URL(asset.publicUrl).pathname.split("/").pop())
        .sha256,
      asset.sha256,
    );
    const restarted = new SocialMediaStore({
      stateFile: join(root, "index.json"),
      mediaRoot: join(root, "files"),
      publicOrigin: "https://media.example.test",
    });
    await restarted.load();
    assert.equal(restarted.get("owner", asset.id).sha256, asset.sha256);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("keeps local assets private without HTTPS origin and rejects spoofed images", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-social-media-"));
  try {
    const store = new SocialMediaStore({
      stateFile: join(root, "index.json"),
      mediaRoot: join(root, "files"),
    });
    await store.load();
    const asset = await store.save("owner", {
      dataBase64: png.toString("base64"),
      mimeType: "image/png",
      altText: "One pixel",
    });
    assert.equal(asset.publicUrl, null);
    await assert.rejects(
      () =>
        store.save("owner", {
          dataBase64: Buffer.from("not an image").toString("base64"),
          mimeType: "image/png",
          altText: "Fake",
        }),
      /content does not match/,
    );
    assert.equal((await store.remove("owner", asset.id)).deleted, true);
    assert.equal(store.get("owner", asset.id), null);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
