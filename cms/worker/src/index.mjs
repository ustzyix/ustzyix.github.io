import { loadContentSnapshot, publishContentUpdate } from "./github-publisher.mjs";
import { validateNewMediaReferences } from "./content-editor.mjs";
const SESSION_COOKIE = "__Host-cms_session";
const STATE_COOKIE = "__Host-cms_oauth_state";
const SESSION_TTL_SECONDS = 8 * 60 * 60;
const STATE_TTL_SECONDS = 10 * 60;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const PUBLIC_PREFIXES = ["/data/", "/thumbs/", "/videos/posters/"];
const IMAGE_PREFIX = "images/";
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const VIDEO_PREFIX = "videos/";
const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
const VIDEO_CONTENT_TYPES = Object.freeze({ "video/mp4": "mp4", "video/webm": "webm" });
const IMAGE_CONTENT_TYPES = Object.freeze({
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif"
});


function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      ...extraHeaders
    }
  });
}

function textResponse(body, status = 200, extraHeaders = {}) {
  return new Response(body, {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      ...extraHeaders
    }
  });
}

function base64UrlEncode(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function base64UrlDecode(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function hmacKey(secret, usages) {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    usages
  );
}

async function signText(value, secret) {
  const key = await hmacKey(secret, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(value));
  return base64UrlEncode(new Uint8Array(signature));
}

async function verifyText(value, signature, secret) {
  try {
    const key = await hmacKey(secret, ["verify"]);
    return await crypto.subtle.verify("HMAC", key, base64UrlDecode(signature), encoder.encode(value));
  } catch {
    return false;
  }
}

export async function createSessionToken(payload, secret) {
  const encodedPayload = base64UrlEncode(encoder.encode(JSON.stringify(payload)));
  const signature = await signText(encodedPayload, secret);
  return encodedPayload + "." + signature;
}

export async function verifySessionToken(token, secret, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (typeof token !== "string" || typeof secret !== "string" || !secret) return null;
  const parts = token.split(".");
  if (parts.length !== 2 || !(await verifyText(parts[0], parts[1], secret))) return null;
  try {
    const payload = JSON.parse(decoder.decode(base64UrlDecode(parts[0])));
    if (
      payload.iss !== "ustzyix-cms" ||
      payload.aud !== "admin" ||
      !Number.isInteger(payload.sub) ||
      typeof payload.login !== "string" ||
      !Number.isInteger(payload.exp) ||
      payload.exp <= nowSeconds
    ) return null;
    return payload;
  } catch {
    return null;
  }
}

export function isAllowedLogin(login, allowlist) {
  if (typeof login !== "string" || typeof allowlist !== "string") return false;
  const expected = allowlist.trim().toLowerCase();
  return expected.length > 0 && login.trim().toLowerCase() === expected;
}

export function isAllowedGithubUser(profile, allowlist, allowedUserId) {
  return Boolean(
    profile &&
    Number.isSafeInteger(profile.id) &&
    String(profile.id) === String(allowedUserId || "") &&
    isAllowedLogin(profile.login, allowlist)
  );
}

function getCookie(request, name) {
  const header = request.headers.get("Cookie") || "";
  for (const item of header.split(";")) {
    const separator = item.indexOf("=");
    if (separator < 0) continue;
    if (item.slice(0, separator).trim() === name) return item.slice(separator + 1).trim();
  }
  return "";
}

function cookie(name, value, maxAge, sameSite = "Lax") {
  return name + "=" + value + "; Path=/; Max-Age=" + maxAge + "; Secure; HttpOnly; SameSite=" + sameSite;
}

function clearCookie(name) {
  return name + "=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax";
}

function redirect(location, status = 302, headers = {}) {
  return new Response(null, { status, headers: { Location: location, ...headers } });
}

function redirectWithCookies(location, status, cookies) {
  const headers = new Headers({ Location: location });
  for (const value of cookies) headers.append("Set-Cookie", value);
  return new Response(null, { status, headers });
}

function authUnavailable() {
  return json({ error: "CMS authentication is not configured" }, 503);
}

function hasAuthConfig(env) {
  return Boolean(
    env.CMS_GITHUB_CLIENT_ID &&
    env.CMS_GITHUB_CLIENT_SECRET &&
    env.CMS_ALLOWED_GITHUB_LOGIN &&
    env.CMS_ALLOWED_GITHUB_USER_ID &&
    env.CMS_SESSION_SECRET &&
    env.CMS_WORKER_ORIGIN &&
    env.CMS_SITE_ORIGIN
  );
}

async function readSession(request, env) {
  if (!env.CMS_SESSION_SECRET || !env.CMS_ALLOWED_GITHUB_LOGIN || !env.CMS_ALLOWED_GITHUB_USER_ID) return null;
  const token = getCookie(request, SESSION_COOKIE);
  const session = await verifySessionToken(token, env.CMS_SESSION_SECRET);
  if (
    !session ||
    String(session.sub) !== String(env.CMS_ALLOWED_GITHUB_USER_ID) ||
    !isAllowedLogin(session.login, env.CMS_ALLOWED_GITHUB_LOGIN)
  ) return null;
  return session;
}

async function startLogin(request, env) {
  if (!hasAuthConfig(env)) return authUnavailable();
  const session = await readSession(request, env);
  if (session) return redirect("/admin/", 303);

  const state = base64UrlEncode(crypto.getRandomValues(new Uint8Array(32)));
  const verifier = base64UrlEncode(crypto.getRandomValues(new Uint8Array(32)));
  const challengeBytes = await crypto.subtle.digest("SHA-256", encoder.encode(verifier));
  const challenge = base64UrlEncode(new Uint8Array(challengeBytes));
  const expires = Math.floor(Date.now() / 1000) + STATE_TTL_SECONDS;
  const stateValue = state + "." + expires + "." + verifier;
  const signature = await signText(stateValue, env.CMS_SESSION_SECRET);
  const stateCookie = stateValue + "." + signature;
  const authorize = new URL("https://github.com/login/oauth/authorize");
  authorize.searchParams.set("client_id", env.CMS_GITHUB_CLIENT_ID);
  authorize.searchParams.set("redirect_uri", new URL("/auth/callback", env.CMS_WORKER_ORIGIN).toString());
  authorize.searchParams.set("scope", "read:user");
  authorize.searchParams.set("state", state);
  authorize.searchParams.set("code_challenge", challenge);
  authorize.searchParams.set("code_challenge_method", "S256");
  authorize.searchParams.set("allow_signup", "false");
  authorize.searchParams.set("prompt", "select_account");

  return redirect(authorize.toString(), 302, {
    "Set-Cookie": cookie(STATE_COOKIE, stateCookie, STATE_TTL_SECONDS)
  });
}

async function finishLogin(request, env) {
  if (!hasAuthConfig(env)) return authUnavailable();
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const stateCookie = getCookie(request, STATE_COOKIE);
  const parts = stateCookie.split(".");
  if (parts.length !== 4 || !state || state !== parts[0]) {
    return textResponse("OAuth state validation failed.", 400, { "Set-Cookie": clearCookie(STATE_COOKIE) });
  }

  const stateValue = parts[0] + "." + parts[1] + "." + parts[2];
  const expires = Number(parts[1]);
  const stateValid = Number.isInteger(expires) &&
    expires > Math.floor(Date.now() / 1000) &&
    await verifyText(stateValue, parts[3], env.CMS_SESSION_SECRET);
  if (!stateValid || !code) {
    return textResponse("OAuth state validation failed.", 400, { "Set-Cookie": clearCookie(STATE_COOKIE) });
  }

  try {
    const tokenResponse = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "User-Agent": "ustzyix-content-studio"
      },
      body: JSON.stringify({
        client_id: env.CMS_GITHUB_CLIENT_ID,
        client_secret: env.CMS_GITHUB_CLIENT_SECRET,
        code,
        redirect_uri: new URL("/auth/callback", env.CMS_WORKER_ORIGIN).toString(),
        code_verifier: parts[2]
      })
    });
    if (!tokenResponse.ok) {
      return textResponse("GitHub authorization could not be completed.", 502, { "Set-Cookie": clearCookie(STATE_COOKIE) });
    }
    const tokenData = await tokenResponse.json();
    if (!tokenData.access_token) {
      return textResponse("GitHub authorization could not be completed.", 502, { "Set-Cookie": clearCookie(STATE_COOKIE) });
    }

    const profileResponse = await fetch("https://api.github.com/user", {
      headers: {
        Authorization: "Bearer " + tokenData.access_token,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "ustzyix-content-studio"
      }
    });
    if (!profileResponse.ok) {
      return textResponse("GitHub identity could not be verified.", 502, { "Set-Cookie": clearCookie(STATE_COOKIE) });
    }
    const profile = await profileResponse.json();
    if (!isAllowedGithubUser(profile, env.CMS_ALLOWED_GITHUB_LOGIN, env.CMS_ALLOWED_GITHUB_USER_ID)) {
      return textResponse("This GitHub account is not authorized for Content Studio.", 403, {
        "Set-Cookie": clearCookie(STATE_COOKIE)
      });
    }

    const now = Math.floor(Date.now() / 1000);
    const sessionToken = await createSessionToken({
      iss: "ustzyix-cms",
      aud: "admin",
      sub: profile.id,
      login: profile.login.toLowerCase(),
      iat: now,
      exp: now + SESSION_TTL_SECONDS
    }, env.CMS_SESSION_SECRET);

    return redirectWithCookies(
      new URL("/admin/", env.CMS_WORKER_ORIGIN).toString(),
      303,
      [cookie(SESSION_COOKIE, sessionToken, SESSION_TTL_SECONDS), clearCookie(STATE_COOKIE)]
    );
  } catch {
    return textResponse("GitHub authorization could not be completed.", 502, { "Set-Cookie": clearCookie(STATE_COOKIE) });
  }
}


