// Node tests for the market circles on the top-level Overview and the Bottom-up page: the SVG
// builders (js/charts_overview.js, no DOM), the formats, help texts, sources, registry and
// search entries of the changed pages. Run from the project folder:
//   node --test tools/topdown_dashboard/tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as E from "../../../topdown/site/dist/js/engine.js";
import { circleNodes, circleRadii, circleLayout, landNodes, WIDE_MIN, D_MAX } from "../../../topdown/site/dist/js/charts_overview.js";
import { fmtSmallPct, fmtOneIn } from "../../../topdown/site/dist/js/format.js";
import { textW } from "../../../topdown/site/dist/js/dom.js";
import { helpTexts, chanceWords } from "../../../topdown/site/dist/js/help.js";
import { resolveProv, derivedSpec } from "../../../topdown/site/dist/js/provenance.js";
import { NAV, PAGES, ELEMENTS, registerSteps, targetLabel, pageOf } from "../../../topdown/site/dist/js/registry.js";
import { buildIndex, search } from "../../../topdown/site/dist/js/search.js";
import { applyHash, defaultState, stateToHash } from "../../../topdown/site/dist/js/state.js";
import { overview, bottomUp, somTexts } from "../../../topdown/site/dist/js/pages_misc.js";
import { tdOverview } from "../../../topdown/site/dist/js/pages_topdown.js";
import { cmpOverview, cmpBase, cmpHigh, startNodes, japanNodes, cmpHeadline, rangeNodes } from "../../../topdown/site/dist/js/pages_comparison.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const DIST = path.join(ROOT, "topdown/site/dist");
const D = E.dataFromTabs(JSON.parse(fs.readFileSync(path.join(DIST, "data/snapshot.json"), "utf8")));
registerSteps(D);
const close = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);
const byKey = (nodes) => Object.fromEntries(nodes.map((n) => [n.attrs.key, n]));
const textOf = (n) => n.children.join("");
const ANCHORS = { tam: { x: 420, y: 30 }, sam: { x: 420, y: 130 }, som: { x: 420, y: 230 } };
const geom = (wide) => ({ cx: 175, bottom: 344, R: 170, wide, anchors: wide ? ANCHORS : {} });
const bottomOf = (c) => c.attrs.cy + c.attrs.r;
/** circle a lies inside circle b (edges may touch) */
const inside = (a, b) => Math.hypot(a.attrs.cx - b.attrs.cx, a.attrs.cy - b.attrs.cy) + a.attrs.r <= b.attrs.r + 1e-9;

// ------------------------------------------------------------------ the circles

