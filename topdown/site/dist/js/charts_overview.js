// SVG builder of the top-level Overview (virtual nodes for dom.drawSvg): the market as nested
// circles. TAM is the big circle, SAM sits inside it, SOM inside that; every circle touches the
// same bottom point. A circle's AREA is its households at true scale (radius = R x sqrt(share of
// TAM)), so no inset is needed. SOM is three nested circles: the likely high end lightest, the
// base case inside it, the likely low end darkest inside that (the low and high cases when there
// is no likely range). A level with no count yet (SAM today) is a dashed, empty circle that is
// not to scale. Wide layout: thin leader lines join each circle's edge to its row in the list.
// No DOM access here; every number comes from the engine (computeMarketLevels).
import { s, textW } from "./dom.js";
import { fmtHH } from "./format.js";
import { t } from "./charts.js";

export const WIDE_MIN = 560;   // the block's width (px) from which the list sits beside the circles
export const D_MAX = 340;      // the largest TAM diameter (px)
export const DIA_PAD = 4;      // room around the TAM circle inside its box
const SAM_GUESS = 0.5;         // the placeholder SAM sits halfway between SOM's outer circle and TAM

const known = (v) => typeof v === "number" && Number.isFinite(v);

/** Layout by the block's width: { wide, D } (D: the TAM diameter in px). */
export function circleLayout(w) {
  const wide = w >= WIDE_MIN;
  const D = wide ? Math.min(D_MAX, Math.max(200, Math.round(w * 0.4))) : Math.max(120, Math.min(D_MAX, Math.round(w - 24)));
  return { wide, D };
}

/**
 * SOM's outer and inner households as drawn: the likely range when there is one, else the low
 * and high cases. -> { low, high, likely } or null when SOM is not known.
 */
export function somEnds(som) {
  if (som.status !== "ok") return null;
  const lk = som.likely && som.likely.households;
  if (lk && known(lk.low) && known(lk.high)) return { low: lk.low, high: lk.high, likely: true };
  if (known(som.households.low) && known(som.households.high)) return { low: som.households.low, high: som.households.high, likely: false };
  return null;
}

/**
 * The radii (px) for a TAM radius R: { tam, sam, samToScale, somHi, somBase, somLo } (null = no circle).
 * Area to scale: radius = R x sqrt(households / TAM households). SOM's outer and inner circles are
 * the likely high and low ends (somEnds). SAM without a count gets a placeholder radius
 * (samToScale false) between SOM's outer circle (or the centre) and TAM.
 */
export function circleRadii(m, R) {
  const [tam, sam, som] = m.levels;
  const full = tam.households.value;
  const r = (v) => (full > 0 ? R * Math.sqrt(Math.max(0, v) / full) : 0);
  const ends = somEnds(som);
  const hasSom = ends !== null;
  const somHi = hasSom ? r(ends.high) : null, somLo = hasSom ? r(ends.low) : null;
  const somBase = hasSom && known(som.households.base) ? r(som.households.base) : null;
  const samToScale = known(sam.households.value);
  const samR = samToScale ? r(sam.households.value) : (somHi ?? 0) + (R - (somHi ?? 0)) * SAM_GUESS;
  return { tam: R, sam: samR, samToScale, somHi, somBase, somLo };
}

/** The point on a circle's edge nearest to a point (where a leader line ends). */
function edgeToward(cx, cy, r, p) {
  const dx = p.x - cx, dy = p.y - cy, d = Math.hypot(dx, dy) || 1;
  return { x: cx + dx / d * r, y: cy + dy / d * r };
}

/**
 * The circles. m: computeMarketLevels(). g: { cx, bottom, R, wide, anchors } in svg pixels: cx
 * and bottom are the shared centre line and bottom point, R the TAM radius; anchors (wide layout
 * only) = { tam, sam, som: { x, y } } where each row's leader line ends. A leader line starts on
 * its circle's edge (SOM: the outermost circle, the likely high end) and is drawn only when that
 * circle is drawn.
 * Returns { nodes, label, radii }.
 */
