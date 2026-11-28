import test from "node:test";
import assert from "node:assert/strict";
import {
  expectedRemoteMediaObjects,
  verifyRemoteMedia
} from "../scripts/media-remote-check.mjs";

const origin = "https://pub-example.r2.dev/";

test("builds remote object paths for originals and generated video previews", () => {
  assert.deepEqual(expectedRemoteMediaObjects({
    images: ["photo one.jpg"],
    videos: ["clip.final.mp4"],
    audio: ["track.m4a"]
  }), [
    { path: "images/photo one.jpg", contentType: "image/jpeg" },
    { path: "videos/clip.final.mp4", contentType: "video/mp4" },
    { path: "videos/preview/clip.final.preview.mp4", contentType: "video/mp4" },
    { path: "audio/track.m4a", contentType: "audio/mp4" }
  ]);
});

test("verifies HEAD status, content type, and immutable cache metadata", async () => {
  const seen = [];
  const count = await verifyRemoteMedia(origin, [
    { path: "images/a photo.jpg", contentType: "image/jpeg" },
    { path: "videos/preview/clip.preview.mp4", contentType: "video/mp4" }
  ], {
    concurrency: 2,
    fetcher: async (url, options) => {
      seen.push({ url: url.href, method: options.method });
      return new Response(null, {
        status: 200,
        headers: {
          "content-type": url.pathname.endsWith(".jpg") ? "image/jpeg" : "video/mp4",
          "cache-control": "public, max-age=31536000, immutable"
        }
      });
    }
  });
  assert.equal(count, 2);
  assert.equal(seen.length, 2);
  assert.ok(seen.every((item) => item.method === "HEAD"));
  assert.ok(seen.some((item) => item.url.includes("a%20photo.jpg")));
});

test("rejects missing remote objects", async () => {
  await assert.rejects(
    verifyRemoteMedia(origin, [{ path: "images/missing.jpg", contentType: "image/jpeg" }], {
      fetcher: async () => new Response(null, { status: 404 })
    }),
    /expected HTTP 200, received 404/
  );
});

test("rejects incorrect content type and missing immutable cache metadata", async () => {
  await assert.rejects(
    verifyRemoteMedia(origin, [{ path: "videos/clip.mp4", contentType: "video/mp4" }], {
      fetcher: async () => new Response(null, {
        status: 200,
        headers: { "content-type": "text/html", "cache-control": "public, max-age=60" }
      })
    }),
    /expected Content-Type video\/mp4/
  );
});


test("rejects responses without immutable cache metadata", async () => {
  await assert.rejects(
    verifyRemoteMedia(origin, [{ path: "images/photo.jpg", contentType: "image/jpeg" }], {
      fetcher: async () => new Response(null, {
        status: 200,
        headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=60" }
      })
    }),
    /Cache-Control is missing immutable/
  );
});

test("rejects insecure origins and unsafe object paths", async () => {
  await assert.rejects(
    verifyRemoteMedia("http://media.example.test/", [], { fetcher: async () => new Response() }),
    /HTTPS/
  );
  await assert.rejects(
    verifyRemoteMedia(origin, [{ path: "../secret", contentType: "image/jpeg" }], {
      fetcher: async () => new Response()
    }),
    /safe relative path/
  );
});
