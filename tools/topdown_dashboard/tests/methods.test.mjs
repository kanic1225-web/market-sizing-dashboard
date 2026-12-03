// Node tests for the top-level Overview, the Comparison method (per year, no viewer inputs)
// and the Sources page's terms of use. Run from the project folder:
//   node --test tools/topdown_dashboard/tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as E from "../../../topdown/site/dist/js/engine.js";
import { loadFromSheet, TABS, OPTIONAL_TABS } from "../../../topdown/site/src/sheet_data.js";
import { apiData, clearCache } from "../../../topdown/site/src/api.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const DIST = path.join(ROOT, "topdown/site/dist");
const SNAP_TEXT = fs.readFileSync(path.join(DIST, "data/snapshot.json"), "utf8");
const SNAP = JSON.parse(SNAP_TEXT);
const D = E.dataFromTabs(SNAP);
const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);
const clone = () => JSON.parse(SNAP_TEXT);

// ------------------------------------------------------------------ overview

test("overview: computeMarketLevels gives the funnel in households, cars a year second", () => {
  const m = E.computeMarketLevels(D);
  assert.equal(m.unit, "households");
  assert.equal(m.yearsBuyerKeepsCar, 5);
  const [tam, sam, som] = m.levels;
  assert.deepEqual([tam.method, sam.method, som.method], ["top_down", "bottom_up", "comparison"]);
  // 250,128.4 households / 5 years = about 50,026 cars a year
  close(tam.households.value, 250_128.43, 0.01);
  assert.equal(Math.round(tam.carsPerYear.value), 50_026);
  // TAM is one value: no low-to-high range
  assert.equal("low" in tam.households, false);
  assert.equal("high" in tam.households, false);
  // the petrol sales are in the data: the base case and a range in cars a year; per 100 is still given
  assert.equal(som.carsPerYear.status, "cars");
  assert.equal(Math.round(som.carsPerYear.low), 265);
  assert.equal(Math.round(som.carsPerYear.base), 643);
  assert.equal(Math.round(som.carsPerYear.high), 1_074);
  assert.equal(Math.round(som.carsPerYear.per100.low), 21);
  assert.equal(Math.round(som.carsPerYear.per100.base), 51);
  assert.equal(Math.round(som.carsPerYear.per100.high), 86);
  assert.equal(som.carsPerYear.petrolSalesPerYear, 1250.6);
  // ... and x 5 years in households: about 3,200 (1,300 to 5,400)
  assert.equal(Math.round(som.households.low), 1_323);
  assert.equal(Math.round(som.households.base), 3_216);
  assert.equal(Math.round(som.households.high), 5_368);
  assert.equal(sam.status, "not counted yet");
  // no rounding in the engine
  assert.notEqual(som.households.low, Math.round(som.households.low));
});

test("overview: years from the options, from the data, or missing", () => {
  const ten = E.computeMarketLevels(D, { yearsBuyerKeepsCar: 10 });
  close(ten.levels[0].carsPerYear.value, ten.levels[0].households.value / 10);
  close(ten.levels[2].households.low, ten.levels[2].carsPerYear.low * 10);
  close(ten.share.high, 2 * E.computeMarketLevels(D).share.high);
  close(ten.share.base, 2 * E.computeMarketLevels(D).share.base);
  const none = E.computeMarketLevels(D, { yearsBuyerKeepsCar: null });
  assert.equal(none.levels[0].carsPerYear.status, "needs_years");
  assert.equal(none.levels[0].carsPerYear.value, null);
  assert.equal(none.levels[2].status, "needs_years");
  assert.equal(none.levels[2].households.low, null);
  // the setting is read from the data
  const d2 = { ...D, settings: { ...D.settings, years_buyer_keeps_car: 7.2 } };
  assert.equal(E.computeMarketLevels(d2).yearsBuyerKeepsCar, 7.2);
  const d3 = { ...D, settings: { ...D.settings, years_buyer_keeps_car: null } };
  assert.equal(E.defaultYearsBuyerKeepsCar(d3), null);
  assert.equal(E.computeMarketLevels(d3).levels[2].status, "needs_years");
});

