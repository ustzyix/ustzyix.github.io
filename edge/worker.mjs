import { applySecurityHeaders, handleEdgeRequest } from "./proxy.mjs";
import { handleTelemetryRequest } from "./telemetry.mjs";

export default {
  async fetch(request, env) {
    const pathname = new URL(request.url).pathname;
    if (pathname.startsWith("/__telemetry/")) {
      const response = await handleTelemetryRequest(request, env);
      return applySecurityHeaders(response, new URL(request.url));
    }
    return handleEdgeRequest(request, {
      originUrl: env.ORIGIN_URL,
      fetcher: fetch
    });
  }
};
