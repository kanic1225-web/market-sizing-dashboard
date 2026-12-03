// Top-down pages: Overview (waterfall), Income, Parking, Charging, and one page per rate step
// of the steps tab (stepPage; "Already has a car" today).
// Filters live only in the filters panel; the pages read them from c.state.td. The one
// control kept in a page body is the step table's on/off switches (Top-down > Overview).
import { funnelSteps, PARKING_RULES, roundTo100, householdsAtOrAbove, incomeDistribution, incomeEquation,
  lotFailShare, lotPassCurve, chargerShare, chargerTable, stepFigures } from "./engine.js";
import { esc, s, drawSvg, tweenText, widthOf, textW, swap } from "./dom.js";
import { fmtInt, fmtHH, fmtPct, fmtRate, fmtM, fmtSigned, fmtDist, stepChange, niceTicks, ageWords, ageStepWords, MINUS } from "./format.js";
import { C, t, chip, lineChart } from "./charts.js";
import { switchHtml } from "./controls.js";
import { rateMarks } from "./controls.js";
import { helpBtn } from "./help.js";
import { mountMap } from "./map.js";
import { resolveProv } from "./provenance.js";

const svgEl = (cls = "chart") => `<svg class="${cls}" role="img" aria-label=""></svg>`;
const q = (root, sel) => root.querySelector(sel);
const stepLabel = (data, key) => data.stepRates[key]?.label ?? funnelSteps(data).find((x) => x.key === key).label;

/** "Income 20,000,000 yen or more" (the income value is always written in full). */
const incomeWords = (yen) => (yen > 0 ? `Income ${fmtInt(yen)} yen or more` : "Any income");
/** The age groups the funnel uses: the ticked ones, or all six when the age step is off. */
const agesUsed = (c) => (c.state.td.steps.age === false ? c.data.ages : c.state.td.ages);
/** The words of the two first steps, from the settings. */
function firstStepWords(f, data) {
  const [ag, inc] = f.steps;
  return {
    age: ag.on ? ageStepWords(f.filters.ages, data.ages) : "All ages (age step off)",
    income: inc.on ? incomeWords(f.filters.incomeYen) : "Any income (income step off)",
  };
}
/** A share in percent with enough digits to be non-zero: 0.0048 -> "0.48%", 0.234 -> "23.4%". */
const fmtShare = (v) => (v > 0 && v < 0.00005 ? "under 0.01%" : fmtPct(v, v > 0 && v < 0.01 ? 2 : 1));

// ================================================================== Top-down > Overview

export const tdOverview = {
  head: (c) => {
    const f = c.funnel();
    return { eyebrow: "Top-down · Could buy (TAM)", title: "From all households to the ones that could buy",
      msg: `Of ${fmtInt(f.start.households)} households in Japan, ${fmtHH(f.result.households)} pass every step that is on.` };
  },
  mount(root, c) {
    root.innerHTML = `
      <div class="kpis four">
        <div class="kpi hero" data-el="result"><div class="k">Result</div><div class="v"><span data-v="res"></span><small>households</small></div><div class="s" data-v="ress"></div></div>
        <div class="kpi" data-el="kpi-age"><div class="k" data-v="agek"></div><div class="v" data-v="age"></div><div class="s" data-v="ages"></div></div>
        <div class="kpi" data-el="kpi-income"><div class="k" data-v="affk"></div><div class="v" data-v="aff"></div><div class="s" data-v="affs"></div></div>
        <div class="kpi" data-el="kpi-park-charge"><div class="k">Can park and charge</div><div class="v" data-v="cpc"></div><div class="s" data-v="cpcs"></div></div>
      </div>
      <section class="block" aria-labelledby="h-wf">
        <div class="bhead"><h2 id="h-wf">Waterfall</h2></div>
        <div class="bbody wf" data-el="waterfall"></div>
      </section>
      <section class="block" aria-labelledby="h-steps">
        <div class="bhead"><h2 id="h-steps">Every step</h2><span class="hgroup bnote">Switch a step off to let everyone pass it.${helpBtn("steps", "the step switches")}</span></div>
        <div class="tablewrap"><table class="steps"><thead><tr><th>On</th><th>Step</th><th class="hide-sm">Kept</th><th>Change</th><th>Households</th></tr></thead><tbody data-v="rows"></tbody></table></div>
      </section>
      <section class="block" aria-labelledby="h-br">
        <div class="bhead"><h2 id="h-br">Houses and apartments</h2></div>
        <div class="branches" data-el="branches"></div>
      </section>`;
    const wf = q(root, ".wf");
    const rows = q(root, '[data-v="rows"]');
    // step rows (built once; switches bound once). Under the age and income steps, two "of
    // which" rows split the change, so the numbers add up on screen.
    const ofRows = (k) => `<tr class="gap" data-of="${k}-gap"><td class="sw"></td><td class="l">of which, income or age not recorded in the survey</td><td class="hide-sm"></td><td data-c="v"></td><td></td></tr>` +
      `<tr class="gap" data-of="${k}-rest"><td class="sw"></td><td class="l" data-c="l"></td><td class="hide-sm"></td><td data-c="v"></td><td></td></tr>`;
    rows.innerHTML = `<tr class="start" data-el="all-households"><td class="sw"></td><td class="l">All households</td><td class="hide-sm"></td><td></td><td data-c="start"></td></tr>` +
      funnelSteps(c.data).map((st) => `<tr data-el="step-${st.key}" data-step="${st.key}"><td class="sw">${switchHtml("", true, `aria-label="${esc(stepLabel(c.data, st.key))}"`)}</td>` +
        `<td class="l" data-c="lbl">${esc(stepLabel(c.data, st.key))}</td><td class="hide-sm" data-c="kept"></td><td class="neg" data-c="chg"></td><td data-c="after"></td></tr>` +
        (st.key === "age" || st.key === "income" ? ofRows(st.key) : "")).join("") +
      `<tr class="res"><td class="sw"></td><td class="l">Result</td><td class="hide-sm"></td><td></td><td data-c="res"></td></tr>`;
    rows.querySelectorAll("tr[data-step] input").forEach((cb) => cb.addEventListener("change", () => {
      const k = cb.closest("tr").dataset.step;
      c.set((st) => { st.td.steps[k] = cb.checked; });
    }));
    return {
      update(c) {
        const f = c.funnel();
        const [ag, inc] = f.steps;
        const W = firstStepWords(f, c.data);
        tweenText(q(root, '[data-v="res"]'), f.result.households, fmtHH);
        swap(q(root, '[data-v="ress"]'), `${fmtPct(f.result.households / f.start.households, 2)} of all households`);
        swap(q(root, '[data-v="agek"]'), W.age);
        tweenText(q(root, '[data-v="age"]'), roundTo100(ag.after), fmtInt);
        swap(q(root, '[data-v="ages"]'), !ag.on ? "every age group passes" :
          `any income; ${fmtHH(f.gap.households)} not recorded are left out`);
        swap(q(root, '[data-v="affk"]'), W.income);
        tweenText(q(root, '[data-v="aff"]'), roundTo100(inc.after), fmtInt);
        swap(q(root, '[data-v="affs"]'), !inc.on ? "every income passes" : f.gap.step === "income" ?
          `all ages; ${fmtHH(f.gap.households)} not recorded are left out` :
          `${fmtShare(inc.shareKept)} of the step before`);
        tweenText(q(root, '[data-v="cpc"]'), f.branches.canParkCharge, fmtHH);
        swap(q(root, '[data-v="cpcs"]'), `${fmtPct(inc.after > 0 ? f.branches.canParkCharge / inc.after : null)} of those that pass age and income`);
        drawWaterfall(wf, f, c.data);
        tweenText(q(rows, '[data-c="start"]'), f.start.households, fmtInt);
        for (const st of f.steps) {
          const tr = q(rows, `tr[data-step="${st.key}"]`);
          tr.classList.toggle("is-off", !st.on);
          q(tr, "input").checked = st.on;
          if (st.key === "age") swap(q(tr, '[data-c="lbl"]'), W.age);
          if (st.key === "income") swap(q(tr, '[data-c="lbl"]'), W.income);
          swap(q(tr, '[data-c="kept"]'), st.on ? fmtShare(st.shareKept) : "off");
          if (st.on) tweenText(q(tr, '[data-c="chg"]'), stepChange(st.before, st.after), fmtSigned); else swap(q(tr, '[data-c="chg"]'), "0");
          tweenText(q(tr, '[data-c="after"]'), roundTo100(st.after), fmtInt);
          if (st.key === "age" || st.key === "income") {
            const has = f.gap.step === st.key;
            const g = q(rows, `tr[data-of="${st.key}-gap"]`), r = q(rows, `tr[data-of="${st.key}-rest"]`);
            g.hidden = !has; r.hidden = !has;
            if (has) {
              const total = stepChange(st.before, st.after), gapV = -roundTo100(f.gap.households);
              tweenText(q(g, '[data-c="v"]'), gapV, fmtSigned);
              tweenText(q(r, '[data-c="v"]'), total - gapV, fmtSigned);
              swap(q(r, '[data-c="l"]'), st.key === "age" ? "of which, main earner in other age groups" : "of which, income below the line");
            }
          }
        }
        tweenText(q(rows, '[data-c="res"]'), roundTo100(f.result.households), fmtInt);
        drawBranches(q(root, ".branches"), f);
      },
    };
  },
};

