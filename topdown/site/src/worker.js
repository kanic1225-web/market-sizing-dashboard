// Worker "market-sizing": serves dist/ and GET /api/data.
// With SHEET_ID set, /api/data reads every tab of the public Google Sheet (CSV export),
// caches it for about 5 minutes and answers with "source": "sheet". Otherwise, or when
// anything goes wrong, it answers with the bundled snapshot and "source": "snapshot".
// The logic lives in api.js; this main module exports only the handler.

import { apiData, json } from "./api.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/data") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return json({ error: "method not allowed" }, 405, 0);
      }
      try {
        return json(await apiData(env, request), 200, 60);
      } catch (e) {
        return json({ error: "data not available", reason: String(e && e.message ? e.message : e) }, 503, 0);
      }
    }
    if (url.pathname.startsWith("/api/")) return json({ error: "not found" }, 404, 0);
    return env.ASSETS.fetch(request);
  },
};