test("circles: areas to scale, all touching the same bottom point, SOM likely low in base in likely high in TAM", () => {
  const m = E.computeMarketLevels(D);
  const [tam, , som] = m.levels;
  const lk = som.likely.households;
  const { nodes, label, radii } = circleNodes(m, geom(true));
  const n = byKey(nodes);
  assert.equal(n.tam.tag, "circle");
  assert.equal(n.tam.attrs.r, 170);
  // radius ratio = sqrt of the households ratio (area to scale; no log scale, no minimum size);
  // SOM's outer and inner circles are the likely range, not the end cases
  close(n.somhi.attrs.r / n.tam.attrs.r, Math.sqrt(lk.high / tam.households.value));
  close(n.sombase.attrs.r / n.tam.attrs.r, Math.sqrt(som.households.base / tam.households.value));
  close(n.somlo.attrs.r / n.tam.attrs.r, Math.sqrt(lk.low / tam.households.value));
  close((n.somhi.attrs.r / n.somlo.attrs.r) ** 2, lk.high / lk.low);
  assert.ok(n.somhi.attrs.r < 170 * Math.sqrt(som.households.high / tam.households.value));
  assert.ok(n.somhi.attrs.r > 0.1 * 170 && n.somlo.attrs.r > 0.05 * 170);  // visible without an inset
  assert.deepEqual([radii.somHi, radii.somBase, radii.somLo], [n.somhi.attrs.r, n.sombase.attrs.r, n.somlo.attrs.r]);
  // bottom-tangent: one centre line, one bottom point
  for (const k of ["tam", "samzone", "somhi", "sombase", "somlo"]) {
    assert.equal(n[k].attrs.cx, 175, k);
    close(bottomOf(n[k]), 344);
  }
  // three nested SOM circles: low inside base inside high
  assert.ok(n.somlo.attrs.r < n.sombase.attrs.r && n.sombase.attrs.r < n.somhi.attrs.r);
  assert.ok(inside(n.somlo, n.sombase) && inside(n.sombase, n.somhi) && inside(n.somhi, n.samzone) && inside(n.samzone, n.tam));
  // no inset any more
  assert.ok(!Object.keys(n).some((k) => /^(in|ik|zoom|fan)/.test(k)));
  // SAM has no count: a dashed placeholder between SOM and TAM, not a measured circle
  assert.equal(n.sam, undefined);
  assert.match(n.samzone.attrs.class, /fn-c-zone/);
  assert.equal(radii.samToScale, false);
  assert.ok(n.samzone.attrs.r > n.somhi.attrs.r && n.samzone.attrs.r < n.tam.attrs.r);
  // drawn outer first (the inner circles on top), outer lightest to inner darkest
  const order = nodes.filter((x) => x.attrs.class?.startsWith("fn-c ")).map((x) => x.attrs.key);
  assert.deepEqual(order, ["tam", "samzone", "somhi", "sombase", "somlo"]);
  assert.deepEqual(["somhi", "sombase", "somlo"].map((k) => n[k].attrs.class), ["fn-c fn-c-somhi", "fn-c fn-c-sombase", "fn-c fn-c-somlo"]);
  const css = fs.readFileSync(path.join(DIST, "css/methods.css"), "utf8");
  for (const k of ["somhi", "sombase", "somlo"]) assert.match(css, new RegExp(`\\.fn-c-${k} \\{ fill:`), k);
  // the sources: the same as the old bars
  assert.equal(n.tam.attrs["data-prov"], "funnel:end");
  for (const k of ["somhi", "sombase", "somlo"]) assert.equal(n[k].attrs["data-prov"], "som", k);
  assert.equal(n.samzone.attrs["data-prov"], undefined);
  assert.match(label, /circle areas to scale: could buy 250,100; we target: not counted yet; expected to buy about 3,200, likely 2,100 to 4,500/);
  // without a likely range (the base case outside the range) the circles fall back to the end cases
  const out = { ...D, comparison: { ...D.comparison, cases: D.comparison.cases.map((x) => (x.role === "base" ? { ...x, keepRate: 0.95 } : x)) } };
  const mo = E.computeMarketLevels(out);
  const no = circleNodes(mo, geom(true));
  close(byKey(no.nodes).somhi.attrs.r / 170, Math.sqrt(mo.levels[2].households.high / mo.levels[0].households.value));
  assert.doesNotMatch(no.label, /likely/);
});

test("circles: SAM is a true-scale circle once the engine counts it", () => {
  const m = E.computeMarketLevels(D);
  const sam = { ...m.levels[1], status: "ok", households: { value: 50_000 } };
  const withSam = { ...m, levels: [m.levels[0], sam, m.levels[2]] };
  const { nodes, label, radii } = circleNodes(withSam, geom(true));
  const n = byKey(nodes);
  close(n.sam.attrs.r / n.tam.attrs.r, Math.sqrt(50_000 / m.levels[0].households.value));
  assert.equal(radii.samToScale, true);
  assert.equal(n.samzone, undefined);
  assert.match(n.sam.attrs.class, /fn-c-sam/);
  close(bottomOf(n.sam), 344);
  // SOM in SAM in TAM, all by area
  close((n.somhi.attrs.r / n.sam.attrs.r) ** 2, m.levels[2].likely.households.high / 50_000);
  assert.ok(inside(n.somlo, n.somhi) && inside(n.somhi, n.sam) && inside(n.sam, n.tam));
  assert.match(label, /we target 50,000/);
});

test("circles: leader lines in the wide layout only, from the circle's edge to the row", () => {
  const m = E.computeMarketLevels(D);
  const n = byKey(circleNodes(m, geom(true)).nodes);
  for (const [k, c] of [["tam", n.tam], ["sam", n.samzone], ["som", n.somhi]]) {
    const [, x1, y1, x2, y2] = /^M(\S+) (\S+)L(\S+) (\S+)$/.exec(n[`lead-${k}`].attrs.d).map(Number);
    close(Math.hypot(x1 - c.attrs.cx, y1 - c.attrs.cy), c.attrs.r);   // starts on the edge (SOM: the outermost circle, the likely high end)
    assert.deepEqual([x2, y2], [ANCHORS[k].x, ANCHORS[k].y]);         // ends at the row
    assert.deepEqual([n[`dot-${k}`].attrs.cx, n[`dot-${k}`].attrs.cy], [x1, y1]);
  }
  const nn = byKey(circleNodes(m, geom(false)).nodes);
  assert.ok(!Object.keys(nn).some((k) => k.startsWith("lead-") || k.startsWith("dot-")));
  assert.ok(nn.tam && nn.somhi && nn.somlo);
});

