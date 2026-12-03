// Node tests for topdown/site/dist/js/engine.js. Run from the project folder:
//   node --test tools/topdown_dashboard/tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as E from "../../../topdown/site/dist/js/engine.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const SNAP = JSON.parse(fs.readFileSync(path.join(ROOT, "topdown/site/dist/data/snapshot.json"), "utf8"));
const D = E.dataFromTabs(SNAP);
const R = E.roundTo100;
const YOUNG = ["under 25", "25 to 34", "35 to 44"];
const TEST_CAR = { weightKg: 1800, widthMm: 1800, lengthMm: 4400, heightMm: 1300 }; // tests only
const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);

test("roundTo100", () => {
  assert.equal(R(442_849.9), 442_800);
  assert.equal(R(442_850), 442_900);
  assert.equal(R(-2_361.6), -2_400);
  assert.equal(R(0), 0);
});

test("income check values: 20M, all ages", () => {
  const h = E.householdsAtOrAbove(D, 20_000_000, { ages: "all" });
  assert.equal(R(h.total), 442_800);
  assert.equal(R(h.houses), 266_100);
  assert.equal(R(h.apartments + h.other), 176_700);
});

test("income check values: 20M, three youngest groups", () => {
  const h = E.householdsAtOrAbove(D, 20_000_000, { ages: YOUNG });
  assert.equal(R(h.total), 61_900);
  assert.equal(R(h.houses), 30_100);
  assert.equal(R(h.apartments), 30_400);
  // other at full precision is 1,331 (shows as 1,300); the sheet's 1,400 is
  // 61,900 - 30,100 - 30,400 of rounded values
  assert.equal(R(h.total) - R(h.houses) - R(h.apartments), 1_400);
  assert.equal(R(h.other), 1_300);
  // byAge agrees with the total at a survey step
  close(Object.values(h.byAge).reduce((t, a) => t + a.total, 0), h.total, 1e-6);
});

test("income check values: 23.5M all ages, bands, alpha", () => {
  const h = E.householdsAtOrAbove(D, 23_500_000, { ages: "all" });
  assert.equal(R(h.total), 280_300);
  close(h.total, 442_800 * Math.pow(20 / 23.5, 2.8354637077730165), 1e-6);
  const dist = E.incomeDistribution(D);
  const band = (lo) => dist.bands.find((b) => b.minYen === lo).households;
  assert.equal(band(15_000_000), 664_600);
  assert.equal(band(20_000_000), 442_800);
  assert.equal(band(10_000_000), 3_178_300);
  const a = dist.alphas.find((x) => x.fromYen === 15_000_000).alpha;
  close(a, Math.log(1_107_400 / 442_800) / Math.log(20 / 15), 1e-12);
});

test("income curve rules", () => {
  // between steps: power curve through the two nearest steps (per tenure)
  const at15 = E.householdsAtOrAbove(D, 15_000_000, { ages: "all" });
  const at17 = E.householdsAtOrAbove(D, 17_000_000, { ages: "all" });
  assert.ok(at17.total < at15.total && at17.total > 442_800);
  // below 1M: straight line between 0 and 1M
  const h0 = E.householdsAtOrAbove(D, 0, { ages: "all" }).total;
  const h1 = E.householdsAtOrAbove(D, 1_000_000, { ages: "all" }).total;
  close(E.householdsAtOrAbove(D, 500_000, { ages: "all" }).total, (h0 + h1) / 2, 1e-6);
  // alpha above the top is a setting
  const h40 = E.householdsAtOrAbove(D, 40_000_000, { ages: "all", alphaTop: 2 }).total;
  close(h40, 442_800 / 4, 1e-6);
  assert.throws(() => E.householdsAtOrAbove(D, 1, { ages: ["nobody"] }), E.DataError);
});

test("parking check value: any rule, test weight", () => {
  const f = E.lotFailShare(D, TEST_CAR, "any");
  assert.equal(f.baseLots, 1_591);
  assert.equal(f.failLots, 428);
  // the check value is for the three youngest age groups (no longer the default)
  const fu = E.computeFunnel(D, { car: TEST_CAR, parkingRule: "any", ages: YOUNG });
  assert.equal(R(fu.steps.find((s) => s.key === "income").after), 61_900);
  const step = fu.steps.find((s) => s.key === "apt_parking_fits");
  // shown as the difference of rounded totals: 59,100 -> 56,800
  assert.equal(R(step.before) - R(step.after), 2_300);
  close(step.change, -2361.6, 0.1);
});

test("parking rules: equality passes, labels accepted", () => {
  const W = 1700;
  const lots = D.lots.filter((l) => l.building === "housing" && l.weightBest > 0);
  const n = (pred) => lots.filter(pred).reduce((t, l) => t + l.lots, 0);
  const every = E.lotFailShare(D, { ...TEST_CAR, weightKg: W }, "every");
  assert.equal(every.failLots, n((l) => l.weightBest < W));
  assert.equal(every.failLots, 206); // check_summary.txt, housing, every<1700
  const any = E.lotFailShare(D, { ...TEST_CAR, weightKg: W }, "Any space fails");
  assert.equal(any.failLots, 243); // check_summary.txt, housing, any<1700
  // every_size with the summary's first test car: housing all areas base 1586, heavy_or_big 284
  const sz = E.lotFailShare(D, { weightKg: 1700, widthMm: 1800, lengthMm: 4385, heightMm: 1295 }, "every_size");
  assert.equal(sz.baseLots, 1_586);
  assert.equal(sz.failLots, 284);
  // all building types, all areas, every<1800 = 1349 of 4281
  const all = E.lotFailShare(D, TEST_CAR, "every", { buildings: "all" });
  assert.deepEqual([all.failLots, all.baseLots], [1_349, 4_281]);
  const tokyo6 = E.lotFailShare(D, TEST_CAR, "any", { areas: ["Tokyo 6 central wards"] });
  assert.deepEqual([tokyo6.failLots, tokyo6.baseLots], [121, 519]);
  assert.throws(() => E.parseRule("sometimes"), E.DataError);
});

