// Comparison pages: Overview (keep-rate range and result), one page per case, After launch.
import { comparisonSeries, startingNumber } from "./engine.js";
import { esc, swap, s, drawSvg, widthOf, textW } from "./dom.js";
import { fmtInt, fmtPct, fmt1, MINUS } from "./format.js";
import { C, t, stackedBars } from "./charts.js";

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

// ================================================================== Overview

export const cmpOverview = {
  head: (c) => {
    const k = c.comparison();
    return { eyebrow: "Comparison · Expected to buy (SOM)", title: "How many petrol buyers switch",
      msg: `Similar models kept ${fmtPct(k.range.low, 0)} to ${fmtPct(k.range.high, 0)} of their petrol sales after going electric.` };
  },
  mount(root) {
    root.innerHTML = `
      <div class="kpis">
        <div class="kpi hero" data-el="result"><div class="k" data-v="rk"></div><div class="v"><span data-v="rv"></span><small data-v="ru"></small></div><div class="s" data-v="rs"></div></div>
        <div class="kpi" data-v="krkpi"><div class="k">Keep rate, low to high</div><div class="v" data-v="kr"></div><div class="s" data-v="krs"></div></div>
      </div>
      <section class="block" aria-labelledby="h-range">
        <div class="bhead"><h2 id="h-range">Keep-rate range</h2><span class="bnote">Electric sales after the switch ÷ petrol sales before</span></div>
        <div class="bbody" data-el="keep-range">${svgEl()}</div>
      </section>
      <section class="block" aria-labelledby="h-start" data-v="startblock">
        <div class="bhead"><h2 id="h-start">Where the starting number comes from</h2></div>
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
        if (k.cars) {
          swap(q(root, '[data-v="rk"]'), "Electric cars a year in Japan");
          swap(q(root, '[data-v="rv"]'), `${fmtInt(k.cars.perYear.low)} to ${fmtInt(k.cars.perYear.high)}`);
          swap(q(root, '[data-v="ru"]'), "");
          const capped = k.cars.capped.low || k.cars.capped.high;
          swap(q(root, '[data-v="rs"]'), `${fmtInt(k.cars.petrolSalesPerYear)} petrol cars a year × keep rate, that is ${fmtInt(k.per100.perYear.low)} to ${fmtInt(k.per100.perYear.high)} per 100${capped ? `; held to the supply cap of ${fmtInt(k.cars.supplyCapPerYear)}` : ""}`);
        } else {
          swap(q(root, '[data-v="rk"]'), "Electric cars a year, per 100 petrol cars sold a year");
          swap(q(root, '[data-v="rv"]'), `${fmtInt(k.per100.perYear.low)} to ${fmtInt(k.per100.perYear.high)}`);
          swap(q(root, '[data-v="ru"]'), "");
          swap(q(root, '[data-v="rs"]'), "Waiting for the petrol model's yearly sales in Japan.");
        }
        q(root, '[data-v="krkpi"]').dataset.prov = `src:${[...new Set(k.cases.filter((x) => x.setsRange).map((x) => x.source))].join(",")}`;
        swap(q(root, '[data-v="kr"]'), `${fmtPct(k.range.low, 0)} to ${fmtPct(k.range.high, 0)}`);
        swap(q(root, '[data-v="krs"]'), k.high.adjustedForJapan ? "high case adjusted for Japan" : `${k.low.label} to ${k.high.label}`);
        drawRange(q(root, '[data-el="keep-range"]'), k);
        const st = startingNumber(c.data);
        const sb = q(root, '[data-v="startblock"]');
        sb.hidden = !st || st.value === null;
        if (!sb.hidden) {
          const yrs = st.years ? `${st.years[0]} to ${st.years[1]}` : "";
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

function drawRange(box, k) {
  const svg = box.querySelector("svg");
  const w = widthOf(box, 720);
  const m = { l: 12, r: 12 };
  const iw = w - m.l - m.r;
  const X = (v) => m.l + Math.max(0, Math.min(1, v)) * iw;
  const srcOf = (key) => k.cases.find((c) => c.key === key)?.source ?? "";
  const pins = [];
  for (const wc of k.warning) pins.push({ key: `w-${wc.key}`, prov: `src:${srcOf(wc.key)}`, v: wc.keepRate, color: C.red, label: `${wc.label}: ${fmtPct(wc.keepRate, 0)}`, note: "warning, not in the range", cls: "lbl-red" });
  pins.push({ key: "low", prov: `src:${srcOf(k.low.key)}`, v: k.low.keepRate, color: C.mid, label: `${k.low.label}: ${fmtPct(k.low.keepRate, 0)}`, note: "low case", cls: "lbl-strong" });
  if (k.high.adjustedForJapan) {
    pins.push({ key: "high0", prov: `src:${srcOf(k.high.key)}`, v: k.high.keepRateUnadjusted, color: C.gbf, label: `${k.high.label}: ${fmtPct(k.high.keepRateUnadjusted, 0)}`, note: "before the Japan adjustment", cls: "lbl-mut" });
    pins.push({ key: "high", prov: `src:${srcOf(k.high.key)},${k.adjust ? srcOf(k.adjust.key) : ""}`, v: k.high.keepRate, color: C.navy, label: `High case for Japan: ${fmtPct(k.high.keepRate, 0)}`, note: "high case", cls: "lbl-strong" });
  } else {
    pins.push({ key: "high", prov: `src:${srcOf(k.high.key)}`, v: k.high.keepRate, color: C.navy, label: `${k.high.label}: ${fmtPct(k.high.keepRate, 0)}`, note: "high case", cls: "lbl-strong" });
  }
  pins.sort((a, b) => a.v - b.v);
  // label rows: 0 = above the axis, 1, 2 = below; a label goes to the first row where it fits
  const ends = [];
  for (const p of pins) {
    const lw = Math.max(textW(p.label, 12.5, true), textW(p.note, 11.5)) + 4;
    const lx = Math.max(0, Math.min(w - lw, X(p.v) - lw / 2));
    let row = 0;
    while (ends[row] !== undefined && lx < ends[row] + 12) row++;
    ends[row] = lx + lw;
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
    "data-prov": `src:${[srcOf(k.low.key), srcOf(k.high.key), ...(k.high.adjustedForJapan && k.adjust ? [srcOf(k.adjust.key)] : [])].join(",")}` }));
  for (const p of pins) {
    const x = X(p.v);
    const ty = p.row === 0 ? above - 16 : below(p.row);
    out.push(s("rect", { key: `p-${p.key}`, x: x - 3, y: y - 16, width: 6, height: 32, fill: p.color, "data-prov": p.prov }));
    if (p.row > 0) out.push(s("line", { key: `pc-${p.key}`, x1: x, x2: x, y1: y + 16, y2: ty - 13, stroke: p.color, "stroke-width": 1 }));
    else out.push(s("line", { key: `pc-${p.key}`, x1: x, x2: x, y1: ty + 18, y2: y - 16, stroke: p.color, "stroke-width": 1 }));
    out.push(t(`pl-${p.key}`, p.lx + p.lw / 2, ty, p.label, { "text-anchor": "middle", class: p.cls, style: "font-size:12.5px" }));
    out.push(t(`pn-${p.key}`, p.lx + p.lw / 2, ty + 14, p.note, { "text-anchor": "middle", class: "lbl-mut", style: "font-size:11.5px" }));
  }
  drawSvg(svg, w, H, out, `Keep rates from ${fmtPct(k.range.low, 0)} to ${fmtPct(k.range.high, 0)}.`);
}

/** The yearly sales behind the starting number: used years in navy, others greyed with their
 *  reason, and the average as a dashed line over the used years. */
function drawStart(box, st) {
  const svg = box.querySelector("svg");
  const w = Math.min(widthOf(box, 560), 560);
  const H = 200, m = { l: 4, r: 4, t: 8, b: 44 };
  const n = st.rows.length;
  const max = Math.max(...st.rows.map((r) => r.sales), st.value) * 1.12;
  const ih = H - m.t - m.b, iw = w - m.l - m.r;
  const colW = iw / n, bw = Math.min(colW * 0.56, 64);
  const cx = (i) => m.l + colW * i + colW / 2;
  const Y = (v) => m.t + ih - v / max * ih;
  const out = [s("line", { key: "ax", class: "ax", x1: m.l, x2: w - m.r, y1: m.t + ih, y2: m.t + ih })];
  st.rows.forEach((r, i) => {
    const x = cx(i) - bw / 2, y = Y(r.sales);
    out.push(s("rect", { key: `b${r.year}`, x, y, width: bw, height: m.t + ih - y, fill: r.used ? C.navy : C.gd9, "data-prov": `src:${r.source}` }));
    // the value inside the foot of the bar, so the average line (near the tops) never runs through it
    out.push(t(`v${r.year}`, cx(i), m.t + ih - 9, fmtInt(r.sales), { "text-anchor": "middle", class: r.used ? "lbl-white" : "lbl-ink", style: "font-size:12px;font-weight:700" }));
    out.push(t(`y${r.year}`, cx(i), m.t + ih + 17, String(r.year), { "text-anchor": "middle", class: r.used ? "lbl-ink" : "lbl-mut" }));
    out.push(t(`n${r.year}`, cx(i), m.t + ih + 32, r.used ? "" : `not used: ${r.note.toLowerCase() || "left out"}`, { "text-anchor": "middle", class: "lbl-mut", style: "font-size:11px" }));
  });
  // the average over the used years
  const used = st.rows.map((r, i) => (r.used ? i : -1)).filter((i) => i >= 0);
  if (used.length) {
    const x0 = cx(used[0]) - colW / 2 + 4, x1 = cx(used[used.length - 1]) + colW / 2 - 4, y = Y(st.value);
    // on top of the bars, with a white edge so it shows on navy too
    out.push(s("line", { key: "avgh", x1: x0, x2: x1, y1: y, y2: y, stroke: "#fff", "stroke-width": 4 }));
    out.push(s("line", { key: "avg", x1: x0, x2: x1, y1: y, y2: y, stroke: C.mid, "stroke-width": 2, "stroke-dasharray": "6 4" }));
  }
  drawSvg(svg, w, H, out, `Yearly sales in Japan of the petrol model it replaces; average ${fmtInt(st.value)} a year.`);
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

function casePage(role, route) {
  return {
    head: (c) => {
      const cse = caseOf(c.data, role);
      const head = { high: "High case", low: "Low case", adjust: "Japan adjustment", warning: "Warning case" }[role];
      const msg = {
        high: `The highest keep rate we found: ${fmtPct(cse.keepRate, 0)} of petrol sales kept.`,
        low: `The lowest keep rate we found: ${fmtPct(cse.keepRate, 0)} of petrol sales kept.`,
        adjust: `Worldwide, ${fmtPct(cse.keepRate, 0)} was kept. Used only to adjust the high case for Japan.`,
        warning: `Only ${fmtPct(cse.keepRate, 0)} was kept. Not in the range: a warning of how low it can go.`,
      }[role];
      return { eyebrow: "Comparison", title: `${head}: ${cse.label}`, msg };
    },
    mount(root, c) {
      const cse = caseOf(c.data, role);
      const isWarn = role === "warning";
      root.innerHTML = `
        <div class="kpis">
          <div class="kpi hero${isWarn ? " warn" : ""}" data-el="keep-rate"><div class="k">Keep rate</div><div class="v">${fmtPct(cse.keepRate, 1)}</div>
            <div class="s">${fmtInt(cse.electricSales)} electric (${esc(dash(cse.electricPeriod))}) ÷ ${fmtInt(cse.petrolSales)} petrol (${esc(dash(cse.petrolPeriod).replace(/\s*\((.*)\)$/, ": $1"))})</div></div>
          ${role === "adjust" ? `<div class="kpi"><div class="k">High case for Japan</div><div class="v" data-v="adj"></div><div class="s" data-v="adjs"></div></div>` : ""}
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
          if (role === "adjust") {
            swap(q(root, '[data-v="adj"]'), k.high.adjustedForJapan ? fmtPct(k.high.keepRate, 1) : "–");
            swap(q(root, '[data-v="adjs"]'), k.high.adjustedForJapan
              ? `${fmtPct(k.high.keepRateUnadjusted, 1)} × ${fmtPct(k.japanKeepRate, 1)} ÷ ${fmtPct(cse.keepRate, 1)}`
              : "Not adjusted: the keep rate in Japan is not known yet.");
          }
          let groups = caseGroups(c.data, cse);
          if (isWarn) groups = groups.filter((g) => g.period === "Jan-Dec");
          const names = [];
          for (const g of groups) for (const p of g.parts) if (!p.dashed && !names.some((n) => n[0] === p.name)) names.push([p.name, p.fill]);
          q(root, '[data-v="legend"]').innerHTML = names.map(([n, f]) => `<li><i style="background:${f}"></i>${esc(n)}</li>`).join("") +
            (groups.some((g) => g.parts.some((p) => p.dashed)) ? `<li><i style="background:${C.lav};outline:1px dashed ${C.navy};outline-offset:-1px"></i>Part of a year</li>` : "");
          const box = q(root, '[data-el="chart"]');
          const w = widthOf(box, 720);
          const from = groups.find((g) => matchPeriod(cse.petrolPeriod, g)), to = groups.find((g) => matchPeriod(cse.electricPeriod, g));
          const nodes = stackedBars(groups, { w, h: w < 600 ? 300 : 360,
            bracket: from && to ? { from: from.key, to: to.key, text: `${fmtPct(cse.keepRate, 0)} kept`, red: isWarn } : null });
          drawSvg(box.querySelector("svg"), w, w < 600 ? 300 : 360, nodes, `${cse.label}: sales by period.`);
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

export const cmpHigh = casePage("high", "comparison/high");
export const cmpLow = casePage("low", "comparison/low");
export const cmpAdjust = casePage("adjust", "comparison/adjust");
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



