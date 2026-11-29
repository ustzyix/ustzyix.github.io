import { handleEdgeRequest } from "./proxy.mjs";
import { handleTelemetryRequest } from "./telemetry.mjs";

export default {
  fetch(request, env) {
    const pathname = new URL(request.url).pathname;
    if (pathname.startsWith("/__telemetry/")) {
      return handleTelemetryRequest(request, env);
    }
    return handleEdgeRequest(request, {
      originUrl: env.ORIGIN_URL,
      fetcher: fetch
    });
  }
};
