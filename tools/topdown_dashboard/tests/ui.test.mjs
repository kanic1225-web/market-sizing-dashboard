// Node tests for the interface modules that have no DOM code (registry, format, state) and
// for the sources tab's "used in" targets. Run from the project folder:
//   node --test tools/topdown_dashboard/tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as E from "../../../topdown/site/dist/js/engine.js";
import { NAV, PAGES, ELEMENTS, PANEL_ELEMENTS, STEP_PAGES, ROUTE_ALIASES, targetLabel, methodOf, registerSteps, targetExists, stepRoute } from "../../../topdown/site/dist/js/registry.js";
import { PAGE_MODULES } from "../../../topdown/site/dist/js/pages.js";
import { ageWords, ageStepWords, affordWords, fmtMillion, parseCount, fmtHH, fmtInt, fmtPct, fmtRate, fmtM, fmtDist, stepChange, niceTicks } from "../../../topdown/site/dist/js/format.js";
import { defaultState, stateToHash, applyHash, funnelFilters, comparisonInputs, sharedParams, resetAllState } from "../../../topdown/site/dist/js/state.js";
import { resetPage, panelGroups } from "../../../topdown/site/dist/js/filters.js";
import { helpTexts } from "../../../topdown/site/dist/js/help.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const DIST = path.join(ROOT, "topdown/site/dist");
const SNAP = JSON.parse(fs.readFileSync(path.join(DIST, "data/snapshot.json"), "utf8"));
const D = E.dataFromTabs(SNAP);
registerSteps(D);          // the rate steps' pages and elements, as app.js does once the data is in

test("step_figures: optional tab, read in tab order", () => {
  const car = E.stepFigures(D, "has_car");
  assert.deepEqual(car.map((r) => r.value), [0.876, 0.854, 0.88, 0.914, 0.728, 0.967, 0.769, 0.416]);
  assert.deepEqual(car.map((r) => String(r.year)), ["2014", "2014", "2014", "2014", "2014", "2014", "March 2026", "Fiscal 2025"]);
  // the step's start and high values are reference figures of its own chart; it has no low value
  assert.equal(D.stepRates.has_car.low, null);
  for (const k of ["rate", "high"]) assert.ok(car.some((r) => r.value === D.stepRates.has_car[k]), k);
  assert.deepEqual(E.stepFigures(D, "owns_car"), []);
  assert.deepEqual(E.stepFigures(D, "open_to_ev"), []);
  assert.deepEqual(E.stepFigures(D, "two_cars"), []);
  const without = { ...SNAP.tabs }; delete without.step_figures;
  assert.deepEqual(E.dataFromTabs({ tabs: without }).stepFigures, []);
  const bad = { ...SNAP.tabs, step_figures: [{ step: "has_car", label: "x" }] };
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
    ["Overview", "Income", "Parking", "Charging", "Already has a car", "Limits"]);
  assert.deepEqual(NAV[3].children.map((c) => c.title),
    ["Overview", "Low case", "Base case", "High case", "Warning case", "After launch", "Limits"]);
  assert.deepEqual(NAV[3].children.filter((c) => c.caseRole).map((c) => [c.route, c.caseRole]),
    [["comparison/low", "low"], ["comparison/base", "base"], ["comparison/high", "high"], ["comparison/warning", "warning"]]);
  assert.ok(!PAGES.some((p) => p.route === "comparison/adjust"));
  assert.equal(stepRoute("has_car"), "top-down/has-car");
  assert.ok(!PAGES.some((p) => p.route === "top-down/owns-car"));
  assert.ok(!PAGES.some((p) => p.route === "top-down/two-cars"));
  assert.equal(PAGES.find((p) => p.route === "top-down/has-car").title, "Already has a car");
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
  assert.equal(E.roundTo100(f.result.households), 250_100);
  assert.deepEqual(s.td.ages, D.ages);                 // all six age groups by default
  const t = structuredClone(s);
  t.route = "top-down/income";
  t.td.incomeYen = 23_500_000;
  t.td.ages = ["under 25", "25 to 34", "35 to 44"];   // not the default: goes into the address
  t.td.parkingRule = "every";
  t.td.chargerDistanceM = 1000;
  t.td.countDealers = false;
  t.td.rates.has_car = 0.876;
  t.td.steps.apt_charging = false;
  t.yearsKept = 9.5;
  const h = stateToHash(t, D, { hl: "histogram" });
  assert.ok(h.includes("yk=9.5"), h);
  assert.ok(!h.includes("months"), h);
  assert.ok(h.includes("ages="), h);
  const back = applyHash(h, D, defaultState(D));
  assert.equal(back.route, "top-down/income");
  assert.equal(back.hl, "histogram");
  assert.deepEqual(back.td, t.td);
  assert.equal(back.yearsKept, 9.5);
  assert.equal(s.yearsKept, 5);
  assert.equal(back.cmp, undefined);          // no comparison inputs in the state any more
  // ticking only the three youngest groups changes the result as computeFunnel says
  const young = E.computeFunnel(D, funnelFilters({ ...s, td: { ...s.td, ages: ["under 25", "25 to 34", "35 to 44"] } }));
  assert.equal(E.roundTo100(young.result.households), 31_400);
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
  const old = applyHash("#/top-down/overview?off=afford,has_car", D, defaultState(D));
  assert.equal(old.td.steps.income, false);
  assert.equal(old.td.steps.has_car, false);
  assert.equal(old.td.steps.afford, undefined);
});