export function detectImageContentType(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 8) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) return "image/png";
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) return "image/webp";
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return "image/gif";
  if (
    bytes.length >= 12 &&
    bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70 &&
    ((bytes[8] === 0x61 && bytes[9] === 0x76 && bytes[10] === 0x69 && bytes[11] === 0x66) ||
     (bytes[8] === 0x61 && bytes[9] === 0x76 && bytes[10] === 0x69 && bytes[11] === 0x73))
  ) return "image/avif";
  return null;
}

export function sanitizeImageFilename(value) {
  if (typeof value !== "string") return "image";
  let decoded = value;
  try { decoded = decodeURIComponent(value); } catch {}
  const leaf = decoded.normalize("NFC").replace(/\\/g, "/").split("/").pop() || "image";
  const cleaned = Array.from(leaf)
    .filter((character) => !/[\u0000-\u001f\u007f]/u.test(character))
    .join("")
    .replace(/[^\p{L}\p{N}._ -]/gu, "_")
    .replace(/^[.]+/, "")
    .trim()
    .slice(0, 120);
  return cleaned || "image";
}

export function buildImageObjectKey(originalName, extension, suffix = 1) {
  const safeName = sanitizeImageFilename(originalName);
  const baseName = safeName.replace(/\.[^.]*$/, "") || "image";
  const numberedBase = suffix > 1 ? baseName + "-" + suffix : baseName;
  return IMAGE_PREFIX + numberedBase + "." + extension;
}

