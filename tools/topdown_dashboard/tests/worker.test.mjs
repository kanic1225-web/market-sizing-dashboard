// Node tests for the Worker's CSV-to-data parsing and fallbacks. Run from the project folder:
//   node --test tools/topdown_dashboard/tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseCsv, convertCell, csvToRows, loadFromSheet, sheetCsvUrl, scrubSecret, TABS, OPTIONAL_TABS } from "../../../topdown/site/src/sheet_data.js";
import worker from "../../../topdown/site/src/worker.js";
import { apiData, clearCache, CACHE_SECONDS } from "../../../topdown/site/src/api.js";
import * as E from "../../../topdown/site/dist/js/engine.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const SNAP_TEXT = fs.readFileSync(path.join(ROOT, "topdown/site/dist/data/snapshot.json"), "utf8");
const SNAP = JSON.parse(SNAP_TEXT);

// TSV tab -> CSV text the way gviz sends it (every cell quoted).
function tsvToCsv(tsv) {
  return tsv.split("\n").filter((l) => l !== "")
    .map((l) => l.split("\t").map((c) => `"${c.replace(/"/g, '""')}"`).join(",")).join("\n") + "\n";
}
const ALL_TABS = [...TABS, ...OPTIONAL_TABS];
const CSV = Object.fromEntries(ALL_TABS.map((t) => [t,
  tsvToCsv(fs.readFileSync(path.join(ROOT, `topdown/app_data/${t}.tsv`), "utf8"))]));

function fakeFetch(csvByTab, { status = 200, type = "text/csv; charset=utf-8", fail = false } = {}) {
  const calls = [];
  const fn = async (url) => {
    calls.push(url);
    if (fail) throw new TypeError("network down");
    const tab = new URL(url).searchParams.get("sheet");
    // gviz answers an unknown tab name with the first tab
    const body = csvByTab[tab] ?? csvByTab[Object.keys(csvByTab)[0]];
    return new Response(body, { status, headers: { "content-type": type } });
  };
  fn.calls = calls;
  return fn;
}

const ENV_ASSETS = {
  fetch: async (req) => {
    const p = new URL(req instanceof Request ? req.url : req).pathname;
    if (p === "/data/snapshot.json") {
      return new Response(SNAP_TEXT, { headers: { "content-type": "application/json" } });
    }
    return new Response("asset " + p, { status: 200 });
  },
};
const REQ = new Request("https://example.workers.dev/api/data");

test("parseCsv: quotes, escaped quotes, commas, newlines, CRLF, BOM", () => {
  const rows = parseCsv('﻿"a","b,c","say ""hi"""\r\n"1,800","36.30%","line\nbreak"\r\nx,,z');
  assert.deepEqual(rows, [["a", "b,c", 'say "hi"'], ["1,800", "36.30%", "line\nbreak"], ["x", "", "z"]]);
  assert.throws(() => parseCsv('"open'), /unclosed/);
});

test("convertCell: thousands separators, percent, booleans, text", () => {
  assert.equal(convertCell("1,800"), 1800);
  assert.equal(convertCell("55,665,000"), 55_665_000);
  assert.equal(convertCell("36.30%"), 0.363);
  assert.equal(convertCell("5.7%"), 0.057);
  assert.equal(convertCell("0.9125235997482694"), 0.9125235997482694);
  assert.equal(convertCell("-2,361.6"), -2361.6);
  assert.equal(convertCell(" TRUE "), true);
  assert.equal(convertCell("false"), false);
  assert.equal(convertCell(""), null);
  assert.equal(convertCell("under 25|25 to 34"), "under 25|25 to 34");
  assert.equal(convertCell("1.5 km"), "1.5 km");
  assert.equal(convertCell("2026-11-28"), "2026-11-28");
  assert.equal(convertCell("1,2"), "1,2");
});

test("csvToRows drops empty columns and empty rows", () => {
  const rows = csvToRows('"key","value",""\n"a","1,800",""\n"","",""\n"b","12%",""\n');
  assert.deepEqual(rows, [{ key: "a", value: 1800 }, { key: "b", value: 0.12 }]);
});

