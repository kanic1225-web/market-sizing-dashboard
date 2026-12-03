// Node tests for the sidebar search (js/search.js: no DOM). Run from the project folder:
//   node --test tools/topdown_dashboard/tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as E from "../../../topdown/site/dist/js/engine.js";
import { registerSteps, PAGES } from "../../../topdown/site/dist/js/registry.js";
import { buildIndex, search, stem, normalize, markRanges, resultTargetExists, elementKind } from "../../../topdown/site/dist/js/search.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const D = E.dataFromTabs(JSON.parse(fs.readFileSync(path.join(ROOT, "topdown/site/dist/data/snapshot.json"), "utf8")));
registerSteps(D);
const IX = buildIndex(D);
const top = (q) => search(IX, q)[0]?.item;

test("search: the index holds pages, elements, steps, filters, sources and limits", () => {
  const kinds = new Set(IX.map((x) => x.kind));
  for (const k of ["page", "chart", "number", "step", "filter", "source", "limit"]) assert.ok(kinds.has(k), k);
  assert.equal(IX.filter((x) => x.kind === "page").length, PAGES.length);
  assert.equal(IX.filter((x) => x.kind === "source").length, D.sources.length);
  assert.equal(IX.filter((x) => x.kind === "limit").length, D.limits.length);
  assert.ok(IX.some((x) => x.element === "filter-car"));
  assert.ok(IX.some((x) => x.element === "filter-years"));
  assert.ok(IX.some((x) => x.element === "step-has_car"));
  assert.equal(new Set(IX.map((x) => x.id)).size, IX.length);       // no duplicates
});

test("search: every result's target exists in the registry or the routes", () => {
  for (const x of IX) assert.ok(resultTargetExists(x, D), `${x.kind} ${x.route}#${x.element}`);
});

test("search: empty query and no results", () => {
  assert.deepEqual(search(IX, ""), []);
  assert.deepEqual(search(IX, "   "), []);
  assert.deepEqual(search(IX, "zzqx"), []);
  assert.deepEqual(search(IX, "charging zzqx"), []);       // every word has to match
});

test("search: word forms find the same things", () => {
  for (const q of ["charger", "chargers", "charging", "Charging", "CHARG"]) {
    const r = search(IX, q);
    assert.equal(r[0].item.kind, "page", q);
    assert.equal(r[0].item.route, "top-down/charging", q);
    assert.ok(r.some((x) => x.item.element === "reach-chart"), q);
  }
  assert.equal(stem("chargers"), stem("charging"));
  assert.equal(stem("charger"), stem("charge"));
  assert.ok(search(IX, "cases").some((x) => x.item.route === "comparison/high"));
  assert.ok(search(IX, "lot").some((x) => x.item.element === "lot-fail"));
});

test("search: several words, any part of a word, ranking", () => {
  const r = search(IX, "income histogram");
  assert.equal(r[0].item.route, "top-down/income");
  assert.equal(r[0].item.element, "histogram");
  assert.equal(top("sources").route, "sources");
  assert.equal(top("sources").kind, "page");                      // the page ranks above body text
  assert.equal(top("limits").kind, "page");
  assert.equal(top("already has").route, "top-down/has-car");
  assert.equal(top("years").element, "filter-years");
  assert.ok(search(IX, "histo").some((x) => x.item.element === "histogram"));   // part of a word
  assert.ok(search(IX, "tokyo 2021").some((x) => x.item.kind === "limit"));
  assert.ok(search(IX, "kraftfahrt").some((x) => x.item.kind === "source" && x.item.element === "src-kba_fz10"));
  assert.ok(search(IX, "weight").some((x) => x.item.element === "filter-car"));
  // pages first, then sections, then body text
  const kinds = search(IX, "parking").map((x) => x.item.kind);
  assert.equal(kinds[0], "page");
  assert.ok(kinds.lastIndexOf("page") < kinds.indexOf("source") || !kinds.includes("source"));
});

test("search: helpers", () => {
  assert.equal(normalize("  Top-down > Income: Histogram "), "top down income histogram");
  assert.deepEqual(markRanges("Charging", ["chargers"]), [[0, 5]]);
  assert.deepEqual(markRanges("Income histogram", ["inc", "hist"]), [[0, 3], [7, 11]]);
  assert.equal(elementKind("filter-income"), "filter");
  assert.equal(elementKind("step-age"), "step");
  assert.equal(elementKind("waterfall"), "chart");
  assert.equal(elementKind("result"), "number");
});

test("search: the code keeps the query in the page", () => {
  for (const f of ["js/search.js", "js/searchbox.js"]) {
    const t = fs.readFileSync(path.join(ROOT, "topdown/site/dist", f), "utf8");
    assert.doesNotMatch(t, /localStorage|sessionStorage|document\.cookie|fetch\(|XMLHttpRequest|sendBeacon|history\.|location\.hash\s*=/, f);
  }
});