async function putImageWithoutOverwrite(bucket, originalName, extension, bytes, detectedType, login) {
  for (let suffix = 1; suffix <= 10000; suffix += 1) {
    const key = buildImageObjectKey(originalName, extension, suffix);
    const stored = await bucket.put(key, bytes, {
      onlyIf: new Headers({ "If-None-Match": "*" }),
      httpMetadata: {
        contentType: detectedType,
        cacheControl: "public, max-age=31536000, immutable"
      },
      customMetadata: {
        originalName,
        uploadedBy: login,
        source: "content-studio"
      }
    });
    if (stored) return { key, stored };
  }
  throw new Error("Unable to allocate a unique image filename");
}

async function readBoundedBody(request, maximum) {
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > maximum) {
        await reader.cancel("Image exceeds upload size limit.");
        throw new RangeError("Image exceeds the 10 MB upload limit.");
      }
      chunks.push(part.value);
    }
  } finally {
    reader.releaseLock();
  }
  const output = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}

function imagePublicOrigin(env) {
  try {
    const url = new URL(env.CMS_R2_PUBLIC_ORIGIN || "");
    if (
      url.protocol !== "https:" ||
      !url.hostname.endsWith(".r2.dev") ||
      url.username || url.password || url.search || url.hash ||
      url.pathname !== "/"
    ) return null;
    return url;
  } catch {
    return null;
  }
}

function imageObjectUrl(origin, key) {
  const encodedKey = key.split("/").map((part) => encodeURIComponent(part)).join("/");
  return new URL(encodedKey, origin).toString();
}

function isCmsManagedImage(object, login) {
  const key = typeof object?.key === "string" ? object.key : "";
  const leaf = key.startsWith(IMAGE_PREFIX) ? key.slice(IMAGE_PREFIX.length) : "";
  const metadata = object?.customMetadata || {};
  return Boolean(
    leaf &&
    !leaf.includes("/") &&
    IMAGE_CONTENT_TYPES[contentTypeFromKey(key)] &&
    metadata.source === "content-studio" &&
    typeof metadata.uploadedBy === "string" &&
    metadata.uploadedBy.toLowerCase() === String(login || "").toLowerCase()
  );
}

