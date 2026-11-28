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

test("overview: computeOverview carries the range chart in cars a year", () => {
  const o = E.computeOverview(D);
  assert.equal(o.range.unit, "cars a year");
  assert.equal(o.range.yearsBuyerKeepsCar, 7.2);
  const [td, cm, bu] = o.range.lanes;
  assert.deepEqual([td.key, cm.key, bu.key], ["top_down", "comparison", "bottom_up"]);
  // 15,046.4 households / 7.2 years = about 2,090 cars a year
  close(td.households.value, 15_046.38, 0.01);
  assert.equal(Math.round(td.value), 2_090);
  // top-down is one value on the line: no low-to-high range
  assert.equal("low" in td, false);
  assert.equal("high" in td, false);
  // the headline of each method in its own unit is still there
  assert.equal(o.methods[0].unit, "households");
  close(o.methods[0].value, td.households.value);
  // the petrol sales are in the data: a range in cars a year; per 100 is still given
  assert.equal(cm.status, "cars");
  assert.equal(Math.round(cm.low), 267);
  assert.equal(Math.round(cm.high), 1_084);
  assert.equal(Math.round(cm.per100.low), 21);
  assert.equal(Math.round(cm.per100.high), 86);
  assert.equal(bu.status, "not done yet");
});

test("overview: years from the options, from the data, or missing", () => {
  const ten = E.computeOverview(D, { yearsBuyerKeepsCar: 10 }).range;
  close(ten.lanes[0].value, ten.lanes[0].households.value / 10);
  const none = E.computeOverview(D, { yearsBuyerKeepsCar: null }).range;
  assert.equal(none.lanes[0].status, "needs_years");
  assert.equal(none.lanes[0].value, null);
  // the setting is read from the data
  const d2 = { ...D, settings: { ...D.settings, years_buyer_keeps_car: 5 } };
  assert.equal(E.computeOverview(d2).range.yearsBuyerKeepsCar, 5);
  const d3 = { ...D, settings: { ...D.settings, years_buyer_keeps_car: null } };
  assert.equal(E.defaultYearsBuyerKeepsCar(d3), null);
});

test("overview: comparison lane with sales of 600 a year, and with a cap of 300", () => {
  const t = E.computeOverview(D, { comparison: { petrolSalesPerYear: 600 } }).range.lanes[1];
  assert.equal(t.status, "cars");
  assert.equal(Math.round(t.low), 127);
  assert.equal(Math.round(t.high), 515);
  assert.equal(t.petrolSalesPerYear, 600);
  assert.equal(t.supplyCap, null);
  const cap = E.computeOverview(D, { comparison: { petrolSalesPerYear: 600, supplyCapPerYear: 300 } }).range.lanes[1];
  assert.equal(cap.high, 300);
  assert.equal(Math.round(cap.low), 127);
  assert.deepEqual(cap.capped, { low: false, high: true });
  // the same from the settings tab, with no argument
  const fromData = { ...D, settings: { ...D.settings, petrol_sales_per_year_japan: 600, supply_cap_per_year: 300 } };
  assert.equal(E.computeOverview(fromData).range.lanes[1].high, 300);
});

// ------------------------------------------------------------------ comparison: per year only

test("comparison: per year only, no months anywhere", () => {
  const c = E.computeComparison(D);
  assert.equal("monthsCounted" in c, false);
  assert.equal(c.per100.window, undefined);
  assert.ok(!D.settings.comparison_months_counted);
  for (const k of ["petrol_sales_per_year_japan", "japan_keep_rate", "supply_cap_per_year"]) assert.ok(k in D.settings, k);
  assert.equal(D.settings.petrol_sales_per_year_japan, 1263.25);
  assert.equal(D.settings.japan_keep_rate, null);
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
