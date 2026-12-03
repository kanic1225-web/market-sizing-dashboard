// Comparison pages: Overview (the base case as the headline, with the low-to-high range), one
// page per case (low, base, high, warning), After launch.
import { comparisonSeries, startingNumber, japanKeepRateBasis, yearsText } from "./engine.js";
import { esc, swap, s, drawSvg, widthOf, textW } from "./dom.js";
import { fmtInt, fmtPct, fmt1, MINUS } from "./format.js";
import { C, t, stackedBars } from "./charts.js";
import { helpBtn } from "./help.js";

const q = (root, sel) => root.querySelector(sel);
const svgEl = () => `<svg class="chart" role="img" aria-label=""></svg>`;
const caseOf = (data, role) => data.comparison.cases.find((c) => c.role === role) ?? null;
const dash = (p) => String(p).replace(/-/g, "–");
/** "2026 Jan-Oct" -> "Jan–Oct 2026", "2025 Jan-Dec" -> "2025" */
const periodText = (p) => {
  const m = /^(\d{4}) (.+)$/.exec(String(p));
  if (!m) return dash(p);
  return m[2] === "Jan-Dec" ? m[1] : `${dash(m[2])}\u00a0${m[1]}`;
};
const periodLabel = (r) => (r.period === "Jan-Dec" ? String(r.year) : `${dash(r.period)} ${r.year}`);
const isPetrol = (f) => f === "petrol" || f === "not_electric";
const LIKELY_FILL = "#A7B1D3";   // the likely band: darker than the light band between the end cases

// ================================================================== Overview

export const cmpOverview = {
  head: (c) => {
    const k = c.comparison();
    return { eyebrow: "Comparison · Expected to buy (SOM)", title: "How many petrol buyers switch",
      msg: `Similar models kept ${fmtPct(k.range.low, 0)} to ${fmtPct(k.range.high, 0)} of their petrol sales after going electric. The base case, ${k.base.label}, kept ${fmtPct(k.base.keepRate, 0)}` +
        (k.likely ? `; the likely range is ${pctRange(k.likely.keepRate.low, k.likely.keepRate.high)}.` : ".") };
  },
  mount(root) {
    root.innerHTML = `
      <div class="kpis">
        <div class="kpi hero" data-el="result"><div class="k" data-v="rk"></div><div class="v"><span data-v="rv"></span><small data-v="ru"></small></div><div class="s" data-v="rs"></div></div>
        <div class="kpi" data-v="krkpi"><div class="k">Keep rate</div><div class="v"><span data-v="kr"></span><small data-v="krr"></small></div><div class="s" data-v="krs"></div></div>
      </div>
      <section class="block" aria-labelledby="h-range">
        <div class="bhead"><h2 id="h-range" class="hgroup">Keep-rate range<span data-v="likelyhelp">${helpBtn("likely", "the likely range")}</span></h2><span class="bnote">Electric sales after the switch ÷ petrol sales before</span></div>
        <div class="bbody" data-el="keep-range">${svgEl()}</div>
      </section>
      <section class="block" aria-labelledby="h-start" data-v="startblock">
        <div class="bhead"><h2 id="h-start" class="hgroup">Where the starting number comes from${helpBtn("start", "the starting number")}</h2></div>
        <p class="start-line" data-v="startline"></p>
        <div class="startnum">
          <div class="kpi start-kpi" data-el="start-average"><div class="k">Starting number</div><div class="v"><span data-v="sv"></span><small>cars a year</small></div><div class="s" data-v="ss"></div></div>
          <div class="start-chart" data-el="start-chart">
            <ul class="legend"><li><i style="background:${C.navy}"></i>Year used</li><li><i style="background:${C.gd9}"></i>Not used</li><li><i class="avg"></i><span data-v="avgk"></span></li></ul>
            <div class="bbody">${svgEl()}</div></div>
        </div>
      </section>`;
    return {
      update(c) {
        const k = c.comparison();
        const h = cmpHeadline(k);
        for (const key of ["rk", "rv", "ru", "rs", "kr", "krr", "krs"]) swap(q(root, `[data-v="${key}"]`), h[key]);
        q(root, '[data-v="krkpi"]').dataset.prov = `src:${[...new Set(k.cases.filter((x) => x.setsRange).map((x) => x.source))].join(",")}`;
        q(root, '[data-v="likelyhelp"]').hidden = !k.likely;
        drawRange(q(root, '[data-el="keep-range"]'), k);
        const st = startingNumber(c.data);
        const sb = q(root, '[data-v="startblock"]');
        sb.hidden = !st || st.value === null;
        if (!sb.hidden) {
          const yrs = st.yearsText;
          swap(q(root, '[data-v="startline"]'), `Yearly sales in Japan of the petrol model it replaces, average of ${yrs}.`);
          swap(q(root, '[data-v="sv"]'), fmtInt(st.value));
          swap(q(root, '[data-v="ss"]'), `average of ${yrs}`);
          swap(q(root, '[data-v="avgk"]'), `Average, ${fmtInt(st.value)}`);
          drawStart(q(root, '[data-el="start-chart"] .bbody'), st);
        }
      },
    };
  },
};