test("state: bad address values fall back to the defaults", () => {
  const d = defaultState(D);
  const s = applyHash("#/nope?inc=-5&dist=333&rule=x&has_car=7&months=5&ages=9", D, d);
  assert.equal(s.route, "overview");
  assert.equal(s.td.incomeYen, d.td.incomeYen);
  assert.equal(s.td.chargerDistanceM, d.td.chargerDistanceM);
  assert.equal(s.td.parkingRule, d.td.parkingRule);
  assert.equal(s.td.rates.has_car, d.td.rates.has_car);
  assert.equal(s.yearsKept, d.yearsKept);
  assert.deepEqual(s.td.ages, d.td.ages);
});

test("state: links made before the electric step was removed still load and ignore it", () => {
  const d = defaultState(D);
  // links made before the electric step and the car-ownership step were removed
  const s = applyHash("#/top-down/overview?ev=0.05&owns=0.8&off=open_to_ev,owns_car,apt_charging&has_car=0.8", D, d);
  assert.equal(s.route, "top-down/overview");
  assert.equal(s.td.steps.apt_charging, false);
  for (const k of ["open_to_ev", "owns_car"]) {
    assert.equal(s.td.steps[k], undefined, k);
    assert.equal(s.td.rates[k], undefined, k);
  }
  assert.equal(s.td.rates.has_car, 0.8);
  const h = stateToHash(s, D);
  assert.ok(!/(^|[?&])(ev|owns)=/.test(h.split("?")[1] ?? ""), h);
  assert.ok(h.includes("has_car=0.8"), h);
  const plain = applyHash("#/overview?owns=0.8&off=owns_car", D, d);
  assert.equal(E.computeFunnel(D, funnelFilters(plain)).result.households, E.computeFunnel(D, funnelFilters(d)).result.households);
  // the old page addresses fall back to the overview
  assert.equal(applyHash("#/top-down/open-to-ev", D, d).route, "overview");
  assert.equal(applyHash("#/top-down/owns-car", D, d).route, "overview");
  assert.deepEqual(sharedParams(D).filter((k) => !["inc", "ages", "rule", "dist", "dealers", "off", "yk", "hl"].includes(k)), ["has_car"]);
});