/** Columns of the waterfall after the age step (the magnified part when zoomed). */
function wfColumns(f, data) {
  const by = Object.fromEntries(f.steps.map((x) => [x.key, x]));
  const br = f.branches;
  const W = firstStepWords(f, data);
  return [
    { key: "income", kind: "tot", label: by.income.on ? W.income : "Any income", off: !by.income.on, total: by.income.after,
      parts: [{ k: "h", v: br.houses.afford, fill: C.navy }, { k: "a", v: br.apartments.afford, fill: C.mid }] },
    ...["apt_parking", "apt_parking_fits", "apt_charging", "houses_pass"].map((k) => ({ key: k, kind: "loss", label: stepLabel(data, k), st: by[k] })),
    { key: "cpc", kind: "tot", label: "Can park and charge", total: br.canParkCharge,
      parts: [{ k: "h", v: br.houses.pass, fill: C.navy }, { k: "a", v: br.apartments.pass, fill: C.mid }] },
    // the rate steps of the steps tab, in order
    ...f.steps.filter((x) => x.rateStep).map((x) => ({ key: x.key, kind: "loss", label: stepLabel(data, x.key), st: x })),
    { key: "res", kind: "tot", label: "Result", total: f.result.households, parts: [{ k: "r", v: f.result.households, fill: C.navy }], res: true },
  ];
}

/** The source spec of a waterfall column (provenance.js): households after that step. */
const colProv = (col) => (col.key === "income" ? "funnel:income" : col.key === "cpc" ? "funnel:houses_pass" : col.key === "res" ? "funnel:end" : `funnel:${col.key}`);

const smooth = (a, b, x) => { const k = Math.max(0, Math.min(1, (x - a) / (b - a))); return k * k * (3 - 2 * k); };

/**
 * The zoom. "All households" and the age bar are drawn at true scale. The slice of the age bar
 * that passes the income line is magnified m times into the rest of the waterfall:
 *   m = max(1, (all / pass) ^ w, 0.35 x all / pass)
 * w goes smoothly from 1 (the income line keeps under 30% of the age bar: a thin slice, full
 * zoom) to 0 (it keeps over 70%: the zoom collapses into an ordinary step). The last term
 * keeps the magnified bars at least 35% of the chart height when the age step itself is small.
 */
function zoomInfo(f) {
  const all = f.start.households;
  const age = f.steps[0].after, pass = f.steps[1].after;
  const r = age > 0 ? pass / age : 1;
  const w = 1 - smooth(0.3, 0.7, r);
  // fewer than 50 households (shown as 0): nothing to zoom into
  const m = pass >= 50 ? Math.max(1, Math.pow(all / pass, w), 0.35 * all / pass) : 1;
  return { all, age, pass, r, gap: f.gap.households, gapStep: f.gap.step, m, zoomed: m >= 1.05, max: all / m, none: pass < 50 };
}
function zoomNum(m) {
  if (m < 10) return (Math.round(m * 10) / 10).toFixed(1);
  if (m < 100) return fmtInt(m);
  const p = Math.pow(10, Math.floor(Math.log10(m)) - 1);
  return fmtInt(Math.round(m / p) * p);
}
const zoomText = (m) => `zoomed in ${zoomNum(m)}×`;

