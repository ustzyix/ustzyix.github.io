import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  createSessionToken,
  verifySessionToken,
  isAllowedLogin,
  isAllowedGithubUser,
  detectImageContentType,
  detectVideoContentType,
  sanitizeImageFilename,
  buildImageObjectKey
} from "../cms/worker/src/index.mjs";
import worker from "../cms/worker/src/index.mjs";

if (typeof globalThis.FixedLengthStream !== "function") {
  globalThis.FixedLengthStream = class TestFixedLengthStream {
    constructor(expectedLength) {
      let received = 0;
      const stream = new TransformStream({
        transform(chunk, controller) {
          received += chunk.byteLength;
          if (received > expectedLength) throw new TypeError("Fixed-length stream exceeded its size.");
          controller.enqueue(chunk);
        },
        flush() {
          if (received !== expectedLength) throw new TypeError("Fixed-length stream size mismatch.");
        }
      });
      this.readable = stream.readable;
      this.writable = stream.writable;
    }
  };
}

const workerSource = await readFile(new URL("../cms/worker/src/index.mjs", import.meta.url), "utf8");
const config = await readFile(new URL("../cms/worker/wrangler.toml", import.meta.url), "utf8");

const secret = "test-session-secret-with-more-than-32-characters";
const now = 1_800_000_000;

test("session tokens are signed, scoped to Content Studio, and expire", async () => {
  const token = await createSessionToken({
    iss: "ustzyix-cms",
    aud: "admin",
    sub: 85784562,
    login: "authorized-user",
    iat: now,
    exp: now + 600
  }, secret);

  const verified = await verifySessionToken(token, secret, now);
  assert.equal(verified.login, "authorized-user");
  assert.equal(verified.sub, 85784562);
  assert.equal(await verifySessionToken(token, secret, now + 601), null);
});

test("session verification rejects tampering and a different signing secret", async () => {
  const token = await createSessionToken({
    iss: "ustzyix-cms",
    aud: "admin",
    sub: 1,
    login: "authorized-user",
    exp: now + 600
  }, secret);
  const [payload, signature] = token.split(".");
  const tampered = payload.slice(0, -1) + (payload.endsWith("a") ? "b" : "a") + "." + signature;
  assert.equal(await verifySessionToken(tampered, secret, now), null);
  assert.equal(await verifySessionToken(token, secret + "-wrong", now), null);
});

test("single-account allowlist matching is case-insensitive and rejects other accounts", () => {
  assert.equal(isAllowedLogin("Authorized-User", "authorized-user"), true);
  assert.equal(isAllowedLogin("other-user", "authorized-user"), false);
  assert.equal(isAllowedLogin("authorized-user", ""), false);
  assert.equal(isAllowedLogin("", "authorized-user"), false);
  assert.equal(isAllowedGithubUser({ id: 42, login: "Authorized-User" }, "authorized-user", "42"), true);
  assert.equal(isAllowedGithubUser({ id: 43, login: "authorized-user" }, "authorized-user", "42"), false);
  assert.equal(isAllowedGithubUser({ id: 42, login: "other-user" }, "authorized-user", "42"), false);
});

