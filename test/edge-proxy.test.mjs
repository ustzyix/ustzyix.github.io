import test from "node:test";
import assert from "node:assert/strict";
import {
  EDGE_CSP,
  applySecurityHeaders,
  handleEdgeRequest
} from "../edge/proxy.mjs";

test("adds response security headers without changing content metadata", async () => {
  const response = applySecurityHeaders(
    new Response("asset", {
      headers: {
        "Content-Type": "image/webp",
        "Cache-Control": "public, max-age=600",
        "X-Powered-By": "unexpected"
      }
    }),
    new URL("https://gallery.example.test/")
  );

  assert.equal(response.headers.get("Content-Security-Policy"), EDGE_CSP);
  assert.match(EDGE_CSP, /frame-ancestors 'none'/);
  assert.equal(response.headers.get("X-Frame-Options"), "DENY");
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(response.headers.get("Referrer-Policy"), "strict-origin-when-cross-origin");
  assert.equal(response.headers.get("Strict-Transport-Security"), "max-age=31536000");
  assert.equal(response.headers.get("Content-Type"), "image/webp");
  assert.equal(response.headers.get("Cache-Control"), "public, max-age=600");
  assert.equal(response.headers.has("X-Powered-By"), false);
  assert.equal(await response.text(), "asset");
});

test("does not emit HSTS for an HTTP request", () => {
  const response = applySecurityHeaders(new Response("ok"), new URL("http://localhost/"));
  assert.equal(response.headers.has("Strict-Transport-Security"), false);
});

test("proxies the original path and query to the fixed GitHub Pages origin", async () => {
  let upstream;
  const response = await handleEdgeRequest(
    new Request("https://gallery.example.test/videos/preview/demo.mp4?v=abc&download=1"),
    {
      originUrl: "https://ustzyix.github.io",
      fetcher: async (request) => {
        upstream = request;
        return new Response("video", { status: 206, headers: { "Content-Range": "bytes 0-4/10" } });
      }
    }
  );

  assert.equal(upstream.url, "https://ustzyix.github.io/videos/preview/demo.mp4?v=abc&download=1");
  assert.equal(response.status, 206);
  assert.equal(response.headers.get("Content-Range"), "bytes 0-4/10");
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(await response.text(), "video");
});

test("forwards range validators but never forwards cookies or authorization", async () => {
  let upstream;
  await handleEdgeRequest(
    new Request("https://gallery.example.test/video.mp4", {
      headers: {
        Range: "bytes=0-99",
        "If-Range": '"asset-tag"',
        Cookie: "session=private",
        Authorization: "Bearer private"
      }
    }),
    {
      originUrl: "https://ustzyix.github.io",
      fetcher: async (request) => {
        upstream = request;
        return new Response(null, { status: 200 });
      }
    }
  );

  assert.equal(upstream.headers.get("Range"), "bytes=0-99");
  assert.equal(upstream.headers.get("If-Range"), '"asset-tag"');
  assert.equal(upstream.headers.has("Cookie"), false);
  assert.equal(upstream.headers.has("Authorization"), false);
});

test("rejects non-GET/HEAD methods without contacting the origin", async () => {
  let called = false;
  const response = await handleEdgeRequest(
    new Request("https://gallery.example.test/submit", { method: "POST" }),
    {
      originUrl: "https://ustzyix.github.io",
      fetcher: async () => {
        called = true;
        return new Response("unexpected");
      }
    }
  );

  assert.equal(response.status, 405);
  assert.equal(response.headers.get("Allow"), "GET, HEAD");
  assert.equal(called, false);
});

test("rejects any origin outside the fixed GitHub Pages host", async () => {
  const response = await handleEdgeRequest(
    new Request("https://gallery.example.test/"),
    {
      originUrl: "https://attacker.example",
      fetcher: async () => new Response("unexpected")
    }
  );

  assert.equal(response.status, 500);
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.match(await response.text(), /origin is not allowed/i);
});

test("returns a non-cacheable 502 when the origin fetch fails", async () => {
  const response = await handleEdgeRequest(
    new Request("https://gallery.example.test/"),
    {
      originUrl: "https://ustzyix.github.io",
      fetcher: async () => {
        throw new Error("private network detail");
      }
    }
  );

  assert.equal(response.status, 502);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.doesNotMatch(await response.text(), /private network detail/);
});
