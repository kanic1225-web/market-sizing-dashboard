// The /api/data logic of the Worker (see worker.js). Kept in its own module because a
// Worker's main module may only export handlers (wrangler dev rejects other named exports).
// With SHEET_ID set, /api/data reads every tab of the public Google Sheet (CSV export),
// caches it for about 5 minutes and answers with "source": "sheet". Otherwise, or when
// anything goes wrong, it answers with the bundled snapshot and "source": "snapshot".
// SHEET_ID is a Cloudflare secret (the sheet's owner is a private person): it must never
// reach a browser. json() scrubs it from every /api response body, and the fallback reason
// is scrubbed before it is cut short. Nothing here logs.

import { loadFromSheet, scrubSecret } from "./sheet_data.js";

export const CACHE_SECONDS = 300;
const FAIL_CACHE_SECONDS = 60; // after a failed sheet read, retry at most once a minute
const SNAPSHOT_PATH = "/data/snapshot.json";

let memo = null; // { key, until, body } per isolate

/**
 * JSON response. Every /api response goes through here: `secret` (the sheet id) is replaced
 * in the serialized body, so no path can send it to a browser. Headers hold no data.
 */
function json(body, status, maxAge, secret) {
  // no default: a call that forgets the secret fails loudly instead of sending it unscrubbed
  if (typeof secret !== "string") throw new TypeError("json(): the secret to scrub is required");
  return new Response(scrubSecret(JSON.stringify(body), secret), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": `public, max-age=${maxAge}`,
      "x-content-type-options": "nosniff",
    },
  });
}

async function readSnapshot(env, request) {
  const res = await env.ASSETS.fetch(new URL(SNAPSHOT_PATH, request.url));
  if (!res.ok) throw new Error(`snapshot not found (HTTP ${res.status})`);
  return res.json();
}

/** Build the /api/data body. Exported for tests (fetchFn and now are injectable). */
export async function apiData(env, request, { fetchFn = fetch, now = Date.now } = {}) {
  const sheetId = String(env.SHEET_ID ?? "").trim();
  const key = sheetId || "(none)";
  if (memo && memo.key === key && memo.until > now()) return memo.body;

  let body, ttl;
  if (!sheetId) {
    body = { ...(await readSnapshot(env, request)), source: "snapshot", reason: "SHEET_ID is not set" };
    ttl = CACHE_SECONDS;
  } else {
    try {
      const doc = await loadFromSheet(sheetId, fetchFn);
      body = { ...doc, source: "sheet", fetched_at: new Date(now()).toISOString() };
      ttl = CACHE_SECONDS;
    } catch (e) {
      body = { ...(await readSnapshot(env, request)), source: "snapshot",
        reason: safeReason(e, sheetId) };
      ttl = FAIL_CACHE_SECONDS;
    }
  }
  memo = { key, until: now() + ttl * 1000, body };
  return body;
}

/** Error -> short reason without the sheet id (scrubbed first, then cut to 300 characters). */
export function safeReason(e, sheetId) {
  return scrubSecret(String(e && e.message ? e.message : e), sheetId).slice(0, 300);
}

export function clearCache() {
  memo = null;
}


export { json };