test("Worker protects dashboard assets and exposes no mutation or upload routes", () => {
  assert.match(workerSource, /readSession\(request, env\)/);
  assert.match(workerSource, /isAllowedGithubUser\(profile, env\.CMS_ALLOWED_GITHUB_LOGIN, env\.CMS_ALLOWED_GITHUB_USER_ID\)/);
  assert.match(workerSource, /String\(session\.sub\) !== String\(env\.CMS_ALLOWED_GITHUB_USER_ID\)/);
  assert.match(workerSource, /env\.ASSETS\.fetch\(assetRequest\)/);
  assert.match(workerSource, /code_challenge_method", "S256"/);
  assert.match(workerSource, /code_verifier: parts\[2\]/);
  assert.match(workerSource, /\/auth\/callback/);
  assert.match(workerSource, /\/auth\/logout/);
  assert.doesNotMatch(workerSource, /\/api\/upload|\/api\/delete|\/api\/publish|TELEMETRY_DB|R2_BUCKET/);
  assert.match(config, /run_worker_first = true/);
  assert.match(config, /CMS_WORKER_ORIGIN/);
  assert.match(config, /CMS_SITE_ORIGIN/);
  assert.match(config, /CMS_R2_PUBLIC_ORIGIN/);
  assert.match(config, /binding = "MEDIA_BUCKET"/);
  assert.match(config, /bucket_name = "ustzyix-media"/);
});


const workerOrigin = "https://ustzyix-content-studio.nearzaaaaaa007.workers.dev";
const publicR2Origin = "https://pub-136d21b0407849eb8991fe8b9088aebe.r2.dev";
const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

async function sessionCookie() {
  const token = await createSessionToken({
    iss: "ustzyix-cms",
    aud: "admin",
    sub: 85784562,
    login: "ustzyix",
    exp: Math.floor(Date.now() / 1000) + 600
  }, secret);
  return "__Host-cms_session=" + token;
}

function makeR2Bucket() {
  const writes = [];
  return {
    writes,
    async list(options) {
      assert.equal(options.prefix, "images/");
      assert.equal(options.limit, 100);
      assert.deepEqual(options.include, ["customMetadata"]);
      return {
        objects: [{
          key: "images/existing.jpg",
          size: 1234,
          uploaded: new Date("2026-11-29T00:00:00.000Z"),
          customMetadata: { originalName: "existing.jpg" }
        }, {
          key: "images/cms-123e4567-e89b-12d3-a456-426614174000.png",
          size: 2048,
          uploaded: new Date("2026-11-29T00:10:00.000Z"),
          customMetadata: { originalName: "owned.png", source: "content-studio", uploadedBy: "ustzyix" }
        }],
        truncated: false,
        cursor: null
      };
    },
    async put(key, body, options) {
      writes.push({ key, body, options });
      return { key, size: body.byteLength, uploaded: new Date("2026-11-29T01:00:00.000Z") };
    },
    async head(key) {
      if (key === "images/cms-123e4567-e89b-12d3-a456-426614174000.png") {
        return { customMetadata: { source: "content-studio", uploadedBy: "ustzyix" } };
      }
      if (key === "images/cms-123e4567-e89b-12d3-a456-426614174001.png") {
        return { customMetadata: { source: "legacy-import", uploadedBy: "ustzyix" } };
      }
      return null;
    },
    async delete(key) { this.deleted = (this.deleted || []).concat(key); }
  };
}

function cmsEnv(bucket) {
  return {
    CMS_WORKER_ORIGIN: workerOrigin,
    CMS_SESSION_SECRET: secret,
    CMS_ALLOWED_GITHUB_LOGIN: "ustzyix",
    CMS_ALLOWED_GITHUB_USER_ID: "85784562",
    CMS_R2_PUBLIC_ORIGIN: publicR2Origin,
    MEDIA_BUCKET: bucket
  };
}

test("image content sniffing accepts supported raster formats and rejects SVG or unknown data", () => {
  assert.equal(detectImageContentType(pngBytes), "image/png");
  assert.equal(detectImageContentType(new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0x00, 0x00, 0x00, 0x00])), "image/jpeg");
  assert.equal(detectImageContentType(new TextEncoder().encode("<svg><script/>")), null);
  assert.equal(sanitizeImageFilename("../../my image.png"), "my image.png");
  assert.equal(sanitizeImageFilename("โฟลเดอร์/ภาพ ทดสอบ 01.jpg"), "ภาพ ทดสอบ 01.jpg");
  assert.equal(buildImageObjectKey("1000041493.jpg", "jpg"), "images/1000041493.jpg");
  assert.equal(buildImageObjectKey("1000041493.jpg", "jpg", 2), "images/1000041493-2.jpg");
});

