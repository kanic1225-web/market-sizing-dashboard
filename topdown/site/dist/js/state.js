// Viewer state, and the part of it that goes into the address (so a view can be shared).
// No DOM code (the Node tests import it).
//
// Privacy rule: the car's weight and size may be confidential. They live in memory only
// (state.td.car) and are never written to the address, storage, cookies or any request.
// stateToHash() reads only the fields listed in SHARED below. The comparison values (petrol
// sales, Japan keep rate, supply cap) are not viewer inputs: they come from the data.

import { defaultFilters, defaultYearsBuyerKeepsCar, funnelSteps, rateStepKeys, PARKING_RULES } from "./engine.js";
import { PAGES, DEFAULT_ROUTE, ROUTE_ALIASES } from "./registry.js";

/** Step keys used in older links -> current keys. */
const OLD_STEP_KEYS = { afford: "income" };

/** Address parameters of the fixed filters. Each rate step adds one (rateParam). */
export const SHARED = ["inc", "ages", "rule", "dist", "dealers", "off", "yk", "hl"];

/** A rate step's address parameter: its key. Parameters and "off" keys of steps that no
 *  longer exist (from older links) are ignored when read. */
export const rateParam = (key) => key;

/** Every address parameter the page may write, for this data. */
export function sharedParams(data) {
  return [...SHARED, ...rateStepKeys(data).map(rateParam)];
}

/** The defaults, all from the data. */
export function defaultState(data) {
  const f = defaultFilters(data);
  return {
    route: DEFAULT_ROUTE,
    hl: null,
    td: {
      incomeYen: f.incomeYen,
      ages: [...f.ages],
      car: { ...f.car },                          // memory only
      parkingRule: f.parkingRule,
      lotAreas: f.lotAreas,
      lotBuildings: f.lotBuildings,
      chargerDistanceM: f.chargerDistanceM,
      countDealers: f.countDealers,
      rates: Object.fromEntries(rateStepKeys(data).map((k) => [k, data.stepRates[k].rate])),
      steps: Object.fromEntries(funnelSteps(data).map((s) => [s.key, true])),
    },
    yearsKept: defaultYearsBuyerKeepsCar(data),   // years a buyer keeps a car: our assumption; may be shared
  };
}

/**
 * "Reset all": every value a viewer can change, on every page, back to the defaults built from
 * the data (the same as a fresh load), including the memory-only car. The page stays; the
 * highlight goes. Returns a new state.
 */
export function resetAllState(state, data) {
  return { ...defaultState(data), route: state.route, hl: null };
}

/** The filters object for computeFunnel. */
export function funnelFilters(state) {
  const t = state.td;
  return {
    incomeYen: t.incomeYen, ages: [...t.ages], car: { ...t.car }, parkingRule: t.parkingRule,
    lotAreas: t.lotAreas, lotBuildings: t.lotBuildings,
    chargerDistanceM: t.chargerDistanceM, countDealers: t.countDealers,
    steps: { ...t.steps }, rates: { ...t.rates },
  };
}

/** The inputs object for computeComparison: none; the values come from the settings tab. */
export function comparisonInputs() {
  return {};
}

const rateText = (v) => String(Math.round(v * 10000) / 10000);

/**
 * "#/route?inc=...&ages=..." with only the values that differ from the defaults.
 * Reads only the shared fields; the confidential ones are never looked at.
 */