test("round trip: TSV tabs -> CSV text -> parsed data equals the snapshot", () => {
  for (const t of ALL_TABS) {
    assert.deepEqual(csvToRows(CSV[t]), SNAP.tabs[t], t);
  }
});

test("loadFromSheet reads every tab with the gviz CSV address", async () => {
  const f = fakeFetch(CSV);
  const doc = await loadFromSheet("abc123", f);
  assert.deepEqual(doc.tabs, SNAP.tabs);
  assert.equal(f.calls.length, ALL_TABS.length);
  assert.equal(sheetCsvUrl("abc123", "settings"),
    "https://docs.google.com/spreadsheets/d/abc123/gviz/tq?tqx=out:csv&headers=1&sheet=settings");
});

test("loadFromSheet: sheet formatting (separators, percent) still parses", async () => {
  const fmt = { ...CSV };
  fmt.settings = fmt.settings.replace('"55665000"', '"55,665,000"').replace('"0.057"', '"5.70%"');
  const doc = await loadFromSheet("x", fakeFetch(fmt));
  const s = Object.fromEntries(doc.tabs.settings.map((r) => [r.key, r.value]));
  assert.equal(s.all_households, 55_665_000);
  assert.equal(s.own_charger_share, 0.057);
});

test("loadFromSheet: missing tab, malformed tab, HTML page, network error", async () => {
  const missing = { ...CSV }; delete missing.charger_reach;
  await assert.rejects(loadFromSheet("x", fakeFetch(missing)), /charger_reach is missing or malformed/);
  const bad = { ...CSV, steps: '"key","label"\n"two_cars","x"\n' };
  await assert.rejects(loadFromSheet("x", fakeFetch(bad)), /steps/);
  const badNum = { ...CSV, charger_reach: CSV.charger_reach.replace(/"0\.36302523164555744"/, '"n/a"') };
  await assert.rejects(loadFromSheet("x", fakeFetch(badNum)), /malformed/);
  await assert.rejects(loadFromSheet("x", fakeFetch(CSV, { type: "text/html" })), /not public/);
  await assert.rejects(loadFromSheet("x", fakeFetch(CSV, { status: 404 })), /HTTP 404/);
  await assert.rejects(loadFromSheet("x", fakeFetch(CSV, { fail: true })), /cannot reach/);
});

test("loadFromSheet: optional step_figures tab may be missing or bad", async () => {
  assert.deepEqual(OPTIONAL_TABS, ["step_figures", "limits"]);
  const missing = { ...CSV }; delete missing.step_figures;
  const a = await loadFromSheet("x", fakeFetch(missing));
  assert.equal(a.tabs.step_figures, undefined);
  assert.deepEqual(a.tabs.sources, SNAP.tabs.sources);
  const bad = { ...CSV, step_figures: CSV.step_figures.replace(/"0\.369"/, '"n/a"') };
  assert.notEqual(bad.step_figures, CSV.step_figures);
  const b = await loadFromSheet("x", fakeFetch(bad));
  assert.equal(b.tabs.step_figures, undefined);
  const extra = { ...CSV, step_figures: CSV.step_figures.replace('"source"', '"source",""') };
  const c = await loadFromSheet("x", fakeFetch(extra));
  assert.equal(c.tabs.step_figures.length, SNAP.tabs.step_figures.length);
});