test("R2 image inventory requires an authenticated single-account session", async () => {
  const bucket = makeR2Bucket();
  const response = await worker.fetch(
    new Request(workerOrigin + "/api/media/images"),
    cmsEnv(bucket)
  );
  assert.equal(response.status, 401);
  assert.equal(bucket.writes.length, 0);
});

test("authenticated R2 image inventory returns only image metadata and public URLs", async () => {
  const bucket = makeR2Bucket();
  const response = await worker.fetch(
    new Request(workerOrigin + "/api/media/images", {
      headers: { Cookie: await sessionCookie() }
    }),
    cmsEnv(bucket)
  );
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.items.length, 2);
  assert.equal(result.items[0].key, "images/existing.jpg");
  assert.equal(result.items[0].url, publicR2Origin + "/images/existing.jpg");
  assert.equal(result.items[0].deletable, false);
  assert.equal(result.items[1].deletable, true);
  assert.equal(result.hasMore, false);
});

test("R2 inventory stops pagination when the bucket repeats the incoming cursor", async () => {
  const bucket = makeR2Bucket();
  bucket.list = async (options) => ({
    objects: [{
      key: "images/existing.jpg",
      size: 1234,
      uploaded: new Date("2026-11-29T00:00:00.000Z"),
      customMetadata: { originalName: "existing.jpg" }
    }],
    truncated: true,
    cursor: options.cursor
  });
  const response = await worker.fetch(
    new Request(workerOrigin + "/api/media/images?cursor=stuck-cursor", {
      headers: { Cookie: await sessionCookie() }
    }),
    cmsEnv(bucket)
  );
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.items.length, 1);
  assert.equal(result.hasMore, false);
  assert.equal(result.nextCursor, null);
});

test("R2 image upload is authenticated, origin-checked, content-sniffed, and additive", async () => {
  const bucket = makeR2Bucket();
  const response = await worker.fetch(
    new Request(workerOrigin + "/api/media/images", {
      method: "POST",
      headers: {
        Cookie: await sessionCookie(),
        Origin: workerOrigin,
        "X-CMS-Request": "1",
        "X-File-Name": "../../new image.png",
        "Content-Type": "image/png"
      },
      body: pngBytes
    }),
    cmsEnv(bucket)
  );
  assert.equal(response.status, 201);
  const result = await response.json();
  assert.equal(result.uploaded, true);
  assert.equal(result.item.key, "images/new image.png");
  assert.equal(result.item.name, "new image.png");
  assert.equal(result.item.size, pngBytes.byteLength);
  assert.equal(bucket.writes.length, 1);
  assert.equal(bucket.writes[0].options.httpMetadata.contentType, "image/png");
  assert.equal(bucket.writes[0].options.customMetadata.uploadedBy, "ustzyix");
  assert.equal(bucket.writes[0].options.customMetadata.originalName, "new image.png");
  assert.equal(bucket.writes[0].options.onlyIf.get("If-None-Match"), "*");
});


test("R2 upload preserves the source filename and adds a numeric suffix on collision", async () => {
  const bucket = makeR2Bucket();
  const attempted = [];
  const originalPut = bucket.put.bind(bucket);
  bucket.put = async (key, body, options) => {
    attempted.push({ key, condition: options.onlyIf.get("If-None-Match") });
    if (key === "images/1000041493.jpg") return null;
    return originalPut(key, body, options);
  };
  const response = await worker.fetch(
    new Request(workerOrigin + "/api/media/images", {
      method: "POST",
      headers: {
        Cookie: await sessionCookie(),
        Origin: workerOrigin,
        "X-CMS-Request": "1",
        "X-File-Name": "1000041493.jpg",
        "Content-Type": "image/jpeg"
      },
      body: new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0x00, 0x00, 0x00, 0x00])
    }),
    cmsEnv(bucket)
  );
  assert.equal(response.status, 201);
  const result = await response.json();
  assert.equal(result.item.key, "images/1000041493-2.jpg");
  assert.equal(result.item.name, "1000041493.jpg");
  assert.deepEqual(attempted, [
    { key: "images/1000041493.jpg", condition: "*" },
    { key: "images/1000041493-2.jpg", condition: "*" }
  ]);
  assert.equal(bucket.writes[0].key, "images/1000041493-2.jpg");
});

