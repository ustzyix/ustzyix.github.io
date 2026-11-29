import { applySecurityHeaders, handleEdgeRequest } from "./proxy.mjs";
import { handleTelemetryRequest, runTelemetryRetention } from "./telemetry.mjs";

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
  },

  scheduled(_controller, env, ctx) {
    const cleanup = runTelemetryRetention(env)
      .then(({ cutoff, deletedRows }) => {
        console.log(`Telemetry retention cleanup completed: cutoff=${cutoff}, deletedRows=${deletedRows}`);
      })
      .catch((error) => {
        console.error("Telemetry retention cleanup failed", error);
        throw error;
      });
    ctx.waitUntil(cleanup);
  }
};