async function listR2Images(request, env, session) {
  if (!env.MEDIA_BUCKET) return json({ error: "R2 image storage is not configured" }, 503);
  const origin = imagePublicOrigin(env);
  if (!origin) return json({ error: "R2 public image origin is not configured" }, 503);
  const cursor = new URL(request.url).searchParams.get("cursor") || undefined;
  if (cursor && cursor.length > 2048) return json({ error: "Invalid pagination cursor" }, 400);
  try {
    const result = await env.MEDIA_BUCKET.list({ prefix: IMAGE_PREFIX, limit: 100, cursor, include: ["customMetadata"] });
    const items = result.objects
      .filter((object) => object.key.startsWith(IMAGE_PREFIX) && IMAGE_CONTENT_TYPES[contentTypeFromKey(object.key)])
      .map((object) => ({
        key: object.key,
        name: object.customMetadata?.originalName || object.key.slice(IMAGE_PREFIX.length),
        size: object.size,
        uploaded: object.uploaded ? new Date(object.uploaded).toISOString() : null,
        url: imageObjectUrl(origin, object.key),
        deletable: isCmsManagedImage(object, session.login)
      }));
    const nextCursor = result.truncated && result.cursor && result.cursor !== cursor
      ? result.cursor
      : null;
    return json({
      items,
      hasMore: Boolean(nextCursor),
      nextCursor
    });
  } catch {
    return json({ error: "R2 image inventory could not be loaded" }, 502);
  }
}

function contentTypeFromKey(key) {
  const extension = key.split(".").pop()?.toLowerCase();
  const byExtension = {
    jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png",
    webp: "image/webp", gif: "image/gif", avif: "image/avif"
  };
  return byExtension[extension] || "";
}

async function uploadR2Image(request, env, session) {
  if (!env.MEDIA_BUCKET) return json({ error: "R2 image storage is not configured" }, 503);
  const origin = request.headers.get("Origin");
  if (!origin || origin !== env.CMS_WORKER_ORIGIN || request.headers.get("X-CMS-Request") !== "1") {
    return json({ error: "Request origin validation failed" }, 403);
  }
  const declaredLength = request.headers.get("Content-Length");
  if (declaredLength !== null && (!/^[0-9]+$/.test(declaredLength) || Number(declaredLength) > MAX_IMAGE_BYTES)) {
    return json({ error: "Image exceeds the 10 MB upload limit" }, 413);
  }
  const declaredType = (request.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
  if (!IMAGE_CONTENT_TYPES[declaredType]) return json({ error: "Unsupported image type" }, 415);

  let bytes;
  try {
    bytes = await readBoundedBody(request, MAX_IMAGE_BYTES);
  } catch (error) {
    return json({ error: error instanceof RangeError ? error.message : "Image upload could not be read" }, error instanceof RangeError ? 413 : 400);
  }
  if (!bytes.byteLength) return json({ error: "Image file is empty" }, 400);
  const detectedType = detectImageContentType(bytes);
  if (!detectedType || detectedType !== declaredType) {
    return json({ error: "Image content does not match its declared file type" }, 415);
  }

  const originUrl = imagePublicOrigin(env);
  if (!originUrl) return json({ error: "R2 public image origin is not configured" }, 503);
  const originalName = sanitizeImageFilename(request.headers.get("X-File-Name") || "image");
  const extension = IMAGE_CONTENT_TYPES[detectedType];
  try {
    const { key, stored } = await putImageWithoutOverwrite(
      env.MEDIA_BUCKET, originalName, extension, bytes, detectedType, session.login
    );
    return json({
      uploaded: true,
      item: {
        key,
        name: originalName,
        size: stored.size,
        uploaded: stored.uploaded ? new Date(stored.uploaded).toISOString() : new Date().toISOString(),
        url: imageObjectUrl(originUrl, key)
      }
    }, 201);
  } catch {
    return json({ error: "R2 image upload failed" }, 502);
  }
}


async function deleteR2Image(request, env, session) {
  if (!env.MEDIA_BUCKET) return json({ error: "R2 image storage is not configured" }, 503);
  const origin = request.headers.get("Origin");
  if (!origin || origin !== env.CMS_WORKER_ORIGIN || request.headers.get("X-CMS-Request") !== "1") {
    return json({ error: "Request origin validation failed" }, 403);
  }

  const key = new URL(request.url).searchParams.get("key") || "";
  const leaf = key.startsWith(IMAGE_PREFIX) ? key.slice(IMAGE_PREFIX.length) : "";
  if (!leaf || leaf.includes("/") || !IMAGE_CONTENT_TYPES[contentTypeFromKey(key)]) {
    return json({ error: "Only CMS-managed image keys can be deleted" }, 400);
  }

  try {
    const object = await env.MEDIA_BUCKET.head(key);
    if (!object) return json({ error: "Image not found" }, 404);
    if (!isCmsManagedImage({ key, customMetadata: object.customMetadata }, session.login)) {
      return json({ error: "This image is not owned by the current CMS account" }, 403);
    }
    await env.MEDIA_BUCKET.delete(key);
    return json({ deleted: true, key });
  } catch {
    return json({ error: "R2 image deletion failed" }, 502);
  }
}


export function detectVideoContentType(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 12) return null;
  if (
    bytes[0] === 0x1a && bytes[1] === 0x45 &&
    bytes[2] === 0xdf && bytes[3] === 0xa3
  ) return "video/webm";
  if (
    bytes[4] === 0x66 && bytes[5] === 0x74 &&
    bytes[6] === 0x79 && bytes[7] === 0x70
  ) return "video/mp4";
  return null;
}