const pctRange = (lo, hi) => `${fmtPct(lo, 0)} to ${fmtPct(hi, 0)}`;
const intRange = (lo, hi) => `${fmtInt(lo)} to ${fmtInt(hi)}`;

/**
 * The texts of the two headline boxes (no DOM): the base case big, the likely range beside it
 * ("likely 413 to 905", so it is not taken for the full spread), the end cases (low to high) in
 * the small line. Without a likely range (base case outside the range, or cases swapped) the end
 * cases go beside the figure, as before. k = computeComparison().
 * -> { rk, rv, ru, rs (result), kr, krr, krs (keep rate) }
 */
export function cmpHeadline(k) {
  const p = k.per100.perYear, L = k.likely;
  const out = {
    kr: fmtPct(k.base.keepRate, 0),
    krr: L ? `likely ${pctRange(L.keepRate.low, L.keepRate.high)}` : pctRange(k.range.low, k.range.high),
    krs: L ? `Base: ${k.base.label}. End cases: ${fmtPct(k.low.keepRate, 0)} (${k.low.label}) to ${fmtPct(k.high.keepRate, 0)} (${k.high.label})`
      : `Base: ${k.base.label}. Range: ${k.low.label} to ${k.high.label}` + (k.range.baseOutside ? ". The base case is outside the range" : ""),
  };
  if (!k.cars) {
    return { ...out, rk: "Electric cars a year, per 100 petrol cars sold a year", rv: fmtInt(p.base),
      ru: L ? `likely ${intRange(L.per100.low, L.per100.high)}` : intRange(p.low, p.high), rs: "Waiting for the petrol model's yearly sales in Japan." };
  }
  const y = k.cars.perYear, cp = k.cars.capped;
  const capped = cp.low || cp.base || cp.high || (L && L.cars && (L.cars.capped.low || L.cars.capped.high));
  return { ...out, rk: "Electric cars a year in Japan", rv: fmtInt(y.base),
    ru: L && L.cars ? `likely ${intRange(L.cars.perYear.low, L.cars.perYear.high)}` : intRange(y.low, y.high),
    rs: `${fmtInt(k.cars.petrolSalesPerYear)} petrol cars a year × keep rate, that is ${fmtInt(p.base)} per 100` +
      (L ? `; end cases ${intRange(y.low, y.high)}` : ` (${intRange(p.low, p.high)})`) +
      (capped ? `; held to the supply cap of ${fmtInt(k.cars.supplyCapPerYear)}` : "") };
}

/**
 * The keep-rate range as SVG pins: low, base (the most prominent) and high, plus the warning
 * cases (red, outside the range), over a light band between the end cases and a darker band for
 * the likely range inside it. Reference cases are not drawn.
 */
function drawRange(box, k) {
  const w = widthOf(box, 720);
  const { nodes, h, label } = rangeNodes(k, w);
  drawSvg(box.querySelector("svg"), w, h, nodes, label);
}