test("circles: without petrol sales or years there is no SOM circle and no SOM leader", () => {
  for (const m of [E.computeMarketLevels({ ...D, settings: { ...D.settings, petrol_sales_per_year_japan: null } }),
    E.computeMarketLevels(D, { yearsBuyerKeepsCar: null })]) {
    const { nodes, label, radii } = circleNodes(m, geom(true));
    const n = byKey(nodes);
    assert.equal(n.somhi, undefined);
    assert.equal(n.sombase, undefined);
    assert.equal(n.somlo, undefined);
    assert.equal(n["lead-som"], undefined);
    assert.equal(radii.somHi, null);
    assert.equal(n.tam.attrs.r, 170);                              // TAM needs no years
    assert.ok(n.samzone && n["lead-tam"] && n["lead-sam"]);
    close(bottomOf(n.samzone), 344);
    assert.doesNotMatch(label, /expected to buy/);
  }
});

test("circles: layout by the block's width", () => {
  assert.equal(WIDE_MIN, 560);
  assert.deepEqual(circleLayout(900), { wide: true, D: D_MAX });
  assert.deepEqual(circleLayout(1500), { wide: true, D: D_MAX });
  assert.equal(circleLayout(560).wide, true);
  assert.ok(circleLayout(560).D >= 200 && circleLayout(560).D <= 560 - 260);   // room for the list
  for (const w of [360, 420, 559]) {
    const l = circleLayout(w);
    assert.equal(l.wide, false, String(w));
    assert.ok(l.D <= Math.min(D_MAX, w - 16), String(w));
  }
  assert.ok(D_MAX >= 320 && D_MAX <= 360);
  // the radii only depend on the numbers and R
  const r = circleRadii(E.computeMarketLevels(D), 100);
  assert.equal(r.tam, 100);
  close(r.somHi, 100 * Math.sqrt(E.computeMarketLevels(D).levels[2].likely.households.high / E.computeMarketLevels(D).levels[0].households.value));
});

test("bottom-up: where the count must land, from the engine (SOM likely high end to TAM)", () => {
  const m = E.computeMarketLevels(D);
  const b = m.levels[1].bounds;
  const { nodes, label } = landNodes(b, 600, { likely: true });
  const n = byKey(nodes);
  assert.equal(label, "The count must land between about 4,500 and 250,100 households.");
  assert.equal(textOf(n.tamt), "Could buy (TAM): 250,100");
  assert.equal(textOf(n.somt), "Expected to buy (SOM), likely high end: 4,500");
  // the likely high end (the figure the Overview shows), not the base case or the high case
  assert.equal(b.low, m.levels[2].likely.households.high);
  // without a likely range (the base case outside the range) the high case is the bound
  const out = { ...D, comparison: { ...D.comparison, cases: D.comparison.cases.map((x) => (x.role === "base" ? { ...x, keepRate: 0.95 } : x)) } };
  const mo = E.computeMarketLevels(out);
  assert.equal(mo.levels[2].likely, null);
  assert.equal(mo.levels[1].bounds.low, mo.levels[2].households.high);
  close(n.zone.attrs.x, 2 + 596 * b.low / b.high);              // true scale
  assert.equal(n.zone.attrs.class, "fn-zone");
  assert.equal(n.tamk.attrs["data-prov"], "funnel:end");
  assert.equal(n.somk.attrs["data-prov"], "som");
  const none = landNodes(E.computeMarketLevels(D, { yearsBuyerKeepsCar: null }).levels[1].bounds, 360);
  assert.equal(byKey(none.nodes).somt, undefined);
  assert.equal(none.label, "The count must land below about 250,100 households.");
});

// ------------------------------------------------------------------ texts, formats, sources

test("circles: share of TAM as percent and as 1 in N", () => {
  const sh = E.computeMarketLevels(D).share;
  assert.deepEqual([fmtSmallPct(sh.low), fmtSmallPct(sh.base), fmtSmallPct(sh.high)], ["0.5%", "1.3%", "2.1%"]);
  assert.deepEqual([fmtOneIn(sh.low), fmtOneIn(sh.base), fmtOneIn(sh.high)], ["1 in 190", "1 in 78", "1 in 47"]);
  assert.equal(fmtSmallPct(0.00042), "0.04%");
  assert.equal(fmtOneIn(0.25), "1 in 4");
  assert.equal(fmtOneIn(1 / 1234), "1 in 1,200");
  assert.equal(fmtOneIn(null), "–");
});