test("lot pass curves", () => {
  const c = E.lotPassCurve(D, { by: "weight", values: [1000, 1700, 1800, 4000], car: TEST_CAR, rule: "any" });
  assert.equal(c.length, 4);
  assert.ok(c[0].passShare >= c[1].passShare && c[1].passShare >= c[2].passShare);
  close(c[2].failShare, 428 / 1591);
  const w = E.lotPassCurve(D, { by: "width", values: [1800, 1801, 1851], car: { weightKg: 0, widthMm: 0, lengthMm: 0, heightMm: 0 } });
  assert.ok(w[0].passShare > w[1].passShare && w[1].passShare > w[2].passShare);
});

test("charger share", () => {
  close(E.chargerShare(D, 500, true), 113_188 / 311_791);
  close(E.chargerShare(D, 500, false), 52_818 / 311_791);
  close(E.chargerShare(D, 3000, true), 1);
  close(E.chargerShare(D, 625, true), (113_188 + 193_376) / 2 / 311_791);
  close(E.chargerShare(D, 50, true), 5_088 / 311_791 / 2);
  assert.equal(E.chargerShare(D, 10_000, false), 311_776 / 311_791);
  assert.equal(E.chargerTable(D).length, 8);
});

test("slide check: 20M, all ages, no weight step, 500 m", () => {
  const fu = E.computeFunnel(D, { ages: "all", steps: { apt_parking_fits: false, has_car: false } });
  const a = fu.branches.apartments;
  assert.equal(R(a.afford), 176_700);
  assert.equal(R(a.withParking), 161_300);
  assert.equal(R(a.pass), 64_400);
  assert.equal(R(fu.result.households), 330_500);
});

test("default funnel uses the sourced step rate 0.769 and ends at Already has a car", () => {
  const fu = E.computeFunnel(D);
  assert.deepEqual(fu.params.stepRates, { has_car: 0.769 });
  const owns = fu.steps.find((s) => s.key === "has_car");
  close(owns.after, owns.before * 0.769, 1e-9);
  assert.equal(owns.status, "data");
  assert.equal(owns.rateStep, true);
  // the electric step, the old car-ownership step and the two-car step are gone: the
  // has-a-car step gives the result
  assert.equal(fu.steps.at(-1).key, "has_car");
  assert.equal(fu.result.key, "has_car");
  for (const k of ["owns_car", "open_to_ev", "two_cars"]) {
    assert.equal(fu.steps.some((s) => s.key === k), false, k);
    assert.equal(D.stepRates[k], undefined, k);
  }
  close(fu.result.households, 250_128.43, 0.01);
  // defaults: 20M, all six age groups, 1,750 kg example car, any rule, 500 m with dealers
  assert.equal(fu.filters.incomeYen, 20_000_000);
  assert.deepEqual(fu.filters.ages, D.ages);
  assert.equal(D.ages.length, 6);
  assert.equal(fu.filters.car.weightKg, 1750);
  // at 1,750 kg some mechanical lots fail: the parking fit step is no longer zero
  const fit = fu.steps.find((s) => s.key === "apt_parking_fits");
  assert.deepEqual([fu.params.lotFail.failLots, fu.params.lotFail.baseLots], [425, 1591]);
  assert.equal(E.roundTo100(fit.before) - E.roundTo100(fit.after), 13_000);   // 427,300 -> 414,300
  assert.equal(fu.params.parkingRule, "any");
  close(fu.params.chargerShare, 113_188 / 311_791);
  // rate choices
  assert.equal(E.computeFunnel(D, { rates: { has_car: "rate" } }).params.stepRates.has_car, 0.769);
  assert.equal(E.computeFunnel(D, { rates: { has_car: "high" } }).params.stepRates.has_car, 0.967);
  assert.equal(E.computeFunnel(D, { rates: { has_car: 0.5 } }).params.stepRates.has_car, 0.5);
  // old filters of the removed steps are ignored
  assert.equal(E.computeFunnel(D, { rates: { open_to_ev: 0.5 }, steps: { open_to_ev: false } }).result.households, fu.result.households);
  assert.equal(E.computeFunnel(D, { rates: { two_cars: 0.2 }, steps: { two_cars: false } }).result.households, fu.result.households);
  // the step has no low or strict value: picking one is an error
  assert.throws(() => E.computeFunnel(D, { rates: { has_car: "low" } }), E.DataError);
  assert.throws(() => E.computeFunnel(D, { rates: { has_car: "strict" } }), E.DataError);
});

test("funnel shape and chaining", () => {
  const fu = E.computeFunnel(D, { car: TEST_CAR });
  assert.deepEqual(fu.steps.map((s) => s.key), E.funnelSteps(D).map((s) => s.key));
  assert.deepEqual(fu.steps.map((s) => s.key), ["age", "income", "apt_parking", "apt_parking_fits", "apt_charging", "houses_pass", "has_car"]);
  assert.equal(fu.start.households, 55_665_000);
  for (let i = 0; i < fu.steps.length; i++) {
    const s = fu.steps[i];
    assert.equal(s.before, i === 0 ? fu.start.households : fu.steps[i - 1].after);
    close(s.change, s.after - s.before, 1e-9);
    close(s.shareKept, s.after / s.before, 1e-12);
    assert.equal(s.on, true);
  }
  assert.equal(fu.result.households, fu.steps.at(-1).after);
  const a = fu.branches.apartments;
  close(a.pass, a.publicCharger + a.ownCharger, 1e-9);
  close(a.ownCharger, (a.parkingFits - a.publicCharger) * 0.057, 1e-9);
});

