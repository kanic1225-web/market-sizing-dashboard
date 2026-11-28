// SVG chart builders (virtual nodes for dom.patch). Style follows the approved slide charts:
// navy and mid-blue bars, grey for losses and petrol, lavender for "not counted", thin
// axes, numbers on the bars.
import { s, textW } from "./dom.js";

export const C = {
  navy: "#002060", mid: "#4F63A8", lav: "#D9D9EB", lav2: "#F1F1F7", ink: "#262626",
  g59: "#595959", g7f: "#7F7F7F", gbf: "#BFBFBF", gd9: "#D9D9D9", ge3: "#E3E3E3", red: "#C00000",
};

/** Text node positioned with a transform (so it can move smoothly). */
export function t(key, x, y, text, attrs = {}) {
  return s("text", { key, tx: x, ty: y, x: 0, y: 0, ...attrs }, text === null ? null : String(text));
}

/** A white chip behind a label. */
export function chip(key, x, y, w, h) {
  return s("rect", { key, x, y, width: w, height: h, class: "chip" });
}

/**
 * Line chart. opts: { w, h, xDomain:[a,b], yDomain:[0,1], series:[{ key, points:[[x,y]], cls,
 * area }], xTicks:[...], xFmt, yTicks, yFmt, marker:{ x, y, label }, dots:[{x,y,key}] }
 */
export function lineChart(o) {
  const m = { l: 44, r: 16, t: 34, b: 30, ...(o.margin || {}) };
  const iw = o.w - m.l - m.r, ih = o.h - m.t - m.b;
  const [x0, x1] = o.xDomain, [y0, y1] = o.yDomain;
  const X = (v) => m.l + (Math.max(x0, Math.min(x1, v)) - x0) / (x1 - x0) * iw;
  const Y = (v) => m.t + (1 - (v - y0) / (y1 - y0)) * ih;
  const out = [];
  for (const v of o.yTicks) {
    out.push(s("line", { key: `gy${v}`, class: "gl", x1: m.l, x2: o.w - m.r, y1: Y(v), y2: Y(v) }));
    out.push(t(`ty${v}`, m.l - 8, Y(v) + 4, o.yFmt(v), { "text-anchor": "end" }));
  }
  out.push(s("line", { key: "ax", class: "ax", x1: m.l, x2: o.w - m.r, y1: Y(y0), y2: Y(y0) }));
  let lastR = -1e9;
  for (const v of o.xTicks) {
    const lab = o.xFmt(v), tw = textW(lab, 12);
    const anchor = X(v) < m.l + 10 ? "start" : X(v) > o.w - m.r - 10 ? "end" : "middle";
    const left = anchor === "start" ? X(v) : anchor === "end" ? X(v) - tw : X(v) - tw / 2;
    if (left < lastR + 8) continue;               // too close to the label before: leave it out
    lastR = left + tw;
    out.push(s("line", { key: `tk${v}`, class: "ax", x1: X(v), x2: X(v), y1: Y(y0), y2: Y(y0) + 4 }));
    out.push(t(`tx${v}`, X(v), Y(y0) + 18, lab, { "text-anchor": anchor }));
  }
  const lines = [];
  for (const se of o.series) {
    const pts = se.points.filter((p) => p[1] !== null && p[1] !== undefined);
    if (!pts.length) continue;
    const d = pts.map((p, i) => `${i ? "L" : "M"}${X(p[0]).toFixed(1)} ${Y(p[1]).toFixed(1)}`).join("");
    if (se.area) {
      const a = `M${X(pts[0][0]).toFixed(1)} ${Y(y0).toFixed(1)}` + pts.map((p) => `L${X(p[0]).toFixed(1)} ${Y(p[1]).toFixed(1)}`).join("") +
        `L${X(pts[pts.length - 1][0]).toFixed(1)} ${Y(y0).toFixed(1)}Z`;
      out.push(s("path", { key: `a-${se.key}`, class: "area", d: a, morph: true }));
    }
    lines.push(s("path", { key: `l-${se.key}`, class: se.cls || "line", d, morph: true }));
  }
  out.push(...lines);
  for (const dt of o.dots || []) {
    out.push(s("circle", { key: `d-${dt.key}`, cx: X(dt.x), cy: Y(dt.y), r: dt.r ?? 3, fill: dt.fill ?? C.navy, stroke: "#fff", "stroke-width": 1.5 }));
  }
  if (o.marker) {
    const mk = o.marker, mx = X(mk.x);
    out.push(s("line", { key: "mk", class: "marker", x1: mx, x2: mx, y1: Y(y0), y2: m.t - 8 }));
    if (mk.y !== null && mk.y !== undefined) out.push(s("circle", { key: "mkd", class: "dot", cx: mx, cy: Y(mk.y), r: 5 }));
    const lw = textW(mk.label, 12.5, true) + 16;
    const lx = Math.max(2, Math.min(o.w - lw - 2, mx - lw / 2));
    out.push(chip("mkc", lx, m.t - 32, lw, 22));
    out.push(t("mkt", lx + lw / 2, m.t - 17, mk.label, { "text-anchor": "middle", class: "lbl-strong", style: "font-size:12.5px" }));
  }
  return { nodes: out, X, Y, m };
}