test("R2 deletion accepts original-name keys only when CMS ownership metadata matches", async () => {
  const bucket = makeR2Bucket();
  bucket.head = async (key) => key === "images/1000041493.jpg"
    ? { customMetadata: { source: "content-studio", uploadedBy: "ustzyix" } }
    : null;
  const response = await worker.fetch(
    new Request(workerOrigin + "/api/media/images?key=" + encodeURIComponent("images/1000041493.jpg"), {
      method: "DELETE",
      headers: { Cookie: await sessionCookie(), Origin: workerOrigin, "X-CMS-Request": "1" }
    }),
    cmsEnv(bucket)
  );
  assert.equal(response.status, 200);
  assert.deepEqual(bucket.deleted, ["images/1000041493.jpg"]);
});

test("R2 image upload rejects cross-origin, unsupported, and mismatched payloads without writes", async () => {
  const bucket = makeR2Bucket();
  const cookie = await sessionCookie();
  const crossOrigin = await worker.fetch(
    new Request(workerOrigin + "/api/media/images", {
      method: "POST",
      headers: { Cookie: cookie, Origin: "https://evil.example", "X-CMS-Request": "1", "Content-Type": "image/png" },
      body: pngBytes
    }),
    cmsEnv(bucket)
  );
  assert.equal(crossOrigin.status, 403);

  const unsupported = await worker.fetch(
    new Request(workerOrigin + "/api/media/images", {
      method: "POST",
      headers: { Cookie: cookie, Origin: workerOrigin, "X-CMS-Request": "1", "Content-Type": "image/svg+xml" },
      body: new TextEncoder().encode("<svg/>")
    }),
    cmsEnv(bucket)
  );
  assert.equal(unsupported.status, 415);

  const mismatch = await worker.fetch(
    new Request(workerOrigin + "/api/media/images", {
      method: "POST",
      headers: { Cookie: cookie, Origin: workerOrigin, "X-CMS-Request": "1", "Content-Type": "image/jpeg" },
      body: pngBytes
    }),
    cmsEnv(bucket)
  );
  assert.equal(mismatch.status, 415);
  assert.equal(bucket.writes.length, 0);
});

test("R2 deletion requires same-origin request and deletes only CMS-owned objects", async () => {
  const bucket = makeR2Bucket();
  const cookie = await sessionCookie();
  const key = "images/cms-123e4567-e89b-12d3-a456-426614174000.png";

  const missingOrigin = await worker.fetch(
    new Request(workerOrigin + "/api/media/images?key=" + encodeURIComponent(key), {
      method: "DELETE",
      headers: { Cookie: cookie, "X-CMS-Request": "1" }
    }),
    cmsEnv(bucket)
  );
  assert.equal(missingOrigin.status, 403);
  assert.equal((bucket.deleted || []).length, 0);

  const unmanaged = await worker.fetch(
    new Request(workerOrigin + "/api/media/images?key=" + encodeURIComponent("images/cms-123e4567-e89b-12d3-a456-426614174001.png"), {
      method: "DELETE",
      headers: { Cookie: cookie, Origin: workerOrigin, "X-CMS-Request": "1" }
    }),
    cmsEnv(bucket)
  );
  assert.equal(unmanaged.status, 403);
  assert.equal((bucket.deleted || []).length, 0);

  const invalidKey = await worker.fetch(
    new Request(workerOrigin + "/api/media/images?key=" + encodeURIComponent("other/old-project.png"), {
      method: "DELETE",
      headers: { Cookie: cookie, Origin: workerOrigin, "X-CMS-Request": "1" }
    }),
    cmsEnv(bucket)
  );
  assert.equal(invalidKey.status, 400);
  assert.equal((bucket.deleted || []).length, 0);

  const deleted = await worker.fetch(
    new Request(workerOrigin + "/api/media/images?key=" + encodeURIComponent(key), {
      method: "DELETE",
      headers: { Cookie: cookie, Origin: workerOrigin, "X-CMS-Request": "1" }
    }),
    cmsEnv(bucket)
  );
  assert.equal(deleted.status, 200);
  assert.deepEqual(await deleted.json(), { deleted: true, key });
  assert.deepEqual(bucket.deleted, [key]);
});