test("overview: SOM with sales of 600 a year, and with a cap of 300", () => {
  const t = E.computeMarketLevels(D, { comparison: { petrolSalesPerYear: 600 } }).levels[2];
  assert.equal(t.status, "ok");
  assert.equal(Math.round(t.carsPerYear.low), 127);
  assert.equal(Math.round(t.carsPerYear.base), 309);
  assert.equal(Math.round(t.carsPerYear.high), 515);
  assert.equal(t.carsPerYear.petrolSalesPerYear, 600);
  assert.equal(t.carsPerYear.supplyCap, null);
  const cap = E.computeMarketLevels(D, { comparison: { petrolSalesPerYear: 600, supplyCapPerYear: 300 } }).levels[2];
  assert.equal(cap.carsPerYear.high, 300);
  assert.equal(cap.carsPerYear.base, 300);
  assert.equal(Math.round(cap.carsPerYear.low), 127);
  assert.deepEqual(cap.carsPerYear.capped, { low: false, base: true, high: true });
  assert.equal(cap.households.high, 300 * 5);
  assert.equal(cap.households.base, 300 * 5);
  // the same from the settings tab, with no argument
  const fromData = { ...D, settings: { ...D.settings, petrol_sales_per_year_japan: 600, supply_cap_per_year: 300 } };
  assert.equal(E.computeMarketLevels(fromData).levels[2].carsPerYear.high, 300);
});