/**
 * Vertical bar chart of stacked parts. groups: [{ key, label, sub, parts:[{ key, value, fill,
 * label, dashed, labelFill, prov }], total, totalLabel }] (prov: the part's source spec). opts: { w, h, max, bracket:{ from, to,
 * text, red } }. Labels under the bars are drawn in SVG (short labels only).
 */
export function stackedBars(groups, o) {
  const m = { l: 8, r: 8, t: o.bracket ? 56 : 30, b: groups.some((g) => g.sub) ? 46 : 30 };
  const iw = o.w - m.l - m.r, ih = o.h - m.t - m.b;
  const n = groups.length;
  const colW = iw / n, bw = Math.min(colW * 0.62, 118);
  const max = o.max ?? Math.max(1, ...groups.map((g) => g.parts.reduce((a, p) => a + p.value, 0)));
  const Y = (v) => m.t + ih - v / max * ih;
  const out = [];
  const cx = (i) => m.l + colW * i + colW / 2;
  out.push(s("line", { key: "ax", class: "ax", x1: m.l, x2: o.w - m.r, y1: m.t + ih, y2: m.t + ih }));
  groups.forEach((g, i) => {
    let acc = 0;
    const x = cx(i) - bw / 2;
    let inner = 0;
    g.parts.forEach((p) => {
      const y1 = Y(acc + p.value), y0 = Y(acc);
      const hgt = Math.max(0, y0 - y1);
      out.push(s("rect", { key: `b-${g.key}-${p.key}`, x, y: y1, width: bw, height: hgt, fill: p.fill, "data-prov": p.prov ?? null,
        stroke: p.dashed ? C.navy : null, "stroke-dasharray": p.dashed ? "4 3" : null, "stroke-width": p.dashed ? 1.2 : null }));
      if (p.label && hgt >= 20 && textW(p.label, 12.5, true) < bw - 6) {
        inner++;
        out.push(t(`bl-${g.key}-${p.key}`, cx(i), y1 + hgt / 2 + 4.5, p.label, { "text-anchor": "middle",
          style: `font-size:12.5px;font-weight:700;fill:${p.labelFill ?? "#fff"}` }));
      }
      acc += p.value;
    });
    // a single bar too short for its number gets the number on top
    const top = g.totalLabel || (g.parts.length === 1 && !inner ? g.parts[0].label : "");
    if (top) out.push(t(`tl-${g.key}`, cx(i), Y(acc) - 8, top, { "text-anchor": "middle", class: g.totalClass ?? "lbl-strong" }));
    g._top = top ? Y(acc) - 22 : Y(acc);
    out.push(t(`xl-${g.key}`, cx(i), m.t + ih + 19, textW(g.label, 12.5) <= colW - 2 ? g.label : (g.shortLabel ?? g.label), { "text-anchor": "middle", class: "lbl-ink", style: "font-size:12.5px" }));
    if (g.sub && textW(g.sub, 11.5) <= colW - 6) out.push(t(`xs-${g.key}`, cx(i), m.t + ih + 36, g.sub, { "text-anchor": "middle", class: "lbl-mut", style: "font-size:11.5px" }));
  });
  if (o.bracket) {
    const b = o.bracket;
    const ia = groups.findIndex((g) => g.key === b.from), ib = groups.findIndex((g) => g.key === b.to);
    if (ia >= 0 && ib >= 0) {
      const xa = cx(ia), xb = cx(ib), yb = 18;
      const tw = textW(b.text, 14, true) + 18;
      const mid = (xa + xb) / 2;
      const cls = b.red ? "bracket red" : "bracket";
      out.push(s("path", { key: "br", class: cls, d: `M${xa} ${groups[ia]._top - 8}V${yb}H${mid - tw / 2}M${mid + tw / 2} ${yb}H${xb}V${groups[ib]._top - 8}` }));
      out.push(t("brt", mid, yb + 5, b.text, { "text-anchor": "middle", class: b.red ? "lbl-red" : "lbl-strong", style: "font-size:14px" }));
    }
  }
  return out;
}