const HATCH = "wf-hatch";
const hatchDefs = () => s("defs", { key: "defs" },
  s("pattern", { key: "hp", id: HATCH, width: 5, height: 5, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" },
    s("rect", { key: "hb", x: 0, y: 0, width: 5, height: 5, fill: "#FFFFFF" }),
    s("line", { key: "hl", x1: 0, y1: 0, x2: 0, y2: 5, stroke: C.g7f, "stroke-width": 2.2 })));

function drawWaterfall(box, f, data) {
  const w = widthOf(box, 720);
  const cols = wfColumns(f, data);
  const z = zoomInfo(f);
  const W = firstStepWords(f, data);
  const ageLabel = f.steps[0].on ? W.age : "All ages";
  if (w < 600) { drawWaterfallRows(box, f, cols, z, ageLabel); return; }

  if (!box.querySelector("svg.wfsvg")) box.innerHTML = `<svg class="chart wfsvg" role="img" aria-label=""></svg><div class="wf-labels"></div>`;
  const svg = box.querySelector("svg");
  // left group: all households and the age bar, true scale; then the zoom gap; then n columns
  const L0 = 26, aw = 30, G1 = 72, G2 = 118;
  const allX = L0, ageX = L0 + aw + G1, ax1 = ageX + aw, afX = ax1 + G2;
  const n = cols.length;
  let colW = (w - afX) / (n - 0.17), bw = Math.min(colW * 0.66, 76);
  colW = (w - afX + (colW - bw) / 2) / n; bw = Math.min(colW * 0.66, 76);
  const xs = afX - (colW - bw) / 2;
  const cx = (i) => xs + colW * i + colW / 2;
  const top = 52, ph = 300, base = top + ph, H = base + 2;
  const Y = (v) => base - Math.max(0, v) / z.max * ph;     // magnified scale
  const AY = (v) => base - Math.max(0, v) / z.all * ph;    // true scale
  const out = [hatchDefs()];
  out.push(s("line", { key: "base", class: "ax", x1: 0, x2: w, y1: base, y2: base }));

  // the wedge first, so labels sit on top of it
  const sliceTop = Math.min(AY(z.pass), base - 2);
  const zTop = Y(z.pass);
  out.push(s("path", { key: "wedge", class: `wedge${z.zoomed ? "" : " off"}`, d: `M${ax1} ${sliceTop}L${afX} ${zTop}L${afX} ${base}L${ax1} ${base}Z`, morph: true }));
  out.push(s("path", { key: "wedge-l", class: z.zoomed ? "conn-z" : "conn", d: `M${ax1} ${sliceTop}L${afX} ${zTop}`, morph: true }));

  // all households: lavender; the households not recorded hatched at the top when the age step drops them
  const gapH = z.gapStep ? z.gap / z.all * ph : 0;
  out.push(s("rect", { key: "all", x: allX, y: top, width: aw, height: ph, fill: C.lav, "data-prov": "el:top-down/overview#all-households" }));
  out.push(s("rect", { key: "all-gap", x: allX, y: top, width: aw, height: z.gapStep === "age" ? gapH : 0, fill: `url(#${HATCH})` }));
  out.push(t("allv", allX + aw / 2, top - 9, null, { "text-anchor": "middle", class: "lbl-ink", style: "font-size:12px;font-weight:700", count: z.all, fmt: fmtInt }));
  // the age bar: lavender, the slice that passes the income line navy; hatched top when the income step drops the gap
  const ageTop = AY(z.age);
  out.push(s("rect", { key: "age", x: ageX, y: ageTop, width: aw, height: base - ageTop, fill: C.lav, "data-prov": "funnel:age" }));
  out.push(s("rect", { key: "age-gap", x: ageX, y: ageTop, width: aw, height: z.gapStep === "income" ? gapH : 0, fill: `url(#${HATCH})` }));
  out.push(s("rect", { key: "slice", x: ageX, y: sliceTop, width: aw, height: base - sliceTop, fill: C.navy, "data-prov": "funnel:income" }));
  const ageV = roundTo100(z.age);
  out.push(t("agev", ageX + aw / 2, ageTop - 9, null, { "text-anchor": "middle", class: "lbl-ink", style: "font-size:12px;font-weight:700", count: ageV, fmt: fmtInt }));
  out.push(s("line", { key: "c-all", class: "conn", x1: allX + aw, x2: ageX, y1: ageTop, y2: ageTop }));

  // the households not recorded: two short lines between the two bars, next to the hatched part
  const gapOn = !!z.gapStep;
  const g1 = gapOn ? fmtHH(z.gap) : "", g2 = gapOn ? "not recorded" : "";
  let gy = top + Math.max(12, gapH / 2 + 4);
  let gx, ganchor;
  if (z.gapStep === "income") { gx = ageX - 6; ganchor = "end"; gy = Math.max(gy, ageTop + 16); }
  else {
    gx = allX + aw + 6; ganchor = "start";
    // keep clear of the age bar's number when the age bar is tall
    const tw = Math.max(textW(g1, 11.5, true), textW(g2, 11));
    const labL = ageX + aw / 2 - textW(fmtInt(ageV), 12, true) / 2;
    if (gx + tw > labL - 2 && gy - 11 < ageTop - 3 && gy + 17 > ageTop - 22) gy = Math.max(gy, ageTop + 14);
  }
  out.push(t("gap1", gx, gy, g1, { "text-anchor": ganchor, class: "lbl-ink", style: "font-size:11.5px;font-weight:700" }));
  out.push(t("gap2", gx, gy + 14, g2, { "text-anchor": ganchor, class: "lbl-mut", style: "font-size:11px" }));


  const fit = (str, size, bold) => Math.max(11, Math.min(size, size * (colW - 4) / Math.max(1, textW(str, size, bold))));
  // one size for all totals and one for all changes, so the labels look alike
  const totSize = Math.min(...cols.filter((x) => x.kind === "tot").map((x) => fit(fmtInt(roundTo100(x.total)), 13.5, true)));
  const lossSize = Math.min(13, ...cols.filter((x) => x.kind === "loss" && x.st.on).map((x) => fit(fmtSigned(stepChange(x.st.before, x.st.after)), 13, false)));
  const tops = [];                                  // value labels above the bars, placed after the loop
  cols.forEach((col, i) => {
    const x = cx(i) - bw / 2;
    if (col.kind === "tot") {
      let acc = 0;
      col.parts.forEach((p) => {
        const y1 = Y(acc + p.v), y0 = Y(acc);
        out.push(s("rect", { key: `r-${col.key}-${p.k}`, x, y: y1, width: bw, height: Math.max(0, y0 - y1), fill: p.fill, "data-prov": colProv(col) }));
        const lab = fmtHH(p.v);
        const fits = col.parts.length > 1 && y0 - y1 >= 20 && textW(lab, 12, true) < bw - 4;
        out.push(t(`rl-${col.key}-${p.k}`, cx(i), (y0 + y1) / 2 + 4, fits ? null : "", fits ? { "text-anchor": "middle", class: "lbl-white", style: "font-size:12px", count: roundTo100(p.v), fmt: fmtInt } : {}));
        acc += p.v;
      });
      const v = roundTo100(col.total), size = col.res ? Math.min(15, totSize + 1.5) : totSize;
      tops.push({ key: `v-${col.key}`, x: cx(i), y: Y(col.total) - 9, w: textW(fmtInt(v), size, true), attrs: { "text-anchor": "middle", class: "lbl-strong", style: `font-size:${size.toFixed(1)}px`, count: v, fmt: fmtInt }, text: null });
    } else {
      const st = col.st;
      const yt = Y(st.before), yb = Y(st.after);
      out.push(s("rect", { key: `r-${col.key}`, x, y: yt, width: bw, height: Math.max(st.on ? 1 : 0, yb - yt), fill: st.on ? C.gbf : C.ge3, "data-prov": colProv(col) }));
      const ch = stepChange(st.before, st.after);
      const fs = lossSize;
      tops.push({ key: `v-${col.key}`, x: cx(i), y: yt - 9, w: textW(st.on ? fmtSigned(ch) : "off", fs), text: st.on ? null : "off", attrs: st.on
        ? { "text-anchor": "middle", class: "lbl-ink", style: `font-size:${fs.toFixed(1)}px`, count: ch, fmt: fmtSigned }
        : { "text-anchor": "middle", class: "lbl-mut", style: "font-size:13px" } });
    }
    if (i + 1 < n) {
      const level = col.kind === "tot" ? col.total : col.st.after;
      out.push(s("line", { key: `c-${col.key}`, class: "conn", x1: x + bw, x2: cx(i + 1) - bw / 2, y1: Y(level), y2: Y(level) }));
    }
  });
  // a label that would touch the one before it moves up a line (never into the legend)
  const placed = [];
  for (const L of tops) {
    let y = L.y;
    for (let k = 0; k < 4; k++) {
      const hit = placed.find((P) => Math.abs(P.x - L.x) < (P.w + L.w) / 2 + 4 && Math.abs(P.y - y) < 14);
      if (!hit) break;
      y = hit.y - 15;
    }
    placed.push({ x: L.x, y, w: L.w });
    out.push(t(L.key, L.x, y, L.text, L.attrs));
  }
  // legend at the top right
  const lg = [["Houses", C.navy], ["Apartments", C.mid]];
  if (gapOn) lg.push(["Income or age not recorded", `url(#${HATCH})`]);
  let lx = w;
  lg.slice().reverse().forEach(([name, fill], j) => {
    const tw = textW(name, 12) + 22;
    lx -= tw + (j ? 12 : 0);
    out.push(s("rect", { key: `lg-${name}`, x: lx, y: 2, width: 11, height: 11, fill, stroke: fill.startsWith("url") ? C.g7f : null, "stroke-width": fill.startsWith("url") ? 0.6 : null }));
    out.push(t(`lgt-${name}`, lx + 17, 12, name, { class: "lbl-mut" }));
  });
  drawSvg(svg, w, H, out, `Waterfall. All households ${fmtInt(z.all)}; ${ageLabel}: ${fmtHH(z.age)}; ${W.income}: ${fmtHH(z.pass)}; result ${fmtHH(f.result.households)} households.` +
    (z.zoomed ? ` After the first two bars the chart is ${zoomText(z.m)}.` : ""));
  // labels under the bars (HTML, so they wrap)
  const labels = box.querySelector(".wf-labels");
  const allC = allX + aw / 2, ageC = ageX + aw / 2, wA = 84, wB = 96;
  labels.style.gridTemplateColumns = `${allC + wA / 2}px ${ageC - wB / 2 - (allC + wA / 2)}px ${wB}px ${xs - (ageC + wB / 2)}px repeat(${n}, ${colW}px)`;
  if (labels.children.length !== n + 4) labels.innerHTML = `<div class="all">All households</div><div></div><div class="tot"></div><div></div>` + cols.map(() => "<div></div>").join("");
  labels.children[0].style.paddingLeft = `${Math.max(0, allC - wA / 2)}px`;
  swap(labels.children[2], ageLabel);
  labels.children[2].className = `tot${f.steps[0].on ? "" : " is-off"}`;
  cols.forEach((col, i) => {
    const d = labels.children[i + 4];
    d.className = `${col.kind === "tot" ? "tot" : ""}${(col.st && !col.st.on) || col.off ? " is-off" : ""}`;
    swap(d, col.label);
  });
}

/** Phone: one row per bar, bars across; the zoom is a wedge out of the age row's slice. */
function drawWaterfallRows(box, f, cols, z, ageLabel) {
  if (!box.querySelector(".wf-h")) {
    box.innerHTML = `<div class="wf-h">
      <div class="wf-row tot" data-r="all" data-prov="el:top-down/overview#all-households"><div><div class="wl"><span>All households</span></div><div class="track">` +
      `<i data-p="rest" style="background:${C.lav}"></i><i data-p="gap" class="hatch"></i></div><div class="wf-gapnote" data-v="gn"></div></div><div class="wv" data-v="all"></div></div>
      <div class="wf-row tot" data-r="age" data-prov="funnel:age"><div><div class="wl"><span data-v="l"></span></div><div class="track">` +
      `<i data-p="rest" style="background:${C.lav}"></i><i data-p="gap" class="hatch"></i><i data-p="slice" style="background:${C.navy}"></i></div><div class="wf-gapnote" data-v="gn"></div></div><div class="wv" data-v="v"></div></div>
      <div class="wf-zoom"><svg class="chart" aria-hidden="true"></svg></div>` +
      cols.map((col) => `<div class="wf-row ${col.kind === "tot" ? "tot" : "loss"}" data-r="${col.key}" data-prov="${colProv(col)}"><div><div class="wl"><span data-v="l"></span></div><div class="track">` +
        (col.kind === "tot" ? col.parts.map((p) => `<i data-p="${p.k}" style="background:${p.fill}"></i>`).join("") : `<i data-p="loss" style="background:${C.gbf}"></i>`) +
        `</div></div><div class="wv" data-v="v"></div></div>`).join("") + `</div>`;
  }
  const set = (el, left, width) => { el.style.left = `${left}%`; el.style.width = `${Math.max(0, width)}%`; };
  const pc = (v) => v / z.all * 100;
  const gapPc = z.gapStep ? pc(z.gap) : 0;
  const all = q(box, '[data-r="all"]');
  set(q(all, '[data-p="rest"]'), 0, 100);
  set(q(all, '[data-p="gap"]'), 100 - (z.gapStep === "age" ? gapPc : 0), z.gapStep === "age" ? gapPc : 0);
  swap(q(all, '[data-v="gn"]'), z.gapStep === "age" ? `${fmtHH(z.gap)} with income or age not recorded (hatched)` : "");
  tweenText(q(all, '[data-v="all"]'), z.all, fmtInt);
  const ag = q(box, '[data-r="age"]');
  swap(q(ag, '[data-v="l"]'), ageLabel);
  ag.classList.toggle("is-off", !f.steps[0].on);
  set(q(ag, '[data-p="rest"]'), 0, pc(z.age));
  const gA = z.gapStep === "income" ? gapPc : 0;
  set(q(ag, '[data-p="gap"]'), pc(z.age) - gA, gA);
  set(q(ag, '[data-p="slice"]'), 0, Math.max(pc(z.pass), 0.8));
  swap(q(ag, '[data-v="gn"]'), z.gapStep === "income" ? `${fmtHH(z.gap)} with income or age not recorded (hatched)` : "");
  tweenText(q(ag, '[data-v="v"]'), roundTo100(z.age), fmtInt);
  // wedge: from the slice (top) to the full magnified width of the next row (bottom)
  const zw = box.querySelector(".wf-zoom svg");
  const ww = widthOf(zw.parentElement, 300) - 92;
  const sw = Math.max(2, ww * Math.max(pc(z.pass), 0.8) / 100);
  const bwid = ww * Math.min(1, z.pass / z.max);
  drawSvg(zw, ww, 34, [s("path", { key: "w", class: `wedge${z.zoomed ? "" : " off"}`, d: `M0 0L${sw} 0L${bwid} 34L0 34Z`, morph: true }),
    s("path", { key: "e", class: z.zoomed ? "conn-z" : "conn", d: `M${sw} 0L${bwid} 34`, morph: true })]);
  for (const col of cols) {
    const row = q(box, `[data-r="${col.key}"]`);
    swap(q(row, '[data-v="l"]'), col.label);
    if (col.kind === "tot") {
      row.classList.toggle("is-off", !!col.off);
      let acc = 0;
      for (const p of col.parts) { set(q(row, `[data-p="${p.k}"]`), acc / z.max * 100, p.v / z.max * 100); acc += p.v; }
      tweenText(q(row, '[data-v="v"]'), roundTo100(col.total), fmtInt);
    } else {
      const st = col.st;
      row.classList.toggle("is-off", !st.on);
      set(q(row, '[data-p="loss"]'), st.after / z.max * 100, (st.before - st.after) / z.max * 100);
      if (st.on) tweenText(q(row, '[data-v="v"]'), stepChange(st.before, st.after), fmtSigned); else swap(q(row, '[data-v="v"]'), "off");
    }
  }
}

function drawBranches(box, f) {
  const br = f.branches, a = br.apartments;
  const ha = br.houses.afford, aa = a.afford;
  const rows = [
    ["h", "afford", "Pass age and income", ha, ha, ""], ["h", "pass", "Can park and charge", br.houses.pass, ha, "end"],
    ["a", "afford", "Pass age and income", aa, aa, ""], ["a", "park", "Have parking", a.withParking, aa, ""],
    ["a", "fits", "Parking takes the car", a.parkingFits, aa, ""],
    ["a", "pub", "Public charger close by", a.publicCharger, aa, "sub"], ["a", "own", "Own charger in the building", a.ownCharger, aa, "sub"],
    ["a", "pass", "Can park and charge", a.pass, aa, "end"],
  ];
  if (!box.querySelector(".branch")) {
    // households after each step of the branch (provenance.js)
    const BP = { "h-afford": "income", "h-pass": "houses_pass", "a-afford": "income", "a-park": "apt_parking", "a-fits": "apt_parking_fits",
      "a-pub": "apt_charging", "a-own": "apt_charging", "a-pass": "apt_charging" };
    const row = (r) => `<div class="brow ${r[5]}" data-b="${r[0]}-${r[1]}" data-prov="funnel:${BP[`${r[0]}-${r[1]}`]}"><span>${esc(r[2])}</span><b class="num"></b><div class="bar"><i></i></div></div>`;
    box.innerHTML = `<div class="branch"><h3>Houses</h3>${rows.filter((r) => r[0] === "h").map(row).join("")}</div>` +
      `<div class="branch"><h3>Apartments</h3>${rows.filter((r) => r[0] === "a").map(row).join("")}</div>`;
  }
  for (const r of rows) {
    const el = q(box, `[data-b="${r[0]}-${r[1]}"]`);
    el.hidden = r[3] === null;                   // charging step off: no public / own split
    if (r[3] === null) continue;
    tweenText(q(el, "b"), roundTo100(r[3]), fmtInt);
    q(el, ".bar i").style.width = `${r[4] > 0 ? Math.max(0, r[3]) / r[4] * 100 : 0}%`;
  }
}

// ================================================================== Top-down > Income

export const tdIncome = {
  head: { eyebrow: "Top-down", title: "Income", msg: "Households whose yearly income is at or above the line, for the age groups that pass the age step." },
  mount(root, c) {
    root.innerHTML = `
      <div class="kpis">
        <div class="kpi hero" data-el="income-total"><div class="k">At or above the line</div><div class="v"><span data-v="tot"></span><small>households</small></div><div class="s" data-v="tots"></div></div>
        <div class="kpi" data-prov="funnel:income"><div class="k">Share of all households</div><div class="v" data-v="share"></div><div class="s" data-v="shares"></div></div>
      </div>
      <p class="td-note" data-v="offnote" hidden></p>
      <section class="block" aria-labelledby="h-hist">
        <div class="bhead"><h2 id="h-hist">Income of households</h2></div>
        <div class="bbody" data-el="histogram">${svgEl()}</div>
      </section>
      <section class="block" aria-labelledby="h-eq">
        <div class="bhead"><h2 id="h-eq">How the count is worked out</h2><span class="bnote" data-v="eqnote"></span></div>
        <div class="eqn" data-el="income-equation">
          <div class="eq-formula" aria-label="Households at or above X equals households at the step below, times step below divided by X, to the power alpha">
            <span class="eq-l">Households at or above <var>X</var></span><span class="eq-op">=</span>
            <span class="eq-r">households at the step below <span class="eq-x">×</span> <span class="nw">(step below ÷ <var>X</var>)<sup><var>α</var></sup></span></span>
          </div>
          <p class="eq-case" data-v="case"></p>
          <div class="eq-sub num" data-v="sub"></div>
          <dl class="eq-vars" data-v="vars"></dl>
          <div class="tablewrap"><table class="eq-tab"><thead><tr><th>Series</th><th data-v="hlo">Step below</th><th data-v="hhi">Step above</th><th><var>α</var> used</th><th data-v="hx">At X</th></tr></thead><tbody data-v="tb"></tbody></table></div>
          <p class="eq-foot" data-v="foot"></p>
        </div>
      </section>
      <div class="cols">
        <section class="block" aria-labelledby="h-age">
          <div class="bhead"><h2 id="h-age">At or above the line, by age</h2></div>
          <div class="figs" data-el="by-age"></div>
        </section>
        <section class="block" aria-labelledby="h-split">
          <div class="bhead"><h2 id="h-split">House or apartment</h2></div>
          <div data-el="home-split"><div class="split" data-v="split"></div><div class="splitkey" data-v="splitkey"></div></div>
        </section>
      </div>`;
    const hist = q(root, '[data-el="histogram"]');
    const eq = mountEquation(q(root, ".eqn"), q(root, '[data-v="eqnote"]'));
    return {
      update(c) {
        const d = c.data, td = c.state.td;
        const ages = agesUsed(c);
        const ageOn = td.steps.age !== false, incOn = td.steps.income !== false;
        const h = householdsAtOrAbove(d, td.incomeYen, { ages });
        tweenText(q(root, '[data-v="tot"]'), h.total, fmtHH);
        const aw = ageWords(ages, d.ages);
        swap(q(root, '[data-v="tots"]'), `${incomeWords(td.incomeYen)}; ${aw === "all ages" || aw === "no age group" ? aw : "main earner " + aw}`);
        swap(q(root, '[data-v="share"]'), fmtShare(h.total / d.settings.all_households));
        swap(q(root, '[data-v="shares"]'), `of ${fmtInt(d.settings.all_households)} households`);
        const off = q(root, '[data-v="offnote"]');
        const offText = !incOn && !ageOn ? "The age and income steps are both off: in the waterfall every household passes them." :
          !incOn ? "The income step is off: in the waterfall every income passes. This page still shows the line." :
          !ageOn ? "The age step is off: all six age groups are counted." : "";
        off.hidden = !offText;
        swap(off, offText);
        drawHistogram(hist, d, td.incomeYen, ages);
        eq.update(d, td.incomeYen, ages);
        // by age (all six groups; those that pass the age step count); rows built once, then only updated
        const all = householdsAtOrAbove(d, td.incomeYen, { ages: "all" });
        const any = householdsAtOrAbove(d, 0, { ages: "all" });
        const max = Math.max(1, ...d.ages.map((a) => all.byAge[a].total));
        const ba = q(root, '[data-el="by-age"]');
        if (!ba.querySelector(".fig")) {
          ba.innerHTML = `<div class="figkey"><span><b class="sw" style="background:${C.navy}"></b>passes the age step</span><span><b class="sw" style="background:${C.lav}"></b>left out by the age step</span></div>` +
            d.ages.map((a, i) => `<div class="fig" data-i="${i}"><div class="fl">${esc(a)}<small data-v="anyinc"></small></div><div class="ft"><i></i></div><div class="fv num"></div></div>`).join("") +
            `<div class="fig figsum"><div class="fl" data-v="sumL"></div><div></div><div class="fv num" data-v="sumV"></div></div>`;
        }
        d.ages.forEach((a, i) => {
          const row = q(ba, `.fig[data-i="${i}"]`);
          const v = all.byAge[a].total, on = ages.includes(a);
          row.classList.toggle("weak", !on);
          const bar = q(row, ".ft i");
          bar.style.width = `${v / max * 100}%`;
          bar.style.background = on ? C.navy : C.lav;
          tweenText(q(row, ".fv"), roundTo100(v), fmtInt);
          swap(q(row, '[data-v="anyinc"]'), `of ${fmtHH(any.byAge[a].total)} at any income`);
        });
        // the counted groups add up to the age step (any income) and the income line
        const anyT = householdsAtOrAbove(d, 0, { ages }).total;
        swap(q(ba, '[data-v="sumL"]'), `${ageOn ? ageStepWords(ages, d.ages) : "All ages"} (${fmtHH(anyT)} at any income)`);
        tweenText(q(ba, '[data-v="sumV"]'), roundTo100(h.total), fmtInt);
        // house / apartment split
        const parts = [["Houses", h.houses, C.navy], ["Apartments", h.apartments, C.mid], ["Other", h.other, C.gbf]];
        const tot = Math.max(1e-9, h.total);
        const sp = q(root, '[data-v="split"]'), sk = q(root, '[data-v="splitkey"]');
        if (!sp.children.length) {
          sp.innerHTML = parts.map(([, , col]) => `<i style="width:0;background:${col}"></i>`).join("");
          sk.innerHTML = parts.map(([k, , col]) => `<div><div class="k"><i style="background:${col}"></i>${k}</div><div class="v num"></div><div class="p"></div></div>`).join("");
        }
        parts.forEach(([, v], i) => {
          sp.children[i].style.width = `${h.total > 0 ? Math.max(0, v) / tot * 100 : 0}%`;
          tweenText(q(sk.children[i], ".v"), roundTo100(v), fmtInt);
          swap(q(sk.children[i], ".p"), h.total > 0 ? fmtPct(v / tot) : "–");
        });
      },
    };
  },
};

/** The income equation section: every variable's value comes from engine.incomeEquation. */
function mountEquation(box, noteEl) {
  const yen = (v) => `${fmtInt(v)} yen`;
  const a3 = (v) => (v === null || v === undefined ? "–" : v.toFixed(3));
  const vars = q(box, '[data-v="vars"]'), tb = q(box, '[data-v="tb"]');
  vars.innerHTML = [["x", "<var>X</var>, the income line"], ["lo", "Step below"], ["hi", "Step above"],
    ["a", "<var>α</var> used"], ["top", "<var>α</var> above the top step"], ["n", "Result"]]
    .map(([k, l]) => `<div data-k="${k}"><dt>${l}</dt><dd><b class="num" data-v="v"></b><small data-v="s"></small></dd></div>`).join("");
  tb.innerHTML = ["owners", "renters", "total"].map((k) =>
    `<tr data-r="${k}" class="${k === "total" ? "tot" : ""}"><td class="l">${k === "owners" ? "Owners" : k === "renters" ? "Renters" : "Total"}</td><td data-c="lo"></td><td data-c="hi"></td><td data-c="a"></td><td data-c="x"></td></tr>`).join("");
  const cell = (k, c) => q(tb, `tr[data-r="${k}"] [data-c="${c}"]`);
  const vv = (k) => q(vars, `[data-k="${k}"] [data-v="v"]`), vs = (k) => q(vars, `[data-k="${k}"] [data-v="s"]`);
  const num = (el, v, fmt) => (v === null || v === undefined ? swap(el, "–") : tweenText(el, v, fmt));
  return {
    update(data, X, ages) {
      box.classList.toggle("is-empty", ages.length === 0);
      // the line under the formula is used only for "no age group ticked"
      const caseEl = q(box, '[data-v="case"]');
      caseEl.hidden = ages.length !== 0;
      if (ages.length === 0) { swap(caseEl, "Tick at least one age group."); return; }
      const e = incomeEquation(data, X, { ages });
      const lastStep = yen(e.lastStepYen);
      swap(noteEl, ageWords(ages, data.ages) === "all ages" ? "all ages" : `main earner ${ageWords(ages, data.ages)}`);
      // the numbers put into the equation (total; effective α)
      const lo = e.below, hi = e.above, N = e.total.value;
      // on a survey step there is no arithmetic to show, so no worked line
      let sub = "";
      if (e.case === "step") sub = "";
      else if (e.case === "first") sub = `${fmtHH(N)} = ${fmtHH(lo.total)} + (${fmtHH(hi.total)} ${MINUS} ${fmtHH(lo.total)}) × ${fmtInt(X)} ÷ ${fmtInt(hi.yen)}`;
      else sub = `${fmtHH(N)} = ${fmtHH(lo.total)} × (${fmtInt(lo.yen)} ÷ ${fmtInt(X)})<sup>${a3(e.total.alpha)}</sup>`;
      const subEl = q(box, '[data-v="sub"]');
      subEl.hidden = sub === "";
      if (subEl.innerHTML !== sub) subEl.innerHTML = sub;
      // variables
      swap(vv("x"), yen(X)); swap(vs("x"), "the line on the slider");
      swap(vv("lo"), lo ? yen(lo.yen) : "–");
      swap(vs("lo"), lo ? (e.case === "step" ? `X itself: ${fmtHH(lo.total)} households` : `${fmtHH(lo.total)} households at or above it`) : "");
      swap(vv("hi"), hi ? yen(hi.yen) : "–");
      swap(vs("hi"), hi ? `${fmtHH(hi.total)} households at or above it` : e.case === "top" ? "none: X is above the top step" : "not needed on a step");
      num(vv("a"), e.total.alpha, a3);
      swap(vs("a"), e.case === "between" ? "effective, for the total; each series has its own (table)" :
        e.case === "top" ? "the α above the top step" : e.case === "first" ? "none: straight line" : "none: no curve");
      num(vv("top"), e.alphaTop.value, a3);
      swap(vs("top"), `used above ${lastStep}; from tax agency salary data, value from the settings tab`);
      num(vv("n"), N, fmtHH);
      swap(vs("n"), "households at or above X");
      q(vars, '[data-k="top"]').classList.toggle("on", e.case === "top");
      // the two series
      swap(q(box, '[data-v="hlo"]'), lo ? `At ${fmtInt(lo.yen)}` : "Step below");
      swap(q(box, '[data-v="hhi"]'), hi ? `At ${fmtInt(hi.yen)}` : "Step above");
      swap(q(box, '[data-v="hx"]'), "At X");
      for (const k of ["owners", "renters"]) {
        num(cell(k, "lo"), lo ? lo[k] : null, fmtHH);
        num(cell(k, "hi"), hi ? hi[k] : null, fmtHH);
        const sr = e[k];
        if (sr.alpha !== null) tweenText(cell(k, "a"), sr.alpha, a3);
        else swap(cell(k, "a"), sr.method === "line" ? "line" : "–");
        num(cell(k, "x"), sr.value, fmtHH);
      }
      num(cell("total", "lo"), lo ? lo.total : null, fmtHH);
      num(cell("total", "hi"), hi ? hi.total : null, fmtHH);
      if (e.total.alpha !== null) tweenText(cell("total", "a"), e.total.alpha, a3); else swap(cell("total", "a"), "–");
      num(cell("total", "x"), N, fmtHH);
      swap(q(box, '[data-v="foot"]'), e.case === "between" || e.case === "top"
        ? "The curve is applied to owners and renters separately, then added. The total's α is the one that gives the same total."
        : "Owners and renters are counted separately, then added.");
    },
  };
}

function drawHistogram(box, data, inc, ages) {
  const svg = box.querySelector("svg");
  const w = widthOf(box, 720);
  const dist = incomeDistribution(data, { ages });
  if (!(dist.total > 0)) {
    drawSvg(svg, w, 60, [t("none", w / 2, 34, "Tick at least one age group.", { "text-anchor": "middle", class: "lbl-mut", style: "font-size:14px" })]);
    return;
  }
  const H = w < 600 ? 260 : 320;
  const stubW = w < 600 ? 54 : 84, gap = w < 600 ? 22 : 34;
  const m = { l: 6, r: 6, t: 46, b: 34 };
  const bands = dist.bands;
  const top = bands[bands.length - 1];
  const capYen = top.minYen;                         // last step (open band starts here)
  const iw = w - m.l - m.r - stubW - gap;
  const X = (y) => m.l + Math.min(y, capYen) / capYen * iw;
  const dens = bands.filter((b) => b.maxYen !== null).map((b) => b.households / dist.total / ((b.maxYen - b.minYen) / 1e6));
  const maxD = Math.max(...dens);
  const ih = H - m.t - m.b;
  const Y = (v) => m.t + ih - v / maxD * ih;
  const out = [];
  out.push(s("line", { key: "ax", class: "ax", x1: m.l, x2: m.l + iw, y1: m.t + ih, y2: m.t + ih }));
  const sx = m.l + iw + gap;
  out.push(s("line", { key: "ax2", class: "ax", x1: sx, x2: sx + stubW, y1: m.t + ih, y2: m.t + ih }));
  out.push(t("brk", m.l + iw + gap / 2, m.t + ih + 5, "//", { "text-anchor": "middle", class: "lbl-mut" }));
  bands.forEach((b, i) => {
    const share = b.households / dist.total;
    if (b.maxYen === null) {
      const yb = m.t + ih - 5;
      out.push(s("rect", { key: `b${i}`, x: sx + 6, y: yb, width: stubW - 12, height: 5, fill: C.navy }));
      out.push(t(`bl${i}`, sx + stubW / 2, yb - 7, (share * 100).toFixed(1), { "text-anchor": "middle", class: "lbl-strong", style: "font-size:12px" }));
      return;
    }
    const x0 = X(b.minYen), x1 = X(b.maxYen), y = Y(dens[i]), hgt = m.t + ih - y;
    // part below the line in lavender, part at or above in navy
    const cut = Math.max(x0, Math.min(x1, X(inc)));
    out.push(s("rect", { key: `bl-${i}`, x: x0 + 0.5, y, width: Math.max(0, cut - x0 - (cut === x1 ? 1 : 0)), height: hgt, fill: C.lav }));
    out.push(s("rect", { key: `bn-${i}`, x: cut + (cut === x0 ? 0.5 : 0), y, width: Math.max(0, x1 - cut - (cut === x0 ? 1 : 0.5)), height: hgt, fill: C.navy }));
    const lab = (share * 100).toFixed(1);
    const fits = textW(lab, 11.5, true) <= x1 - x0 + 2;
    out.push(t(`bt${i}`, (x0 + x1) / 2, y - 6, fits ? lab : "", { "text-anchor": "middle", class: "lbl-strong", style: "font-size:11.5px" }));
  });
  // x ticks at the survey steps, dropped when too close
  let lastX = -1e9;
  bands.filter((b) => b.maxYen !== null).map((b) => b.minYen).concat([capYen]).forEach((v) => {
    const x = X(v);
    const lab = v === 0 ? "0" : fmtM(v);
    if (x - lastX < textW(lab, 12) + 8 && v !== capYen) return;
    lastX = x;
    out.push(s("line", { key: `tk${v}`, class: "ax", x1: x, x2: x, y1: m.t + ih, y2: m.t + ih + 4 }));
    out.push(t(`tx${v}`, x, m.t + ih + 18, lab, { "text-anchor": "middle" }));
  });
  out.push(t("stubx", sx + stubW / 2, m.t + ih + 18, `${fmtM(capYen)}+`, { "text-anchor": "middle", class: "lbl-strong" }));
  out.push(t("unit", m.l, m.t + ih + 32, "", {}));
  // income line
  let mx;
  if (inc <= capYen) mx = X(inc);
  else mx = sx + 6 + Math.min(1, (inc - capYen) / capYen) * (stubW - 12);
  out.push(s("line", { key: "mk", class: "marker", x1: mx, x2: mx, y1: m.t + ih, y2: m.t - 14 }));
  const label = inc > 0 ? `Line: ${fmtInt(inc)} yen` : "Line: any income";
  const lw = textW(label, 12.5, true) + 16;
  const lx = Math.max(2, Math.min(w - lw - 2, mx - lw / 2));
  out.push(chip("mkc", lx, m.t - 40, lw, 22));
  out.push(t("mkt", lx + lw / 2, m.t - 25, label, { "text-anchor": "middle", class: "lbl-strong", style: "font-size:12.5px" }));
  drawSvg(svg, w, H, out, `Histogram of household income, with the line at ${fmtInt(inc)} yen. Axis in million yen.`);
}

// ================================================================== Top-down > Parking

export const tdParking = {
  head: { eyebrow: "Top-down", title: "Parking", msg: "An apartment passes if it has parking that takes the car." },
  mount(root) {
    root.innerHTML = `
      <div class="kpis">
        <div class="kpi" data-el="apt-parking-share"><div class="k">Apartments with parking</div><div class="v" data-v="park"></div><div class="s">of condo buildings</div></div>
        <div class="kpi" data-el="mech-share"><div class="k">Spaces that are mechanical</div><div class="v" data-v="mech"></div><div class="s">of their parking spaces</div></div>
        <div class="kpi" data-el="lot-fail"><div class="k">Mechanical lots that fail</div><div class="v" data-v="fail"></div><div class="s" data-v="fails"></div></div>
      </div>
      <div class="cols">
        <section class="block" aria-labelledby="h-cw">
          <div class="bhead"><h2 id="h-cw">Lots that take the car, by weight</h2><span class="bnote" data-v="rulenote"></span></div>
          <div class="bbody" data-el="curve-weight">${svgEl()}</div>
        </section>
        <section class="block" aria-labelledby="h-cx">
          <div class="bhead"><h2 id="h-cx">Lots that take the car, by width</h2><span class="bnote">${esc(PARKING_RULES.every_size)}</span></div>
          <div class="bbody" data-el="curve-width">${svgEl()}</div>
        </section>
      </div>`;
    return {
      update(c) {
        const d = c.data, td = c.state.td;
        swap(q(root, '[data-v="rulenote"]'), PARKING_RULES[td.parkingRule] ?? "");
        swap(q(root, '[data-v="park"]'), fmtPct(d.settings.share_apartments_with_parking));
        swap(q(root, '[data-v="mech"]'), fmtPct(d.settings.mech_share));
        const opts = { areas: td.lotAreas, buildings: td.lotBuildings };
        const lf = lotFailShare(d, td.car, td.parkingRule, opts);
        tweenText(q(root, '[data-v="fail"]'), lf.share, (v) => fmtPct(v));
        swap(q(root, '[data-v="fails"]'), `${fmtInt(lf.failLots)} of ${fmtInt(lf.baseLots)} lots, for the car`);
        drawCurve(q(root, '[data-el="curve-weight"]'), lotPassCurve(d, { by: "weight", car: td.car, rule: td.parkingRule, ...opts }),
          td.car.weightKg, (v) => `${fmtInt(v)} kg`, d, td, "weight");
        drawCurve(q(root, '[data-el="curve-width"]'), lotPassCurve(d, { by: "width", car: td.car, rule: "every_size", ...opts }),
          td.car.widthMm, (v) => `${fmtInt(v)} mm`, d, td, "width");
      },
    };
  },
};

function drawCurve(box, curve, carValue, xf, data, td, by) {
  const svg = box.querySelector("svg");
  const w = widthOf(box, 460);
  const H = 270;
  const xs = curve.map((p) => p.value);
  const x0 = xs[0], x1 = xs[xs.length - 1];
  // round ticks across the curve's range (the range itself comes from the engine)
  const span = niceTicks(x1 - x0, w < 420 ? 3 : 4);
  const stepT = span[1] - span[0];
  const xt = [];
  for (let v = Math.ceil(x0 / stepT) * stepT; v <= x1 + 1e-9; v += stepT) xt.push(v);
  const exact = lotFailShare(data, td.car, by === "weight" ? td.parkingRule : "every_size", { areas: td.lotAreas, buildings: td.lotBuildings });
  const pass = exact.baseLots > 0 ? 1 - exact.share : null;
  const inside = carValue >= x0 && carValue <= x1;
  const lc = lineChart({
    w, h: H, xDomain: [x0, x1], yDomain: [0, 1],
    series: [{ key: "pass", points: curve.map((p) => [p.value, p.passShare]), area: true }],
    xTicks: xt, xFmt: (v) => fmtInt(v), yTicks: [0, 0.25, 0.5, 0.75, 1], yFmt: (v) => `${v * 100}%`,
    marker: { x: carValue, y: inside ? pass : null, label: `The car: ${xf(carValue)} · ${fmtPct(pass)} pass` },
    margin: { b: 44 },
  });
  lc.nodes.push(t("unit", w - 16, H - 6, by === "weight" ? "weight limit (kg)" : "width limit (mm)", { "text-anchor": "end", class: "lbl-mut", style: "font-size:11.5px" }));
  drawSvg(svg, w, H, lc.nodes, `Share of mechanical lots that take the car, by ${by}.`);
}

// ================================================================== Top-down > Charging

export const tdCharging = {
  head: { eyebrow: "Top-down", title: "Charging", msg: "An apartment passes if a public charger is close by, or the building has its own." },
  mount(root, c) {
    root.innerHTML = `
      <div class="kpis">
        <div class="kpi hero" data-el="charger-share"><div class="k">Public charger close by</div><div class="v" data-v="sh"></div><div class="s" data-v="shs"></div></div>
        <div class="kpi" data-el="apt-can-charge"><div class="k">Apartments that can charge</div><div class="v"><span data-v="ap"></span><small>households</small></div><div class="s">public or own charger, all of Japan</div></div>
      </div>
      <section class="block" aria-labelledby="h-map">
        <div class="bhead"><h2 id="h-map">Example area: Tokyo's 23 wards</h2></div>
        <div data-el="map" class="mapholder"></div>
      </section>
      <section class="block" aria-labelledby="h-reach">
        <div class="bhead"><h2 id="h-reach">Apartment buildings near a charger, by distance</h2></div>
        <ul class="legend"><li><i class="line"></i>Counting dealers</li><li><i class="dash"></i>Without dealers</li></ul>
        <div class="bbody" data-el="reach-chart">${svgEl()}</div>
      </section>`;
    // the map shows its own tooltip; the source line goes inside it (no second box)
    const mp = resolveProv("el:top-down/charging#map", c.data);
    const map = mountMap(q(root, ".mapholder"), { distances: c.data.charger.map((r) => r.distanceM),
      sourceText: mp ? `${mp.heading}: ${mp.sources.map((x) => x.name.replace(/\s*\(.*$/, "")).join("; ")}` : "" });
    return {
      update(c) {
        const d = c.data, td = c.state.td;
        const sh = chargerShare(d, td.chargerDistanceM, td.countDealers);
        tweenText(q(root, '[data-v="sh"]'), sh, (v) => fmtPct(v));
        swap(q(root, '[data-v="shs"]'), `of apartment buildings have one within ${fmtDist(td.chargerDistanceM)}${td.countDealers ? "" : " (not counting dealers)"}`);
        const f = c.funnel();
        tweenText(q(root, '[data-v="ap"]'), f.steps.find((x) => x.key === "apt_charging").on ? f.branches.apartments.pass : f.branches.apartments.parkingFits, fmtHH);
        map.set({ distanceM: td.chargerDistanceM, countDealers: td.countDealers });
        drawReach(q(root, '[data-el="reach-chart"]'), d, td);
      },
      destroy() { map.destroy(); },
    };
  },
};

function drawReach(box, data, td) {
  const svg = box.querySelector("svg");
  const w = widthOf(box, 720);
  const H = w < 600 ? 250 : 290;
  const rows = chargerTable(data);
  const xmax = rows[rows.length - 1].distanceM;
  const ptsW = [[0, 0], ...rows.map((r) => [r.distanceM, r.withDealers])];
  const ptsO = [[0, 0], ...rows.map((r) => [r.distanceM, r.withoutDealers])];
  const cur = chargerShare(data, td.chargerDistanceM, td.countDealers);
  const ticks = rows.map((r) => r.distanceM).filter((v, i, a) => w >= 640 || [0, a.length - 1].includes(i) || v === 1000 || v === 2000);
  const lc = lineChart({
    w, h: H, xDomain: [0, xmax], yDomain: [0, 1],
    series: [{ key: "o", points: ptsO, cls: "line2" }, { key: "w", points: ptsW, area: true }],
    dots: rows.map((r) => ({ key: `w${r.distanceM}`, x: r.distanceM, y: td.countDealers ? r.withDealers : r.withoutDealers, r: 2.5, fill: td.countDealers ? C.navy : C.g7f })),
    xTicks: ticks, xFmt: (v) => fmtDist(v), yTicks: [0, 0.25, 0.5, 0.75, 1], yFmt: (v) => `${v * 100}%`,
    marker: { x: td.chargerDistanceM, y: cur, label: `${fmtDist(td.chargerDistanceM)}: ${fmtPct(cur)}` },
  });
  drawSvg(svg, w, H, lc.nodes, `Share of apartment buildings with a public charger close by, from 100 m to ${fmtDist(xmax)}.`);
}

// ================================================================== Step pages

/** The page of one rate step (a row of the steps tab): its rate, the households after it and
 *  its reference figures. Title and message come from the steps tab (label, help). */
export function stepPage(step) {
  return {
    head: (c) => {
      const row = c.data.stepRates[step];
      return { eyebrow: "Top-down", title: row.label, msg: row.help || `Households kept by the step "${row.label}".` };
    },
    mount(root, c) {
      const d = c.data;
      const figs = stepFigures(d, step);
      const marks = rateMarks(d, step);
      // reference marks on one or two rows, so their labels never overlap
      const lastX = [-1e9, -1e9];
      const rowOf = marks.map((m) => {
        const x = m.value * 100, lw = 17;
        const r = x - lastX[0] >= lw ? 0 : x - lastX[1] >= lw ? 1 : 0;
        lastX[r] = x;
        return r;
      });
      const markHtml = marks.map((m, i) => `<span class="rm r${rowOf[i]} ${m.key}" style="left:${m.value * 100}%"><b>${fmtRate(m.value)}</b>${esc(m.label)}</span>`).join("");
      root.innerHTML = `
        <div class="kpis">
          <div class="kpi hero" data-el="rate"><div class="k">Rate used</div><div class="v" data-v="rate"></div><div class="s" data-v="rates"></div></div>
          <div class="kpi" data-el="after"><div class="k">After this step</div><div class="v"><span data-v="after"></span><small>households</small></div><div class="s" data-v="afters"></div></div>
        </div>
        <section class="block" aria-labelledby="h-figs">
          <div class="bhead"><h2 id="h-figs">What surveys found</h2></div>
          <div data-el="figures">${figs.length || marks.length ? `
            <div class="figkey"><span><b class="sw rule"></b>rate used</span><span><b class="sw refm"></b>reference values of the rate</span></div>
            <div class="figs rfigs">
              <div class="fig rscale${rowOf.includes(1) ? " two" : ""}"><div class="fl">Reference values</div><div class="rs">${markHtml}<s data-v="cur"></s></div><div class="fv num" data-v="curv"></div></div>
              ${figs.map((r) => `<div class="fig" data-prov="src:${esc(r.source)}"><div class="fl">${esc(r.label)}<small>${esc(r.population ? r.population + ", " : "")}${esc(r.year)}</small></div>` +
                `<div class="ft">${marks.map((m) => `<u class="${m.key}" style="left:${m.value * 100}%"></u>`).join("")}<i style="width:${r.value * 100}%"></i><s></s></div><div class="fv num">${fmtRate(r.value)}</div></div>`).join("")}
            </div>` : `<p class="empty">No reference figures in the data.</p>`}</div>
        </section>`;
      return {
        update(c) {
          const td = c.state.td, v = td.rates[step];
          const on = td.steps[step] !== false;
          tweenText(q(root, '[data-v="rate"]'), v, fmtRate);
          const row = d.stepRates[step];
          const near = marks.find((m) => Math.abs(m.value - v) < 5e-4);
          swap(q(root, '[data-v="rates"]'), !on ? "step is off: everyone passes" :
            near ? (near.key === "rate" ? "the starting value" : `the ${near.label} value`) : `starting value ${fmtRate(row.rate)}`);
          const st = c.funnel().steps.find((x) => x.key === step);
          tweenText(q(root, '[data-v="after"]'), st.after, fmtHH);
          swap(q(root, '[data-v="afters"]'), `${fmtSigned(stepChange(st.before, st.after))} from ${fmtHH(st.before)}`);
          root.querySelectorAll(".rfigs s").forEach((m) => { m.style.left = `${v * 100}%`; m.hidden = !on; });
          const cv = q(root, '[data-v="curv"]');
          if (cv) { if (on) tweenText(cv, v, fmtRate); else swap(cv, "off"); }
          root.querySelectorAll(".rs .rm").forEach((el, i) => el.classList.toggle("cur", on && Math.abs(marks[i].value - v) < 5e-4));
        },
      };
    },
  };
}