test("circles: SOM shows the base case first, then the likely range; the share line likewise", () => {
  const t = somTexts(E.computeMarketLevels(D));
  assert.equal(t.likely, true);
  assert.equal(E.roundTo100(t.households), 3_200);
  assert.equal(t.range, "(2,100 to 4,500)");
  assert.equal(t.cars, "about 643 cars a year (413 to 905)");
  assert.equal(t.share, "Expected to buy is about 1.3% of the households that could buy (0.8% to 1.8%): about 1 in 78.");
  // a cap that holds the base case says so
  const cap = somTexts(E.computeMarketLevels(D, { comparison: { supplyCapPerYear: 500 } }));
  assert.equal(cap.cars, "about 500 cars a year (413 to 500), held to the supply cap");
  // a cap that holds only the likely high end says so too
  assert.equal(somTexts(E.computeMarketLevels(D, { comparison: { supplyCapPerYear: 800 } })).cars,
    "about 643 cars a year (413 to 800), held to the supply cap");
  // no likely range (the base case outside the range): the end cases, as before
  const out = { ...D, comparison: { ...D.comparison, cases: D.comparison.cases.map((x) => (x.role === "base" ? { ...x, keepRate: 0.95 } : x)) } };
  const to = somTexts(E.computeMarketLevels(out));
  assert.equal(to.likely, false);
  assert.equal(to.cars, "about 1,188 cars a year (265 to 1,074)");
  assert.equal(to.range, "(1,300 to 5,400)");
  // waiting states: no number, no share
  const noYears = somTexts(E.computeMarketLevels(D, { yearsBuyerKeepsCar: null }));
  assert.deepEqual([noYears.households, noYears.range, noYears.share], [null, "", ""]);
  assert.match(noYears.waiting, /years a buyer keeps a car/);
  const noSales = somTexts(E.computeMarketLevels({ ...D, settings: { ...D.settings, petrol_sales_per_year_japan: null } }));
  assert.equal(noSales.cars, "about 51 per 100 petrol cars sold a year (33 to 72)");
  assert.equal(noSales.share, "");
  const h = helpTexts(D);
  assert.match(h.som, /The big figure is the base case; the range beside it is the likely range, which holds about 2 chances in 3\. The Comparison page also shows the low and high cases\.$/);
  assert.doesNotMatch(h.som, /standard deviation|quantile|confidence/i);
});

test("circles: page heads, help texts and hover sources", () => {
  assert.deepEqual(overview.head(), { eyebrow: "Overview", title: "How big is the market?",
    msg: "Three levels: households that could buy, households we target, households expected to buy." });
  assert.deepEqual(bottomUp.head, { eyebrow: "Bottom-up", title: "Who we target",
    msg: "Households that fit the target customer profiles. Counted once the profiles are set." });
  const c = { funnel: () => E.computeFunnel(D), comparison: () => E.computeComparison(D) };
  assert.equal(tdOverview.head(c).eyebrow, "Top-down · Could buy (TAM)");
  assert.equal(cmpOverview.head(c).eyebrow, "Comparison · Expected to buy (SOM)");
  const h = helpTexts(D);
  assert.match(h.tam, /^TAM/);
  assert.match(h.sam, /^SAM/);
  assert.match(h.som, /^SOM/);
  assert.match(h.years, /cars a year × years/);
  assert.match(h.years, /households ÷ years/);
  assert.match(h.years, /our own assumption, not taken from a source/);
  // TAM households need no years; SOM households do; the funnel as a whole uses both methods
  assert.equal(resolveProv("funnel:end", D).assumptions.some((a) => a.key === "years"), false);
  const som = resolveProv("el:overview#cmp-result", D);
  assert.equal(derivedSpec("overview", "cmp-result", D), "som");
  assert.ok(som.assumptions.some((a) => a.key === "years"));
  assert.deepEqual(som.sources, resolveProv("cmp", D).sources);
  assert.equal(derivedSpec("overview", "td-result", D), "cars");
  assert.equal(derivedSpec("overview", "range-chart", D), "methods");
});

// ------------------------------------------------------------------ registry, search, old links

