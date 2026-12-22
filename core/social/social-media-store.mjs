import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { writeJsonAtomically } from "../storage/atomic-json.mjs";

const clone = structuredClone;
const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};
const types = {
  "image/png": {
    extension: ".png",
    valid: (data) =>
      data
        .subarray(0, 8)
        .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  },
  "image/jpeg": {
    extension: ".jpg",
    valid: (data) =>
      data[0] === 0xff &&
      data[1] === 0xd8 &&
      data.at(-2) === 0xff &&
      data.at(-1) === 0xd9,
  },
  "image/webp": {
    extension: ".webp",
    valid: (data) =>
      data.subarray(0, 4).toString() === "RIFF" &&
      data.subarray(8, 12).toString() === "WEBP",
  },
};
const safeText = (value, label, maximum) => {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.trim().length > maximum
  )
    fail(`${label} is invalid`);
  return value.trim();
};

export class SocialMediaStore {
  #pending = Promise.resolve();
  constructor({
    stateFile,
    mediaRoot,
    publicOrigin = "",
    writeState = writeJsonAtomically,
    clock = () => new Date().toISOString(),
  } = {}) {
    this.stateFile = stateFile;
    this.mediaRoot = resolve(mediaRoot);
    this.publicOrigin = publicOrigin ? new URL(publicOrigin).origin : "";
    if (this.publicOrigin && !this.publicOrigin.startsWith("https://"))
      throw new Error("Social media public origin must use HTTPS");
    this.writeState = writeState;
    this.clock = clock;
    this.assets = [];
  }
  async load() {
    await mkdir(this.mediaRoot, { recursive: true });
    try {
      const state = JSON.parse(await readFile(this.stateFile, "utf8"));
      if (
        state?.schemaVersion !== 1 ||
        !Array.isArray(state.assets) ||
        state.assets.some(
          (item) =>
            typeof item?.id !== "string" ||
            typeof item.ownerId !== "string" ||
            !/^[a-f0-9]{64}$/.test(item.sha256 ?? "") ||
            !/^[a-f0-9]{64}$/.test(item.publicToken ?? "") ||
            !types[item.mimeType] ||
            extname(item.filename) !== types[item.mimeType].extension,
        )
      )
        fail("Invalid social media state");
      this.assets = clone(state.assets);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    return clone(this.assets);
  }
  #commit(change) {
    const operation = this.#pending
      .catch(() => {})
      .then(async () => {
        const assets = clone(this.assets);
        const result = change(assets);
        await this.writeState(this.stateFile, { schemaVersion: 1, assets });
        this.assets = assets;
        return clone(result);
      });
    this.#pending = operation;
    return operation;
  }
  async save(ownerId, input) {
    const type = types[input?.mimeType];
    if (!type) fail("Choose a PNG, JPEG or WebP image");
    const altText = safeText(input.altText, "Image alt text", 500);
    if (
      typeof input.dataBase64 !== "string" ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(input.dataBase64)
    )
      fail("Image data is invalid");
    const data = Buffer.from(input.dataBase64, "base64");
    if (!data.length || data.length > 8_000_000)
      fail("Image must be under 8 MB");
    if (!type.valid(data))
      fail("Image content does not match its declared type");
    const sha256 = createHash("sha256").update(data).digest("hex"),
      filename = `${sha256}${type.extension}`;
    try {
      await writeFile(resolve(this.mediaRoot, filename), data, {
        flag: "wx",
        mode: 0o600,
      });
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
    const item = {
      id: randomUUID(),
      ownerId,
      sha256,
      filename,
      mimeType: input.mimeType,
      bytes: data.length,
      altText,
      publicToken: randomBytes(32).toString("hex"),
      createdAt: this.clock(),
    };
    return this.#commit((assets) => {
      assets.push(item);
      return this.#public(item);
    });
  }
  #public(item) {
    return item
      ? {
          id: item.id,
          sha256: item.sha256,
          mimeType: item.mimeType,
          bytes: item.bytes,
          altText: item.altText,
          publicUrl: this.publicOrigin
            ? `${this.publicOrigin}/api/social-media/${item.publicToken}`
            : null,
          createdAt: item.createdAt,
        }
      : null;
  }
  get(ownerId, assetId) {
    return this.#public(
      this.assets.find(
        (item) => item.ownerId === ownerId && item.id === assetId,
      ),
    );
  }
  list(ownerId) {
    return this.assets
      .filter((item) => item.ownerId === ownerId)
      .map((item) => this.#public(item));
  }
  resolvePublic(token) {
    const item = this.assets.find((asset) => asset.publicToken === token);
    return item
      ? { ...this.#public(item), file: resolve(this.mediaRoot, item.filename) }
      : null;
  }
  async remove(ownerId, assetId) {
    const result = await this.#commit((assets) => {
      const index = assets.findIndex(
        (item) => item.ownerId === ownerId && item.id === assetId,
      );
      if (index < 0) fail("Social media asset not found", 404);
      const [removed] = assets.splice(index, 1);
      return {
        deleted: true,
        id: assetId,
        filename: removed.filename,
        removeFile: !assets.some((item) => item.filename === removed.filename),
      };
    });
    if (result.removeFile)
      try {
        await unlink(resolve(this.mediaRoot, result.filename));
      } catch (error) {
        if (error.code !== "ENOENT")
          throw new Error("Media access was revoked, but file cleanup failed");
      }
    return { deleted: true, id: assetId };
  }
}