test("each step switches off and then passes everyone", () => {
  const base = E.computeFunnel(D, { car: TEST_CAR });
  for (const st of E.funnelSteps(D)) {
    const off = E.computeFunnel(D, { car: TEST_CAR, steps: { [st.key]: false } });
    const s = off.steps.find((x) => x.key === st.key);
    assert.equal(s.on, false, st.key);
    if (st.key === "age") {
      // age off = all six groups (households with no recorded income or age drop at the income step)
      assert.equal(s.after, 55_665_000);
      assert.equal(R(off.steps[1].after), R(E.householdsAtOrAbove(D, 20_000_000, { ages: "all" }).total));
      assert.equal(off.gap.step, "income");
    } else if (st.key === "income") {
      // income off = income line 0: the ticked age groups (by default all six) at any income
      assert.equal(R(s.after), 52_429_600);
      assert.equal(s.after, s.before);
    } else {
      assert.equal(s.after, s.before, st.key);
      assert.equal(s.change, 0, st.key);
    }
    if (st.key === "age") {
      // every age group is ticked by default, so switching the age step off only moves the
      // unrecorded gap to the income step: the result stays the same
      close(off.result.households, base.result.households, 1e-12);
    } else if (!["income", "houses_pass"].includes(st.key)) {
      assert.ok(off.result.households > base.result.households, st.key);
    }
  }
  // houses_pass is 100% by default; with 50% it bites, and off it does not
  const half = E.computeFunnel(D, { overrides: { housesPassShare: 0.5 } });
  const halfOff = E.computeFunnel(D, { overrides: { housesPassShare: 0.5 }, steps: { houses_pass: false } });
  assert.ok(half.result.households < halfOff.result.households);
  // flat spaces share is used only while the fit step is on
  const flat = E.computeFunnel(D, { overrides: { flatSpacesPassShare: 0.5 } });
  const flatOff = E.computeFunnel(D, { overrides: { flatSpacesPassShare: 0.5 }, steps: { apt_parking_fits: false } });
  assert.ok(flat.result.households < flatOff.result.households);
  const all = E.computeFunnel(D, { steps: Object.fromEntries(E.funnelSteps(D).map((s) => [s.key, false])) });
  assert.equal(all.result.households, 55_665_000);
  // both first steps off: every household passes, split by table 49-1 as before
  const both = E.computeFunnel(D, { steps: { age: false, income: false } });
  assert.equal(both.steps[1].after, 55_665_000);
  assert.equal(both.branches.houses.afford, 29_319_400);
  assert.equal(both.gap.households, 0);
  assert.equal(both.gap.step, null);
});

const JP = 1118 / 2174, DE = 6245 / 7275, AB = 1030 / 4867, WW = 45367 / 87355;

test("comparison: three measured cases (low, base, high), range, per 100", () => {
  const c = E.computeComparison(D);
  const rate = (k) => c.cases.find((x) => x.key === k).keepRate;
  assert.equal(Math.round(rate("macan_germany") * 100), 86);
  close(rate("macan_germany"), DE);
  assert.equal(Math.round(rate("abarth_europe") * 100), 21);
  close(rate("abarth_europe"), AB);
  assert.equal(Math.round(rate("macan_japan") * 1000), 514);
  close(rate("macan_japan"), JP);
  assert.equal(Math.round(rate("macan_worldwide") * 100), 52);
  close(rate("macan_worldwide"), WW);
  assert.equal(Math.round(rate("dodge_charger_us") * 100), 6);
  assert.deepEqual([c.low.key, c.base.key, c.high.key], ["abarth_europe", "macan_japan", "macan_germany"]);
  assert.deepEqual([c.low.source, c.base.source, c.high.source], ["press_abarth", "japan_sales_2024_2025", "kba_fz10"]);
  // nothing is derived: each case is its measured keep rate
  close(c.low.keepRate, AB);
  close(c.base.keepRate, JP);
  close(c.high.keepRate, DE);
  assert.deepEqual(c.range, { low: AB, high: DE, swapped: false, baseOutside: false });
  assert.deepEqual([Math.round(c.per100.perYear.low), Math.round(c.per100.perYear.base), Math.round(c.per100.perYear.high)], [21, 51, 86]);
  assert.equal(c.per100.window, undefined);          // per year only (no months counted)
  // the starting number is in the data: cars a year, with the per 100 figures still given
  assert.equal(c.cars.petrolSalesPerYear, (1374 + 1266 + 997 + 1416 + 1200) / 5);
  close(c.cars.perYear.base, 1250.6 * JP);
  assert.deepEqual([Math.round(c.cars.perYear.low), Math.round(c.cars.perYear.base), Math.round(c.cars.perYear.high)], [265, 643, 1_074]);
  assert.deepEqual(c.cars.capped, { low: false, base: false, high: false });
  assert.equal(c.status, "cars");
  const none = E.computeComparison({ ...D, settings: { ...D.settings, petrol_sales_per_year_japan: null } });
  assert.equal(none.cars, null);
  assert.equal(none.status, "per_100");
  close(none.per100.perYear.base, 100 * JP);
  assert.deepEqual(c.cases.filter((x) => x.setsRange).map((x) => x.role).sort(), ["base", "high", "low"]);
  assert.equal(Math.round(c.warning[0].afterReturn.change * 100), -89);
  assert.equal(Math.round(c.afterLaunch.perMonthFirst), 520);
  assert.equal(Math.round(c.afterLaunch.perMonthSecond), 462);
});

test("comparison: no Japan adjustment any more; the high case is Germany as measured", () => {
  const c = E.computeComparison(D);
  close(c.high.keepRate, DE);
  for (const k of ["japanKeepRate", "japanFactor", "adjust"]) assert.equal(k in c, false, k);
  for (const k of ["keepRateUnadjusted", "adjustedForJapan"]) assert.equal(k in c.high, false, k);
  assert.equal("japan_keep_rate" in D.settings, false);
  assert.equal(E.REQUIRED_SETTINGS.includes("japan_keep_rate"), false);
  // an old input is ignored
  close(E.computeComparison(D, { japanKeepRate: 0.4 }).high.keepRate, DE);
  // the old role is not accepted
  const tabs = structuredClone(SNAP.tabs);
  tabs.comparison_cases.find((r) => r.role === "reference").role = "adjust";
  assert.throws(() => E.dataFromTabs(tabs), /unknown role adjust/);
});

test("comparison: the reference case is shown but never enters the range", () => {
  const c = E.computeComparison(D);
  assert.deepEqual(c.reference.map((x) => [x.key, x.label, x.source]), [["macan_worldwide", "Macan, worldwide", "deliveries"]]);
  close(c.reference[0].keepRate, WW);
  assert.equal(c.cases.find((x) => x.role === "reference").setsRange, false);
  assert.equal(c.cases.find((x) => x.role === "warning").setsRange, false);
  // moving the reference case anywhere changes nothing in the result
  const far = { ...D, comparison: { ...D.comparison, cases: D.comparison.cases.map((x) => (x.role === "reference" ? { ...x, keepRate: 0.99 } : x)) } };
  const f = E.computeComparison(far);
  assert.deepEqual([f.range, f.per100, f.cars], [c.range, c.per100, c.cars]);
  // nor does dropping it
  const noRef = { ...D, comparison: { ...D.comparison, cases: D.comparison.cases.filter((x) => x.role !== "reference") } };
  assert.deepEqual(E.computeComparison(noRef).cars, c.cars);
  assert.deepEqual(E.computeComparison(noRef).reference, []);
});