function videoContentTypeFromKey(key) {
  const extension = key.split(".").pop()?.toLowerCase();
  return extension === "mp4" ? "video/mp4" : extension === "webm" ? "video/webm" : "";
}

async function readVideoStream(request, maximum) {
  const declaredLength = request.headers.get("Content-Length");
  if (declaredLength === null || !/^[0-9]+$/.test(declaredLength)) {
    throw new TypeError("A valid Content-Length header is required for video uploads.");
  }
  const contentLength = Number(declaredLength);
  if (!Number.isSafeInteger(contentLength) || contentLength < 12 || contentLength > maximum) {
    throw new RangeError("Video must be between 12 bytes and 100 MB.");
  }
  if (!request.body) throw new TypeError("Video file is empty.");
  const reader = request.body.getReader();
  const prefixChunks = [];
  let prefixLength = 0;
  try {
    while (prefixLength < 12) {
      const part = await reader.read();
      if (part.done) break;
      prefixChunks.push(part.value);
      prefixLength += part.value.byteLength;
      if (prefixLength > contentLength) throw new TypeError("Video body exceeds its declared size.");
    }
    if (prefixLength < 12) throw new TypeError("Video file is too small or incomplete.");
    const prefix = new Uint8Array(prefixLength);
    let offset = 0;
    for (const chunk of prefixChunks) {
      prefix.set(chunk, offset);
      offset += chunk.byteLength;
    }
    let prefixPending = true;
    let streamedLength = prefixLength;
    const stream = new ReadableStream({
      async pull(controller) {
        try {
          if (prefixPending) {
            prefixPending = false;
            controller.enqueue(prefix);
            return;
          }
          const part = await reader.read();
          if (part.done) {
            reader.releaseLock();
            if (streamedLength !== contentLength) {
              controller.error(new TypeError("Video body length does not match Content-Length."));
              return;
            }
            controller.close();
          } else {
            streamedLength += part.value.byteLength;
            if (streamedLength > contentLength) {
              controller.error(new TypeError("Video body exceeds its declared size."));
              try { await reader.cancel("Video body exceeds Content-Length."); } catch {}
              try { reader.releaseLock(); } catch {}
              return;
            }
            controller.enqueue(part.value);
          }
        } catch (error) {
          try { reader.releaseLock(); } catch {}
          controller.error(error);
        }
      },
      async cancel(reason) {
        try { await reader.cancel(reason); } finally {
          try { reader.releaseLock(); } catch {}
        }
      }
    });
    return { stream, prefix, contentLength };
  } catch (error) {
    try { await reader.cancel(error); } catch {}
    try { reader.releaseLock(); } catch {}
    throw error;
  }
}

function isCmsManagedVideo(object, login) {
  const key = typeof object?.key === "string" ? object.key : "";
  const leaf = key.startsWith(VIDEO_PREFIX) ? key.slice(VIDEO_PREFIX.length) : "";
  const metadata = object?.customMetadata || {};
  return Boolean(
    leaf &&
    !leaf.includes("/") &&
    VIDEO_CONTENT_TYPES[videoContentTypeFromKey(key)] &&
    metadata.source === "content-studio" &&
    typeof metadata.uploadedBy === "string" &&
    metadata.uploadedBy.toLowerCase() === String(login || "").toLowerCase()
  );
}