/** The keep-rate range chart as SVG nodes (no DOM): { nodes, h, label }. */
export function rangeNodes(k, w) {
  const m = { l: 12, r: 12 };
  const iw = w - m.l - m.r;
  const X = (v) => m.l + Math.max(0, Math.min(1, v)) * iw;
  const srcList = (keys) => `src:${[...new Set(keys.filter(Boolean))].join(",")}`;
  const pins = [];
  for (const wc of k.warning) pins.push({ key: `w-${wc.key}`, prov: srcList([k.cases.find((c) => c.key === wc.key)?.source]), v: wc.keepRate, color: C.red, label: `${wc.label}: ${fmtPct(wc.keepRate, 0)}`, note: "warning, not in the range", cls: "lbl-red", size: 12.5 });
  pins.push({ key: "low", prov: srcList([k.low.source]), v: k.low.keepRate, color: C.mid, label: `${k.low.label}: ${fmtPct(k.low.keepRate, 0)}`, note: "low case", cls: "lbl-ink", size: 12.5 });
  pins.push({ key: "base", prov: srcList([k.base.source]), v: k.base.keepRate, color: C.navy, label: `${k.base.label}: ${fmtPct(k.base.keepRate, 0)}`, note: "base case", cls: "lbl-strong", size: 14, wide: true });
  pins.push({ key: "high", prov: srcList([k.high.source]), v: k.high.keepRate, color: C.mid, label: `${k.high.label}: ${fmtPct(k.high.keepRate, 0)}`, note: "high case", cls: "lbl-ink", size: 12.5 });
  pins.sort((a, b) => a.v - b.v);
  const L = k.likely;
  const rangeProv = srcList([k.low.source, k.base.source, k.high.source]);
  // the likely band's label, centred on the band, placed like a pin label (no pin, no note)
  const lab = L ? { key: "likely", label: `likely range: ${pctRange(L.keepRate.low, L.keepRate.high)}`, note: "", size: 12,
    v: (L.keepRate.low + L.keepRate.high) / 2 } : null;
  // label rows: 0 = above the axis, 1, 2 = below; the base case is placed first, so it gets the
  // row above the axis; the likely band's label next; every other label goes to the first row
  // where it fits
  const ends = [];
  const order = [...pins].sort((a, b) => (b.wide ? 1 : 0) - (a.wide ? 1 : 0));
  if (lab) order.splice(1, 0, lab);
  for (const p of order) {
    const lw = Math.max(textW(p.label, p.size, true), textW(p.note, 11.5)) + 4;
    const lx = Math.max(0, Math.min(w - lw, X(p.v) - lw / 2));
    let row = 0;
    while ((ends[row] ?? []).some(([a, b]) => lx < b + 12 && lx + lw > a - 12)) row++;
    (ends[row] ??= []).push([lx, lx + lw]);
    Object.assign(p, { lx, lw, row });
  }
  const above = 44, y = above + 28;
  const below = (r) => y + 58 + (r - 1) * 36;
  const nRows = ends.length;
  const H = nRows > 1 ? below(nRows - 1) + 22 : y + 52;
  const out = [];
  for (const v of [0, 0.25, 0.5, 0.75, 1]) {
    out.push(s("line", { key: `g${v}`, class: "gl", x1: X(v), x2: X(v), y1: y - 18, y2: y + 18 }));
    out.push(t(`gt${v}`, X(v), y + 34, `${v * 100}%`, { "text-anchor": v === 0 ? "start" : v === 1 ? "end" : "middle", class: "lbl-mut" }));
  }
  out.push(s("line", { key: "ax", class: "ax", x1: m.l, x2: w - m.r, y1: y, y2: y }));
  out.push(s("rect", { key: "band", x: X(k.range.low), y: y - 11, width: Math.max(2, X(k.range.high) - X(k.range.low)), height: 22, fill: C.lav,
    "data-prov": srcList([k.low.source, k.high.source]) }));
  if (L) {
    out.push(s("rect", { key: "likely", class: "likely-band", x: X(L.keepRate.low), y: y - 11, width: Math.max(2, X(L.keepRate.high) - X(L.keepRate.low)), height: 22,
      fill: LIKELY_FILL, "data-prov": rangeProv }));
    const ty = lab.row === 0 ? above - 16 : below(lab.row);
    out.push(t("pl-likely", lab.lx + lab.lw / 2, ty, lab.label, { "text-anchor": "middle", class: "lbl-strong", style: "font-size:12px;font-weight:600", "data-prov": rangeProv }));
  }
  for (const p of pins) {
    const x = X(p.v);
    const ty = p.row === 0 ? above - 16 : below(p.row);
    const hw = p.wide ? 5 : 3, ph = p.wide ? 20 : 16;
    out.push(s("rect", { key: `p-${p.key}`, x: x - hw, y: y - ph, width: 2 * hw, height: 2 * ph, fill: p.color, "data-prov": p.prov }));
    if (p.row > 0) out.push(s("line", { key: `pc-${p.key}`, x1: x, x2: x, y1: y + ph, y2: ty - 13, stroke: p.color, "stroke-width": 1 }));
    else out.push(s("line", { key: `pc-${p.key}`, x1: x, x2: x, y1: ty + 18, y2: y - ph, stroke: p.color, "stroke-width": 1 }));
    out.push(t(`pl-${p.key}`, p.lx + p.lw / 2, ty, p.label, { "text-anchor": "middle", class: p.cls, style: `font-size:${p.size}px${p.wide ? "" : ";font-weight:600"}` }));
    out.push(t(`pn-${p.key}`, p.lx + p.lw / 2, ty + 14, p.note, { "text-anchor": "middle", class: "lbl-mut", style: "font-size:11.5px" }));
  }
  return { nodes: out, h: H, label: `Keep rates: base case ${fmtPct(k.base.keepRate, 0)}, ` +
    (L ? `likely range ${pctRange(L.keepRate.low, L.keepRate.high)}, end cases ` : "range ") + `${pctRange(k.range.low, k.range.high)}.` };
}