export function circleNodes(m, g) {
  const [tam, sam, som] = m.levels;
  const radii = circleRadii(m, g.R);
  const cy = (r) => g.bottom - r;
  const circle = (key, cls, r, extra = {}) => s("circle", { key, class: `fn-c ${cls}`, cx: g.cx, cy: cy(r), r, ...extra });
  const out = [];

  out.push(circle("tam", "fn-c-tam", radii.tam, { "data-prov": "funnel:end" }));
  out.push(radii.samToScale ? circle("sam", "fn-c-sam", radii.sam) : circle("samzone", "fn-c-zone", radii.sam));
  if (radii.somHi !== null) {
    out.push(circle("somhi", "fn-c-somhi", radii.somHi, { "data-prov": "som" }));
    if (radii.somBase !== null) out.push(circle("sombase", "fn-c-sombase", radii.somBase, { "data-prov": "som" }));
    out.push(circle("somlo", "fn-c-somlo", radii.somLo, { "data-prov": "som" }));
  }

  // leader lines from each drawn circle's edge to its row (wide layout only)
  if (g.wide && g.anchors) {
    const lead = (key, r) => {
      const a = g.anchors[key];
      if (!a || r === null) return;
      const e = edgeToward(g.cx, cy(r), r, a);
      out.push(s("path", { key: `lead-${key}`, class: "fn-lead", d: `M${e.x} ${e.y}L${a.x} ${a.y}`, morph: true }));
      out.push(s("circle", { key: `dot-${key}`, class: "fn-lead-dot", cx: e.x, cy: e.y, r: 2.5 }));
    };
    lead("tam", radii.tam);
    lead("sam", radii.sam);
    lead("som", radii.somHi);
  }

  const parts = [`could buy ${fmtHH(tam.households.value)}`, radii.samToScale ? `we target ${fmtHH(sam.households.value)}` : "we target: not counted yet"];
  const ends = somEnds(som);
  if (radii.somHi !== null) {
    parts.push(`expected to buy ${radii.somBase !== null ? `about ${fmtHH(som.households.base)}, ` : ""}${ends.likely ? "likely " : ""}${fmtHH(ends.low)} to ${fmtHH(ends.high)}`);
  }
  const label = `Market size in households, circle areas to scale: ${parts.join("; ")}.`;
  return { nodes: out, label, radii };
}

// ------------------------------------------------------------------ Bottom-up: where SAM must land

export const LAND_H = 100;

/**
 * Where the bottom-up count must land, on one line of households from 0 to TAM at true scale:
 * between the SOM likely high end and TAM (computeMarketLevels().levels[1].bounds; opts.likely =
 * the bound is the likely high end, false = the high case, when there is no likely range). The zone is dashed
 * and empty, like SAM on the Overview. TAM is labelled above the line at its end, SOM below at its
 * start, so the two labels never meet. Without SOM (no years or no petrol sales) the zone starts
 * at 0. Returns { nodes, label }.
 */
export function landNodes(bounds, w, { likely = false } = {}) {
  const x0 = 2, x1 = Math.max(x0 + 40, w - 2), Y = 50;
  const hi = bounds.high, lo = known(bounds.low) ? bounds.low : null;
  const X = (v) => x0 + (hi > 0 ? Math.max(0, Math.min(v, hi)) / hi : 0) * (x1 - x0);
  const xl = lo === null ? X(0) : X(lo), xh = X(hi);
  const out = [];
  out.push(s("line", { key: "axis", class: "ax", x1: x0, x2: x1, y1: Y, y2: Y }));
  out.push(s("rect", { key: "zone", class: "fn-zone", x: xl, y: Y - 11, width: Math.max(0, xh - xl), height: 22 }));
  out.push(s("rect", { key: "tamk", class: "fn-tam", x: xh - 1.5, y: Y - 17, width: 3, height: 34, "data-prov": "funnel:end" }));
  out.push(t("tamt", xh, Y - 24, `Could buy (TAM): ${fmtHH(hi)}`, { "text-anchor": "end", class: "lbl-strong", style: "font-size:12.5px", "data-prov": "funnel:end" }));
  if (lo !== null) {
    out.push(s("rect", { key: "somk", class: "fn-som-lo", x: xl - 1.5, y: Y - 17, width: 3, height: 34, "data-prov": "som" }));
    const txt = `Expected to buy (SOM), ${likely ? "likely high end" : "high case"}: ${fmtHH(lo)}`;
    out.push(t("somt", Math.max(0, Math.min(xl, w - textW(txt, 12.5, true) - 2)), Y + 36, txt, { "text-anchor": "start", class: "lbl-ink", style: "font-size:12.5px;font-weight:700", "data-prov": "som" }));
  }
  const label = lo === null ? `The count must land below about ${fmtHH(hi)} households.`
    : `The count must land between about ${fmtHH(lo)} and ${fmtHH(hi)} households.`;
  return { nodes: out, label };
}
