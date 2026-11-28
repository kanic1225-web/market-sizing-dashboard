// SVG builder of the top-level Overview (virtual nodes for dom.drawSvg): one horizontal axis of
// cars a year on which every method that has a result is drawn. Top-down is one marker; the
// comparison method is its low-to-high range. No DOM access here; every number comes from the
// engine (computeOverviewRange).
import { s, textW } from "./dom.js";
import { fmtInt, niceTicks } from "./format.js";
import { t } from "./charts.js";

const PAD = 16;          // left and right padding of the plot
const AXIS = 66;         // y of the axis line
export const ONE_LINE_H = 140;

/**
 * The x scale. Straight from zero (the easiest to read), unless the methods differ so much
 * that the smaller one would shrink to a dot at zero: then a log scale.
 * points: the numbers drawn on the line; sizes: each method's largest value (the log scale is
 * used when the largest size is more than LOG_RATIO times the smallest).
 */
export const LOG_RATIO = 20;
export function oneLineScale(points, w, sizes = points) {
  const vals = points.filter((v) => Number.isFinite(v) && v > 0);
  const sz = sizes.filter((v) => Number.isFinite(v) && v > 0);
  const log = sz.length > 1 && Math.max(...sz) / Math.min(...sz) > LOG_RATIO;
  const x0 = PAD, x1 = Math.max(PAD + 40, w - PAD);
  let dom, ticks;
  if (log) {
    const a = Math.pow(10, Math.floor(Math.log10(Math.min(...vals))));
    let b = Math.pow(10, Math.ceil(Math.log10(Math.max(...vals))));
    if (b <= a) b = a * 10;
    dom = [a, b];
    ticks = [];
    for (let v = a; v <= b * 1.0001; v *= 10) {
      ticks.push(v);
      if (v * 2 < b) ticks.push(v * 2);
      if (v * 5 < b) ticks.push(v * 5);
    }
  } else {
    const max = vals.length ? Math.max(...vals) : 1000;
    ticks = niceTicks(max * 1.08, w < 520 ? 3 : 5);
    dom = [0, ticks[ticks.length - 1]];
  }
  const X = (v) => {
    const k = log
      ? (Math.log10(Math.max(v, dom[0])) - Math.log10(dom[0])) / (Math.log10(dom[1]) - Math.log10(dom[0]))
      : (v - dom[0]) / (dom[1] - dom[0]);
    return x0 + Math.max(0, Math.min(1, k)) * (x1 - x0);
  };
  return { log, dom, ticks, X, x0, x1 };
}

/** A label centred on x but kept inside the plot, on a white backing so grid lines never
 *  run through it. Returns [backing, text]. */
function placed(key, x, y, text, w, size, attrs) {
  const tw = textW(text, size, true);
  const cx = Math.max(tw / 2 + 6, Math.min(w - tw / 2 - 6, x));
  return [s("rect", { key: `${key}bg`, x: cx - tw / 2 - 5, y: y - size - 1, width: tw + 10, height: size + 7, class: "ov-lblbg" }),
    t(key, cx, y, text, { "text-anchor": "middle", ...attrs })];
}

/**
 * The one-line chart. lanes: computeOverviewRange().lanes. The top-down label sits above the
 * line and the comparison label below it, so the two never collide however close they are.
 * Returns { nodes, sc, label }.
 */
