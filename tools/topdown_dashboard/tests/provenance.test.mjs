// Node tests for the source hover (js/provenance.js: no DOM). Run from the project folder:
//   node --test tools/topdown_dashboard/tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as E from "../../../topdown/site/dist/js/engine.js";
import { registerSteps, ELEMENTS, ASSUMPTION_ELEMENTS } from "../../../topdown/site/dist/js/registry.js";
import { resolveProv, funnelInputs, elementSources, derivedSpec, comparisonInputs } from "../../../topdown/site/dist/js/provenance.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const D = E.dataFromTabs(JSON.parse(fs.readFileSync(path.join(ROOT, "topdown/site/dist/data/snapshot.json"), "utf8")));
registerSteps(D);
const KEYS = new Set(D.sources.map((s) => s.key));
const stepSrc = (k) => elementSources(D, "top-down/overview", `step-${k}`);
const set = (a) => [...new Set(a)].sort();

test("provenance: every element with a hover resolves to existing sources or an assumption", () => {
  let n = 0;
  for (const src of [ELEMENTS, ASSUMPTION_ELEMENTS]) {
    for (const [route, els] of Object.entries(src)) {
      for (const el of Object.keys(els)) {
        const p = resolveProv(`el:${route}#${el}`, D);
        assert.ok(p, `${route}#${el} has no source`);
        assert.ok(p.sources.length + p.assumptions.length > 0, `${route}#${el}`);
        for (const s of p.sources) assert.ok(KEYS.has(s.key), `${route}#${el}: ${s.key}`);
        n++;
      }
    }
  }
  assert.ok(n > 50, String(n));
  // per-row sources of the data exist too
  for (const r of D.stepFigures) assert.ok(KEYS.has(r.source), r.label);
  for (const c of D.comparison.cases) assert.ok(KEYS.has(c.source), c.key);
  for (const r of D.comparison.series) assert.ok(KEYS.has(r.source), r.key);
});

test("provenance: a funnel value lists exactly the sources of the steps up to it", () => {
  const steps = E.funnelSteps(D);
  for (let i = 0; i < steps.length; i++) {
    const want = set([...elementSources(D, "top-down/overview", "all-households"), ...steps.slice(0, i + 1).flatMap((s) => stepSrc(s.key))]);
    const got = resolveProv(`funnel:${steps[i].key}`, D);
    assert.deepEqual(set(got.sources.map((s) => s.key)), want, steps[i].key);
  }
  // the result: every step; derived values say "Worked out from"
  const end = resolveProv("el:top-down/overview#result", D);
  assert.equal(end.heading, "Worked out from");
  assert.deepEqual(set(end.sources.map((s) => s.key)), set([...elementSources(D, "top-down/overview", "all-households"), ...steps.flatMap((s) => stepSrc(s.key))]));
  // the house step brings our assumption, the parking fit step the example car
  assert.deepEqual(end.assumptions.map((a) => a.key).sort(), ["car", "flat_spaces", "houses_pass"]);
  // a later step's sources are not in an earlier value
  const atCharging = resolveProv("funnel:apt_charging", D).sources.map((s) => s.key);
  for (const k of stepSrc("has_car").filter((k) => !atCharging.includes(k))) assert.ok(!atCharging.includes(k));
  for (const k of ["jama_market_trends_2025", "consumer_confidence_2026"]) assert.ok(!atCharging.includes(k), k);
});

test("provenance: switching a step off removes its sources from the values after it", () => {
  const on = funnelInputs(D, "end", {});
  const off = funnelInputs(D, "end", { apt_charging: false });
  assert.ok(on.sources.includes("tokyo_chargers"));
  assert.ok(!off.sources.includes("tokyo_chargers"));            // only the charging step uses it
  assert.ok(off.sources.includes("plateau"));                     // still used by the parking fit step
  const noCar = resolveProv("el:top-down/overview#result", D, { steps: { has_car: false } });
  for (const k of ["jama_market_trends_2025", "consumer_confidence_2026", "family_income_survey_2014"]) {
    assert.ok(!noCar.sources.some((s) => s.key === k), k);
  }
  const noHouse = funnelInputs(D, "end", { houses_pass: false });
  assert.ok(!noHouse.assumptions.includes("houses_pass"));
});

test("provenance: cars a year, the comparison result, assumptions, single sources", () => {
  const cars = resolveProv("el:overview#td-result", D);
  assert.equal(cars.heading, "Worked out from");
  assert.ok(cars.assumptions.some((a) => a.key === "years" && /our assumption/.test(a.text)));
  const cmp = resolveProv("el:comparison/overview#result", D);
  assert.equal(cmp.heading, "Worked out from");
  const caseSrc = D.comparison.cases.filter((c) => ["low", "base", "high"].includes(c.role)).map((c) => c.source);
  assert.deepEqual(set(caseSrc), set(["press_abarth", "japan_sales_2024_2025", "kba_fz10"]));
  for (const k of caseSrc) assert.ok(cmp.sources.some((s) => s.key === k), k);
  assert.ok(cmp.sources.some((s) => s.key === E.startingNumber(D).rows[1].source));
  assert.deepEqual(set(comparisonInputs(D)), set(cmp.sources.map((s) => s.key)));
  // the three cases and the starting number, nothing else: the reference (worldwide) and warning
  // cases never feed the result
  assert.deepEqual(set(comparisonInputs(D)), set(["press_abarth", "japan_sales_2024_2025", "kba_fz10", "japan_deliveries"]));
  for (const k of ["deliveries", "press_dodge_sales"]) assert.ok(!comparisonInputs(D).includes(k), k);
  // the SOM figures on the Overview resolve the same way (base and range)
  assert.deepEqual(set(resolveProv("som", D).sources.map((s) => s.key)), set(comparisonInputs(D)));
  // the base case page: the figures in Japan resolve to the sales in Japan, the supporting evidence to the worldwide deliveries
  assert.deepEqual(resolveProv("el:comparison/base#keep-rate", D).sources.map((s) => s.key), ["japan_sales_2024_2025"]);
  assert.deepEqual(resolveProv("el:comparison/base#chart", D).sources.map((s) => s.key), ["japan_sales_2024_2025"]);
  assert.deepEqual(resolveProv("el:comparison/base#world-keep-rate", D).sources.map((s) => s.key), ["deliveries"]);
  assert.deepEqual(resolveProv("el:comparison/base#world-chart", D).sources.map((s) => s.key), ["deliveries"]);
  // the high case depends on the German table only
  assert.deepEqual(resolveProv("el:comparison/high#keep-rate", D).sources.map((s) => s.key), ["kba_fz10"]);
  assert.equal(resolveProv("as:years", D).heading, "Our assumption");
  assert.equal(resolveProv("el:top-down/parking#filter-car", D).heading, "Example value");
  const one = resolveProv(`src:${D.stepFigures[0].source}`, D);
  assert.equal(one.heading, "Source");
  assert.equal(one.sources.length, 1);
  assert.equal(resolveProv("src:nope", D), null);
  assert.equal(derivedSpec("top-down/has-car", "after", D), "funnel:has_car");
});