test("overview: the old one-line functions are gone", () => {
  for (const k of ["computeOverview", "computeOverviewRange"]) assert.equal(k in E, false, k);
  const misc = fs.readFileSync(path.join(DIST, "js/pages_misc.js"), "utf8");
  const app = fs.readFileSync(path.join(DIST, "js/app.js"), "utf8");
  for (const text of [misc, app]) assert.doesNotMatch(text, /computeOverview|oneLineNodes|c\.range\(/);
});

// ------------------------------------------------------------------ comparison: per year only

test("comparison: per year only, no months anywhere", () => {
  const c = E.computeComparison(D);
  assert.equal("monthsCounted" in c, false);
  assert.equal(c.per100.window, undefined);
  assert.ok(!D.settings.comparison_months_counted);
  for (const k of ["petrol_sales_per_year_japan", "supply_cap_per_year"]) assert.ok(k in D.settings, k);
  assert.equal(D.settings.petrol_sales_per_year_japan, 1250.6);
  // the Japan adjustment is gone: no keep rate in Japan among the settings
  assert.equal("japan_keep_rate" in D.settings, false);
  assert.equal(D.settings.supply_cap_per_year, null);
  // an explicit argument still overrides the data (tests only)
  const typed = E.computeComparison(D, { petrolSalesPerYear: 100 });
  close(typed.cars.perYear.high, typed.per100.perYear.high);
});

test("interface: no months counted, no comparison inputs", () => {
  const files = ["js/pages_misc.js", "js/pages_comparison.js", "js/charts_overview.js", "js/engine.js"];
  for (const f of files) {
    const text = fs.readFileSync(path.join(DIST, f), "utf8");
    assert.doesNotMatch(text, /24 months|first \$\{?months|months counted|monthsCounted/i, f);
  }
  const cmp = fs.readFileSync(path.join(DIST, "js/pages_comparison.js"), "utf8");
  assert.doesNotMatch(cmp, /<input|comparisonInputs|Your numbers|Type the|Type yearly/);
  const misc = fs.readFileSync(path.join(DIST, "js/pages_misc.js"), "utf8");
  assert.doesNotMatch(misc, /<input/);
});

// ------------------------------------------------------------------ sources: terms of use

test("sources: every source has its terms of use", () => {
  assert.ok(D.sources.length >= 15);
  for (const s of D.sources) {
    assert.ok(E.COMMERCIAL_USE.includes(s.terms.commercialUse), s.key);
    assert.match(s.terms.checked, /^\d{4}-\d{2}-\d{2}$/, s.key);
    assert.ok(s.terms.name, s.key);
    assert.ok(s.terms.condition, s.key);
    if (s.terms.url) assert.match(s.terms.url, /^https:\/\//, s.key);
  }
  const by = Object.fromEntries(D.sources.map((s) => [s.key, s.terms]));
  assert.equal(by.tax_agency_salary.commercialUse, "Allowed");
  assert.equal(by.tax_agency_salary.checked, "2026-11-28");
  assert.equal(by.tax_agency_salary.url, "https://www.nta.go.jp/chuijiko/copy.htm");
  assert.equal(by.parking_listings.commercialUse, "Not addressed");
  assert.equal(by.parking_listings.url, "");
  assert.equal(by.jama_market_trends_2025.commercialUse, "Quoted figures only");
  // the car maker's newsroom: both rows carry its honest terms
  for (const k of ["deliveries", "japan_deliveries"]) {
    assert.equal(by[k].name, "Porsche Newsroom terms and conditions", k);
    assert.equal(by[k].commercialUse, "Quoted figures only", k);
    assert.equal(by[k].condition, "The site says its content is meant for journalists and not for commercial use. We quote only published figures and name the source.", k);
    assert.equal(by[k].checked, "2026-11-28", k);
  }
  // sales in Japan supplied by the car maker: no link, no published terms
  const jp = D.sources.find((s) => s.key === "japan_sales_2024_2025");
  assert.equal(jp.credit_line, "Porsche");
  assert.equal(jp.url ?? null, null);
  assert.deepEqual([jp.terms.name, jp.terms.url, jp.terms.commercialUse, jp.terms.condition, jp.terms.checked],
    ["No published terms of use", "", "Not addressed", "We show the figures with the credit Porsche.", "2026-12-03"]);
  assert.equal(by.kba_fz10.url, "https://www.govdata.de/dl-de/by-2-0");
  assert.equal(by.housing_survey.url, "https://www.e-stat.go.jp/terms-of-use");
});

test("sources: a bad terms state or date is rejected", () => {
  let s = clone(); s.tabs.sources[0].commercial_use = "Maybe";
  assert.throws(() => E.dataFromTabs(s), /commercial_use/);
  s = clone(); s.tabs.sources[0].commercial_use = null;
  assert.throws(() => E.dataFromTabs(s), /commercial_use/);
  s = clone(); s.tabs.sources[0].terms_checked = "last week";
  assert.throws(() => E.dataFromTabs(s), /terms_checked/);
  s = clone(); for (const r of s.tabs.sources) delete r.terms_name;
  assert.throws(() => E.dataFromTabs(s), /no column terms_name/);
});

// TSV tab -> CSV text the way gviz sends it (every cell quoted).
function tsvToCsv(tsv) {
  return tsv.split("\n").filter((l) => l !== "")
    .map((l) => l.split("\t").map((c) => `"${c.replace(/"/g, '""')}"`).join(",")).join("\n") + "\n";
}
const ALL_TABS = [...TABS, ...OPTIONAL_TABS];
const CSV = Object.fromEntries(ALL_TABS.map((t) => [t,
  tsvToCsv(fs.readFileSync(path.join(ROOT, `topdown/app_data/${t}.tsv`), "utf8"))]));
const fakeFetch = (csvByTab) => async (url) => {
  const tab = new URL(url).searchParams.get("sheet");
  return new Response(csvByTab[tab] ?? csvByTab[Object.keys(csvByTab)[0]], { headers: { "content-type": "text/csv" } });
};

test("worker: the terms columns are read from the sheet", async () => {
  const doc = await loadFromSheet("abc", fakeFetch(CSV));
  assert.deepEqual(doc.tabs.sources, SNAP.tabs.sources);
  const d = E.dataFromTabs(doc);
  assert.equal(d.sources.find((s) => s.key === "tax_agency_salary").terms.checked, "2026-11-28");
});

test("worker: a sources tab without the terms columns falls back to the snapshot", async () => {
  // drop the last five columns of the sources tab
  const lines = CSV.sources.trim().split("\n").map((l) => l.split('","').slice(0, 7).join('","') + '"');
  const bad = { ...CSV, sources: lines.join("\n").replace(/""$/gm, '"') + "\n" };
  await assert.rejects(loadFromSheet("abc", fakeFetch(bad)), /sources.*(terms_name|column)/);
  clearCache();
  const env = { SHEET_ID: "abc", ASSETS: { fetch: async () => new Response(SNAP_TEXT, { headers: { "content-type": "application/json" } }) } };
  const body = await apiData(env, new Request("https://example.workers.dev/api/data"), { fetchFn: fakeFetch(bad) });
  assert.equal(body.source, "snapshot");
  assert.match(body.reason, /sources/);
  clearCache();
  // a typo in a terms state also falls back
  const typo = { ...CSV, sources: CSV.sources.replace('"Allowed"', '"Alowed"') };
  const b2 = await apiData(env, new Request("https://example.workers.dev/api/data"), { fetchFn: fakeFetch(typo) });
  assert.equal(b2.source, "snapshot");
  assert.match(b2.reason, /commercial_use/);
  clearCache();
});