test("loadFromSheet: optional limits tab may be missing or bad, on its own", async () => {
  const ok = await loadFromSheet("x", fakeFetch(CSV));
  assert.deepEqual(ok.tabs.limits, SNAP.tabs.limits);
  const missing = { ...CSV }; delete missing.limits;
  const a = await loadFromSheet("x", fakeFetch(missing));
  assert.equal(a.tabs.limits, undefined);
  assert.equal(a.tabs.step_figures.length, SNAP.tabs.step_figures.length);
  // a bad effect drops the limits tab only; the rest of the sheet is used
  const bad = { ...CSV, limits: CSV.limits.replace('"too_high"', '"far too high"') };
  assert.notEqual(bad.limits, CSV.limits);
  const b = await loadFromSheet("x", fakeFetch(bad));
  assert.equal(b.tabs.limits, undefined);
  assert.equal(b.tabs.step_figures.length, SNAP.tabs.step_figures.length);
  // a sheet whose steps tab has no help column still loads (the column is optional)
  const cols = CSV.steps.split("\n")[0].slice(1, -1).split('","');
  const drop = ["help", "menu_label"].map((c) => cols.indexOf(c));
  const noHelp = { ...CSV, steps: CSV.steps.split("\n").map((l) => (l ? '"' + l.slice(1, -1).split('","').filter((_, i) => !drop.includes(i)).join('","') + '"' : l)).join("\n") };
  const c = await loadFromSheet("x", fakeFetch(noHelp));
  assert.equal(c.tabs.steps[0].help, undefined);
  assert.equal(c.tabs.steps[0].menu_label, undefined);
  assert.equal(E.dataFromTabs(c).stepRates.two_cars.menuLabel, null);
  assert.equal(E.dataFromTabs(c).stepRates.two_cars.help, "");
});

test("apiData: no SHEET_ID -> snapshot", async () => {
  clearCache();
  const body = await apiData({ ASSETS: ENV_ASSETS, SHEET_ID: "" }, REQ);
  assert.equal(body.source, "snapshot");
  assert.match(body.reason, /SHEET_ID/);
  assert.deepEqual(body.tabs, SNAP.tabs);
});

test("apiData: sheet -> source sheet, cached for 5 minutes", async () => {
  clearCache();
  let t = Date.parse("2026-11-28T00:00:00Z");
  const now = () => t;
  const f = fakeFetch(CSV);
  const env = { ASSETS: ENV_ASSETS, SHEET_ID: "abc" };
  const a = await apiData(env, REQ, { fetchFn: f, now });
  assert.equal(a.source, "sheet");
  assert.equal(a.fetched_at, "2026-11-28T00:00:00.000Z");
  assert.deepEqual(a.tabs, SNAP.tabs);
  t += (CACHE_SECONDS - 1) * 1000;
  await apiData(env, REQ, { fetchFn: f, now });
  assert.equal(f.calls.length, ALL_TABS.length);
  t += 2000;
  await apiData(env, REQ, { fetchFn: f, now });
  assert.equal(f.calls.length, 2 * ALL_TABS.length);
});

test("apiData: Google unreachable or tab missing -> snapshot with a reason", async () => {
  clearCache();
  const env = { ASSETS: ENV_ASSETS, SHEET_ID: "abc" };
  const a = await apiData(env, REQ, { fetchFn: fakeFetch(CSV, { fail: true }) });
  assert.equal(a.source, "snapshot");
  assert.match(a.reason, /cannot reach/);
  clearCache();
  const missing = { ...CSV }; delete missing.sources;
  const b = await apiData(env, REQ, { fetchFn: fakeFetch(missing) });
  assert.equal(b.source, "snapshot");
  assert.match(b.reason, /sources/);
  assert.deepEqual(b.tabs, SNAP.tabs);
});

test("worker main module exports only the handler (wrangler dev rule)", async () => {
  const mod = await import("../../../topdown/site/src/worker.js");
  assert.deepEqual(Object.keys(mod), ["default"]);
});

test("worker routes: /api/data JSON, other paths to assets", async () => {
  clearCache();
  const env = { ASSETS: ENV_ASSETS, SHEET_ID: "" };
  const r = await worker.fetch(REQ, env);
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type"), /application\/json/);
  assert.equal((await r.json()).source, "snapshot");
  const post = await worker.fetch(new Request("https://e.dev/api/data", { method: "POST" }), env);
  assert.equal(post.status, 405);
  assert.equal((await worker.fetch(new Request("https://e.dev/api/nope"), env)).status, 404);
  assert.equal(await (await worker.fetch(new Request("https://e.dev/index.html"), env)).text(), "asset /index.html");
});

// ---- The sheet id is a secret: it must never be in what /api/data sends. ----
const SECRET_ID = "1AbCdEfGhIjKlMnOpQrStUvWxYz_0123456789-secretID";
const SECRET_ENV = { ASSETS: ENV_ASSETS, SHEET_ID: SECRET_ID };

