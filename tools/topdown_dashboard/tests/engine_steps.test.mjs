// Age and income steps, and the income equation's variables (Top-down > Income).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as E from "../../../topdown/site/dist/js/engine.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const D = E.dataFromTabs(JSON.parse(fs.readFileSync(path.join(here, "../../../topdown/site/dist/data/snapshot.json"), "utf8")));
const R = E.roundTo100;
const Y3 = ["under 25", "25 to 34", "35 to 44"];
const close = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} vs ${b}`);

test("step keys: age then income", () => {
  assert.deepEqual(E.BASE_STEPS.slice(0, 2).map((s) => s.key), ["age", "income"]);
  const f = E.computeFunnel(D);
  assert.equal(f.steps[1].key, "income");
  assert.equal(f.result.households.toFixed(1), "250128.4");
});

test("the old key afford still switches the income step", () => {
  const a = E.computeFunnel(D, { steps: { afford: false } });
  const b = E.computeFunnel(D, { steps: { income: false } });
  assert.equal(a.result.households, b.result.households);
  assert.equal(a.steps[1].on, false);
  assert.ok(!("afford" in a.filters.steps));
});

test("gap: all households minus households with known income and age", () => {
  const known = D.ages.reduce((t, a) => t + D.income.counts[a].owner[0] + D.income.counts[a].renter[0], 0);
  // default: all six groups ticked, so the age step drops exactly the gap
  const d = E.computeFunnel(D);
  assert.equal(d.gap.households, D.settings.all_households - known);
  assert.equal(d.gap.step, "age");
  close(d.steps[0].before - d.steps[0].after, d.gap.households);
  // three groups ticked: the age step's drop = gap + households in the other age groups
  const f = E.computeFunnel(D, { ages: Y3 });
  assert.equal(f.gap.households, D.settings.all_households - known);
  assert.equal(R(f.gap.households), 3_235_400);
  const other = E.householdsAtOrAbove(D, 0, { ages: D.ages.filter((a) => !Y3.includes(a)) }).total;
  close(f.steps[0].before - f.steps[0].after, f.gap.households + other);
  // age off: the gap drops at the income step
  const g = E.computeFunnel(D, { steps: { age: false } });
  assert.equal(g.gap.step, "income");
  assert.equal(g.gap.households, f.gap.households);
  assert.equal(R(g.steps[1].after), 442_800);
});

test("equation on a survey step: read from the survey, no curve", () => {
  const q = E.incomeEquation(D, 20_000_000, { ages: Y3 });
  assert.equal(q.case, "step");
  assert.equal(q.total.value, 61_900);
  assert.equal(q.total.alpha, null);
  assert.equal(q.above, null);
  assert.equal(q.below.yen, 20_000_000);
  assert.equal(q.owners.method, "step");
  const z = E.incomeEquation(D, 0, { ages: "all" });
  assert.equal(z.case, "step");
  assert.equal(R(z.total.value), 52_429_600);
});

test("equation between two steps: owners and renters curved separately", () => {
  const X = 17_500_000;
  const q = E.incomeEquation(D, X, { ages: Y3 });
  assert.equal(q.case, "between");
  assert.equal(q.below.yen, 15_000_000);
  assert.equal(q.above.yen, 20_000_000);
  close(q.below.total, q.below.owners + q.below.renters);
  for (const k of ["owners", "renters"]) {
    const a = Math.log(q.below[k] / q.above[k]) / Math.log(20 / 15);
    close(q[k].alpha, a);
    close(q[k].value, q.below[k] * Math.pow(15 / 17.5, a));
  }
  close(q.total.value, E.householdsAtOrAbove(D, X, { ages: Y3 }).total);
  close(q.total.value, q.below.total * Math.pow(15_000_000 / X, q.total.alpha));
  close(q.total.value, E.computeFunnel(D, { incomeYen: X, ages: Y3 }).steps[1].after);
});

test("equation above the top step uses alpha from the settings tab", () => {
  const q = E.incomeEquation(D, 23_500_000, { ages: "all" });
  assert.equal(q.case, "top");
  assert.equal(q.alphaTop.value, D.settings.income_alpha_above_top);
  assert.equal(q.alphaTop.fromSettings, true);
  assert.match(q.alphaTop.note, /tax agency/i);
  assert.equal(q.owners.alpha, q.alphaTop.value);
  assert.equal(R(q.total.value), 280_300);
  close(q.total.alpha, q.alphaTop.value);
});

test("equation below the first step: straight line", () => {
  const q = E.incomeEquation(D, 500_000, { ages: Y3 });
  assert.equal(q.case, "first");
  assert.equal(q.below.yen, 0);
  assert.equal(q.above.yen, D.income.steps[1]);
  assert.equal(q.owners.method, "line");
  close(q.total.value, q.below.total + (q.above.total - q.below.total) * 0.5);
  assert.equal(q.total.alpha, null);
});