test("comparison: a missing or doubled range role is a DataError; base outside the range is flagged", () => {
  for (const role of ["low", "base", "high"]) {
    const gone = structuredClone(SNAP.tabs);
    gone.comparison_cases = gone.comparison_cases.filter((r) => r.role !== role);
    assert.throws(() => E.dataFromTabs(gone), (e) => e instanceof E.DataError && new RegExp(`exactly one ${role} case`).test(e.message), role);
    const twice = structuredClone(SNAP.tabs);
    twice.comparison_cases.push({ ...twice.comparison_cases.find((r) => r.role === role), key: "extra" });
    assert.throws(() => E.dataFromTabs(twice), (e) => e instanceof E.DataError && /found 2/.test(e.message), role);
    // computeComparison checks too (data built by hand)
    const hand = { ...D, comparison: { ...D.comparison, cases: D.comparison.cases.filter((x) => x.role !== role) } };
    assert.throws(() => E.computeComparison(hand), E.DataError);
  }
  // a base case above the high case keeps its role and value, and is flagged
  const out = { ...D, comparison: { ...D.comparison, cases: D.comparison.cases.map((x) => (x.role === "base" ? { ...x, keepRate: 0.95 } : x)) } };
  const o = E.computeComparison(out);
  assert.equal(o.range.baseOutside, true);
  assert.equal(o.base.keepRate, 0.95);
  close(o.per100.perYear.base, 95);
  close(o.range.high, DE);
  // low above high: the range is reported as min / max, swapped (the base case, 51%, is then below it)
  const sw = { ...D, comparison: { ...D.comparison, cases: D.comparison.cases.map((x) => (x.role === "low" ? { ...x, keepRate: 0.9 } : x)) } };
  const s2 = E.computeComparison(sw);
  assert.deepEqual([s2.range.low, s2.range.high, s2.range.swapped, s2.range.baseOutside], [DE, 0.9, true, true]);
  close(s2.base.keepRate, JP);
});

test("comparison: the base case is worked out from the japan_macan rows", () => {
  const rows = E.comparisonSeries(D, { group: "japan_macan" });
  assert.deepEqual(rows.map((r) => [r.year, r.fuel, r.sales, r.market, r.source]).sort(),
    [[2024, "electric", 0, "Japan", "japan_sales_2024_2025"], [2024, "petrol", 2174, "Japan", "japan_sales_2024_2025"],
     [2025, "electric", 1118, "Japan", "japan_sales_2024_2025"], [2025, "petrol", 1518, "Japan", "japan_sales_2024_2025"]]);
  const jb = E.japanKeepRateBasis(D);
  // electric in the newest year / petrol in the last year with no electric sales
  assert.deepEqual([jb.electric.year, jb.electric.sales, jb.petrol.year, jb.petrol.sales], [2025, 1118, 2024, 2174]);
  close(jb.keepRate, JP);
  // the base case row carries the same figures and periods (written by the build, not typed)
  const b = D.comparison.cases.find((x) => x.role === "base");
  assert.deepEqual([b.electricSales, b.electricPeriod, b.petrolSales, b.petrolPeriod, b.source],
    [jb.electric.sales, String(jb.electric.year), jb.petrol.sales, String(jb.petrol.year), jb.electric.source]);
  close(b.keepRate, jb.keepRate);
  // the engine recomputes the keep rate from the row's two sales cells
  const t = structuredClone(SNAP.tabs);
  const row = t.comparison_cases.find((r) => r.role === "base");
  row.electric_sales = 1000; row.keep_rate = 0.1;
  close(E.computeComparison(E.dataFromTabs(t)).base.keepRate, 1000 / 2174);
  // without the rows there is no basis
  assert.equal(E.japanKeepRateBasis({ ...D, comparison: { ...D.comparison, series: D.comparison.series.filter((r) => r.group !== "japan_macan") } }), null);
});

test("comparison: typed sales with and without a cap (the cap holds all three)", () => {
  const c = E.computeComparison(D, { petrolSalesPerYear: 600 });
  close(c.cars.perYear.low, 600 * AB);
  close(c.cars.perYear.base, 600 * JP);
  close(c.cars.perYear.high, 600 * DE);
  assert.deepEqual([Math.round(c.cars.perYear.low), Math.round(c.cars.perYear.base), Math.round(c.cars.perYear.high)], [127, 309, 515]);
  assert.equal(c.status, "cars");
  const capped = E.computeComparison(D, { petrolSalesPerYear: 600, supplyCapPerYear: 300 });
  assert.deepEqual([capped.cars.perYear.base, capped.cars.perYear.high], [300, 300]);
  close(capped.cars.perYear.low, 600 * AB);
  assert.deepEqual(capped.cars.capped, { low: false, base: true, high: true });
  close(capped.cars.uncapped.perYear.base, 600 * JP);
  const all = E.computeComparison(D, { petrolSalesPerYear: 600, supplyCapPerYear: 100 });
  assert.deepEqual(all.cars.perYear, { low: 100, base: 100, high: 100 });
  assert.deepEqual(all.cars.capped, { low: true, base: true, high: true });
  // the values in the settings tab are used when nothing is passed
  const fromData = E.computeComparison({ ...D, settings: { ...D.settings, petrol_sales_per_year_japan: 600, supply_cap_per_year: 300 } });
  assert.equal(fromData.cars.perYear.high, 300);
  assert.deepEqual(E.defaultComparisonInputs(D), { petrolSalesPerYear: 1250.6, supplyCapPerYear: null, endCasesChance: 0.9 });
});