async function listR2Videos(request, env, session) {
  if (!env.MEDIA_BUCKET) return json({ error: "R2 video storage is not configured" }, 503);
  const origin = imagePublicOrigin(env);
  if (!origin) return json({ error: "R2 public media origin is not configured" }, 503);
  const cursor = new URL(request.url).searchParams.get("cursor") || undefined;
  if (cursor && cursor.length > 2048) return json({ error: "Invalid pagination cursor" }, 400);
  try {
    const result = await env.MEDIA_BUCKET.list({
      prefix: VIDEO_PREFIX, limit: 100, cursor, include: ["customMetadata"]
    });
    const items = result.objects
      .filter((object) => {
        const key = object.key || "";
        const leaf = key.startsWith(VIDEO_PREFIX) ? key.slice(VIDEO_PREFIX.length) : "";
        return leaf && !leaf.includes("/") && VIDEO_CONTENT_TYPES[videoContentTypeFromKey(key)];
      })
      .map((object) => ({
        key: object.key,
        name: object.customMetadata?.originalName || object.key.slice(VIDEO_PREFIX.length),
        size: object.size,
        uploaded: object.uploaded ? new Date(object.uploaded).toISOString() : null,
        contentType: videoContentTypeFromKey(object.key),
        url: imageObjectUrl(origin, object.key),
        managedByCms: isCmsManagedVideo(object, session.login)
      }));
    const nextCursor = result.truncated && result.cursor && result.cursor !== cursor
      ? result.cursor
      : null;
    return json({ items, hasMore: Boolean(nextCursor), nextCursor });
  } catch {
    return json({ error: "R2 video inventory could not be loaded" }, 502);
  }
}