test("R2 image API rejects unsupported methods and requires a valid R2 binding", async () => {
  const bucket = makeR2Bucket();
  const response = await worker.fetch(
    new Request(workerOrigin + "/api/media/images", {
      method: "PUT",
      headers: { Cookie: await sessionCookie() }
    }),
    cmsEnv(bucket)
  );
  assert.equal(response.status, 405);
  assert.equal(bucket.writes.length, 0);
  assert.equal((bucket.deleted || []).length, 0);

  const unavailable = await worker.fetch(
    new Request(workerOrigin + "/api/media/images", {
      headers: { Cookie: await sessionCookie() }
    }),
    { ...cmsEnv(bucket), MEDIA_BUCKET: undefined }
  );
  assert.equal(unavailable.status, 503);
});


const mp4Bytes = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x00, 0x00]);
const webmBytes = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);

function makeVideoBucket() {
  const writes = [];
  return {
    writes,
    async list(options) {
      assert.equal(options.prefix, "videos/");
      assert.equal(options.limit, 100);
      assert.deepEqual(options.include, ["customMetadata"]);
      return {
        objects: [{
          key: "videos/existing.mp4",
          size: 4096,
          uploaded: new Date("2026-11-29T00:00:00.000Z"),
          customMetadata: {}
        }, {
          key: "videos/cms-demo.webm",
          size: 2048,
          uploaded: new Date("2026-11-29T00:10:00.000Z"),
          customMetadata: { originalName: "demo.webm", source: "content-studio", uploadedBy: "ustzyix" }
        }, {
          key: "videos/preview/existing.preview.mp4",
          size: 512,
          customMetadata: {}
        }],
        truncated: false,
        cursor: null
      };
    },
    async put(key, body, options) {
      const reader = body.getReader();
      const chunks = [];
      let size = 0;
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        chunks.push(part.value);
        size += part.value.byteLength;
      }
      writes.push({ key, size, options, chunks });
      return { key, size, uploaded: new Date("2026-11-29T02:00:00.000Z") };
    }
  };
}

test("video signature detection accepts MP4 and WebM and rejects unrelated content", () => {
  assert.equal(detectVideoContentType(mp4Bytes), "video/mp4");
  assert.equal(detectVideoContentType(webmBytes), "video/webm");
  assert.equal(detectVideoContentType(new TextEncoder().encode("<html>hello</html>")), null);
});

test("authenticated R2 video inventory returns direct video objects only", async () => {
  const bucket = makeVideoBucket();
  const response = await worker.fetch(
    new Request(workerOrigin + "/api/media/videos", { headers: { Cookie: await sessionCookie() } }),
    cmsEnv(bucket)
  );
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.items.length, 2);
  assert.equal(result.items[0].key, "videos/existing.mp4");
  assert.equal(result.items[0].managedByCms, false);
  assert.equal(result.items[1].managedByCms, true);
  assert.equal(result.items[0].url, publicR2Origin + "/videos/existing.mp4");
  assert.equal(result.hasMore, false);
});

test("R2 video inventory requires an authenticated session", async () => {
  const response = await worker.fetch(
    new Request(workerOrigin + "/api/media/videos"),
    cmsEnv(makeVideoBucket())
  );
  assert.equal(response.status, 401);
});