test("market levels: each level in its own figures (TAM households, SAM not counted, SOM range)", () => {
  const m = E.computeMarketLevels(D);
  const [tam, sam, som] = m.levels;
  assert.deepEqual(m.levels.map((x) => [x.key, x.method]), [["tam", "top_down"], ["sam", "bottom_up"], ["som", "comparison"]]);
  assert.equal(m.unit, "households");
  assert.equal(tam.status, "ok");
  close(tam.households.value, E.computeFunnel(D).result.households);
  assert.equal(sam.status, "not counted yet");
  assert.equal(sam.households.value, null);
  assert.equal(sam.carsPerYear.value, null);
  assert.equal(som.carsPerYear.status, "cars");
  assert.equal(Math.round(som.carsPerYear.base), 643);
  assert.equal(Math.round(som.carsPerYear.high), 1_074);
  const per100 = E.computeMarketLevels({ ...D, settings: { ...D.settings, petrol_sales_per_year_japan: null } }).levels[2];
  assert.equal(per100.status, "needs_sales");
  assert.equal(per100.carsPerYear.status, "needs_sales");
  assert.equal(Math.round(per100.carsPerYear.per100.high), 86);
  assert.equal(Math.round(per100.carsPerYear.per100.base), 51);
  assert.deepEqual(per100.households, { low: null, base: null, high: null });
  const typed = E.computeMarketLevels(D, { comparison: { petrolSalesPerYear: 600 } }).levels[2];
  assert.equal(typed.carsPerYear.status, "cars");
  assert.equal(typed.status, "ok");
});

test("market levels: TAM and SOM in households, cars a year as the second figure", () => {
  assert.equal(E.defaultYearsBuyerKeepsCar(D), 5);
  const m = E.computeMarketLevels(D);
  const [tam, sam, som] = m.levels;
  assert.equal(m.yearsBuyerKeepsCar, 5);
  // 250,128.4 households / 5 years = about 50,026 cars a year
  close(tam.households.value, 250_128.43, 0.01);
  assert.equal(Math.round(tam.carsPerYear.value), 50_026);
  close(tam.carsPerYear.value, tam.households.value / 5);
  // top-down is one fixed value for the current filters (no range)
  assert.equal(tam.households.low, undefined);
  assert.equal(tam.households.high, undefined);
  close(E.computeMarketLevels(D, { topDown: { rates: { has_car: "high" } } }).levels[0].carsPerYear.value,
    E.computeFunnel(D, { rates: { has_car: "high" } }).result.households / 5);
  // the petrol sales are in the data: SOM is the base case with a range, in cars a year, and x 5
  // years in households
  assert.equal(som.status, "ok");
  assert.deepEqual([Math.round(som.carsPerYear.low), Math.round(som.carsPerYear.base), Math.round(som.carsPerYear.high)], [265, 643, 1_074]);
  for (const k of ["low", "base", "high"]) close(som.households[k], som.carsPerYear[k] * 5);
  assert.deepEqual([E.roundTo100(som.households.low), E.roundTo100(som.households.base), E.roundTo100(som.households.high)], [1_300, 3_200, 5_400]);
  // SOM as a share of TAM: 0.53%, 1.29% and 2.15%; SAM must land between the SOM likely high end
  // (the figure the Overview shows) and TAM
  for (const k of ["low", "base", "high"]) close(m.share[k], som.households[k] / tam.households.value);
  assert.deepEqual([Math.round(1 / m.share.low), Math.round(1 / m.share.base), Math.round(1 / m.share.high)], [189, 78, 47]);
  assert.deepEqual(sam.bounds, { low: som.likely.households.high, high: tam.households.value });
  assert.ok(sam.bounds.low < som.households.high && sam.bounds.low > som.households.base);
  const waiting = E.computeMarketLevels({ ...D, settings: { ...D.settings, petrol_sales_per_year_japan: null } });
  assert.equal(waiting.levels[2].status, "needs_sales");
  assert.equal(waiting.levels[2].carsPerYear.low, null);
  assert.deepEqual(waiting.share, { low: null, base: null, high: null, likely: null });
  assert.equal(waiting.levels[2].carsPerYear.base, null);
  assert.equal(waiting.levels[1].bounds.low, null);
  // with sales of 600 a year: 309 (127 to 515) cars a year
  const t = E.computeMarketLevels(D, { comparison: { petrolSalesPerYear: 600 } }).levels[2];
  assert.deepEqual([Math.round(t.carsPerYear.low), Math.round(t.carsPerYear.base), Math.round(t.carsPerYear.high)], [127, 309, 515]);
  // a supply cap holds the base and the high end, in cars a year and in households
  const cap = E.computeMarketLevels(D, { comparison: { petrolSalesPerYear: 600, supplyCapPerYear: 300 } }).levels[2];
  assert.deepEqual([cap.carsPerYear.base, cap.carsPerYear.high], [300, 300]);
  assert.deepEqual(cap.carsPerYear.capped, { low: false, base: true, high: true });
  assert.equal(cap.carsPerYear.supplyCap, 300);
  assert.deepEqual([cap.households.base, cap.households.high], [1_500, 1_500]);
  // other years, other filters
  const y = E.computeMarketLevels(D, { yearsBuyerKeepsCar: 10, topDown: { ages: "all" } });
  close(y.levels[0].carsPerYear.value, E.computeFunnel(D, { ages: "all" }).result.households / 10);
  close(y.levels[2].households.high, y.levels[2].carsPerYear.high * 10);
  // without years: TAM households are still there; TAM cars a year and SOM households are not
  const n = E.computeMarketLevels(D, { yearsBuyerKeepsCar: null });
  assert.equal(n.yearsBuyerKeepsCar, null);
  close(n.levels[0].households.value, 250_128.43, 0.01);
  assert.equal(n.levels[0].carsPerYear.status, "needs_years");
  assert.equal(n.levels[0].carsPerYear.value, null);
  assert.equal(n.levels[2].status, "needs_years");
  assert.deepEqual(n.levels[2].households, { low: null, base: null, high: null });
  assert.equal(Math.round(n.levels[2].carsPerYear.high), 1_074);
  assert.deepEqual(n.share, { low: null, base: null, high: null, likely: null });
  // the likely range in cars a year is still there; in households it needs the years
  assert.equal(Math.round(n.levels[2].likely.carsPerYear.high), 905);
  assert.equal(n.levels[2].likely.households, null);
});

