// Pages and element keys of the interface. No DOM code (the Node tests import it).
//
// Every chart, key number and data-driven control is rendered with data-el="<key>" on its
// page. The sources tab's used_in column points at "route#key" targets listed here; the
// tests check both directions (every target exists, every element is claimed by a source).
//
// The rate steps of the funnel (the steps tab: "Already has a car", ...) are not written here: each
// row gets its page, its step-table row and its filter from registerSteps(data), called once
// the data is loaded. Renaming a step or adding one is a change of the steps tab only.
import { rateStepKeys, stepFigures } from "./engine.js";

// words: extra search words of a page (the market circles' level names and tags)
export const NAV = [
  { route: "overview", title: "Overview", words: "market circles funnel levels could buy we target expected to buy" },
  { group: "top-down", title: "Top-down", children: [
    { route: "top-down/overview", title: "Overview", words: "could buy TAM" },
    { route: "top-down/income", title: "Income" },
    { route: "top-down/parking", title: "Parking" },
    { route: "top-down/charging", title: "Charging" },
    // the rate steps' pages go here (registerSteps)
    { route: "top-down/limits", title: "Limits", limits: true },
  ] },
  { group: "bottom-up", title: "Bottom-up", route: "bottom-up", words: "who we target SAM target customer profiles", children: [] },
  { group: "comparison", title: "Comparison", children: [
    { route: "comparison/overview", title: "Overview", words: "expected to buy SOM" },
    { route: "comparison/low", title: "Low case", caseRole: "low" },
    { route: "comparison/base", title: "Base case", caseRole: "base", words: "middle headline Japan" },
    { route: "comparison/high", title: "High case", caseRole: "high" },
    { route: "comparison/warning", title: "Warning case", caseRole: "warning" },
    { route: "comparison/after-launch", title: "After launch" },
    { route: "comparison/limits", title: "Limits", limits: true },
  ] },
  { route: "sources", title: "Sources" },
];

/** Flat list of pages: [{ route, title, group, groupTitle, caseRole, step, words }]. */
export const PAGES = [];
function buildPages() {
  PAGES.length = 0;
  for (const n of NAV) {
    if (!n.group) { PAGES.push({ route: n.route, title: n.title, group: null, groupTitle: null, words: n.words }); continue; }
    if (n.route) PAGES.push({ route: n.route, title: n.title, group: n.group, groupTitle: n.title, words: n.words });
    for (const c of n.children) PAGES.push({ ...c, group: n.group, groupTitle: n.title });
  }
}
buildPages();

export const DEFAULT_ROUTE = "overview";

/** Old addresses that still load: old route -> the page it shows now. */
export const ROUTE_ALIASES = { "comparison/adjust": "comparison/base" };

/** Data-driven elements per page: key -> short label (used in the Sources page links). */
export const ELEMENTS = {
  "overview": {
    "range-chart": "market circles",
    "td-result": "could buy (TAM), top-down",
    "cmp-result": "expected to buy (SOM), comparison",
  },
  "top-down/overview": {
    "result": "result",
    "kpi-age": "households that pass the age step",
    "kpi-income": "households that pass the income step",
    "kpi-park-charge": "households that can park and charge",
    "waterfall": "waterfall graph",
    "all-households": "All households",
    "step-age": "Main earner's age",
    "step-income": "Income",
    "step-apt_parking": "Apartment has parking",
    "step-apt_parking_fits": "Parking takes the car",
    "step-apt_charging": "Apartment can charge",
    "step-houses_pass": "House can park and charge",
    // "step-<rate step key>": added by registerSteps
    "branches": "house and apartment detail",
  },
  "top-down/income": {
    "income-total": "households at or above the line",
    "histogram": "histogram",
    "by-age": "households by age group",
    "home-split": "house and apartment split",
    "income-equation": "income equation and its values",
    "filter-income": "income line filter",
    "filter-ages": "age group filter",
  },
  "top-down/parking": {
    "apt-parking-share": "apartments with parking",
    "mech-share": "mechanical spaces",
    "lot-fail": "lots that fail",
    "curve-weight": "lots by weight",
    "curve-width": "lots by width",
    "filter-rule": "rule filter",
  },
  "top-down/charging": {
    "charger-share": "share near a charger",
    "apt-can-charge": "apartments that can charge",
    "map": "map",
    "reach-chart": "reach by distance",
    "filter-distance": "distance filter",
    "filter-dealers": "dealers filter",
  },
  // "top-down/<rate step>": added by registerSteps
  "comparison/overview": {
    "keep-range": "keep-rate range",
    "result": "result",
    "start-chart": "starting number chart",
    "start-average": "starting number",
  },
  "comparison/low": { "keep-rate": "keep rate", "chart": "sales" },
  "comparison/base": { "keep-rate": "keep rate in Japan", "chart": "yearly sales in Japan",
    "world-keep-rate": "keep rate worldwide (supporting evidence)",
    "world-chart": "yearly sales worldwide (supporting evidence)" },
  "comparison/high": { "keep-rate": "keep rate", "chart": "yearly sales" },
  "comparison/warning": { "keep-rate": "keep rate", "chart": "yearly sales",
    "after-return": "sales after the petrol version came back" },
  "comparison/after-launch": { "chart": "cars a month" },
};