test("state: links made before the two-car step was removed still load and ignore it", () => {
  const d = defaultState(D);
  const s = applyHash("#/top-down/overview?two_cars=0.2&off=two_cars", D, d);
  assert.equal(s.route, "top-down/overview");
  assert.equal(s.td.steps.two_cars, undefined);
  assert.equal(s.td.rates.two_cars, undefined);
  assert.deepEqual(s.td, d.td);                                   // nothing else changes
  assert.equal(stateToHash(s, D), "#/top-down/overview");         // not written back
  assert.equal(E.computeFunnel(D, funnelFilters(s)).result.households, E.computeFunnel(D, funnelFilters(d)).result.households);
  // mixed with a current value: the old parts are dropped, the rest is read
  const m = applyHash("#/top-down/overview?two_cars=0.2&off=two_cars,apt_charging&has_car=0.8", D, d);
  assert.equal(m.td.steps.apt_charging, false);
  assert.equal(m.td.rates.has_car, 0.8);
  assert.ok(!/two_cars/.test(stateToHash(m, D)));
  // the old page address falls back to the overview
  assert.equal(applyHash("#/top-down/two-cars", D, d).route, "overview");
});

test("state: the old Japan adjustment address loads the base case page", () => {
  const d = defaultState(D);
  assert.equal(ROUTE_ALIASES["comparison/adjust"], "comparison/base");
  assert.equal(applyHash("#/comparison/adjust", D, d).route, "comparison/base");
  assert.equal(applyHash("#/comparison/adjust/", D, d).route, "comparison/base");
  const withYears = applyHash("#/comparison/adjust?yk=7", D, d);
  assert.equal(withYears.route, "comparison/base");
  assert.equal(withYears.yearsKept, 7);
  assert.equal(stateToHash(withYears, D), "#/comparison/base?yk=7");   // links written from it use the new address
  assert.equal(applyHash("#/comparison/base", D, d).route, "comparison/base");
  assert.ok(PAGE_MODULES["comparison/base"]);
  assert.equal(PAGE_MODULES["comparison/adjust"], undefined);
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
  assert.equal(n, 35);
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

test("sales in Japan from the car maker: no link, wired to every element that uses it", () => {
  const src = D.sources.find((s) => s.key === "japan_sales_2024_2025");
  assert.equal(src.name, "Sales in Japan by model, 2024 and 2025 (Porsche)");
  assert.equal(src.credit_line, "Porsche");
  assert.equal(src.url ?? null, null);              // an empty link is allowed: no link is made up
  const t = src.usedIn.map((u) => `${u.route}#${u.element}`);
  assert.deepEqual(t, ["overview#range-chart", "overview#cmp-result", "comparison/overview#result",
    "comparison/overview#start-chart", "comparison/overview#start-average", "comparison/overview#keep-range",
    "comparison/base#keep-rate", "comparison/base#chart"]);
  for (const u of src.usedIn) assert.ok(targetExists(u.route, u.element), `${u.route}#${u.element}`);
  // the old annual reports still feed the starting number
  const old = D.sources.find((s) => s.key === "japan_deliveries").usedIn.map((u) => `${u.route}#${u.element}`);
  for (const k of ["comparison/overview#start-chart", "comparison/overview#start-average"]) assert.ok(old.includes(k), k);
});

test("base case page: element keys registered under the new route, each claimed only by the sources it shows", () => {
  assert.equal(ELEMENTS["comparison/adjust"], undefined);
  assert.deepEqual(Object.keys(ELEMENTS["comparison/base"]), ["keep-rate", "chart", "world-keep-rate", "world-chart"]);
  const claim = (route, el) => D.sources.filter((s) => s.usedIn.some((u) => u.route === route && u.element === el)).map((s) => s.key).sort();
  assert.deepEqual(claim("comparison/base", "keep-rate"), ["japan_sales_2024_2025"]);
  assert.deepEqual(claim("comparison/base", "chart"), ["japan_sales_2024_2025"]);
  assert.deepEqual(claim("comparison/base", "world-keep-rate"), ["deliveries"]);
  assert.deepEqual(claim("comparison/base", "world-chart"), ["deliveries"]);
  // the worldwide deliveries feed only the supporting evidence; the high case only the German table
  assert.deepEqual(D.sources.find((s) => s.key === "deliveries").usedIn.map((u) => `${u.route}#${u.element}`),
    ["comparison/base#world-keep-rate", "comparison/base#world-chart"]);
  assert.deepEqual(claim("comparison/high", "keep-rate"), ["kba_fz10"]);
  // the range and the results: the three cases (and the starting number), never the reference case
  assert.deepEqual(claim("comparison/overview", "keep-range"), ["japan_sales_2024_2025", "kba_fz10", "press_abarth", "press_dodge_sales"]);
  for (const [r, el] of [["comparison/overview", "result"], ["overview", "cmp-result"], ["overview", "range-chart"]]) {
    const c = claim(r, el);
    for (const k of ["japan_sales_2024_2025", "kba_fz10", "press_abarth", "japan_deliveries"]) assert.ok(c.includes(k), `${r}#${el} ${k}`);
    assert.ok(!c.includes("deliveries"), `${r}#${el}`);
  }
  // no used_in or limit points at the old route
  for (const s of D.sources) assert.ok(!s.usedIn.some((u) => u.route === "comparison/adjust"), s.key);
  for (const r of D.limits) assert.ok(!r.where.some((u) => u.route === "comparison/adjust"), r.title);
});

test("help texts of the starting number, the base case and the supporting evidence come from the data", () => {
  const h = helpTexts(D);
  assert.match(h.start, /^The average of the yearly sales in 2017 to 2020 and 2024\./);
  assert.match(h.start, /2016 is shown in grey but left out: it includes the older type\./);
  assert.match(h.start, /2025 is shown in grey but left out: .*probably/);
  assert.match(h.start, /2021 to 2023 are not known, so the chart leaves them empty\./);
  assert.equal(h.japan_keep, undefined);
  assert.match(h.base, /^Electric sales in 2025 ÷ petrol sales in 2024, the last year with no electric sales/);
  assert.match(h.base, /still on sale in 2025: 1,518 sold/);
  assert.match(h.base, /only case measured in Japan, so it is the middle of the estimate/);
  assert.match(h.base, /pushes the rate up, as in the high case \(Macan, Germany\)/);
  assert.match(h.base, /pushes it down, as in the low case \(Abarth, Europe\)/);
  assert.match(h.base, /We cannot say which wins\.$/);
  assert.match(h.reference, /^Supporting evidence only, never in the range\. Worldwide, with petrol also still on sale, 52% was kept; in Japan, 51%\./);
  assert.match(h.som, /base case/);
  for (const t of [h.base, h.reference, h.som]) assert.doesNotMatch(t, /adjust/i);
});

// ------------------------------------------------------------------ Reset all and Reset

/** A state with filters changed on several pages (a step off, a step rate, years kept, the
 *  car, age groups, and more), as a viewer would leave it. */
function changedState() {
  const t = structuredClone(defaultState(D));
  t.route = "top-down/parking";
  t.hl = "lot-fail";
  t.td.incomeYen = 30_000_000;
  t.td.ages = ["25 to 34", "35 to 44"];
  t.td.car = { weightKg: 2100, widthMm: 1950, lengthMm: 4700, heightMm: 1250 };
  t.td.parkingRule = "every_size";
  t.td.lotAreas = ["Osaka"];
  t.td.lotBuildings = ["housing", "not_housing"];
  t.td.chargerDistanceM = 1000;
  t.td.countDealers = false;
  t.td.steps.apt_charging = false;
  t.td.steps.has_car = false;
  for (const k of Object.keys(t.td.rates)) t.td.rates[k] = 0.5;
  t.yearsKept = 9.5;
  return t;
}

test("reset all: every filter on every page back to the defaults; the page stays", () => {
  const t = changedState();
  const h0 = stateToHash(t, D);
  for (const k of ["inc=", "ages=", "rule=", "dist=", "dealers=", "off=", "yk=", "has_car="]) assert.ok(h0.includes(k), k);
  const r = resetAllState(t, D);
  assert.deepEqual(r, { ...defaultState(D), route: "top-down/parking", hl: null });
  assert.deepEqual(r.td.car, defaultState(D).td.car);              // memory-only values too
  assert.deepEqual(r.td.ages, D.ages);
  assert.equal(r.yearsKept, 5);
  assert.equal(stateToHash(r, D), "#/top-down/parking");            // no filter parts left
  // the input is not changed; resetting a default state changes nothing
  assert.equal(t.yearsKept, 9.5);
  const d = { ...defaultState(D), route: "sources" };
  assert.deepEqual(resetAllState(d, D), d);
  // the funnel is the default one again
  assert.equal(E.computeFunnel(D, funnelFilters(r)).result.households, E.computeFunnel(D, funnelFilters(defaultState(D))).result.households);
});

test("reset (panel): only the filters shown on this page", () => {
  const d = defaultState(D);
  // Top-down > Parking: car and rule only
  let s = changedState();
  resetPage(s, D, "top-down/parking");
  assert.deepEqual(s.td.car, d.td.car);
  assert.equal(s.td.parkingRule, d.td.parkingRule);
  assert.equal(s.td.incomeYen, 30_000_000);
  assert.deepEqual(s.td.ages, ["25 to 34", "35 to 44"]);
  assert.equal(s.td.chargerDistanceM, 1000);
  assert.equal(s.td.steps.apt_charging, false);
  assert.equal(s.td.rates.has_car, 0.5);
  assert.equal(s.yearsKept, 9.5);
  // Top-down > Overview: every Top-down filter and every step switch, not the years kept
  s = changedState();
  resetPage(s, D, "top-down/overview");
  assert.deepEqual(s.td, { ...d.td, lotAreas: ["Osaka"], lotBuildings: ["housing", "not_housing"] });
  assert.equal(s.yearsKept, 9.5);
  // a step's page: that step's rate only
  s = changedState();
  resetPage(s, D, "top-down/has-car");
  assert.equal(s.td.rates.has_car, d.td.rates.has_car);
  assert.equal(s.td.steps.has_car, false);
  assert.equal(s.td.incomeYen, 30_000_000);
  // the main Overview: years kept only
  s = changedState();
  resetPage(s, D, "overview");
  assert.equal(s.yearsKept, d.yearsKept);
  assert.equal(s.td.incomeYen, 30_000_000);
  // pages with no panel change nothing
  s = changedState();
  resetPage(s, D, "sources");
  assert.deepEqual(s, changedState());
  assert.deepEqual(panelGroups("sources"), []);
});

test("reset buttons: help texts and markup", () => {
  const h = helpTexts(D);
  assert.equal(h.reset_everything, "Puts every filter on every page back to its standard value.");
  for (const k of ["reset", "reset_all"]) assert.match(h[k], /only the filters shown on this page/, k);
  const html = fs.readFileSync(path.join(DIST, "index.html"), "utf8");
  const btns = html.match(/<button[^>]*data-reset-all[^>]*>/g) ?? [];
  assert.equal(btns.length, 2);                                       // sidebar head and top bar
  for (const b of btns) {
    assert.match(b, /type="button"/);
    assert.match(b, /aria-label="Reset all filters"/);
    assert.match(b, /data-tip="reset_everything"/);
  }
  assert.match(html, /id="reset-all-status" role="status" aria-live="polite"/);
  assert.match(html, /<button type="button" class="textbtn" id="reset">Reset<\/button>/);   // the panel's Reset is unchanged
});
