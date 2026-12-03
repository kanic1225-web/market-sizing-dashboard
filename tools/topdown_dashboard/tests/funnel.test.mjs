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
import { helpTexts } from "../../../topdown/site/dist/js/help.js";
import { resolveProv, derivedSpec } from "../../../topdown/site/dist/js/provenance.js";
import { NAV, PAGES, ELEMENTS, registerSteps, targetLabel, pageOf } from "../../../topdown/site/dist/js/registry.js";
import { buildIndex, search } from "../../../topdown/site/dist/js/search.js";
import { applyHash, defaultState, stateToHash } from "../../../topdown/site/dist/js/state.js";
import { overview, bottomUp } from "../../../topdown/site/dist/js/pages_misc.js";
import { tdOverview } from "../../../topdown/site/dist/js/pages_topdown.js";
import { cmpOverview } from "../../../topdown/site/dist/js/pages_comparison.js";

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

test("circles: areas to scale, all touching the same bottom point, SOM low in SOM high in TAM", () => {
  const m = E.computeMarketLevels(D);
  const [tam, , som] = m.levels;
  const { nodes, label, radii } = circleNodes(m, geom(true));
  const n = byKey(nodes);
  assert.equal(n.tam.tag, "circle");
  assert.equal(n.tam.attrs.r, 170);
  // radius ratio = sqrt of the households ratio (area to scale; no log scale, no minimum size)
  close(n.somhi.attrs.r / n.tam.attrs.r, Math.sqrt(som.households.high / tam.households.value));
  close(n.somlo.attrs.r / n.tam.attrs.r, Math.sqrt(som.households.low / tam.households.value));
  close((n.somhi.attrs.r / n.somlo.attrs.r) ** 2, som.households.high / som.households.low);
  assert.ok(n.somhi.attrs.r > 0.1 * 170 && n.somlo.attrs.r > 0.05 * 170);  // visible without an inset
  assert.deepEqual([radii.somHi, radii.somLo], [n.somhi.attrs.r, n.somlo.attrs.r]);
  // bottom-tangent: one centre line, one bottom point
  for (const k of ["tam", "samzone", "somhi", "somlo"]) {
    assert.equal(n[k].attrs.cx, 175, k);
    close(bottomOf(n[k]), 344);
  }
  assert.ok(inside(n.somlo, n.somhi) && inside(n.somhi, n.samzone) && inside(n.samzone, n.tam));
  // no inset any more
  assert.ok(!Object.keys(n).some((k) => /^(in|ik|zoom|fan)/.test(k)));
  // SAM has no count: a dashed placeholder between SOM and TAM, not a measured circle
  assert.equal(n.sam, undefined);
  assert.match(n.samzone.attrs.class, /fn-c-zone/);
  assert.equal(radii.samToScale, false);
  assert.ok(n.samzone.attrs.r > n.somhi.attrs.r && n.samzone.attrs.r < n.tam.attrs.r);
  // drawn outer first (the inner circles on top), outer lightest to inner darkest
  const order = nodes.filter((x) => x.attrs.class?.startsWith("fn-c ")).map((x) => x.attrs.key);
  assert.deepEqual(order, ["tam", "samzone", "somhi", "somlo"]);
  // the sources: the same as the old bars
  assert.equal(n.tam.attrs["data-prov"], "funnel:end");
  for (const k of ["somhi", "somlo"]) assert.equal(n[k].attrs["data-prov"], "som", k);
  assert.equal(n.samzone.attrs["data-prov"], undefined);
  assert.match(label, /circle areas to scale: could buy 250,100; we target: not counted yet; expected to buy 1,300 to 5,400/);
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
  close((n.somhi.attrs.r / n.sam.attrs.r) ** 2, m.levels[2].households.high / 50_000);
  assert.ok(inside(n.somlo, n.somhi) && inside(n.somhi, n.sam) && inside(n.sam, n.tam));
  assert.match(label, /we target 50,000/);
});

test("circles: leader lines in the wide layout only, from the circle's edge to the row", () => {
  const m = E.computeMarketLevels(D);
  const n = byKey(circleNodes(m, geom(true)).nodes);
  for (const [k, c] of [["tam", n.tam], ["sam", n.samzone], ["som", n.somhi]]) {
    const [, x1, y1, x2, y2] = /^M(\S+) (\S+)L(\S+) (\S+)$/.exec(n[`lead-${k}`].attrs.d).map(Number);
    close(Math.hypot(x1 - c.attrs.cx, y1 - c.attrs.cy), c.attrs.r);   // starts on the edge (SOM: the high end)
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
  close(r.somHi, 100 * Math.sqrt(E.computeMarketLevels(D).levels[2].households.high / E.computeMarketLevels(D).levels[0].households.value));
});

test("bottom-up: where the count must land, from the engine (SOM high end to TAM)", () => {
  const m = E.computeMarketLevels(D);
  const b = m.levels[1].bounds;
  const { nodes, label } = landNodes(b, 600);
  const n = byKey(nodes);
  assert.equal(label, "The count must land between about 5,400 and 250,100 households.");
  assert.equal(textOf(n.tamt), "Could buy (TAM): 250,100");
  assert.equal(textOf(n.somt), "Expected to buy (SOM), high end: 5,400");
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
  assert.deepEqual([fmtSmallPct(sh.low), fmtSmallPct(sh.high)], ["0.5%", "2.2%"]);
  assert.deepEqual([fmtOneIn(sh.low), fmtOneIn(sh.high)], ["1 in 190", "1 in 46"]);
  assert.equal(fmtSmallPct(0.00042), "0.04%");
  assert.equal(fmtOneIn(0.25), "1 in 4");
  assert.equal(fmtOneIn(1 / 1234), "1 in 1,200");
  assert.equal(fmtOneIn(null), "–");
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
  assert.equal(PAGES.filter((p) => p.words).length, 4);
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