test("R2 video deletion requires an authenticated same-origin CMS-owned object", async () => {
  const bucket = makeVideoBucket();
  bucket.deleted = [];
  const cookie = await sessionCookie();
  const key = "videos/demo.webm";
  bucket.head = async (requestedKey) => requestedKey === key
    ? { customMetadata: { source: "content-studio", uploadedBy: "ustzyix" } }
    : null;
  bucket.delete = async (requestedKey) => bucket.deleted.push(requestedKey);

  const unauthenticated = await worker.fetch(
    new Request(workerOrigin + "/api/media/videos?key=" + encodeURIComponent(key), {
      method: "DELETE", headers: { Origin: workerOrigin, "X-CMS-Request": "1" }
    }),
    cmsEnv(bucket)
  );
  assert.equal(unauthenticated.status, 401);

  const missingOrigin = await worker.fetch(
    new Request(workerOrigin + "/api/media/videos?key=" + encodeURIComponent(key), {
      method: "DELETE", headers: { Cookie: cookie, "X-CMS-Request": "1" }
    }),
    cmsEnv(bucket)
  );
  assert.equal(missingOrigin.status, 403);

  const invalidKey = await worker.fetch(
    new Request(workerOrigin + "/api/media/videos?key=" + encodeURIComponent("videos/preview/demo.mp4"), {
      method: "DELETE",
      headers: { Cookie: cookie, Origin: workerOrigin, "X-CMS-Request": "1" }
    }),
    cmsEnv(bucket)
  );
  assert.equal(invalidKey.status, 400);

  const missingObject = await worker.fetch(
    new Request(workerOrigin + "/api/media/videos?key=" + encodeURIComponent("videos/missing.mp4"), {
      method: "DELETE",
      headers: { Cookie: cookie, Origin: workerOrigin, "X-CMS-Request": "1" }
    }),
    cmsEnv(bucket)
  );
  assert.equal(missingObject.status, 404);

  const crossOrigin = await worker.fetch(
    new Request(workerOrigin + "/api/media/videos?key=" + encodeURIComponent(key), {
      method: "DELETE",
      headers: { Cookie: cookie, Origin: "https://attacker.example", "X-CMS-Request": "1" }
    }),
    cmsEnv(bucket)
  );
  assert.equal(crossOrigin.status, 403);
  assert.deepEqual(bucket.deleted, []);
});

test("R2 video deletion rejects unmanaged and other-user objects without deleting", async () => {
  const bucket = makeVideoBucket();
  bucket.deleted = [];
  const cookie = await sessionCookie();
  bucket.head = async (key) => ({
    customMetadata: key === "videos/unmanaged.mp4"
      ? {}
      : { source: "content-studio", uploadedBy: "another-user" }
  });
  bucket.delete = async (key) => bucket.deleted.push(key);

  for (const key of ["videos/unmanaged.mp4", "videos/other-user.webm"]) {
    const response = await worker.fetch(
      new Request(workerOrigin + "/api/media/videos?key=" + encodeURIComponent(key), {
        method: "DELETE",
        headers: { Cookie: cookie, Origin: workerOrigin, "X-CMS-Request": "1" }
      }),
      cmsEnv(bucket)
    );
    assert.equal(response.status, 403);
  }
  assert.deepEqual(bucket.deleted, []);
});

test("R2 video deletion removes a CMS-owned object after server-side ownership verification", async () => {
  const bucket = makeVideoBucket();
  const key = "videos/1000041493.mp4";
  bucket.deleted = [];
  bucket.head = async (requestedKey) => requestedKey === key
    ? { customMetadata: { source: "content-studio", uploadedBy: "ustzyix" } }
    : null;
  bucket.delete = async (requestedKey) => bucket.deleted.push(requestedKey);

  const response = await worker.fetch(
    new Request(workerOrigin + "/api/media/videos?key=" + encodeURIComponent(key), {
      method: "DELETE",
      headers: { Cookie: await sessionCookie(), Origin: workerOrigin, "X-CMS-Request": "1" }
    }),
    cmsEnv(bucket)
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { deleted: true, key });
  assert.deepEqual(bucket.deleted, [key]);
});