test("age and income are two steps; the unrecorded gap drops at the first one that is on", () => {
  const f = E.computeFunnel(D);
  assert.deepEqual(f.steps.slice(0, 2).map((s) => s.key), ["age", "income"]);
  assert.deepEqual([f.start.households, R(f.steps[0].after), R(f.steps[1].after), R(f.result.households)],
    [55_665_000, 52_429_600, 442_800, 250_100]);
  assert.equal(f.gap.households, 3_235_400);
  assert.equal(f.gap.step, "age");
  // by default every age group is ticked: the age step drops only the unrecorded gap
  assert.equal(f.steps[0].change, -f.gap.households);
  // the three youngest groups, ticked by hand
  const young = E.computeFunnel(D, { ages: YOUNG });
  assert.deepEqual([R(young.steps[0].after), R(young.steps[1].after), R(young.result.households)],
    [13_025_600, 61_900, 31_400]);
  assert.equal(young.gap.step, "age");
  // income line 0: three groups and six groups
  assert.equal(R(E.computeFunnel(D, { incomeYen: 0, ages: YOUNG }).steps[1].after), 13_025_600);
  const six = E.computeFunnel(D, { incomeYen: 0, ages: "all" });
  assert.equal(R(six.steps[0].after), 52_429_600);
  assert.equal(R(six.steps[1].after), 52_429_600);
  // age off, income on: all ages at the income line
  const ageOff = E.computeFunnel(D, { steps: { age: false } });
  assert.equal(ageOff.steps[0].after, 55_665_000);
  assert.equal(R(ageOff.steps[1].after), 442_800);
  // the check values of "can afford" still hold after both steps
  const allAges = E.computeFunnel(D, { ages: "all" });
  assert.equal(R(allAges.steps[1].after), 442_800);
  assert.equal(R(allAges.branches.houses.afford), 266_100);
  assert.equal(R(allAges.branches.apartments.afford), 176_700);
  assert.equal(R(f.branches.houses.afford), 266_100);
  assert.equal(R(young.branches.houses.afford), 30_100);
});

test("income coverage: households whose income or age is not recorded", () => {
  const c = E.incomeCoverage(D);
  assert.equal(c.all, 55_665_000);
  assert.equal(c.known, 52_429_600);
  assert.equal(c.unknown, 3_235_400);
  // income line 0 with all six age groups counts exactly the known households
  const f = E.computeFunnel(D, { incomeYen: 0, ages: "all" });
  assert.equal(E.roundTo100(f.steps[0].after), 52_429_600);
  assert.equal(E.roundTo100(E.computeFunnel(D, { incomeYen: 0, ages: YOUNG }).steps[0].after), 13_025_600);
  // the default (all six groups) keeps every household with a recorded age
  assert.equal(E.roundTo100(E.computeFunnel(D, { incomeYen: 0 }).steps[0].after), 52_429_600);
});

test("income slider range from the settings, with a fallback from the survey steps", () => {
  const r = E.incomeSliderRange(D);
  assert.deepEqual([r.min, r.max, r.step], [0, 50_000_000, 500_000]);
  assert.deepEqual(r.steps, D.income.steps);
  for (const s of r.steps) assert.equal(s % r.step, 0);
  const d2 = { ...D, settings: { ...D.settings, income_slider_max_yen: null, income_slider_step_yen: undefined } };
  const f = E.incomeSliderRange(d2);
  assert.deepEqual([f.max, f.step], [50_000_000, 500_000]);
});

test("dataFromTabs rejects malformed input", () => {
  const clone = () => JSON.parse(JSON.stringify(SNAP));
  let s = clone(); delete s.tabs.income;
  assert.throws(() => E.dataFromTabs(s), /income is missing/);
  s = clone(); s.tabs.settings = s.tabs.settings.filter((r) => r.key !== "mech_share");
  assert.throws(() => E.dataFromTabs(s), /mech_share/);
  s = clone(); s.tabs.charger_reach[0].share_with_dealers = "lots";
  assert.throws(() => E.dataFromTabs(s), E.DataError);
  s = clone(); s.tabs.comparison_cases = s.tabs.comparison_cases.filter((r) => r.role !== "low");
  assert.throws(() => E.dataFromTabs(s), /low case/);
  // the tabs object itself is accepted too
  assert.equal(E.dataFromTabs(SNAP.tabs).settings.all_households, 55_665_000);
});

test("starting number of the comparison: average of the five used years", () => {
  const st = E.startingNumber(D);
  assert.deepEqual(st.rows.map((r) => [r.year, r.sales, r.used]),
    [[2016, 1533, false], [2017, 1374, true], [2018, 1266, true], [2019, 997, true], [2020, 1416, true],
     [2024, 1200, true], [2025, 1571, false]]);
  assert.equal(st.rows[0].note, "Older type");
  // 2025 is shown but not used (last year of production)
  const r25 = st.rows.find((r) => r.year === 2025);
  assert.equal(r25.note, "Last year of production");
  assert.equal(r25.source, "japan_sales_2024_2025");
  assert.equal(st.rows.find((r) => r.year === 2024).source, "japan_sales_2024_2025");
  close(st.average, (1374 + 1266 + 997 + 1416 + 1200) / 5);
  assert.equal(st.average, 1250.6);
  assert.equal(st.value, st.average);           // the setting is the average, worked out in the build
  assert.deepEqual(st.years, [2017, 2024]);
  assert.deepEqual(st.usedYears, [2017, 2018, 2019, 2020, 2024]);
  assert.equal(st.yearsText, "2017 to 2020 and 2024");
  // 2021 to 2023 are not known: no rows (never zero), reported as a gap
  assert.deepEqual(st.missingYears, [2021, 2022, 2023]);
  assert.ok(!st.rows.some((r) => r.year >= 2021 && r.year <= 2023));
});

test("yearsText joins runs of years", () => {
  assert.equal(E.yearsText([2017, 2018, 2019, 2020, 2024]), "2017 to 2020 and 2024");
  assert.equal(E.yearsText([2017, 2018, 2019, 2020]), "2017 to 2020");
  assert.equal(E.yearsText([2021, 2022, 2023]), "2021 to 2023");
  assert.equal(E.yearsText([2016, 2018, 2019, 2024]), "2016, 2018, 2019 and 2024");
  assert.equal(E.yearsText([2024, 2025]), "2024 and 2025");
  assert.equal(E.yearsText([2024]), "2024");
  assert.equal(E.yearsText([]), "");
});

