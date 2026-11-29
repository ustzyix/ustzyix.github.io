const ALLOWED_ORIGIN_HOST = "ustzyix.github.io";
const TELEMETRY_API_ORIGIN = "https://ustzyix-github-io.nearzaaaaaa007.workers.dev";
const FORWARDED_REQUEST_HEADERS = [
  "accept",
  "accept-language",
  "if-modified-since",
  "if-none-match",
  "if-range",
  "range"
];

export const EDGE_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' https://fonts.googleapis.com",
  "style-src-attr 'unsafe-inline'",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob: https://*.r2.dev",
  "media-src 'self' blob: https://*.r2.dev",
  "frame-src 'self'",
  "frame-ancestors 'none'",
  `connect-src 'self' ${TELEMETRY_API_ORIGIN}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'"
].join("; ");

export function applySecurityHeaders(response, requestUrl) {
  const secured = new Response(response.body, response);
  secured.headers.set("Content-Security-Policy", EDGE_CSP);
  secured.headers.set("X-Frame-Options", "DENY");
  secured.headers.set("X-Content-Type-Options", "nosniff");
  secured.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  secured.headers.set(
    "Permissions-Policy",
    "camera=(), display-capture=(), geolocation=(), microphone=(), payment=(), usb=()"
  );
  secured.headers.delete("X-Powered-By");

  if (requestUrl.protocol === "https:") {
    secured.headers.set("Strict-Transport-Security", "max-age=31536000");
  }

  return secured;
}

function errorResponse(status, message, requestUrl) {
  const response = new Response(message, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" }
  });
  return applySecurityHeaders(response, requestUrl);
}

export async function handleEdgeRequest(request, { originUrl, fetcher = fetch } = {}) {
  const requestUrl = new URL(request.url);

  if (request.method !== "GET" && request.method !== "HEAD") {
    const response = errorResponse(405, "Method Not Allowed", requestUrl);
    response.headers.set("Allow", "GET, HEAD");
    return response;
  }

  let origin;
  try {
    origin = new URL(originUrl);
  } catch {
    return errorResponse(500, "Edge proxy origin is not configured.", requestUrl);
  }

  if (
    origin.protocol !== "https:" ||
    origin.hostname !== ALLOWED_ORIGIN_HOST ||
    origin.username ||
    origin.password ||
    origin.port ||
    origin.pathname !== "/" ||
    origin.search ||
    origin.hash
  ) {
    return errorResponse(500, "Edge proxy origin is not allowed.", requestUrl);
  }

  const target = new URL(requestUrl.pathname + requestUrl.search, origin);
  const headers = new Headers();
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }

  try {
    const upstreamRequest = new Request(target, {
      method: request.method,
      headers,
      redirect: "follow"
    });
    const upstreamResponse = await fetcher(upstreamRequest);
    return applySecurityHeaders(upstreamResponse, requestUrl);
  } catch {
    return errorResponse(502, "The static origin could not be reached.", requestUrl);
  }
}
