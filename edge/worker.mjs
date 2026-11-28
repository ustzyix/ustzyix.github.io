import { handleEdgeRequest } from "./proxy.mjs";

export default {
  fetch(request, env) {
    return handleEdgeRequest(request, {
      originUrl: env.ORIGIN_URL,
      fetcher: fetch
    });
  }
};
