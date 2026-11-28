// Worker "market-sizing": serves dist/ and GET /api/data.
// With SHEET_ID set, /api/data reads every tab of the public Google Sheet (CSV export),
// caches it for about 5 minutes and answers with "source": "sheet". Otherwise, or when
// anything goes wrong, it answers with the bundled snapshot and "source": "snapshot".
// SHEET_ID is a Cloudflare secret; every /api answer is built by json() with it as the
// secret to scrub, so the id never reaches a browser.
// The logic lives in api.js; this main module exports only the handler.

import { apiData, json, safeReason } from "./api.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const secret = String(env.SHEET_ID ?? "").trim();
    if (url.pathname === "/api/data") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return json({ error: "method not allowed" }, 405, 0, secret);
      }
      try {
        return json(await apiData(env, request), 200, 60, secret);
      } catch (e) {
        return json({ error: "data not available", reason: safeReason(e, secret) }, 503, 0, secret);
      }
    }
    if (url.pathname.startsWith("/api/")) return json({ error: "not found" }, 404, 0, secret);
    return env.ASSETS.fetch(request);
  },
};