test("circles: element keys kept, labels and search words follow the circles", () => {
  assert.deepEqual(Object.keys(ELEMENTS.overview), ["range-chart", "td-result", "cmp-result"]);
  assert.equal(targetLabel("overview", "range-chart"), "Overview: market circles");
  assert.equal(targetLabel("overview", "td-result"), "Overview: could buy (TAM), top-down");
  assert.equal(targetLabel("overview", "cmp-result"), "Overview: expected to buy (SOM), comparison");
  assert.ok(pageOf("bottom-up"));
  assert.equal(NAV.find((n) => n.group === "bottom-up").children.length, 0);
  const IX = buildIndex(D);
  const top = (q) => search(IX, q)[0]?.item;
  // each tag leads to the page of its level's method; the funnel itself to the Overview
  assert.deepEqual(["TAM", "SAM", "SOM"].map((q) => [top(q).kind, top(q).route]),
    [["page", "top-down/overview"], ["page", "bottom-up"], ["page", "comparison/overview"]]);
  assert.ok(search(IX, "TAM").some((x) => x.item.route === "overview" && x.item.element === "td-result"));
  assert.ok(search(IX, "SOM").some((x) => x.item.route === "overview" && x.item.element === "cmp-result"));
  assert.equal(top("market funnel").route, "overview");
  assert.equal(top("market circles").route, "overview");
  assert.equal(top("circles").route, "overview");
  assert.equal(top("who we target").route, "bottom-up");
  assert.ok(search(IX, "could buy").some((x) => x.item.route === "top-down/overview" && x.item.kind === "page"));
  assert.ok(search(IX, "expected to buy").some((x) => x.item.route === "overview" && x.item.kind === "page"));
  assert.equal(PAGES.filter((p) => p.words).length, 5);
  assert.equal(top("base case").route, "comparison/base");
});

test("circles: old links keep loading", () => {
  const d = defaultState(D);
  assert.equal(applyHash("#/overview", D, d).route, "overview");
  assert.equal(applyHash("#/bottom-up", D, d).route, "bottom-up");
  const s = applyHash("#/overview?yk=8", D, d);
  assert.equal(s.yearsKept, 8);
  assert.equal(stateToHash(s, D), "#/overview?yk=8");
  assert.equal(applyHash("#/bottom-up?yk=none", D, d).yearsKept, null);
});

// ------------------------------------------------------------------ comparison: starting number and Japan

test("starting number chart: 2024 used, 2025 grey, 2021 to 2023 a gap with no bars", () => {
  const st = E.startingNumber(D);
  for (const w of [720, 340]) {
    const { nodes, label } = startNodes(st, w);
    const n = byKey(nodes);
    const bars = nodes.filter((x) => x.tag === "rect" && /^b\d{4}$/.test(x.attrs.key));
    assert.deepEqual(bars.map((b) => b.attrs.key), ["b2016", "b2017", "b2018", "b2019", "b2020", "b2024", "b2025"]);
    // used years in navy, the others grey (like 2016)
    assert.equal(n.b2024.attrs.fill, n.b2017.attrs.fill);
    assert.equal(n.b2025.attrs.fill, n.b2016.attrs.fill);
    assert.notEqual(n.b2025.attrs.fill, n.b2024.attrs.fill);
    assert.equal(n.b2024.attrs["data-prov"], "src:japan_sales_2024_2025");
    assert.equal(n.b2017.attrs["data-prov"], "src:japan_deliveries");
    // the reason under each unused year
    assert.equal(textOf(n["n2016-0"]), "not used:");
    assert.equal(nodes.filter((x) => /^n2025-\d$/.test(x.attrs.key ?? "")).slice(1).map(textOf).join(" "), "last year of production");
    // no bar, no value and no zero for 2021 to 2023: one empty slot marked "not known"
    for (const y of [2021, 2022, 2023]) {
      assert.ok(!nodes.some((x) => x.attrs.key === `b${y}` || x.attrs.key === `v${y}`), String(y));
    }
    assert.ok(!nodes.some((x) => x.tag === "text" && textOf(x) === "0"));
    assert.equal(textOf(n.gy2021), "2021–2023");
    assert.equal(textOf(n.gn2021), "not known");
    // the axis is broken at the gap; the gap slot lies between 2020 and 2024
    const axes = nodes.filter((x) => x.tag === "line" && /^ax/.test(x.attrs.key));
    assert.equal(axes.length, 2);
    assert.ok(axes[0].attrs.x2 > n.b2020.attrs.x + n.b2020.attrs.width && axes[1].attrs.x1 < n.b2024.attrs.x);
    // the average is drawn over each run of used years only, never across the gap or 2025
    const avg = nodes.filter((x) => /^avg\d$/.test(x.attrs.key));
    assert.equal(avg.length, 2);
    assert.ok(avg[0].attrs.x2 < n.b2024.attrs.x && avg[1].attrs.x1 > n.b2020.attrs.x);
    assert.ok(avg[1].attrs.x2 < n.b2025.attrs.x);
    assert.match(label, /average 1,251 a year over 2017 to 2020 and 2024; 2021 to 2023 not known\./);
  }
});