/** Split a note into lines no wider than maxW (rough text width at the given size). */
function wrapWords(text, maxW, size) {
  const lines = [];
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    const last = lines[lines.length - 1];
    if (last !== undefined && textW(`${last} ${word}`, size) <= maxW) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

/**
 * The yearly sales behind the starting number, as SVG nodes (no DOM): used years in navy, the
 * others in grey with their reason under the year, and the average as a dashed line over each
 * run of used years. Years with no row (not known) get one empty slot with a break in the axis
 * and "not known" under it: no bar, never a zero, nothing drawn across it.
 * Returns { nodes, h, label }.
 */
export function startNodes(st, w) {
  const slots = [];
  st.rows.forEach((r, i) => {
    const prev = st.rows[i - 1];
    if (prev && r.year > prev.year + 1) slots.push({ gap: [prev.year + 1, r.year - 1] });
    slots.push({ row: r });
  });
  const m = { l: 4, r: 4, t: 8 };
  const iw = w - m.l - m.r;
  const colW = iw / slots.length, bw = Math.min(colW * 0.62, 64);
  const cx = (i) => m.l + colW * i + colW / 2;
  const noteSize = 11, noteW = Math.max(colW - 6, 52);
  const notes = slots.map((sl) => (sl.row && !sl.row.used
    ? ["not used:", ...wrapWords(sl.row.note.toLowerCase() || "left out", noteW, noteSize)] : []));
  const nLines = Math.max(1, ...notes.map((n) => n.length));
  const ih = 148, b = 24 + nLines * 13.5 + 4;
  const H = m.t + ih + b;
  const max = Math.max(...st.rows.map((r) => r.sales), st.value ?? 0) * 1.12;
  const Y = (v) => m.t + ih - v / max * ih;
  const yAx = m.t + ih;
  // keep a centred label inside the chart
  const cxIn = (x, text, size) => { const hw = textW(text, size) / 2; return Math.max(m.l + hw, Math.min(w - m.r - hw, x)); };
  const out = [];
  // the axis, broken at each gap
  let from = m.l;
  slots.forEach((sl, i) => {
    if (!sl.gap) return;
    const g0 = cx(i) - colW * 0.32, g1 = cx(i) + colW * 0.32;
    out.push(s("line", { key: `ax${i}`, class: "ax", x1: from, x2: g0, y1: yAx, y2: yAx }));
    for (const [k, x] of [["a", g0], ["b", g1]]) out.push(s("line", { key: `brk${i}${k}`, class: "ax", x1: x - 3, x2: x + 3, y1: yAx + 5, y2: yAx - 5 }));
    from = g1;
  });
  out.push(s("line", { key: "ax", class: "ax", x1: from, x2: w - m.r, y1: yAx, y2: yAx }));
  slots.forEach((sl, i) => {
    if (sl.gap) {
      const [a, z] = sl.gap;
      const label = a === z ? String(a) : `${a}\u2013${z}`;
      out.push(t(`gy${a}`, cxIn(cx(i), label, 11.5), yAx + 17, label, { "text-anchor": "middle", class: "lbl-mut", style: "font-size:11.5px" }));
      out.push(t(`gn${a}`, cxIn(cx(i), "not known", noteSize), yAx + 31, "not known", { "text-anchor": "middle", class: "lbl-mut", style: `font-size:${noteSize}px` }));
      return;
    }
    const r = sl.row;
    const x = cx(i) - bw / 2, y = Y(r.sales);
    out.push(s("rect", { key: `b${r.year}`, x, y, width: bw, height: yAx - y, fill: r.used ? C.navy : C.gd9, "data-prov": `src:${r.source}` }));
    // the value inside the foot of the bar, so the average line (near the tops) never runs through it
    const v = fmtInt(r.sales), vs = textW(v, 12, true) <= bw - 4 ? 12 : 10;
    out.push(t(`v${r.year}`, cx(i), yAx - 9, v, { "text-anchor": "middle", class: r.used ? "lbl-white" : "lbl-ink", style: `font-size:${vs}px;font-weight:700` }));
    out.push(t(`y${r.year}`, cx(i), yAx + 17, String(r.year), { "text-anchor": "middle", class: r.used ? "lbl-ink" : "lbl-mut" }));
    notes[i].forEach((line, j) => out.push(t(`n${r.year}-${j}`, cxIn(cx(i), line, noteSize), yAx + 31 + j * 13.5, line,
      { "text-anchor": "middle", class: "lbl-mut", style: `font-size:${noteSize}px` })));
  });
  // the average, over each run of used years next to each other (a gap or an unused year ends a run)
  if (st.value !== null && st.value !== undefined) {
    const runs = [];
    slots.forEach((sl, i) => {
      if (sl.row && sl.row.used) {
        const last = runs[runs.length - 1];
        if (last && last[1] === i - 1) last[1] = i; else runs.push([i, i]);
      }
    });
    const y = Y(st.value);
    runs.forEach(([i0, i1], j) => {
      const x0 = cx(i0) - colW / 2 + 4, x1 = cx(i1) + colW / 2 - 4;
      // on top of the bars, with a white edge so it shows on navy too
      out.push(s("line", { key: `avgh${j}`, x1: x0, x2: x1, y1: y, y2: y, stroke: "#fff", "stroke-width": 4 }));
      out.push(s("line", { key: `avg${j}`, x1: x0, x2: x1, y1: y, y2: y, stroke: C.mid, "stroke-width": 2, "stroke-dasharray": "6 4" }));
    });
  }
  const label = `Yearly sales in Japan of the petrol model it replaces; average ${fmtInt(st.value)} a year over ${st.yearsText}` +
    (st.missingYears.length ? `; ${yearsText(st.missingYears)} not known` : "") + ".";
  return { nodes: out, h: H, label };
}

function drawStart(box, st) {
  const w = Math.min(widthOf(box, 720), 720);
  const { nodes, h, label } = startNodes(st, w);
  drawSvg(box.querySelector("svg"), w, h, nodes, label);
}

// ================================================================== Case pages

/** Bar groups for a case: one per period, petrol in greys and electric in blues. */
function caseGroups(data, cse, { partial = "dashed" } = {}) {
  const rows = comparisonSeries(data).filter((r) => r.market === cse.market);
  const totals = rows.filter((r) => r.model === "All models" && r.fuel === "all");
  const own = rows.filter((r) => r.model !== "All models");
  const keyOf = (r) => `${r.year}|${r.period}`;
  const periods = [];
  for (const r of own) if (!periods.some((p) => p.k === keyOf(r))) periods.push({ k: keyOf(r), year: r.year, period: r.period, months: r.months });
  periods.sort((a, b) => a.year - b.year || a.months - b.months);
  const pet = [C.gbf, C.g7f], ele = [C.navy, C.mid];
  return periods.map((p) => {
    const rs = own.filter((r) => keyOf(r) === p.k);
    const models = [...new Set(rs.map((r) => r.model))];
    let parts = [];
    const el = rs.filter((r) => r.fuel === "electric"), pt = rs.filter((r) => isPetrol(r.fuel)), al = rs.filter((r) => r.fuel === "all");
    if (el.length + pt.length > 0) {
      pt.forEach((r, i) => parts.push({ key: `p${i}`, value: r.sales, fill: pet[i % 2], label: fmtInt(r.sales), labelFill: C.ink, name: models.length > 1 ? r.model : "Petrol", prov: `src:${r.source}` }));
      el.forEach((r, i) => parts.push({ key: `e${i}`, value: r.sales, fill: ele[i % 2], label: fmtInt(r.sales), name: models.length > 1 ? r.model : "Electric", prov: `src:${r.source}` }));
      const sum = parts.reduce((a, x) => a + x.value, 0);
      if (al.length && sum !== al[0].sales && pt.length + el.length < 2) parts = [];
    }
    parts = parts.filter((x) => x.value > 0);
    if (!parts.length && al.length) {
      const mixed = own.some((r) => r.model !== al[0].model);
      parts = [{ key: "a", value: al[0].sales, fill: mixed ? C.gd9 : C.gbf, label: fmtInt(al[0].sales), labelFill: C.ink,
        name: mixed ? `${al[0].model}, all models` : "Petrol", prov: `src:${al[0].source}` }];
    }
    const total = parts.reduce((a, x) => a + x.value, 0);
    const caseMonths = Math.max(...own.map((r) => r.months));
    const isPartial = p.months < caseMonths;
    if (isPartial && partial === "dashed") parts = parts.map((x) => ({ ...x, fill: x.fill === C.gbf ? C.lav2 : C.lav, dashed: true, labelFill: C.navy }));
    const tot = totals.find((r) => keyOf(r) === p.k);
    return { key: p.k.replace(/\W/g, "_"), label: periodLabel(p), shortLabel: String(p.year),
      year: p.year, period: p.period, months: p.months, parts, total,
      totalLabel: parts.length > 1 ? fmtInt(total) : "", totalClass: "lbl-ink",
      sub: tot ? `all models ${fmtInt(tot.sales)}` : null };
  });
}

function matchPeriod(text, g) {
  const s0 = String(text ?? "");
  return s0 === String(g.year) || s0 === `${g.period} ${g.year}` || (g.period === "Jan-Dec" && s0.startsWith(String(g.year) + " "));
}

/** "1,030 electric (Jan–Jun 2025) ÷ 4,867 petrol (Jan–Jun 2024)": the two figures of a case's keep rate. */
const caseFigures = (cse) => `${fmtInt(cse.electricSales)} electric (${esc(dash(cse.electricPeriod))}) ÷ ${fmtInt(cse.petrolSales)} petrol (${esc(dash(cse.petrolPeriod).replace(/\s*\((.*)\)$/, ": $1"))})`;

/** The yearly sales chart of a case (by its market), with the keep-rate bracket. */
function drawCaseChart(box, data, cse, { red = false, onlyFullYears = false, legend = null } = {}) {
  let groups = caseGroups(data, cse);
  if (onlyFullYears) groups = groups.filter((g) => g.period === "Jan-Dec");
  if (legend) {
    const names = [];
    for (const g of groups) for (const p of g.parts) if (!p.dashed && !names.some((n) => n[0] === p.name)) names.push([p.name, p.fill]);
    legend.innerHTML = names.map(([n, f]) => `<li><i style="background:${f}"></i>${esc(n)}</li>`).join("") +
      (groups.some((g) => g.parts.some((p) => p.dashed)) ? `<li><i style="background:${C.lav};outline:1px dashed ${C.navy};outline-offset:-1px"></i>Part of a year</li>` : "");
  }
  const w = widthOf(box, 720);
  const from = groups.find((g) => matchPeriod(cse.petrolPeriod, g)), to = groups.find((g) => matchPeriod(cse.electricPeriod, g));
  const nodes = stackedBars(groups, { w, h: w < 600 ? 300 : 360,
    bracket: from && to ? { from: from.key, to: to.key, text: `${fmtPct(cse.keepRate, 0)} kept`, red } : null });
  drawSvg(box.querySelector("svg"), w, w < 600 ? 300 : 360, nodes, `${cse.label}: sales by period.`);
}

function casePage(role, route) {
  return {
    head: (c) => {
      const cse = caseOf(c.data, role);
      const head = { high: "High case", low: "Low case", base: "Base case", warning: "Warning case" }[role];
      const msg = {
        high: `The highest keep rate we found: ${fmtPct(cse.keepRate, 0)} of petrol sales kept.`,
        low: `The lowest keep rate we found: ${fmtPct(cse.keepRate, 0)} of petrol sales kept.`,
        base: `The only case measured in ${cse.market}: ${fmtPct(cse.keepRate, 0)} of petrol sales kept. The middle of the estimate.`,
        warning: `Only ${fmtPct(cse.keepRate, 0)} was kept. Not in the range: a warning of how low it can go.`,
      }[role];
      return { eyebrow: "Comparison", title: `${head}: ${cse.label}`, msg };
    },
    mount(root, c) {
      const cse = caseOf(c.data, role);
      if (role === "base") return mountBase(root, c, cse);
      const isWarn = role === "warning";
      root.innerHTML = `
        <div class="kpis">
          <div class="kpi hero${isWarn ? " warn" : ""}" data-el="keep-rate"><div class="k">Keep rate</div><div class="v">${fmtPct(cse.keepRate, 1)}</div>
            <div class="s">${caseFigures(cse)}</div></div>
        </div>
        <section class="block" aria-labelledby="h-c">
          <div class="bhead"><h2 id="h-c">${role === "low" ? "Sales, first half of each year" : "Yearly sales"}</h2><span class="bnote">${esc(cse.market)}</span></div>
          <ul class="legend" data-v="legend"></ul>
          <div class="bbody" data-el="chart">${svgEl()}</div>
        </section>
        ${isWarn ? `<section class="block" aria-labelledby="h-ar"><div class="bhead"><h2 id="h-ar">After the petrol version came back</h2></div><div class="bbody" data-el="after-return">${svgEl()}</div></section>` : ""}`;
      return {
        update(c) {
          const k = c.comparison();
          drawCaseChart(q(root, '[data-el="chart"]'), c.data, cse, { red: isWarn, onlyFullYears: isWarn, legend: q(root, '[data-v="legend"]') });
          if (isWarn) {
            const wr = k.warning.find((x) => x.key === cse.key);
            const ar = wr && wr.afterReturn;
            const b2 = q(root, '[data-el="after-return"]');
            if (ar) {
              const w2 = widthOf(b2, 720);
              const rows = comparisonSeries(c.data).filter((r) => r.market === cse.market && r.fuel === "electric" && r.period === ar.period);
              const gs = rows.sort((a, b) => a.year - b.year).map((r) => ({ key: `y${r.year}`, label: periodLabel(r), parts: [{ key: "e", value: r.sales, fill: C.navy, label: fmtInt(r.sales), prov: `src:${r.source}` }], totalLabel: fmtInt(r.sales), totalClass: "lbl-ink" }));
              const nodes2 = stackedBars(gs, { w: Math.min(w2, 520), h: 260,
                bracket: gs.length === 2 ? { from: gs[0].key, to: gs[1].key, text: `${ar.change < 0 ? MINUS : "+"}${fmtPct(Math.abs(ar.change), 0)}`, red: true } : null });
              drawSvg(b2.querySelector("svg"), Math.min(w2, 520), 260, nodes2, "Electric sales before and after the petrol version came back.");
            }
          }
        },
      };
    },
    route,
  };
}

/**
 * The base case page: the keep rate in Japan (with a "?" on why it is the middle case), the
 * yearly sales in Japan behind it, and the reference case (worldwide) as supporting evidence:
 * its keep rate and its yearly sales. The reference block is hidden when there is no reference case.
 */
function mountBase(root, c, cse) {
  const ref = caseOf(c.data, "reference");
  root.innerHTML = `
    <div class="kpis">
      <div class="kpi hero" data-el="keep-rate"><div class="k"><span class="hgroup">Keep rate in ${esc(cse.market)}${helpBtn("base", "the base case")}</span></div><div class="v">${fmtPct(cse.keepRate, 1)}</div>
        <div class="s">${caseFigures(cse)}</div></div>
      ${ref ? `<div class="kpi" data-el="world-keep-rate"><div class="k"><span class="hgroup">${esc(ref.market)}, with petrol also still on sale${helpBtn("reference", "the supporting evidence")}</span></div><div class="v">${fmtPct(ref.keepRate, 1)}</div>
        <div class="s">${caseFigures(ref)}</div></div>` : ""}
    </div>
    <section class="block" aria-labelledby="h-jp" data-v="jpblock"><div class="bhead"><h2 id="h-jp">Yearly sales in ${esc(cse.market)}</h2><span class="bnote" data-v="jpnote"></span></div>
      <ul class="legend"><li><i style="background:${C.gbf}"></i>Petrol</li><li><i style="background:${C.navy}"></i>Electric</li></ul>
      <div class="bbody" data-el="chart">${svgEl()}</div></section>
    ${ref ? `<section class="block" aria-labelledby="h-ref"><div class="bhead"><h2 id="h-ref">Supporting evidence: yearly sales ${esc(String(ref.market).toLowerCase())}</h2><span class="bnote">${esc(ref.label)}</span></div>
      <ul class="legend" data-v="legend"></ul>
      <div class="bbody" data-el="world-chart">${svgEl()}</div></section>` : ""}`;
  return {
    update(c) {
      const jb = japanKeepRateBasis(c.data);
      const jpBlock = q(root, '[data-v="jpblock"]');
      jpBlock.hidden = !jb;
      if (jb) {
        swap(q(root, '[data-v="jpnote"]'), cse.label);
        const b3 = q(root, '[data-el="chart"]');
        const w3 = Math.min(widthOf(b3, 720), 520);
        const { nodes: n3, label: l3 } = japanNodes(jb, w3);
        drawSvg(b3.querySelector("svg"), w3, 300, n3, l3);
      }
      if (ref) drawCaseChart(q(root, '[data-el="world-chart"]'), c.data, ref, { legend: q(root, '[data-v="legend"]') });
    },
  };
}

/**
 * Yearly sales in Japan of the model behind the base case (no DOM): one stacked bar a
 * year, petrol in grey and electric in navy, and a bracket from the petrol-only year to the
 * electric year. Returns { nodes, label }.
 */
export function japanNodes(jb, w, h = 300) {
  const years = [...new Set(jb.rows.map((r) => r.year))].sort((a, b) => a - b);
  const groups = years.map((y) => {
    const pt = jb.rows.filter((r) => r.year === y && r.fuel === "petrol" && r.sales > 0);
    const el = jb.rows.filter((r) => r.year === y && r.fuel === "electric" && r.sales > 0);
    const parts = [
      ...pt.map((r, i) => ({ key: `p${i}`, value: r.sales, fill: C.gbf, label: fmtInt(r.sales), labelFill: C.ink, name: "Petrol", prov: `src:${r.source}` })),
      ...el.map((r, i) => ({ key: `e${i}`, value: r.sales, fill: C.navy, label: fmtInt(r.sales), name: "Electric", prov: `src:${r.source}` })),
    ];
    const total = parts.reduce((a, x) => a + x.value, 0);
    return { key: `y${y}`, label: String(y), year: y, parts, total, totalLabel: parts.length > 1 ? fmtInt(total) : "", totalClass: "lbl-ink" };
  });
  const nodes = stackedBars(groups, { w, h,
    bracket: { from: `y${jb.petrol.year}`, to: `y${jb.electric.year}`, text: `${fmtPct(jb.keepRate, 0)} kept` } });
  const label = `${jb.model}, Japan: ` + groups.map((g) => `${g.year} ${g.parts.map((p) => `${p.name.toLowerCase()} ${p.label}`).join(", ")}`).join("; ") + ".";
  return { nodes, label };
}

export const cmpLow = casePage("low", "comparison/low");
export const cmpBase = casePage("base", "comparison/base");
export const cmpHigh = casePage("high", "comparison/high");
export const cmpWarning = casePage("warning", "comparison/warning");

// ================================================================== After launch

export const cmpAfter = {
  head: (c) => {
    const a = c.comparison().afterLaunch;
    return { eyebrow: "Comparison", title: "After launch",
      msg: a ? `Electric sales a month in the high case changed by ${a.change < 0 ? MINUS : "+"}${fmtPct(Math.abs(a.change), 0)} from ${periodText(a.firstPeriod)} to ${periodText(a.secondPeriod)}.` : "" };
  },
  mount(root, c) {
    root.innerHTML = `
      <div class="kpis">
        <div class="kpi hero" data-v="chgkpi"><div class="k">Change in cars a month</div><div class="v" data-v="chg"></div><div class="s" data-v="chgs"></div></div>
      </div>
      <section class="block" aria-labelledby="h-al">
        <div class="bhead"><h2 id="h-al">Electric cars a month</h2><span class="bnote" data-v="mk"></span></div>
        <div class="bbody" data-el="chart">${svgEl()}</div>
      </section>`;
    return {
      update(c) {
        const k = c.comparison(), a = k.afterLaunch;
        const box = q(root, '[data-el="chart"]');
        if (!a) { box.innerHTML = `<p class="empty">No data for this view.</p>`; return; }
        q(root, '[data-v="chgkpi"]').dataset.prov = `src:${a.source}`;
        swap(q(root, '[data-v="chg"]'), `${a.change < 0 ? MINUS : "+"}${fmtPct(Math.abs(a.change), 0)}`);
        swap(q(root, '[data-v="chgs"]'), `${fmt1(a.perMonthFirst)} → ${fmt1(a.perMonthSecond)} cars a month`);
        const hc = caseOf(c.data, "high");
        swap(q(root, '[data-v="mk"]'), hc ? hc.label : "");
        const w = Math.min(widthOf(box, 720), 560);
        const gs = [
          { key: "a", label: periodText(a.firstPeriod), parts: [{ key: "v", value: a.perMonthFirst, fill: C.navy, label: fmtInt(a.perMonthFirst), prov: `src:${a.source}` }], totalLabel: "" },
          { key: "b", label: periodText(a.secondPeriod), parts: [{ key: "v", value: a.perMonthSecond, fill: C.mid, label: fmtInt(a.perMonthSecond), prov: `src:${a.source}` }], totalLabel: "" },
        ];
        const nodes = stackedBars(gs, { w, h: 300, bracket: { from: "a", to: "b", text: `${a.change < 0 ? MINUS : "+"}${fmtPct(Math.abs(a.change), 0)}` } });
        drawSvg(box.querySelector("svg"), w, 300, nodes, "Electric cars a month, two periods.");
      },
    };
  },
};