export function stateToHash(state, data, opts = {}) {
  const d = defaultState(data);
  const t = state.td, dt = d.td;
  const p = new URLSearchParams();
  if (t.incomeYen !== dt.incomeYen) p.set("inc", String(t.incomeYen));
  const ageIdx = data.ages.map((a, i) => (t.ages.includes(a) ? i : -1)).filter((i) => i >= 0);
  const defIdx = data.ages.map((a, i) => (dt.ages.includes(a) ? i : -1)).filter((i) => i >= 0);
  if (ageIdx.join(",") !== defIdx.join(",")) p.set("ages", ageIdx.length ? ageIdx.join(",") : "none");
  if (t.parkingRule !== dt.parkingRule) p.set("rule", t.parkingRule);
  if (t.chargerDistanceM !== dt.chargerDistanceM) p.set("dist", String(t.chargerDistanceM));
  if (t.countDealers !== dt.countDealers) p.set("dealers", t.countDealers ? "1" : "0");
  for (const k of rateStepKeys(data)) if (t.rates[k] !== dt.rates[k]) p.set(rateParam(k), rateText(t.rates[k]));
  const off = funnelSteps(data).map((s) => s.key).filter((k) => t.steps[k] === false);
  if (off.length) p.set("off", off.join(","));
  const yk = state.yearsKept ?? null;
  if (yk !== d.yearsKept) p.set("yk", yk === null ? "none" : String(Math.round(yk * 100) / 100));
  const hl = opts.hl === undefined ? null : opts.hl;
  if (hl) p.set("hl", hl);
  const q = p.toString();
  const route = opts.route ?? state.route;
  return "#/" + route + (q ? "?" + q : "");
}

/**
 * Apply an address hash to a state (returns a new state). Unknown or bad values are ignored
 * (the default stays). The confidential fields of `base` are kept as they are.
 */
export function applyHash(hash, data, base) {
  const s = structuredClone(base);
  const h = String(hash ?? "").replace(/^#\/?/, "");
  const qi = h.indexOf("?");
  const route = decodeURIComponent(qi < 0 ? h : h.slice(0, qi)).replace(/\/+$/, "");
  const p = new URLSearchParams(qi < 0 ? "" : h.slice(qi + 1));
  const d = defaultState(data);
  const r = ROUTE_ALIASES[route] ?? route;
  s.route = PAGES.some((x) => x.route === r) ? r : DEFAULT_ROUTE;
  s.hl = p.get("hl") || null;

  // start from the defaults for every shared field, then apply what the address gives
  const t = s.td, dt = d.td;
  t.incomeYen = dt.incomeYen; t.ages = [...dt.ages]; t.parkingRule = dt.parkingRule;
  t.chargerDistanceM = dt.chargerDistanceM; t.countDealers = dt.countDealers;
  t.rates = { ...dt.rates }; t.steps = { ...dt.steps };
  s.yearsKept = d.yearsKept;

  const inc = p.get("inc");
  if (inc !== null && inc.trim() !== "" && Number.isFinite(Number(inc)) && Number(inc) >= 0) t.incomeYen = Number(inc);
  if (p.has("ages")) {
    const v = p.get("ages");
    if (v === "none") t.ages = [];
    else {
      const idx = v.split(",").map(Number).filter((i) => Number.isInteger(i) && i >= 0 && i < data.ages.length);
      if (idx.length) t.ages = data.ages.filter((_, i) => idx.includes(i));
    }
  }
  if (p.get("rule") in PARKING_RULES) t.parkingRule = p.get("rule");
  const dist = Number(p.get("dist"));
  if (p.has("dist") && data.charger.some((r) => r.distanceM === dist)) t.chargerDistanceM = dist;
  if (p.get("dealers") === "0") t.countDealers = false;
  if (p.get("dealers") === "1") t.countDealers = true;
  for (const key of rateStepKeys(data)) {
    const param = rateParam(key);
    const v = Number(p.get(param));
    if (p.has(param) && Number.isFinite(v) && v >= 0 && v <= 1) t.rates[key] = v;
  }
  if (p.has("off")) {
    for (const raw of p.get("off").split(",")) {
      const k = OLD_STEP_KEYS[raw] ?? raw;           // links made before a step was renamed
      if (k in t.steps) t.steps[k] = false;
    }
  }
  const yk = Number(p.get("yk"));
  if (p.get("yk") === "none") s.yearsKept = null;
  else if (p.has("yk") && Number.isFinite(yk) && yk > 0 && yk <= 100) s.yearsKept = yk;
  return s;
}