function urlThrowingFetch(prefix = "") {
  return async (url) => { throw new TypeError(`${prefix}fetch failed for ${url} (id ${SECRET_ID})`); };
}

async function withGlobalFetch(fn, body) {
  const saved = globalThis.fetch;
  globalThis.fetch = fn;
  try { return await body(); } finally { globalThis.fetch = saved; }
}

test("scrubSecret replaces the id as typed and URL-encoded", () => {
  assert.equal(scrubSecret(`a ${SECRET_ID} b ${encodeURIComponent("x y")}`, SECRET_ID), "a (sheet id) b x%20y");
  assert.equal(scrubSecret("d/x%20y/gviz", "x y"), "d/(sheet id)/gviz");
  assert.equal(scrubSecret("nothing", ""), "nothing");
  assert.equal(scrubSecret(undefined, "x"), "");
});

test("apiData: an error text with the full sheet URL does not leak the id", async () => {
  clearCache();
  const body = await apiData(SECRET_ENV, REQ, { fetchFn: urlThrowingFetch() });
  assert.equal(body.source, "snapshot");
  assert.match(body.reason, /cannot reach the sheet/);
  assert.match(body.reason, /\(sheet id\)/);
  assert.ok(!JSON.stringify(body).includes(SECRET_ID));
  // a long message is scrubbed before it is cut, so no piece of the id survives the cut
  clearCache();
  const long = await apiData(SECRET_ENV, REQ, { fetchFn: urlThrowingFetch("x".repeat(190)) });
  assert.ok(long.reason.length <= 300);
  for (let n = 8; n <= SECRET_ID.length; n++) assert.ok(!long.reason.includes(SECRET_ID.slice(0, n)), n);
});

test("worker: /api/data never sends the id (network error, HTTP 404, success)", async () => {
  const cases = [
    ["throws", urlThrowingFetch(), "snapshot"],
    ["404", fakeFetch(CSV, { status: 404 }), "snapshot"],
    ["html", fakeFetch(CSV, { type: "text/html" }), "snapshot"],
    ["ok", fakeFetch(CSV), "sheet"],
  ];
  for (const [name, fn, source] of cases) {
    clearCache();
    const r = await withGlobalFetch(fn, () => worker.fetch(REQ, SECRET_ENV));
    const text = await r.text();
    assert.equal(r.status, 200, name);
    assert.equal(JSON.parse(text).source, source, name);
    assert.ok(!text.includes(SECRET_ID), name);
    assert.ok(!text.includes(encodeURIComponent(SECRET_ID)), name);
    for (const [k, v] of r.headers) assert.ok(!v.includes(SECRET_ID) && !k.includes(SECRET_ID), name);
    if (name === "404") assert.match(JSON.parse(text).reason, /HTTP 404/);
  }
  clearCache();
});

test("worker: the 503 answer and a body holding the id are scrubbed too", async () => {
  clearCache();
  const env = { SHEET_ID: SECRET_ID, ASSETS: { fetch: async () => { throw new Error(`no assets ${SECRET_ID}`); } } };
  const r = await withGlobalFetch(urlThrowingFetch(), () => worker.fetch(REQ, env));
  assert.equal(r.status, 503);
  const text = await r.text();
  assert.ok(!text.includes(SECRET_ID));
  // even if a sheet cell held the id, the response body would not
  clearCache();
  const leaky = { ...CSV, settings: CSV.settings.replace('"key","value","note"\n', `"key","value","note"\n"zz_note","1","${SECRET_ID}"\n`) };
  const r2 = await withGlobalFetch(fakeFetch(leaky), () => worker.fetch(REQ, SECRET_ENV));
  const t2 = await r2.text();
  assert.equal(JSON.parse(t2).source, "sheet");
  assert.ok(!t2.includes(SECRET_ID));
  assert.ok(t2.includes("(sheet id)"));
  clearCache();
});

test("wrangler.jsonc has no SHEET_ID var (it is a secret)", () => {
  const cfg = fs.readFileSync(path.join(ROOT, "topdown/site/wrangler.jsonc"), "utf8");
  const code = cfg.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
  assert.ok(!/"vars"/.test(code));
  assert.ok(!/SHEET_ID/.test(code));
});