test("base case page: keep rate in Japan, its chart, the supporting evidence and the head", () => {
  const jb = E.japanKeepRateBasis(D);
  const { nodes, label } = japanNodes(jb, 520);
  const n = byKey(nodes);
  // 2024 petrol only (electric 0 is not drawn), 2025 petrol and electric
  assert.ok(n["b-y2024-p0"] && !n["b-y2024-e0"]);
  assert.ok(n["b-y2025-p0"] && n["b-y2025-e0"]);
  assert.equal(n["b-y2025-e0"].attrs["data-prov"], "src:japan_sales_2024_2025");
  assert.equal(textOf(n.brt), "51% kept");
  assert.equal(label, "Macan, Japan: 2024 petrol 2,174; 2025 petrol 1,518, electric 1,118.");
  const c = { data: D, comparison: () => E.computeComparison(D) };
  assert.deepEqual(cmpBase.head(c), { eyebrow: "Comparison", title: "Base case: Macan, Japan",
    msg: "The only case measured in Japan: 51% of petrol sales kept. The middle of the estimate." });
  assert.equal(cmpHigh.head(c).title, "High case: Macan, Germany");
  assert.equal(cmpHigh.head(c).msg, "The highest keep rate we found: 86% of petrol sales kept.");
  // the page's element keys and its help keys are in the code; the adjustment is gone
  const code = fs.readFileSync(path.join(DIST, "js/pages_comparison.js"), "utf8");
  for (const el of ["keep-rate", "chart", "world-keep-rate", "world-chart"]) assert.match(code, new RegExp(`data-el="${el}"`), el);
  assert.match(code, /helpBtn\("base"/);
  assert.match(code, /helpBtn\("reference"/);
  assert.match(code, /with petrol also still on sale/);
  assert.doesNotMatch(code, /adjust|japanKeepRate\b|japanFactor|high-japan|japan-keep-rate/i);
});

test("comparison overview: the base case is the headline, the likely range beside it, the end cases below", () => {
  const k = E.computeComparison(D);
  const h = cmpHeadline(k);
  assert.deepEqual([h.rv, h.ru], ["643", "likely 413 to 905"]);
  assert.equal(h.rs, "1,251 petrol cars a year × keep rate, that is 51 per 100; end cases 265 to 1,074");
  assert.deepEqual([h.kr, h.krr], ["51%", "likely 33% to 72%"]);
  assert.equal(h.krs, "Base: Macan, Japan. End cases: 21% (Abarth, Europe) to 86% (Macan, Germany)");
  const c = { data: D, comparison: () => k };
  assert.equal(cmpOverview.head(c).msg, "Similar models kept 21% to 86% of their petrol sales after going electric. The base case, Macan, Japan, kept 51%; the likely range is 33% to 72%.");
  // per 100 when the petrol sales are missing
  const none = cmpHeadline(E.computeComparison({ ...D, settings: { ...D.settings, petrol_sales_per_year_japan: null } }));
  assert.deepEqual([none.rv, none.ru], ["51", "likely 33 to 72"]);
  // a cap on the base case is named, and so is a cap on the likely high end only
  assert.match(cmpHeadline(E.computeComparison(D, { supplyCapPerYear: 600 })).rs, /held to the supply cap of 600$/);
  const c8 = cmpHeadline(E.computeComparison(D, { supplyCapPerYear: 800 }));
  assert.equal(c8.ru, "likely 413 to 800");
  assert.match(c8.rs, /held to the supply cap of 800$/);
  // a base case outside the range: no likely range; the end cases beside the figure, flagged
  const out = { ...D, comparison: { ...D.comparison, cases: D.comparison.cases.map((x) => (x.role === "base" ? { ...x, keepRate: 0.95 } : x)) } };
  const ho = cmpHeadline(E.computeComparison(out));
  assert.match(ho.krs, /The base case is outside the range$/);
  assert.deepEqual([ho.krr, ho.ru], ["21% to 86%", "265 to 1,074"]);
  assert.equal(ho.rs, "1,251 petrol cars a year × keep rate, that is 95 per 100 (21 to 86)");
  assert.equal(cmpOverview.head({ data: out, comparison: () => E.computeComparison(out) }).msg,
    "Similar models kept 21% to 86% of their petrol sales after going electric. The base case, Macan, Japan, kept 95%.");
  // no "likely" word anywhere without a likely range
  for (const v of Object.values(ho)) assert.doesNotMatch(v, /likely/);
});

test("comparison overview: keep-rate chart has low, base and high pins and the warning pin; base most prominent", () => {
  const k = E.computeComparison(D);
  for (const w of [720, 360]) {
    const { nodes, label } = rangeNodes(k, w);
    const n = byKey(nodes);
    const pins = nodes.filter((x) => x.tag === "rect" && /^p-/.test(x.attrs.key)).map((x) => x.attrs.key);
    assert.deepEqual(pins, ["p-w-dodge_charger_us", "p-low", "p-base", "p-high"]);
    // no pin before an adjustment, no reference pin
    assert.ok(!nodes.some((x) => /high0|macan_worldwide/.test(x.attrs.key ?? "")));
    assert.ok(!nodes.some((x) => x.tag === "text" && /adjust|worldwide/i.test(textOf(x))));
    // the base pin is the widest and tallest, navy, with the strongest label
    for (const o of ["p-low", "p-high", "p-w-dodge_charger_us"]) {
      assert.ok(n["p-base"].attrs.width > n[o].attrs.width && n["p-base"].attrs.height > n[o].attrs.height, o);
    }
    assert.equal(n["pl-base"].attrs.class, "lbl-strong");
    assert.equal(textOf(n["pl-base"]), "Macan, Japan: 51%");
    assert.deepEqual(["pn-low", "pn-base", "pn-high"].map((key) => textOf(n[key])), ["low case", "base case", "high case"]);
    assert.equal(textOf(n["pl-high"]), "Macan, Germany: 86%");
    // hover sources: each pin its own case; the band the low and high cases
    assert.equal(n["p-base"].attrs["data-prov"], "src:japan_sales_2024_2025");
    assert.equal(n["p-high"].attrs["data-prov"], "src:kba_fz10");
    assert.equal(n["p-low"].attrs["data-prov"], "src:press_abarth");
    assert.equal(n.band.attrs["data-prov"], "src:press_abarth,kba_fz10");
    assert.equal(label, "Keep rates: base case 51%, likely range 33% to 72%, end cases 21% to 86%.");
    // five labels (four pins and the likely band), none overlapping another on the same line
    const lbl = nodes.filter((x) => /^pl-/.test(x.attrs.key)).map((x) => {
      const hw = textW(textOf(x), x.attrs.key === "pl-base" ? 14 : x.attrs.key === "pl-likely" ? 12 : 12.5, true) / 2;
      return { y: x.attrs.ty, a: x.attrs.tx - hw, b: x.attrs.tx + hw };
    });
    assert.equal(lbl.length, 5);
    for (const p of lbl) for (const o of lbl) if (p !== o && p.y === o.y) assert.ok(p.b <= o.a || o.b <= p.a, `w ${w}`);
  }
});

// ------------------------------------------------------------------ the likely range on the pages

test("comparison overview: the likely band sits inside the light band, labelled, with its sources", () => {
  const k = E.computeComparison(D);
  for (const w of [720, 360]) {
    const { nodes } = rangeNodes(k, w);
    const n = byKey(nodes);
    // drawn after the light band and before the pins, so the pins stay on top
    const keys = nodes.map((x) => x.attrs.key);
    assert.ok(keys.indexOf("band") < keys.indexOf("likely") && keys.indexOf("likely") < keys.indexOf("p-base"));
    // inside the light band, darker, around the base pin
    const b = n.band.attrs, l = n.likely.attrs, p = n["p-base"].attrs;
    assert.ok(l.x > b.x && l.x + l.width < b.x + b.width, `w ${w}`);
    assert.equal(l.y, b.y);
    assert.equal(l.height, b.height);
    assert.ok(l.x < p.x && p.x + p.width < l.x + l.width);
    assert.notEqual(l.fill, b.fill);
    const iw = w - 24;
    close(l.x, 12 + k.likely.keepRate.low * iw);
    close(l.x + l.width, 12 + k.likely.keepRate.high * iw);
    // its label, and its hover sources: the three cases that set it
    assert.equal(textOf(n["pl-likely"]), "likely range: 33% to 72%");
    assert.equal(l["data-prov"], "src:press_abarth,japan_sales_2024_2025,kba_fz10");
    assert.equal(n["pl-likely"].attrs["data-prov"], l["data-prov"]);
    const prov = resolveProv(l["data-prov"], D);
    assert.deepEqual(prov.sources.map((x) => x.key), ["press_abarth", "japan_sales_2024_2025", "kba_fz10"]);
    // the base pin stays the most prominent; the four pins as before
    assert.deepEqual(nodes.filter((x) => x.tag === "rect" && /^p-/.test(x.attrs.key)).map((x) => x.attrs.key),
      ["p-w-dodge_charger_us", "p-low", "p-base", "p-high"]);
  }
  // no likely range: no dark band, no label, the light band and pins as before
  const out = { ...D, comparison: { ...D.comparison, cases: D.comparison.cases.map((x) => (x.role === "base" ? { ...x, keepRate: 0.95 } : x)) } };
  const r = rangeNodes(E.computeComparison(out), 720);
  const no = byKey(r.nodes);
  assert.equal(no.likely, undefined);
  assert.equal(no["pl-likely"], undefined);
  assert.ok(no.band && no["p-base"]);
  assert.equal(r.label, "Keep rates: base case 95%, range 21% to 86%.");
});

test("comparison overview: one question mark explains the likely range in plain words", () => {
  const h = helpTexts(D);
  assert.equal(h.likely, "How the likely range is set. 1. A bell curve centred on the base case (Macan, Japan, 51%). " +
    "2. The low and high cases (21% and 86%) mark the edges that hold 9 chances in 10. " +
    "3. The likely range is one spread each side of the centre, 33% to 72%: it holds about 2 chances in 3. " +
    "The two sides have their own spread, because the low and high cases are not the same distance from the base case.");
  // another chance in the settings changes the words
  assert.match(helpTexts({ ...D, settings: { ...D.settings, end_cases_chance: 0.95 } }).likely, /hold 95 chances in 100\./);
  assert.equal(chanceWords(0.8), "8 chances in 10");
  assert.equal(chanceWords(0.975), "97.5 chances in 100");
  // no likely range: no text (the page hides the question mark), SOM's help names the end cases
  const none = helpTexts({ ...D, settings: { ...D.settings, end_cases_chance: null } });
  assert.equal(none.likely, "");
  assert.match(none.som, /the range runs from the low case to the high case\.$/);
  // plain words only, on every text of the page
  const code = fs.readFileSync(path.join(DIST, "js/pages_comparison.js"), "utf8");
  assert.match(code, /helpBtn\("likely"/);
  for (const text of [h.likely, h.som, cmpOverview.head({ data: D, comparison: () => E.computeComparison(D) }).msg,
    ...Object.values(cmpHeadline(E.computeComparison(D))), ...Object.values(somTexts(E.computeMarketLevels(D))).map(String)]) {
    assert.doesNotMatch(text, /standard deviation|quantile|confidence interval|sigma/i, text);
  }
});

test("likely range: every figure that shows it is claimed by the sources of the three cases and the starting number", () => {
  const k = E.computeComparison(D);
  const caseSources = [k.low.source, k.base.source, k.high.source];
  const startSources = E.startingNumber(D).rows.filter((r) => r.used).map((r) => r.source);
  const claim = (route, el) => D.sources.filter((s) => s.usedIn.some((u) => u.route === route && u.element === el)).map((s) => s.key);
  // the elements that show a likely figure exist and are claimed
  for (const [route, el, needStart] of [["comparison/overview", "result", true], ["comparison/overview", "keep-range", false],
    ["overview", "cmp-result", true], ["overview", "range-chart", true]]) {
    assert.ok(ELEMENTS[route] && el in ELEMENTS[route], `${route}#${el}`);
    const c = claim(route, el);
    for (const s of [...caseSources, ...(needStart ? startSources : [])]) assert.ok(c.includes(s), `${route}#${el}: ${s}`);
  }
  // the hover cards: cars a year (cmp) and households (som) name all of them
  for (const spec of ["cmp", "som", "el:comparison/overview#result", "el:overview#cmp-result"]) {
    const got = resolveProv(spec, D).sources.map((x) => x.key);
    for (const s of [...caseSources, ...startSources]) assert.ok(got.includes(s), `${spec}: ${s}`);
  }
  // the SOM circles keep their hover card; the Bottom-up bound too
  const n = byKey(circleNodes(E.computeMarketLevels(D), geom(true)).nodes);
  for (const key of ["somhi", "sombase", "somlo"]) assert.equal(n[key].attrs["data-prov"], "som");
  const land = byKey(landNodes(E.computeMarketLevels(D).levels[1].bounds, 600, { likely: true }).nodes);
  assert.equal(land.somt.attrs["data-prov"], "som");
  // the Limits row about the likely range points at the chart and the result
  const row = D.limits.find((r) => r.title === "The likely range rests on three assumptions");
  assert.deepEqual(row.where.map((u) => `${u.route}#${u.element}`), ["comparison/overview#keep-range", "comparison/overview#result", "overview#cmp-result"]);
});
