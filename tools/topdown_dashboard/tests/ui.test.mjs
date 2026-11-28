// Node tests for the interface modules that have no DOM code (registry, format, state) and
// for the sources tab's "used in" targets. Run from the project folder:
//   node --test tools/topdown_dashboard/tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as E from "../../../topdown/site/dist/js/engine.js";
import { NAV, PAGES, ELEMENTS, PANEL_ELEMENTS, STEP_PAGES, targetLabel, methodOf, registerSteps, targetExists, stepRoute } from "../../../topdown/site/dist/js/registry.js";
import { ageWords, ageStepWords, affordWords, fmtMillion, parseCount, fmtHH, fmtInt, fmtPct, fmtRate, fmtM, fmtDist, stepChange, niceTicks } from "../../../topdown/site/dist/js/format.js";
import { defaultState, stateToHash, applyHash, funnelFilters, comparisonInputs, sharedParams } from "../../../topdown/site/dist/js/state.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const DIST = path.join(ROOT, "topdown/site/dist");
const SNAP = JSON.parse(fs.readFileSync(path.join(DIST, "data/snapshot.json"), "utf8"));
const D = E.dataFromTabs(SNAP);
registerSteps(D);          // the rate steps' pages and elements, as app.js does once the data is in

test("step_figures: optional tab, read in tab order", () => {
  const two = E.stepFigures(D, "two_cars");
  assert.deepEqual(two.map((r) => r.value), [0.369, 0.435, 0.305, 0.094, 0.408, 0.041]);
  assert.equal(two[4].year, "2014");
  // the step's start, low and high values are reference figures of its own chart
  for (const k of ["rate", "low", "high"]) assert.ok(two.some((r) => r.value === D.stepRates.two_cars[k]), k);
  assert.deepEqual(E.stepFigures(D, "owns_car"), []);
  assert.deepEqual(E.stepFigures(D, "open_to_ev"), []);
  const without = { ...SNAP.tabs }; delete without.step_figures;
  assert.deepEqual(E.dataFromTabs({ tabs: without }).stepFigures, []);
  const bad = { ...SNAP.tabs, step_figures: [{ step: "two_cars", label: "x" }] };
  assert.throws(() => E.dataFromTabs({ tabs: bad }), /step_figures has no column value/);
});

test("parseUsedIn", () => {
  assert.deepEqual(E.parseUsedIn("top-down/income#histogram; overview#td-result"),
    [{ route: "top-down/income", element: "histogram" }, { route: "overview", element: "td-result" }]);
  assert.deepEqual(E.parseUsedIn(null), []);
  assert.deepEqual(E.parseUsedIn(" ; "), []);
  assert.throws(() => E.parseUsedIn("top-down/income"), /bad target/);
  assert.throws(() => E.parseUsedIn("#x"), /bad target/);
});

test("sources: every used_in target exists in the interface", () => {
  assert.ok(D.sources.length >= 15);
  for (const s of D.sources) {
    assert.ok(s.usedIn.length > 0, `${s.key} has no used_in`);
    for (const u of s.usedIn) {
      assert.ok(PAGES.some((p) => p.route === u.route), `${s.key}: no page ${u.route}`);
      assert.ok(ELEMENTS[u.route] && u.element in ELEMENTS[u.route], `${s.key}: no element ${u.route}#${u.element}`);
    }
  }
});

test("sources: every data-driven element is claimed by at least one source", () => {
  const claimed = new Set(D.sources.flatMap((s) => s.usedIn.map((u) => `${u.route}#${u.element}`)));
  for (const [route, els] of Object.entries(ELEMENTS)) {
    assert.ok(PAGES.some((p) => p.route === route), `registry page ${route} is not in the menu`);
    for (const el of Object.keys(els)) assert.ok(claimed.has(`${route}#${el}`), `${route}#${el} is claimed by no source`);
  }
});

test("registry elements are rendered by the page code (data-el)", () => {
  const code = fs.readdirSync(path.join(DIST, "js")).filter((f) => f.endsWith(".js"))
    .map((f) => fs.readFileSync(path.join(DIST, "js", f), "utf8")).join("\n");
  for (const [route, els] of Object.entries(ELEMENTS)) {
    for (const el of Object.keys(els)) {
      const literal = code.includes(`data-el="${el}"`);
      const stepTemplate = el.startsWith("step-") && code.includes('data-el="step-${st.key}"') &&
        E.funnelSteps(D).some((s) => `step-${s.key}` === el);
      const filterTemplate = el.startsWith("filter-") && code.includes('data-el="filter-${p.slug}"') &&
        STEP_PAGES.some((p) => `filter-${p.slug}` === el);
      assert.ok(literal || stepTemplate || filterTemplate, `${route}#${el} is not rendered anywhere`);
    }
  }
  for (const el of PANEL_ELEMENTS) {
    assert.ok(code.includes(`data-el="${el}"`) || (code.includes('data-el="filter-${p.slug}"') && STEP_PAGES.some((p) => `filter-${p.slug}` === el)), el);
  }
});