test("R2 video upload streams a signature-checked MP4 without overwriting", async () => {
  const bucket = makeVideoBucket();
  const response = await worker.fetch(
    new Request(workerOrigin + "/api/media/videos", {
      method: "POST",
      headers: {
        Cookie: await sessionCookie(),
        Origin: workerOrigin,
        "X-CMS-Request": "1",
        "X-File-Name": "Demo%20Clip.mp4",
        "Content-Type": "video/mp4",
        "Content-Length": String(mp4Bytes.byteLength)
      },
      body: mp4Bytes
    }),
    cmsEnv(bucket)
  );
  assert.equal(response.status, 201);
  const result = await response.json();
  assert.equal(result.item.key, "videos/Demo Clip.mp4");
  assert.equal(result.item.name, "Demo Clip.mp4");
  assert.equal(bucket.writes.length, 1);
  assert.equal(bucket.writes[0].size, mp4Bytes.byteLength);
  assert.equal(bucket.writes[0].options.onlyIf.get("If-None-Match"), "*");
  assert.equal(bucket.writes[0].options.customMetadata.source, "content-studio");
});

test("R2 video upload rejects a filename collision instead of overwriting", async () => {
  const bucket = makeVideoBucket();
  bucket.put = async (_key, body) => {
    const reader = body.getReader();
    while (true) {
      const part = await reader.read();
      if (part.done) break;
    }
    return null;
  };
  const response = await worker.fetch(
    new Request(workerOrigin + "/api/media/videos", {
      method: "POST",
      headers: {
        Cookie: await sessionCookie(), Origin: workerOrigin, "X-CMS-Request": "1",
        "X-File-Name": "existing.mp4", "Content-Type": "video/mp4",
        "Content-Length": String(mp4Bytes.byteLength)
      },
      body: mp4Bytes
    }),
    cmsEnv(bucket)
  );
  assert.equal(response.status, 409);
});

test("R2 video upload rejects invalid signatures and files above the configured limit", async () => {
  const bucket = makeVideoBucket();
  const cookie = await sessionCookie();
  const mismatch = await worker.fetch(
    new Request(workerOrigin + "/api/media/videos", {
      method: "POST",
      headers: {
        Cookie: cookie, Origin: workerOrigin, "X-CMS-Request": "1",
        "X-File-Name": "not-video.mp4", "Content-Type": "video/mp4",
        "Content-Length": "24"
      },
      body: new TextEncoder().encode("<html>not a video</html>")
    }),
    cmsEnv(bucket)
  );
  assert.equal(mismatch.status, 415);
  const tooLarge = await worker.fetch(
    new Request(workerOrigin + "/api/media/videos", {
      method: "POST",
      headers: {
        Cookie: cookie, Origin: workerOrigin, "X-CMS-Request": "1",
        "X-File-Name": "large.mp4", "Content-Type": "video/mp4",
        "Content-Length": String(100 * 1024 * 1024 + 1)
      },
      body: mp4Bytes
    }),
    cmsEnv(bucket)
  );
  assert.equal(tooLarge.status, 413);
  assert.equal(bucket.writes.length, 0);
});

test("Video Manager UI exposes guarded video deletion only for CMS-managed objects", async () => {
  const html = await readFile(new URL("../.github/cms/public/admin/index.html", import.meta.url), "utf8");
  const js = await readFile(new URL("../.github/cms/public/admin/admin.js", import.meta.url), "utf8");
  assert.match(html, /id="upload-video-button"/);
  assert.match(html, /id="r2-video-grid"/);
  assert.match(html, /media-src 'self' https:\/\/\*\.r2\.dev/);
  assert.match(js, /\/api\/media\/videos/);
  assert.match(js, /async function deleteVideo/);
  assert.match(js, /data-delete-video/);
  assert.match(js, /item\.managedByCms/);
  assert.match(js, /method: "DELETE"/);
});