export function oneLineNodes(lanes, w) {
  const [td, cm] = lanes;
  const hasTd = td.status === "ok" && Number.isFinite(td.value);
  const hasCm = cm.status === "cars";
  const pts = [], sizes = [];
  if (hasTd) { pts.push(td.value); sizes.push(td.value); }
  if (hasCm) { pts.push(cm.low, cm.high); sizes.push(cm.high); if (cm.supplyCap) pts.push(cm.supplyCap); }
  const sc = oneLineScale(pts, w, sizes);
  const out = [];
  // grid, axis and ticks
  for (const v of sc.ticks) out.push(s("line", { key: `g${v}`, class: "gl", x1: sc.X(v), x2: sc.X(v), y1: 20, y2: AXIS + 34 }));
  out.push(s("line", { key: "axis", class: "ov-axis", x1: sc.x0, x2: sc.x1, y1: AXIS, y2: AXIS }));
  let lastR = -1e9;
  for (const v of sc.ticks) {
    const lab = fmtInt(v), tw = textW(lab, 12), x = sc.X(v);
    const anchor = x - tw / 2 < 0 ? "start" : x + tw / 2 > w ? "end" : "middle";
    const left = anchor === "start" ? x : anchor === "end" ? x - tw : x - tw / 2;
    const show = left >= lastR + 10;
    if (show) lastR = left + tw;
    out.push(s("line", { key: `k${v}`, class: "ax", x1: x, x2: x, y1: AXIS + 34, y2: AXIS + 39 }));
    out.push(t(`kt${v}`, x, AXIS + 54, show ? lab : "", { "text-anchor": anchor, class: "lbl-mut" }));
  }
  // comparison: low-to-high band on the line, label below
  if (hasCm) {
    const xl = sc.X(cm.low), xh = sc.X(cm.high);
    out.push(s("rect", { key: "cmband", x: xl, y: AXIS - 8, width: Math.max(3, xh - xl), height: 16, class: "ov-cmband", "data-prov": "cmp" }));
    out.push(s("rect", { key: "cml", x: xl - 1.25, y: AXIS - 11, width: 2.5, height: 22, class: "ov-cmend", "data-prov": "cmp" }));
    out.push(s("rect", { key: "cmh", x: xh - 1.25, y: AXIS - 11, width: 2.5, height: 22, class: "ov-cmend", "data-prov": "cmp" }));
    const txt = `Comparison: ${fmtInt(cm.low)} to ${fmtInt(cm.high)}${cm.capped && cm.capped.high ? " (supply cap)" : ""}`;
    out.push(...placed("cmt", (xl + xh) / 2, AXIS + 27, txt, w, 12.5, { class: "ov-lbl-cm", style: "font-size:12.5px" }));
  } else {
    out.push(s("rect", { key: "cmband", x: sc.x0, y: AXIS, width: 0, height: 0, class: "ov-cmband" }));
    out.push(s("rect", { key: "cml", x: sc.x0, y: AXIS, width: 0, height: 0, class: "ov-cmend" }));
    out.push(s("rect", { key: "cmh", x: sc.x0, y: AXIS, width: 0, height: 0, class: "ov-cmend" }));
    out.push(s("rect", { key: "cmtbg", x: 0, y: 0, width: 0, height: 0, class: "ov-lblbg" }), t("cmt", 0, 0, "", {}));
  }
  // top-down: one marker on the line, label above
  if (hasTd) {
    const x = sc.X(td.value);
    out.push(s("line", { key: "tdstem", class: "ov-stem", x1: x, x2: x, y1: 34, y2: AXIS - 9 }));
    out.push(s("circle", { key: "tdm", cx: x, cy: AXIS, r: 7.5, class: "ov-tdmark", "data-prov": "cars" }));
    out.push(...placed("tdt", x, 26, `Top-down: ${fmtInt(td.value)}`, w, 13, { class: "lbl-strong", style: "font-size:13px" }));
  } else {
    out.push(s("line", { key: "tdstem", class: "ov-stem", x1: sc.x0, x2: sc.x0, y1: AXIS, y2: AXIS }));
    out.push(s("circle", { key: "tdm", cx: sc.x0, cy: AXIS, r: 0, class: "ov-tdmark" }));
    out.push(s("rect", { key: "tdtbg", x: 0, y: 0, width: 0, height: 0, class: "ov-lblbg" }), t("tdt", 0, 0, "", {}));
  }
  const parts = [];
  if (hasTd) parts.push(`top-down ${fmtInt(td.value)}`);
  if (hasCm) parts.push(`comparison ${fmtInt(cm.low)} to ${fmtInt(cm.high)}`);
  const label = `Cars a year on one axis${parts.length ? ": " + parts.join("; ") : ""}.`;
  return { nodes: out, sc, label };
}