test("registry: menu, labels and methods", () => {
  assert.deepEqual(NAV.map((n) => n.title), ["Overview", "Top-down", "Bottom-up", "Comparison", "Sources"]);
  assert.deepEqual(NAV[1].children.map((c) => c.title),
    ["Overview", "Income", "Parking", "Charging", "Two or more cars", "Limits"]);
  assert.deepEqual(NAV[3].children.map((c) => c.title),
    ["Overview", "High case", "Low case", "Japan adjustment", "Warning case", "After launch", "Limits"]);
  assert.equal(stepRoute("two_cars"), "top-down/two-cars");
  assert.ok(!PAGES.some((p) => p.route === "top-down/owns-car"));
  assert.equal(PAGES.find((p) => p.route === "top-down/two-cars").title, "Two or more cars");
  assert.ok(!PAGES.some((p) => p.route === "top-down/open-to-ev"));
  // registering again (new data) does not add the pages twice
  registerSteps(D);
  assert.equal(NAV[1].children.length, 6);
  assert.equal(NAV[2].children.length, 0);
  assert.equal(targetLabel("top-down/income", "histogram"), "Top-down > Income: histogram");
  assert.equal(targetLabel("top-down/overview", "step-income"), "Top-down > Overview: Income");
  assert.equal(methodOf("comparison/high"), "comparison");
  assert.equal(methodOf("overview"), null);
});

test("format: inputs and numbers", () => {
  assert.equal(parseCount("1,200"), 1200);
  assert.equal(parseCount(""), null);
  assert.ok(Number.isNaN(parseCount("x")));
  assert.equal(fmtHH(15046.38), "15,000");
  assert.equal(fmtInt(-2361.6), "−2,362");
  assert.equal(stepChange(61_900, 59_100), -2_800);
  assert.equal(fmtPct(0.363), "36.3%");
  assert.equal(fmtRate(0.32), "32%");
  assert.equal(fmtRate(0.876), "87.6%");
  assert.equal(fmtM(23_500_000), "23.5M");
  assert.equal(fmtDist(1500), "1.5 km");
  assert.deepEqual(niceTicks(2000, 4), [0, 500, 1000, 1500, 2000]);
});

test("format: age groups and the first step in words", () => {
  const A = D.ages;
  assert.equal(ageWords(["under 25", "25 to 34", "35 to 44"], A), "under 45");
  assert.equal(ageWords(A, A), "all ages");
  assert.equal(ageWords(["25 to 34", "35 to 44", "45 to 54"], A), "25 to 54");
  assert.equal(ageWords(["45 to 54", "55 to 64", "65 or more"], A), "45 or more");
  assert.equal(ageWords(["under 25", "45 to 54"], A), "under 25 or 45 to 54");
  assert.equal(ageWords(["under 25", "35 to 44", "65 or more"], A), "under 25, 35 to 44 or 65 or more");
  assert.equal(ageWords([], A), "no age group");
  assert.equal(affordWords(20_000_000, ["under 25", "25 to 34", "35 to 44"], A),
    "Income 20,000,000 yen or more, main earner under 45");
  assert.equal(affordWords(0, A, A), "Any income, all ages");
  assert.equal(fmtMillion(3_235_400), "3.2 million");
  assert.equal(ageStepWords(["under 25", "25 to 34", "35 to 44"], A), "Main earner under 45");
  assert.equal(ageStepWords(A, A), "All ages");
});

test("state: defaults from the data; the address round-trips the shared filters", () => {
  const s = defaultState(D);
  assert.equal(stateToHash(s, D), "#/overview");
  const f = E.computeFunnel(D, funnelFilters(s));
  assert.equal(E.roundTo100(f.result.households), 15_000);
  const t = structuredClone(s);
  t.route = "top-down/income";
  t.td.incomeYen = 23_500_000;
  t.td.ages = [...D.ages];
  t.td.parkingRule = "every";
  t.td.chargerDistanceM = 1000;
  t.td.countDealers = false;
  t.td.rates.two_cars = 0.094;
  t.td.steps.apt_charging = false;
  t.yearsKept = 9.5;
  const h = stateToHash(t, D, { hl: "histogram" });
  assert.ok(h.includes("yk=9.5"), h);
  assert.ok(!h.includes("months"), h);
  const back = applyHash(h, D, defaultState(D));
  assert.equal(back.route, "top-down/income");
  assert.equal(back.hl, "histogram");
  assert.deepEqual(back.td, t.td);
  assert.equal(back.yearsKept, 9.5);
  assert.equal(s.yearsKept, 7.2);
  assert.equal(back.cmp, undefined);          // no comparison inputs in the state any more
  // all six age groups ticked changes the result as computeFunnel says
  const all = E.computeFunnel(D, funnelFilters({ ...s, td: { ...s.td, ages: [...D.ages] } }));
  assert.notEqual(E.roundTo100(all.result.households), 15_000);
});