async function uploadR2Video(request, env, session) {
  if (!env.MEDIA_BUCKET) return json({ error: "R2 video storage is not configured" }, 503);
  const origin = request.headers.get("Origin");
  if (!origin || origin !== env.CMS_WORKER_ORIGIN || request.headers.get("X-CMS-Request") !== "1") {
    return json({ error: "Request origin validation failed" }, 403);
  }
  const declaredType = (request.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
  if (!VIDEO_CONTENT_TYPES[declaredType]) return json({ error: "Only MP4 and WebM videos are supported" }, 415);
  let upload;
  try {
    upload = await readVideoStream(request, MAX_VIDEO_BYTES);
  } catch (error) {
    const status = error instanceof RangeError ? 413 : 400;
    return json({ error: error.message || "Video upload could not be read" }, status);
  }
  if (detectVideoContentType(upload.prefix) !== declaredType) {
    try { await upload.stream.cancel("Video signature mismatch"); } catch {}
    return json({ error: "Video content does not match its declared file type" }, 415);
  }

  const originalName = sanitizeImageFilename(request.headers.get("X-File-Name") || "video");
  const extension = VIDEO_CONTENT_TYPES[declaredType];
  const safeExtension = originalName.toLowerCase().endsWith("." + extension);
  if (!safeExtension) {
    try { await upload.stream.cancel("Video extension mismatch"); } catch {}
    return json({ error: "Filename extension must match the video format" }, 400);
  }
  const originUrl = imagePublicOrigin(env);
  if (!originUrl) {
    try { await upload.stream.cancel("R2 public media origin is not configured"); } catch {}
    return json({ error: "R2 public media origin is not configured" }, 503);
  }
  const key = VIDEO_PREFIX + originalName;
  let fixedLength;
  let pipePromise;
  let pipeAbortController;
  try {
    fixedLength = new FixedLengthStream(upload.contentLength);
    pipeAbortController = new AbortController();
    pipePromise = upload.stream.pipeTo(fixedLength.writable, { signal: pipeAbortController.signal });
    const stored = await env.MEDIA_BUCKET.put(key, fixedLength.readable, {
      onlyIf: new Headers({ "If-None-Match": "*" }),
      httpMetadata: {
        contentType: declaredType,
        cacheControl: "public, max-age=31536000, immutable"
      },
      customMetadata: {
        originalName,
        uploadedBy: session.login,
        source: "content-studio"
      }
    });
    if (!stored) {
      pipeAbortController.abort("Video filename collision");
      await pipePromise.catch(() => {});
      return json({ error: "A video with this filename already exists. Rename the file and retry; existing videos are never overwritten." }, 409);
    }
    await pipePromise;
    return json({
      uploaded: true,
      item: {
        key,
        name: originalName,
        size: stored.size || upload.contentLength,
        uploaded: stored.uploaded ? new Date(stored.uploaded).toISOString() : new Date().toISOString(),
        contentType: declaredType,
        url: imageObjectUrl(originUrl, key)
      }
    }, 201);
  } catch {
    if (pipeAbortController) pipeAbortController.abort("R2 video upload failed");
    if (pipePromise) await pipePromise.catch(() => {});
    return json({ error: "R2 video upload failed" }, 502);
  }
}

async function deleteR2Video(request, env, session) {
  if (!env.MEDIA_BUCKET) return json({ error: "R2 video storage is not configured" }, 503);
  const origin = request.headers.get("Origin");
  if (!origin || origin !== env.CMS_WORKER_ORIGIN || request.headers.get("X-CMS-Request") !== "1") {
    return json({ error: "Request origin validation failed" }, 403);
  }

  const key = new URL(request.url).searchParams.get("key") || "";
  const leaf = key.startsWith(VIDEO_PREFIX) ? key.slice(VIDEO_PREFIX.length) : "";
  if (!leaf || leaf.includes("/") || !VIDEO_CONTENT_TYPES[videoContentTypeFromKey(key)]) {
    return json({ error: "Only CMS-managed video keys can be deleted" }, 400);
  }

  try {
    const object = await env.MEDIA_BUCKET.head(key);
    if (!object) return json({ error: "Video not found" }, 404);
    if (!isCmsManagedVideo({ key, customMetadata: object.customMetadata }, session.login)) {
      return json({ error: "This video is not owned by the current CMS account" }, 403);
    }
    await env.MEDIA_BUCKET.delete(key);
    return json({ deleted: true, key });
  } catch {
    return json({ error: "R2 video deletion failed" }, 502);
  }
}

async function handleVideoApi(request, env) {
  const session = await readSession(request, env);
  if (!session) return json({ authenticated: false, error: "Authentication required" }, 401);
  if (request.method === "GET") return listR2Videos(request, env, session);
  if (request.method === "POST") return uploadR2Video(request, env, session);
  if (request.method === "DELETE") return deleteR2Video(request, env, session);
  return textResponse("Method not allowed", 405, { Allow: "GET, POST, DELETE" });
}

async function handleImageApi(request, env) {
  const session = await readSession(request, env);
  if (!session) return json({ authenticated: false, error: "Authentication required" }, 401);
  if (request.method === "GET") return listR2Images(request, env, session);
  if (request.method === "POST") return uploadR2Image(request, env, session);
  if (request.method === "DELETE") return deleteR2Image(request, env, session);
  return textResponse("Method not allowed", 405, { Allow: "GET, POST, DELETE" });
}

async function readBoundedContentJson(request, maximum) {
  if (!request.body) throw new TypeError("Content update body is required.");
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > maximum) {
        await reader.cancel("Content update exceeds the request size limit.");
        throw new RangeError("Content update exceeds the request size limit.");
      }
      chunks.push(part.value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(decoder.decode(bytes));
}

async function handleContentApi(request, env, pathname) {
  const session = await readSession(request, env);
  if (!session) return json({ authenticated: false, error: "Authentication required" }, 401);
  if (request.method === "GET" && pathname === "/api/content/projects") {
    try {
      return json(await loadContentSnapshot(env));
    } catch (error) {
      const rateLimited = error?.status === 429 || error?.rateLimited;
      return json({
        error: rateLimited ? "GitHub API rate limit reached. Retry after the indicated time." : "Repository content could not be loaded or parsed",
        retryAfter: error?.retryAfter || null,
        rateLimitReset: error?.rateLimitReset || null
      }, rateLimited ? 429 : 502);
    }
  }
  if (request.method !== "POST" || pathname !== "/api/content/publish") {
    return textResponse("Method not allowed", 405, { Allow: pathname === "/api/content/projects" ? "GET" : "POST" });
  }
  const origin = request.headers.get("Origin");
  if (!origin || origin !== env.CMS_WORKER_ORIGIN || request.headers.get("X-CMS-Request") !== "1") {
    return json({ error: "Request origin validation failed" }, 403);
  }
  if (!env.CMS_GITHUB_APP_ID || !env.CMS_GITHUB_INSTALLATION_ID || !env.CMS_GITHUB_APP_PRIVATE_KEY) {
    return json({ error: "GitHub App publishing is not configured" }, 503);
  }
  let payload;
  try {
    const declaredLength = Number(request.headers.get("Content-Length") || 0);
    if (declaredLength > 350 * 1024) return json({ error: "Content update exceeds the request size limit" }, 413);
    payload = await readBoundedContentJson(request, 350 * 1024);
  } catch (error) {
    return json({ error: error instanceof RangeError ? error.message : "Invalid content update JSON" }, error instanceof RangeError ? 413 : 400);
  }
  try {
    if (!env.MEDIA_BUCKET) return json({ error: "R2 media storage is not configured" }, 503);
    const snapshot = await loadContentSnapshot(env, { cache: false });
    const currentProject = snapshot.projects.find((project) => project.id === payload?.projectId);
    if (!currentProject) return json({ error: "Project is not registered for editing" }, 400);
    await validateNewMediaReferences(
      currentProject.photos,
      payload.photos,
      currentProject.folder,
      env.MEDIA_BUCKET
    );
    const result = await publishContentUpdate(env, payload);
    return json({ published: false, pullRequestCreated: true, ...result }, 201);
  } catch (error) {
    const status = error?.status === 409 ? 409 :
      error?.status === 429 || error?.rateLimited ? 429 :
      error instanceof TypeError ? 400 :
      error?.status === 422 ? 400 : 502;
    return json({ error: error?.message || "Content publishing request failed", retryAfter: error?.retryAfter || null, rateLimitReset: error?.rateLimitReset || null }, status);
  }
}

function sessionResponse(session) {
  return json({
    authenticated: true,
    user: { id: session.sub, login: session.login },
    expiresAt: session.exp
  });
}

async function proxyPublicAsset(request, env) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return textResponse("Method not allowed", 405, { Allow: "GET, HEAD" });
  }
  const incoming = new URL(request.url);
  const upstream = new URL(incoming.pathname, env.CMS_SITE_ORIGIN);
  const response = await fetch(upstream.toString(), {
    method: request.method,
    headers: { Accept: request.headers.get("Accept") || "*/*" },
    redirect: "follow"
  });
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "public, max-age=300");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  headers.delete("Set-Cookie");
  return new Response(response.body, { status: response.status, headers });
}