test("rate steps come from the steps tab: rename or add one with data only", () => {
  const tabs = structuredClone(SNAP.tabs);
  tabs.steps[0].label = "Has room for one more car";
  tabs.steps.push({ ...tabs.steps[0], key: "sports_car", label: "Sports car household", rate: 0.5, low: null, high: null });
  const d2 = E.dataFromTabs({ tabs });
  const f = E.computeFunnel(d2);
  assert.deepEqual(f.steps.slice(-2).map((s) => [s.key, s.label]), [["has_car", "Has room for one more car"], ["sports_car", "Sports car household"]]);
  close(f.result.households, E.computeFunnel(D).result.households * 0.5, 1e-6);
  const bad = structuredClone(SNAP.tabs);
  bad.steps.push({ ...bad.steps[0], key: "income" });
  assert.throws(() => E.dataFromTabs({ tabs: bad }), /used twice/);
});

test("limits tab: optional, checked, in order", () => {
  assert.equal(E.limitsOf(D, "top-down").length, 12);
  assert.equal(E.limitsOf(D, "comparison").length, 10);
  assert.equal(E.limitsOf(D, "bottom-up").length, 0);
  assert.deepEqual(E.limitsOf(D, "comparison").map((r) => r.order), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.equal(E.limitsOf(D, "comparison")[2].title, "The starting number mixes two kinds of figure");
  for (const r of D.limits) assert.ok(r.effect in E.LIMIT_EFFECTS, r.title);
  const without = structuredClone(SNAP.tabs); delete without.limits;
  assert.deepEqual(E.dataFromTabs({ tabs: without }).limits, []);
  const bad = structuredClone(SNAP.tabs); bad.limits[0].effect = "too_big";
  assert.throws(() => E.dataFromTabs({ tabs: bad }), /effect must be one of/);
});

// ------------------------------------------------------------------ the likely range

test("likely range: the normal quantile helper", () => {
  close(E.normalQuantile(0.5), 0);
  close(E.normalQuantile(0.95), 1.6448536, 1e-6);
  close(E.normalQuantile(0.975), 1.9599640, 1e-6);
  close(E.normalQuantile(0.01), -2.3263479, 1e-6);           // the tails, both sides
  close(E.normalQuantile(0.999), 3.0902323, 1e-6);
  close(E.normalQuantile(0.2), -E.normalQuantile(0.8), 1e-12);
  // two-sided: how many spreads from the centre hold the chance
  close(E.endCasesZ(0.9), 1.6449, 1e-4);
  close(E.endCasesZ(0.95), 1.9600, 1e-4);
  close(E.endCasesZ(2 * 0.9772498680518208 - 1), 2, 1e-8);    // 95.45% = two spreads
  close(E.LIKELY_RANGE_CHANCE, 0.6827, 1e-4);                  // one spread each side: about 2 in 3
  for (const bad of [0, 1, -0.1, 1.5, NaN, null, "0.9"]) {
    assert.throws(() => E.endCasesZ(bad), E.DataError, String(bad));
    assert.throws(() => E.normalQuantile(bad), E.DataError, String(bad));
  }
});

test("likely range: defaults (end cases hold 9 chances in 10)", () => {
  const c = E.computeComparison(D);
  assert.equal(D.settings.end_cases_chance, 0.9);
  assert.equal(c.endCasesChance, 0.9);
  const L = c.likely;
  close(L.z, E.endCasesZ(0.9));
  // each side has its own spread: (base - low) / z and (high - base) / z
  close(L.spread.low, (JP - AB) / L.z);
  close(L.spread.high, (DE - JP) / L.z);
  assert.ok(L.spread.high > L.spread.low);
  close(L.keepRate.low, JP - L.spread.low);
  close(L.keepRate.high, JP + L.spread.high);
  assert.deepEqual([(L.keepRate.low * 100).toFixed(1), (L.keepRate.high * 100).toFixed(1)], ["33.0", "72.3"]);
  // inside the end cases, around the base case
  assert.ok(c.range.low < L.keepRate.low && L.keepRate.low < JP && JP < L.keepRate.high && L.keepRate.high < c.range.high);
  close(L.per100.low, 100 * L.keepRate.low);
  close(L.per100.high, 100 * L.keepRate.high);
  // cars a year: 413 to 905 (base 643), with no cap
  close(L.cars.perYear.low, 1250.6 * L.keepRate.low);
  assert.deepEqual([Math.round(L.cars.perYear.low), Math.round(c.cars.perYear.base), Math.round(L.cars.perYear.high)], [413, 643, 905]);
  assert.deepEqual(L.cars.capped, { low: false, high: false });
  close(L.chance, E.LIKELY_RANGE_CHANCE);
  // the end cases stay as they were
  assert.deepEqual([Math.round(c.cars.perYear.low), Math.round(c.cars.perYear.high)], [265, 1_074]);
  // households (x 5 years) and the share of TAM
  const m = E.computeMarketLevels(D);
  const [tam, , som] = m.levels;
  close(som.likely.households.low, L.cars.perYear.low * 5);
  close(som.likely.households.high, L.cars.perYear.high * 5);
  assert.deepEqual([R(som.likely.households.low), R(som.households.base), R(som.likely.households.high)], [2_100, 3_200, 4_500]);
  assert.deepEqual([R(som.households.low), R(som.households.high)], [1_300, 5_400]);   // end cases kept
  close(m.share.likely.low, som.likely.households.low / tam.households.value);
  close(m.share.likely.high, som.likely.households.high / tam.households.value);
  assert.deepEqual([(m.share.likely.low * 100).toFixed(1), (m.share.base * 100).toFixed(1), (m.share.likely.high * 100).toFixed(1)], ["0.8", "1.3", "1.8"]);
  assert.equal(Math.round(1 / m.share.base), 78);
  assert.deepEqual(som.likely.per100, L.per100);
  assert.deepEqual(som.likely.carsPerYear, { low: L.cars.perYear.low, high: L.cars.perYear.high, capped: L.cars.capped });
});

test("likely range: another end-cases chance, from the settings or the options", () => {
  // 0.95: the ends are 1.96 spreads out, so the likely range is narrower
  const c95 = E.computeComparison(D, { endCasesChance: 0.95 });
  assert.deepEqual([(c95.likely.keepRate.low * 100).toFixed(1), (c95.likely.keepRate.high * 100).toFixed(1)], ["36.0", "69.0"]);
  const d95 = { ...D, settings: { ...D.settings, end_cases_chance: 0.95 } };
  assert.deepEqual(E.computeComparison(d95).likely, c95.likely);
  assert.equal(E.computeMarketLevels(d95).levels[2].likely.households.high, c95.likely.cars.perYear.high * 5);
  // two spreads (about 95.45%): the likely ends are exactly halfway to the end cases, 36.3% and 68.6%
  const two = E.computeComparison(D, { endCasesChance: 2 * 0.9772498680518208 - 1 }).likely;
  close(two.keepRate.low, (AB + JP) / 2, 1e-8);
  close(two.keepRate.high, (JP + DE) / 2, 1e-8);
  assert.deepEqual([(two.keepRate.low * 100).toFixed(1), (two.keepRate.high * 100).toFixed(1)], ["36.3", "68.6"]);
  // a smaller chance puts the ends fewer spreads out: a wider likely range
  const c80 = E.computeComparison(D, { endCasesChance: 0.8 }).likely;
  assert.ok(c80.keepRate.low < E.computeComparison(D).likely.keepRate.low);
  // empty: no likely range (the pages show the end cases)
  assert.equal(E.computeComparison({ ...D, settings: { ...D.settings, end_cases_chance: null } }).likely, null);
  assert.equal(E.computeComparison(D, { endCasesChance: null }).likely, null);
  assert.equal(E.computeMarketLevels({ ...D, settings: { ...D.settings, end_cases_chance: null } }).levels[2].likely, null);
});

test("likely range: the supply cap holds each likely end, with its own flag", () => {
  const a = E.computeComparison(D, { supplyCapPerYear: 800 });
  assert.equal(a.likely.cars.perYear.high, 800);
  assert.equal(Math.round(a.likely.cars.perYear.low), 413);
  assert.deepEqual(a.likely.cars.capped, { low: false, high: true });
  assert.equal(Math.round(a.likely.cars.uncapped.high), 905);
  assert.deepEqual(a.cars.capped, { low: false, base: false, high: true });
  const b = E.computeComparison(D, { supplyCapPerYear: 400 });
  assert.deepEqual(b.likely.cars.perYear, { low: 400, high: 400 });
  assert.deepEqual(b.likely.cars.capped, { low: true, high: true });
  // the keep rates and per 100 are not capped
  close(b.likely.keepRate.high, E.computeComparison(D).likely.keepRate.high);
  const m = E.computeMarketLevels(D, { comparison: { supplyCapPerYear: 800 } }).levels[2];
  assert.equal(m.likely.households.high, 800 * 5);
  // per 100 only (no starting number): a likely range of keep rates, none in cars
  const none = E.computeComparison({ ...D, settings: { ...D.settings, petrol_sales_per_year_japan: null } });
  assert.equal(none.likely.cars, null);
  assert.deepEqual([Math.round(none.likely.per100.low), Math.round(none.likely.per100.high)], [33, 72]);
  const mn = E.computeMarketLevels({ ...D, settings: { ...D.settings, petrol_sales_per_year_japan: null } }).levels[2];
  assert.deepEqual([mn.likely.carsPerYear, mn.likely.households], [null, null]);
});

test("likely range: an end-cases chance outside (0, 1) is a DataError", () => {
  for (const bad of [0, 1, 1.2, -0.5, "nine in ten", true]) {
    assert.throws(() => E.computeComparison(D, { endCasesChance: bad }), E.DataError, String(bad));
    // in the settings tab: the whole data is rejected (the page then uses the saved copy)
    const tabs = structuredClone(SNAP.tabs);
    tabs.settings.find((r) => r.key === "end_cases_chance").value = bad;
    assert.throws(() => E.dataFromTabs(tabs), (e) => e instanceof E.DataError && /end_cases_chance/.test(e.message), String(bad));
  }
  // the key is required; an empty value is fine (no likely range)
  assert.ok(E.REQUIRED_SETTINGS.includes("end_cases_chance"));
  const gone = structuredClone(SNAP.tabs);
  gone.settings = gone.settings.filter((r) => r.key !== "end_cases_chance");
  assert.throws(() => E.dataFromTabs(gone), /setting end_cases_chance is missing/);
  const empty = structuredClone(SNAP.tabs);
  empty.settings.find((r) => r.key === "end_cases_chance").value = null;
  assert.equal(E.computeComparison(E.dataFromTabs(empty)).likely, null);
});

test("likely range: none when the base case is outside the range or the cases are swapped", () => {
  const out = { ...D, comparison: { ...D.comparison, cases: D.comparison.cases.map((x) => (x.role === "base" ? { ...x, keepRate: 0.95 } : x)) } };
  const o = E.computeComparison(out);
  assert.equal(o.range.baseOutside, true);
  assert.equal(o.likely, null);
  assert.equal(o.endCasesChance, 0.9);
  // the end cases are still there, unchanged
  assert.deepEqual([Math.round(o.cars.perYear.low), Math.round(o.cars.perYear.high)], [265, 1_074]);
  const mo = E.computeMarketLevels(out);
  assert.equal(mo.levels[2].likely, null);
  assert.equal(mo.share.likely, null);
  assert.equal(mo.levels[1].bounds.low, mo.levels[2].households.high);    // SAM falls back to the high case
  // swapped: low above high (the base case is then below both)
  const sw = { ...D, comparison: { ...D.comparison, cases: D.comparison.cases.map((x) => (x.role === "low" ? { ...x, keepRate: 0.9 } : x)) } };
  assert.equal(E.computeComparison(sw).likely, null);
  // swapped with the base case between them: still no band (the cases are mixed up)
  const sw2 = { ...D, comparison: { ...D.comparison, cases: D.comparison.cases.map((x) => (x.role === "low" ? { ...x, keepRate: DE } : x.role === "high" ? { ...x, keepRate: AB } : x)) } };
  const s2 = E.computeComparison(sw2);
  assert.deepEqual([s2.range.swapped, s2.range.baseOutside, s2.likely], [true, false, null]);
  // a base case on an end case: that side has no spread
  const edge = { ...D, comparison: { ...D.comparison, cases: D.comparison.cases.map((x) => (x.role === "base" ? { ...x, keepRate: DE } : x)) } };
  const e = E.computeComparison(edge).likely;
  assert.equal(e.spread.high, 0);
  close(e.keepRate.high, DE);
});