test("state: confidential inputs never reach the address", () => {
  const s = defaultState(D);
  s.route = "comparison/overview";
  s.td.car = { weightKg: 1987, widthMm: 1913, lengthMm: 4519, heightMm: 1271 };
  const h = stateToHash(s, D, { hl: "result" });
  for (const v of ["1987", "1913", "4519", "1271", "1,987"]) {
    assert.ok(!h.includes(v), `${v} in ${h}`);
  }
  const p = new URLSearchParams(h.split("?")[1] ?? "");
  for (const k of p.keys()) assert.ok(sharedParams(D).includes(k), k);
  // reading an address keeps the confidential values that are in memory
  const back = applyHash("#/overview?inc=30000000", D, s);
  assert.deepEqual(back.td.car, s.td.car);
  assert.deepEqual(comparisonInputs(back), {});   // comparison values come from the data
});

test("state: an income line of 0 can be shared; old step keys are read", () => {
  const s = defaultState(D);
  s.td.incomeYen = 0;
  const h = stateToHash(s, D);
  assert.ok(h.includes("inc=0"), h);
  assert.equal(applyHash(h, D, defaultState(D)).td.incomeYen, 0);
  const old = applyHash("#/top-down/overview?off=afford,two_cars", D, defaultState(D));
  assert.equal(old.td.steps.income, false);
  assert.equal(old.td.steps.two_cars, false);
  assert.equal(old.td.steps.afford, undefined);
});

test("state: bad address values fall back to the defaults", () => {
  const d = defaultState(D);
  const s = applyHash("#/nope?inc=-5&dist=333&rule=x&two_cars=7&months=5&ages=9", D, d);
  assert.equal(s.route, "overview");
  assert.equal(s.td.incomeYen, d.td.incomeYen);
  assert.equal(s.td.chargerDistanceM, d.td.chargerDistanceM);
  assert.equal(s.td.parkingRule, d.td.parkingRule);
  assert.equal(s.td.rates.two_cars, d.td.rates.two_cars);
  assert.equal(s.yearsKept, d.yearsKept);
  assert.deepEqual(s.td.ages, d.td.ages);
});

test("state: links made before the electric step was removed still load and ignore it", () => {
  const d = defaultState(D);
  // links made before the electric step and the car-ownership step were removed
  const s = applyHash("#/top-down/overview?ev=0.05&owns=0.8&off=open_to_ev,owns_car,apt_charging&two_cars=0.2", D, d);
  assert.equal(s.route, "top-down/overview");
  assert.equal(s.td.steps.apt_charging, false);
  for (const k of ["open_to_ev", "owns_car"]) {
    assert.equal(s.td.steps[k], undefined, k);
    assert.equal(s.td.rates[k], undefined, k);
  }
  assert.equal(s.td.rates.two_cars, 0.2);
  const h = stateToHash(s, D);
  assert.ok(!/(^|[?&])(ev|owns)=/.test(h.split("?")[1] ?? ""), h);
  assert.ok(h.includes("two_cars=0.2"), h);
  const plain = applyHash("#/overview?owns=0.8&off=owns_car", D, d);
  assert.equal(E.computeFunnel(D, funnelFilters(plain)).result.households, E.computeFunnel(D, funnelFilters(d)).result.households);
  // the old page addresses fall back to the overview
  assert.equal(applyHash("#/top-down/open-to-ev", D, d).route, "overview");
  assert.equal(applyHash("#/top-down/owns-car", D, d).route, "overview");
  assert.deepEqual(sharedParams(D).filter((k) => !["inc", "ages", "rule", "dist", "dealers", "off", "yk", "hl"].includes(k)), ["two_cars"]);
});

test("limits: every See it target exists; no limits page for Bottom-up", () => {
  let n = 0;
  for (const r of D.limits) {
    for (const u of r.where) {
      n++;
      assert.ok(targetExists(u.route, u.element), `${r.method} "${r.title}": no target ${u.route}#${u.element}`);
      // a target is on a page of the same method, or on the top-level overview
      assert.ok([r.method, null].includes(methodOf(u.route)), `${r.title}: ${u.route}`);
    }
  }
  assert.equal(n, 29);
  assert.ok(PAGES.some((p) => p.route === "top-down/limits"));
  assert.ok(PAGES.some((p) => p.route === "comparison/limits"));
  assert.ok(!PAGES.some((p) => p.route === "bottom-up/limits"));
  assert.equal(NAV[1].children.at(-1).route, "top-down/limits");
  assert.equal(NAV[3].children.at(-1).route, "comparison/limits");
  // the years-kept text is filled from the settings when shown
  assert.ok(D.limits.some((r) => r.text.includes("{years_buyer_keeps_car}")));
  assert.equal(targetLabel("overview", "filter-years"), "Overview: years a buyer keeps a car filter");
});

test("the starting number's elements are registered and claimed by the new source", () => {
  const src = D.sources.find((s) => s.key === "japan_deliveries");
  const t = src.usedIn.map((u) => `${u.route}#${u.element}`);
  for (const k of ["comparison/overview#start-chart", "comparison/overview#start-average", "comparison/overview#result",
    "overview#range-chart", "overview#cmp-result"]) assert.ok(t.includes(k), k);
});
