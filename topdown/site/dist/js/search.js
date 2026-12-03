// Search of the sidebar: pages, every registered element, the funnel steps, the filters, the
// sources and the Limits rows, all from data the page already has. No DOM code (the Node tests
// import it). The query never leaves this module: nothing is stored or sent.
import { PAGES, ELEMENTS, ASSUMPTION_ELEMENTS, PANEL_ELEMENTS, pageOf, targetExists } from "./registry.js";

/** What a result is, shown next to it. */
export const KIND_LABEL = { page: "page", chart: "chart", number: "number", step: "step", filter: "filter",
  source: "source", limit: "limit" };
// pages and sections rank above body text
const KIND_BOOST = { page: 6, step: 3, filter: 3, chart: 2.5, number: 2, limit: 1, source: 0.5 };
const CHART = /chart|graph|histogram|curve|map|waterfall|range|reach|figures|split|equation|branches|by-age/;

/** The kind of an element key. */
export function elementKind(key) {
  if (key.startsWith("filter-")) return "filter";
  if (key.startsWith("step-") || key === "all-households") return "step";
  return CHART.test(key) ? "chart" : "number";
}

/** "Top-down > Parking" for a route. */
export function placeOf(route) {
  const p = pageOf(route);
  if (!p) return "";
  return p.group && p.groupTitle !== p.title ? `${p.groupTitle} > ${p.title}` : p.title;
}

const cap = (t) => (t ? t.charAt(0).toUpperCase() + t.slice(1) : t);

/**
 * Everything that can be found: [{ id, kind, title, where, text, route, element, words }].
 * words: a page's extra search words (registry NAV), weighed almost like its title.
 * element is null for a page. Call after registry.registerSteps(data).
 */
export function buildIndex(data) {
  const out = [];
  const add = (o) => out.push({ id: `${o.kind}:${o.route}#${o.element ?? ""}`, text: "", element: null, ...o });
  const caseLabel = (role) => data.comparison?.cases?.find((x) => x.role === role)?.label ?? "";
  for (const p of PAGES) {
    const step = p.step ? data.stepRates?.[p.step] : null;
    add({ kind: "page", title: p.title, where: p.group && p.groupTitle !== p.title ? p.groupTitle : "", route: p.route,
      text: [step?.label, step?.help, p.caseRole ? caseLabel(p.caseRole) : "", p.title === "Overview" && p.groupTitle ? `${p.groupTitle} overview` : ""]
        .filter(Boolean).join(" "), words: p.words ?? "" });
  }
  const seen = new Set();
  for (const src of [ELEMENTS, ASSUMPTION_ELEMENTS]) {
    for (const [route, els] of Object.entries(src)) {
      if (!pageOf(route)) continue;
      for (const [el, label] of Object.entries(els)) {
        if (seen.has(`${route}#${el}`)) continue;
        seen.add(`${route}#${el}`);
        add({ kind: elementKind(el), title: cap(label), where: placeOf(route), route, element: el });
      }
    }
  }
  for (const s of data.sources ?? []) {
    add({ kind: "source", title: s.name ?? s.key, where: "Sources", route: "sources", element: `src-${s.key}`,
      text: [s.used_for, s.credit_line].filter(Boolean).join(" ") });
  }
  for (const r of data.limits ?? []) {
    const route = `${r.method}/limits`;
    if (!pageOf(route)) continue;
    add({ kind: "limit", title: r.title, where: placeOf(route), route, element: `limit-${r.order}`, text: r.text });
  }
  return out;
}

// ------------------------------------------------------------------ matching

/** Lower case, letters and digits only (accents and punctuation dropped). */
export function normalize(s) {
  return String(s ?? "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

/** A rough word stem, so plurals and small differences match: chargers, charger, charging -> charg. */
export function stem(w) {
  let s = w;
  if (s.length > 4) s = s.replace(/(ings|ing|ers|er|ies|es|ed|s)$/, (m) => (m === "ies" ? "y" : ""));
  if (s.length > 4) s = s.replace(/e$/, "");
  return s;
}

const words = (s) => normalize(s).split(" ").filter(Boolean);

/** Score of one query word in a field: 3 = a word starts with it, 2 = inside a word, 0 = none. */
function fieldScore(token, fieldWords, fieldText) {
  const t = stem(token);
  for (const w of fieldWords) if (w.startsWith(t) || stem(w) === t || (t.length >= 3 && w.startsWith(token))) return 3;
  if (fieldText.includes(token) || (t.length >= 3 && fieldText.includes(t))) return 2;
  return 0;
}

/**
 * Search. Every word of the query has to match the title, the place or the text (any part of a
 * word; plurals and word forms through stem()). Returns [{ item, score, marks }] best first;
 * marks = [[start, end], ...] of the matching parts of item.title.
 */
export function search(index, query, { limit = 50 } = {}) {
  const tokens = [...new Set(words(query))];
  if (!tokens.length) return [];
  const res = [];
  for (const item of index) {
    const f = [
      { w: words(item.title), t: normalize(item.title), k: 4 },
      { w: words(item.where), t: normalize(item.where), k: 1.5 },
      { w: words(item.text), t: normalize(item.text), k: 0.8 },
      { w: words(item.words), t: normalize(item.words), k: 3.5 },
    ];
    let score = 0, ok = true;
    for (const tok of tokens) {
      let best = 0;
      for (const x of f) best = Math.max(best, fieldScore(tok, x.w, x.t) * x.k);
      if (!best) { ok = false; break; }
      score += best;
    }
    if (!ok) continue;
    score += KIND_BOOST[item.kind] ?? 0;
    if (normalize(item.title) === tokens.join(" ")) score += 4;          // the exact name
    res.push({ item, score, marks: markRanges(item.title, tokens) });
  }
  res.sort((a, b) => b.score - a.score || a.item.title.length - b.item.title.length || a.item.title.localeCompare(b.item.title));
  return res.slice(0, limit);
}

/** Where the query words (or their stems) appear in a text: [[start, end]], merged, in order. */
export function markRanges(text, tokens) {
  const low = String(text).toLowerCase();
  const r = [];
  for (const tok of tokens) {
    for (const needle of [...new Set([tok, stem(tok)])].filter((n) => n.length >= 2 || n === tok)) {
      let i = low.indexOf(needle);
      while (i >= 0) { r.push([i, i + needle.length]); i = low.indexOf(needle, i + needle.length); }
    }
  }
  r.sort((a, b) => a[0] - b[0]);
  const m = [];
  for (const x of r) { if (m.length && x[0] <= m[m.length - 1][1]) m[m.length - 1][1] = Math.max(m[m.length - 1][1], x[1]); else m.push([...x]); }
  return m;
}

/** Whether a result can be reached: a page, or an element the page or the panel renders. */
export function resultTargetExists(item, data) {
  if (!pageOf(item.route)) return false;
  if (!item.element) return true;
  if (item.kind === "source") return item.route === "sources" && (data.sources ?? []).some((s) => `src-${s.key}` === item.element);
  if (item.kind === "limit") return (data.limits ?? []).some((r) => `${r.method}/limits` === item.route && `limit-${r.order}` === item.element);
  return targetExists(item.route, item.element) || PANEL_ELEMENTS.has(item.element);
}