/** Elements that live in the filters panel (shown next to every page of their method). */
export const PANEL_ELEMENTS = new Set(["filter-car", "filter-years",
  "filter-income", "filter-ages", "filter-rule",
  "filter-distance", "filter-dealers"]);

/**
 * Elements a link may jump to that show no source's data (our own assumptions), so they are
 * not in ELEMENTS (whose every entry must be claimed by a source). Used by the Limits pages.
 */
export const ASSUMPTION_ELEMENTS = {
  "overview": { "filter-years": "years a buyer keeps a car filter" },
  "top-down/parking": { "filter-car": "car weight and size filter" },
};

/** The page of a rate step: has_car -> "top-down/has-car" (build_data.py uses the same rule). */
export const stepSlug = (key) => key.replace(/_/g, "-");
export const stepRoute = (key) => `top-down/${stepSlug(key)}`;

/** The rate steps that have a page: [{ key, route, slug, label, menu }] (filled by registerSteps). */
export const STEP_PAGES = [];

/**
 * Add the rate steps of the data: a page each (after Charging, before Limits), its element
 * keys, its row in the step table and its filter. Can be called again with new data.
 */
export function registerSteps(data) {
  const td = NAV.find((n) => n.group === "top-down");
  for (const p of STEP_PAGES) {
    delete ELEMENTS[p.route];
    delete ELEMENTS["top-down/overview"][`step-${p.key}`];
    PANEL_ELEMENTS.delete(`filter-${p.slug}`);
  }
  td.children = td.children.filter((c) => !c.step);
  STEP_PAGES.length = 0;
  const at = td.children.findIndex((c) => c.limits);
  const add = [];
  for (const key of rateStepKeys(data)) {
    const label = data.stepRates[key].label;
    const p = { key, route: stepRoute(key), slug: stepSlug(key), label, menu: data.stepRates[key].menuLabel ?? label };
    STEP_PAGES.push(p);
    add.push({ route: p.route, title: p.menu, step: key });
    ELEMENTS["top-down/overview"][`step-${key}`] = label;
    ELEMENTS[p.route] = { "rate": "rate used", [`filter-${p.slug}`]: "rate filter", "after": "households after this step",
      ...(stepFigures(data, key).length ? { "figures": "reference figures" } : {}) };
    PANEL_ELEMENTS.add(`filter-${p.slug}`);
  }
  td.children.splice(at < 0 ? td.children.length : at, 0, ...add);
  buildPages();
}

/** Whether "route#element" is a place a link can jump to. */
export function targetExists(route, element) {
  return !!pageOf(route) && (element in (ELEMENTS[route] ?? {}) || element in (ASSUMPTION_ELEMENTS[route] ?? {}));
}

export function pageOf(route) {
  return PAGES.find((p) => p.route === route) ?? null;
}

/** "Top-down > Income: histogram" */
export function targetLabel(route, element) {
  const p = pageOf(route);
  const el = ELEMENTS[route]?.[element] ?? ASSUMPTION_ELEMENTS[route]?.[element] ?? element;
  if (!p) return el;
  const page = p.group && p.groupTitle !== p.title ? `${p.groupTitle} > ${p.title}` : p.title;
  return `${page}: ${el}`;
}

/** Which method a route belongs to: "top-down" | "comparison" | "bottom-up" | null. */
export function methodOf(route) {
  return pageOf(route)?.group ?? null;
}