async function serveAdminAsset(request, env, pathname) {
  if (!env.ASSETS) return textResponse("CMS assets are unavailable", 503);
  const assetRequest = new Request(new URL(pathname, request.url), {
    method: request.method,
    headers: {
      Accept: request.headers.get("Accept") || "*/*",
      "Accept-Encoding": request.headers.get("Accept-Encoding") || "identity"
    }
  });
  const response = await env.ASSETS.fetch(assetRequest);
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "private, no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("X-Frame-Options", "DENY");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function signedOutPage() {
  return new Response(
    "<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><meta name=\"referrer\" content=\"no-referrer\"><title>Signed out</title><body><main><h1>Signed out</h1><p>Your Content Studio session has ended.</p><a href=\"/auth/login\">Sign in with GitHub</a></main></body></html>",
    {
      status: 200,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer"
      }
    }
  );
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (env.CMS_WORKER_ORIGIN && url.origin !== env.CMS_WORKER_ORIGIN) {
      return textResponse("Invalid host", 421);
    }

    if (url.pathname === "/health" && request.method === "GET") {
      return json({ service: "ustzyix-content-studio", status: "ok" });
    }
    if (url.pathname === "/auth/login" && request.method === "GET") return startLogin(request, env);
    if (url.pathname === "/auth/callback" && request.method === "GET") return finishLogin(request, env);
    if (url.pathname === "/auth/session" && request.method === "GET") {
      const session = await readSession(request, env);
      return session ? sessionResponse(session) : json({ authenticated: false }, 401);
    }
    if (url.pathname === "/auth/logout" && request.method === "POST") {
      const origin = request.headers.get("Origin");
      if (!origin || origin !== env.CMS_WORKER_ORIGIN) return textResponse("Invalid origin", 403);
      return redirectWithCookies(
        "/auth/signed-out",
        303,
        [clearCookie(SESSION_COOKIE), clearCookie(STATE_COOKIE)]
      );
    }
    if (url.pathname === "/auth/signed-out" && request.method === "GET") return signedOutPage();
    if (url.pathname === "/api/content/projects" || url.pathname === "/api/content/publish") return handleContentApi(request, env, url.pathname);
    if (url.pathname === "/api/media/images") return handleImageApi(request, env);
    if (url.pathname === "/api/media/videos") return handleVideoApi(request, env);

    if (url.pathname === "/" && request.method === "GET") return redirect("/admin/", 302);

    if (url.pathname === "/admin" || url.pathname.startsWith("/admin/")) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return textResponse("Method not allowed", 405, { Allow: "GET, HEAD" });
      }
      const session = await readSession(request, env);
      if (!session) return redirect("/auth/login", 302);
      const pathname = url.pathname === "/admin" ? "/admin/" : url.pathname;
      return serveAdminAsset(request, env, pathname);
    }

    if (PUBLIC_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) {
      return proxyPublicAsset(request, env);
    }

    return textResponse("Not found", 404);
  }
};
