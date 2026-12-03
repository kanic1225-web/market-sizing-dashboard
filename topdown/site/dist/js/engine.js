// Calculation engine of the top-down funnel dashboard.
// ES module, no dependencies, no DOM access. All numbers are kept at full precision;
// use roundTo100() only when a value is shown.
//
// Data contract and rules: tools/topdown_dashboard/README.md

export const SCHEMA = 1;

export const TAB_COLUMNS = {
  settings: ["key", "value", "note"],
  income: ["use", "income_min_yen", "age_group", "tenure", "home_type",
    "households_at_or_above", "source_table"],
  parking_lots: ["area_group", "building_group", "weight_best_kg", "weight_tightest_kg",
    "width_best_mm", "length_best_mm", "height_best_mm",
    "width_tightest_mm", "length_tightest_mm", "height_tightest_mm", "lots"],
  charger_reach: ["distance_m", "label", "buildings_total", "buildings_with_dealers",
    "buildings_without_dealers", "share_with_dealers", "share_without_dealers"],
  steps: ["key", "label", "rate", "low", "high", "strict", "status", "source", "note"],
  comparison_cases: ["key", "label", "market", "role", "electric_sales", "electric_period",
    "petrol_sales", "petrol_period", "keep_rate", "note", "source"],
  comparison_series: ["key", "group", "market", "model", "fuel", "year", "period", "months",
    "sales", "source"],
  sources: ["key", "name", "used_for", "credit_line", "licence", "url", "used_in",
    "terms_name", "terms_url", "commercial_use", "condition", "terms_checked"],
};

/** The three states of the sources tab's commercial_use column. */
export const COMMERCIAL_USE = ["Allowed", "Not addressed", "Quoted figures only"];

// Tabs that may be missing. When present they must have all their columns.
export const OPTIONAL_TAB_COLUMNS = {
  step_figures: ["step", "label", "value", "population", "year", "source"],
  limits: ["method", "order", "title", "text", "effect", "where"],
};

export const REQUIRED_SETTINGS = [
  "all_households", "all_households_houses", "share_apartments_with_parking", "mech_share",
  "own_charger_share", "houses_pass_share", "flat_spaces_pass_share", "income_alpha_above_top",
  "default_income_yen", "default_age_groups", "default_charger_distance_m",
  "default_count_dealers", "default_parking_rule", "default_lot_areas", "default_lot_buildings",
  "default_car_weight_kg", "default_car_width_mm", "default_car_length_mm",
  "default_car_height_mm", "petrol_sales_per_year_japan", "japan_keep_rate",
  "supply_cap_per_year",
];

export const AGE_GROUPS = ["under 25", "25 to 34", "35 to 44", "45 to 54", "55 to 64",
  "65 or more"];

export const PARKING_RULES = {
  any: "Any space fails",
  every: "Every space fails",
  every_size: "Every space fails (weight or size)",
};

// The fixed funnel steps in waterfall order. branch: which part of the households the step
// acts on. After them come the rate steps: one per row of the steps tab, in tab order, each
// keeping a share of all households that are left (see funnelSteps). Renaming a rate step or
// adding one is a change of the steps tab only.
export const BASE_STEPS = [
  { key: "age", label: "Main earner's age", branch: "all" },
  { key: "income", label: "Income", branch: "all" },
  { key: "apt_parking", label: "Apartment has parking", branch: "apartment" },
  { key: "apt_parking_fits", label: "Parking takes the car", branch: "apartment" },
  { key: "apt_charging", label: "Apartment can charge", branch: "apartment" },
  { key: "houses_pass", label: "House can park and charge", branch: "house" },
];

/** Every funnel step in waterfall order: the fixed steps, then the steps tab's rows. */
export function funnelSteps(data) {
  return BASE_STEPS.map((s) => ({ ...s, rateStep: false })).concat(
    rateStepKeys(data).map((k) => ({ key: k, label: data.stepRates[k].label, branch: "all", rateStep: true })));
}

/** Keys of the rate steps (the steps tab's rows), in tab order. */
export function rateStepKeys(data) {
  return Object.keys(data.stepRates ?? {});
}

/** The limits tab: which methods may have rows, and the three effects. */
export const LIMIT_METHODS = ["top-down", "comparison"];
export const LIMIT_EFFECTS = {
  too_high: "Makes the result too high",
  too_low: "Makes the result too low",
  either: "Could go either way",
};

export class DataError extends Error {
  constructor(message) {
    super(message);
    this.name = "DataError";
  }
}

// ------------------------------------------------------------------ display helper

/** Round to the nearest 100 for display (halves round up, like the sheet's ROUND for x >= 0). */
export function roundTo100(x) {
  if (x === null || x === undefined || !Number.isFinite(x)) return x;
  const r = Math.sign(x) * Math.round(Math.abs(x) / 100) * 100;
  return r === 0 ? 0 : r;
}

// ------------------------------------------------------------------ data loading

function isNum(v) {
  return typeof v === "number" && Number.isFinite(v);
}

function needNum(v, what) {
  if (!isNum(v)) throw new DataError(`${what}: expected a number, got ${JSON.stringify(v)}`);
  return v;
}

function optNum(v, what) {
  if (v === null || v === undefined || v === "") return null;
  return needNum(v, what);
}

function splitList(v) {
  if (Array.isArray(v)) return v.map(String);
  if (v === null || v === undefined) return [];
  return String(v).split("|").map((s) => s.trim()).filter((s) => s !== "");
}

/**
 * Check that every tab is present with its columns. Accepts { tabs: {...} } or the tabs
 * object itself. Throws DataError with a short reason. Returns the tabs object.
 */
export function validateTabs(input) {
  const tabs = input && input.tabs ? input.tabs : input;
  if (!tabs || typeof tabs !== "object") throw new DataError("no tabs");
  for (const [tab, cols] of Object.entries(TAB_COLUMNS)) {
    const rows = tabs[tab];
    if (!Array.isArray(rows)) throw new DataError(`tab ${tab} is missing`);
    if (rows.length === 0) throw new DataError(`tab ${tab} has no rows`);
    for (const c of cols) {
      if (!(c in rows[0])) throw new DataError(`tab ${tab} has no column ${c}`);
    }
  }
  for (const [tab, cols] of Object.entries(OPTIONAL_TAB_COLUMNS)) {
    const rows = tabs[tab];
    if (rows === undefined || rows === null) continue;
    if (!Array.isArray(rows)) throw new DataError(`tab ${tab} is not a table`);
    if (rows.length === 0) continue;
    for (const c of cols) {
      if (!(c in rows[0])) throw new DataError(`tab ${tab} has no column ${c}`);
    }
  }
  return tabs;
}

/**
 * Turn the tab tables (arrays of row objects, or the snapshot / API JSON) into the data
 * object used by every other function. Throws DataError if anything required is missing.
 */
export function dataFromTabs(input) {
  const tabs = validateTabs(input);

  // settings
  const settings = {};
  const settingNotes = {};
  for (const r of tabs.settings) {
    if (r.key === null || r.key === undefined || r.key === "") continue;
    settings[String(r.key)] = r.value;
    settingNotes[String(r.key)] = r.note === null || r.note === undefined ? "" : String(r.note);
  }
  for (const k of REQUIRED_SETTINGS) {
    if (!(k in settings)) throw new DataError(`setting ${k} is missing`);
  }
  for (const k of ["all_households", "all_households_houses", "share_apartments_with_parking",
    "mech_share", "own_charger_share", "houses_pass_share", "flat_spaces_pass_share",
    "income_alpha_above_top", "default_income_yen", "default_charger_distance_m",
    "default_car_weight_kg", "default_car_width_mm", "default_car_length_mm",
    "default_car_height_mm"]) {
    needNum(settings[k], `setting ${k}`);
  }

  // income
  const countMap = {}; // age -> tenure -> step -> n
  const shareMap = { owner: {}, renter: {} }; // tenure -> home -> step -> n
  for (const r of tabs.income) {
    const step = needNum(r.income_min_yen, "income.income_min_yen");
    const n = needNum(r.households_at_or_above, "income.households_at_or_above");
    if (r.use === "count") {
      const age = String(r.age_group);
      const ten = String(r.tenure);
      if (ten !== "owner" && ten !== "renter") throw new DataError(`income: tenure ${ten}`);
      ((countMap[age] ??= { owner: {}, renter: {} })[ten])[step] = n;
    } else if (r.use === "share_base") {
      const ten = String(r.tenure);
      if (!(ten in shareMap)) throw new DataError(`income: share_base tenure ${ten}`);
      ((shareMap[ten][String(r.home_type)] ??= {}))[step] = n;
    }
  }
  const ages = Object.keys(countMap);
  if (ages.length === 0) throw new DataError("income: no count rows");
  const steps = Object.keys(countMap[ages[0]].owner).map(Number).sort((a, b) => a - b);
  if (steps.length < 2 || steps[0] !== 0) throw new DataError("income: steps must start at 0");
  const counts = {};
  for (const age of ages) {
    counts[age] = {};
    for (const ten of ["owner", "renter"]) {
      counts[age][ten] = steps.map((s) => {
        const v = countMap[age][ten][s];
        if (!isNum(v)) throw new DataError(`income: no ${ten} count for ${age} at ${s}`);
        return v;
      });
    }
  }
  const shareBase = {};
  for (const ten of ["owner", "renter"]) {
    const m = shareMap[ten];
    for (const h of ["all", "house", "apartment"]) {
      if (!m[h]) throw new DataError(`income: no share_base rows for ${ten} ${h}`);
    }
    const st = Object.keys(m.all).map(Number).sort((a, b) => a - b);
    shareBase[ten] = {
      steps: st,
      house: st.map((s) => m.all[s] > 0 ? needNum(m.house[s], "share_base") / m.all[s] : 0),
      apartment: st.map((s) => m.all[s] > 0 ? needNum(m.apartment[s], "share_base") / m.all[s] : 0),
    };
  }

  // parking lots
  const lots = tabs.parking_lots.map((r) => ({
    area: String(r.area_group),
    building: String(r.building_group),
    weightBest: optNum(r.weight_best_kg, "parking_lots.weight_best_kg"),
    weightTightest: optNum(r.weight_tightest_kg, "parking_lots.weight_tightest_kg"),
    widthBest: optNum(r.width_best_mm, "parking_lots.width_best_mm"),
    lengthBest: optNum(r.length_best_mm, "parking_lots.length_best_mm"),
    heightBest: optNum(r.height_best_mm, "parking_lots.height_best_mm"),
    widthTightest: optNum(r.width_tightest_mm, "parking_lots.width_tightest_mm"),
    lengthTightest: optNum(r.length_tightest_mm, "parking_lots.length_tightest_mm"),
    heightTightest: optNum(r.height_tightest_mm, "parking_lots.height_tightest_mm"),
    lots: needNum(r.lots, "parking_lots.lots"),
  }));

  // charger reach
  const charger = tabs.charger_reach.map((r) => ({
    distanceM: needNum(r.distance_m, "charger_reach.distance_m"),
    label: r.label === null ? String(r.distance_m) + " m" : String(r.label),
    withDealers: needNum(r.share_with_dealers, "charger_reach.share_with_dealers"),
    withoutDealers: needNum(r.share_without_dealers, "charger_reach.share_without_dealers"),
    buildingsTotal: r.buildings_total ?? null,
  })).sort((a, b) => a.distanceM - b.distanceM);

  // rate steps (after the fixed steps, in tab order). Optional columns: "help", one plain
  // sentence for the step's page and its question mark; "menu_label", a shorter sidebar label.
  const stepRates = {};
  for (const r of tabs.steps) {
    const key = String(r.key ?? "");
    if (!/^[a-z][a-z0-9_]*$/.test(key)) throw new DataError(`steps: bad key ${JSON.stringify(r.key)} (use snake_case)`);
    if (BASE_STEPS.some((b) => b.key === key) || key in stepRates) throw new DataError(`steps: key ${key} is used twice`);
    stepRates[key] = {
      key, label: r.label === null || r.label === undefined ? key : String(r.label),
      help: r.help === null || r.help === undefined ? "" : String(r.help),
      menuLabel: r.menu_label === null || r.menu_label === undefined || r.menu_label === "" ? null : String(r.menu_label),
      rate: needNum(r.rate, `steps.${r.key}.rate`),
      low: optNum(r.low, `steps.${r.key}.low`), high: optNum(r.high, `steps.${r.key}.high`),
      strict: optNum(r.strict, `steps.${r.key}.strict`),
      status: r.status === null ? "" : String(r.status),
      source: r.source === null ? "" : String(r.source),
      note: r.note === null || r.note === undefined ? "" : String(r.note),
    };
  }

  // comparison
  for (const k of ["petrol_sales_per_year_japan", "japan_keep_rate", "supply_cap_per_year"]) {
    optNum(settings[k], `setting ${k}`);
  }
  const comparisonCases = tabs.comparison_cases.map((r) => {
    const e = optNum(r.electric_sales, `comparison_cases.${r.key}.electric_sales`);
    const p = optNum(r.petrol_sales, `comparison_cases.${r.key}.petrol_sales`);
    const stored = optNum(r.keep_rate, `comparison_cases.${r.key}.keep_rate`);
    const keepRate = e !== null && p !== null && p > 0 ? e / p : stored;
    if (keepRate === null) throw new DataError(`comparison_cases.${r.key}: no keep rate`);
    const role = String(r.role);
    if (!["high", "low", "adjust", "warning", "context"].includes(role)) {
      throw new DataError(`comparison_cases.${r.key}: unknown role ${role}`);
    }
    return { key: String(r.key), label: String(r.label ?? r.key), market: r.market ?? "",
      role, electricSales: e, electricPeriod: r.electric_period === null ? "" : String(r.electric_period),
      petrolSales: p, petrolPeriod: r.petrol_period === null ? "" : String(r.petrol_period),
      keepRate, note: r.note ?? "", source: r.source ?? "" };
  });
  for (const role of ["high", "low"]) {
    if (comparisonCases.filter((c) => c.role === role).length !== 1) {
      throw new DataError(`comparison_cases: need exactly one ${role} case`);
    }
  }
  const comparisonSeries = tabs.comparison_series.map((r) => ({
    key: String(r.key), group: String(r.group), market: String(r.market), model: String(r.model),
    fuel: String(r.fuel), year: needNum(r.year, "comparison_series.year"),
    period: String(r.period), months: needNum(r.months, "comparison_series.months"),
    sales: needNum(r.sales, `comparison_series.${r.key}.sales`), source: r.source ?? "",
    // optional columns: used (empty = TRUE; FALSE = shown but not used) and a short note
    used: r.used !== false && String(r.used ?? "").toUpperCase() !== "FALSE",
    note: r.note === null || r.note === undefined ? "" : String(r.note),
  }));

  const sources = tabs.sources.map((r) => {
    const cu = r.commercial_use === null || r.commercial_use === undefined ? "" : String(r.commercial_use).trim();
    if (!COMMERCIAL_USE.includes(cu)) {
      throw new DataError(`sources.${r.key}.commercial_use: expected one of ${COMMERCIAL_USE.join(", ")}, got ${JSON.stringify(r.commercial_use)}`);
    }
    const checked = r.terms_checked === null || r.terms_checked === undefined ? "" : String(r.terms_checked).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(checked)) {
      throw new DataError(`sources.${r.key}.terms_checked: expected a date like 2026-11-28, got ${JSON.stringify(r.terms_checked)}`);
    }
    const txt = (v) => (v === null || v === undefined ? "" : String(v));
    return { ...r, usedIn: parseUsedIn(r.used_in),
      terms: { name: txt(r.terms_name), url: txt(r.terms_url), commercialUse: cu,
        condition: txt(r.condition), checked } };
  });

  // reference figures of the step pages (optional tab)
  const stepFigures = (tabs.step_figures ?? []).map((r) => ({
    step: String(r.step), label: String(r.label ?? ""),
    value: needNum(r.value, `step_figures.${r.step}.value`),
    population: r.population === null || r.population === undefined ? "" : String(r.population),
    year: r.year === null || r.year === undefined ? "" : String(r.year),
    source: r.source === null || r.source === undefined ? "" : String(r.source),
  }));

  // weak points of each method (optional tab), in method and order
  const txt = (v) => (v === null || v === undefined ? "" : String(v));
  const limits = (tabs.limits ?? []).filter((r) => txt(r.title).trim() !== "").map((r) => {
    const method = txt(r.method).trim(), effect = txt(r.effect).trim();
    if (!LIMIT_METHODS.includes(method)) throw new DataError(`limits: unknown method ${JSON.stringify(r.method)}`);
    if (!(effect in LIMIT_EFFECTS)) throw new DataError(`limits.${method}: effect must be one of ${Object.keys(LIMIT_EFFECTS).join(", ")}, got ${JSON.stringify(r.effect)}`);
    return { method, order: needNum(r.order, `limits.${method}.order`), title: txt(r.title), text: txt(r.text),
      effect, where: parseUsedIn(r.where) };
  }).sort((a, b) => LIMIT_METHODS.indexOf(a.method) - LIMIT_METHODS.indexOf(b.method) || a.order - b.order);
  return {
    schema: SCHEMA, settings, settingNotes, ages: AGE_GROUPS.filter((a) => ages.includes(a))
      .concat(ages.filter((a) => !AGE_GROUPS.includes(a))),
    income: { steps, counts, shareBase }, lots, charger, stepRates,
    comparison: { cases: comparisonCases, series: comparisonSeries }, sources, stepFigures, limits,
  };
}

/**
 * Parse a sources.used_in cell: "route#element; route#element" -> [{ route, element }].
 * Empty -> []. Throws DataError on a target without "#" or with an empty part.
 */
export function parseUsedIn(text) {
  if (text === null || text === undefined) return [];
  const out = [];
  for (const part of String(text).split(";")) {
    const s = part.trim();
    if (s === "") continue;
    const i = s.indexOf("#");
    const route = i < 0 ? "" : s.slice(0, i).trim();
    const element = i < 0 ? "" : s.slice(i + 1).trim();
    if (!route || !element) throw new DataError(`used_in: bad target ${JSON.stringify(s)}`);
    out.push({ route, element });
  }
  return out;
}

/** The rows of the limits tab for one method, in order ([] when the tab is missing). */
export function limitsOf(data, method) {
  return (data.limits ?? []).filter((r) => r.method === method);
}

/** The reference figures of one rate step, in tab order. */
export function stepFigures(data, step) {
  return (data.stepFigures ?? []).filter((r) => r.step === step);
}

/** The default filters, read from the settings tab. */
export function defaultFilters(data) {
  const s = data.settings;
  return {
    incomeYen: s.default_income_yen,
    ages: splitList(s.default_age_groups),
    car: {
      weightKg: s.default_car_weight_kg, widthMm: s.default_car_width_mm,
      lengthMm: s.default_car_length_mm, heightMm: s.default_car_height_mm,
    },
    parkingRule: parseRule(s.default_parking_rule),
    lotAreas: listOrAll(s.default_lot_areas),
    lotBuildings: listOrAll(s.default_lot_buildings),
    chargerDistanceM: s.default_charger_distance_m,
    countDealers: s.default_count_dealers === true || String(s.default_count_dealers).toUpperCase() === "TRUE",
    steps: Object.fromEntries(funnelSteps(data).map((st) => [st.key, true])),
    rates: {},
    overrides: {},
  };
}

function listOrAll(v) {
  const l = splitList(v);
  return l.length === 0 || l.includes("all") ? "all" : l;
}

/** Accepts a rule key (any / every / every_size) or its label; returns the key. */
export function parseRule(rule) {
  if (rule in PARKING_RULES) return rule;
  for (const [k, label] of Object.entries(PARKING_RULES)) {
    if (String(rule).trim().toLowerCase() === label.toLowerCase()) return k;
  }
  throw new DataError(`unknown parking rule ${JSON.stringify(rule)}`);
}

// ------------------------------------------------------------------ income

// How the count at x is worked out from one series of survey steps. method: "step" (read from
// the survey), "line" (straight line: below the first step above 0, or a step count is 0),
// "curve" (power curve between two steps) or "top" (curve above the last step, alphaTop).
function interpDetail(steps, vals, x, alphaTop) {
  const last = steps.length - 1;
  if (x <= steps[0]) return { value: vals[0], method: "step", lo: steps[0], hi: null, nlo: vals[0], nhi: null, alpha: null };
  if (x >= steps[last]) {
    if (x === steps[last]) return { value: vals[last], method: "step", lo: steps[last], hi: null, nlo: vals[last], nhi: null, alpha: null };
    return { value: vals[last] * Math.pow(steps[last] / x, alphaTop), method: "top", lo: steps[last], hi: null,
      nlo: vals[last], nhi: null, alpha: alphaTop };
  }
  let i = 0;
  while (!(x >= steps[i] && x < steps[i + 1])) i++;
  const lo = steps[i], hi = steps[i + 1], nlo = vals[i], nhi = vals[i + 1];
  if (x === lo) return { value: nlo, method: "step", lo, hi: null, nlo, nhi: null, alpha: null };
  if (i === 0 || nlo <= 0 || nhi <= 0) {
    // straight line below the first step above 0, or when a step is 0
    return { value: nlo + (nhi - nlo) * (x - lo) / (hi - lo), method: "line", lo, hi, nlo, nhi, alpha: null };
  }
  const alpha = Math.log(nlo / nhi) / Math.log(hi / lo);
  return { value: nlo * Math.pow(lo / x, alpha), method: "curve", lo, hi, nlo, nhi, alpha };
}

function interpCount(steps, vals, x, alphaTop) {
  return interpDetail(steps, vals, x, alphaTop).value;
}

function interpShare(steps, vals, x) {
  const last = steps.length - 1;
  if (x <= steps[0]) return vals[0];
  if (x >= steps[last]) return vals[last];
  let i = 0;
  while (!(x >= steps[i] && x < steps[i + 1])) i++;
  return vals[i] + (vals[i + 1] - vals[i]) * (x - steps[i]) / (steps[i + 1] - steps[i]);
}

function checkAges(data, ages) {
  const list = ages === undefined || ages === "all" ? data.ages : ages;
  for (const a of list) {
    if (!data.income.counts[a]) throw new DataError(`unknown age group ${JSON.stringify(a)}`);
  }
  return list;
}

function splitHomes(data, incomeYen, owners, renters) {
  const sb = data.income.shareBase;
  const ho = interpShare(sb.owner.steps, sb.owner.house, incomeYen);
  const ao = interpShare(sb.owner.steps, sb.owner.apartment, incomeYen);
  const hr = interpShare(sb.renter.steps, sb.renter.house, incomeYen);
  const ar = interpShare(sb.renter.steps, sb.renter.apartment, incomeYen);
  const total = owners + renters;
  const houses = owners * ho + renters * hr;
  const apartments = owners * ao + renters * ar;
  return { owners, renters, total, houses, apartments, other: total - houses - apartments };
}

/**
 * Households at or above an income line, for the ticked age groups.
 * options: { ages: [...] | "all", alphaTop?: number }
 * Returns { incomeYen, ages, owners, renters, total, houses, apartments, other,
 *           byAge: { [age]: { owners, renters, total, houses, apartments, other } } }.
 * The total curves the summed owner and renter series of the ticked ages (like the sheet);
 * byAge curves each age on its own, so between survey steps the byAge values can add up to
 * slightly more or less than the total. At survey steps they agree exactly.
 */
export function householdsAtOrAbove(data, incomeYen, options = {}) {
  const ages = checkAges(data, options.ages);
  const alphaTop = options.alphaTop ?? data.settings.income_alpha_above_top;
  const steps = data.income.steps;
  const sum = (ten) => steps.map((_, i) => ages.reduce((t, a) => t + data.income.counts[a][ten][i], 0));
  const owners = interpCount(steps, sum("owner"), incomeYen, alphaTop);
  const renters = interpCount(steps, sum("renter"), incomeYen, alphaTop);
  const byAge = {};
  for (const a of ages) {
    const c = data.income.counts[a];
    byAge[a] = splitHomes(data, incomeYen, interpCount(steps, c.owner, incomeYen, alphaTop),
      interpCount(steps, c.renter, incomeYen, alphaTop));
  }
  return { incomeYen, ages: [...ages], ...splitHomes(data, incomeYen, owners, renters), byAge };
}

/**
 * The variables of the income curve at one income line, for the ticked age groups (the
 * values behind householdsAtOrAbove's total, for the Income page's equation).
 *   households at or above X = households at the step below x (step below / X) ^ alpha
 * The curve is applied to the owner series and the renter series separately; the total is
 * their sum. options: { ages: [...] | "all", alphaTop?: number }
 * Returns { incomeYen, ages, case, below, above, owners, renters, total, alphaTop }:
 *   case: "step" (X is a survey step: read from the survey, no curve), "between" (power curve
 *         between two steps), "first" (below the first step above 0: straight line),
 *         "top" (above the last step: curve with alphaTop)
 *   below / above: { yen, owners, renters, total } at the survey step below / above X
 *         (above = null on a step and above the last step; below = the step itself on a step)
 *   owners / renters: { value, method, alpha } of each series (method as in interpDetail;
 *         "line" also when a step count is 0)
 *   total: { value, alpha } where alpha is the effective one: total = below.total x
 *         (below.yen / X) ^ alpha (null when no curve is used)
 *   alphaTop: { value, fromSettings, note } (the settings tab's income_alpha_above_top)
 */
export function incomeEquation(data, incomeYen, options = {}) {
  const ages = checkAges(data, options.ages);
  const fromSettings = options.alphaTop === undefined || options.alphaTop === null;
  const alphaTop = fromSettings ? data.settings.income_alpha_above_top : options.alphaTop;
  const steps = data.income.steps;
  const sum = (ten) => steps.map((_, i) => ages.reduce((t, a) => t + data.income.counts[a][ten][i], 0));
  const so = sum("owner"), sr = sum("renter");
  const o = interpDetail(steps, so, incomeYen, alphaTop);
  const r = interpDetail(steps, sr, incomeYen, alphaTop);
  const at = (yen) => {
    if (yen === null) return null;
    const i = steps.indexOf(yen);
    return { yen, owners: so[i], renters: sr[i], total: so[i] + sr[i] };
  };
  const last = steps[steps.length - 1];
  let kase;
  if (o.method === "step") kase = "step";
  else if (o.method === "top") kase = "top";
  else if (o.lo === steps[0]) kase = "first";
  else kase = "between";
  const below = at(o.lo), above = kase === "step" || kase === "top" ? null : at(o.hi);
  const total = o.value + r.value;
  const curved = kase === "between" || kase === "top";
  const eff = curved && below.total > 0 && total > 0 && incomeYen !== below.yen
    ? Math.log(below.total / total) / Math.log(incomeYen / below.yen) : null;
  const note = data.settingNotes?.income_alpha_above_top ?? "";
  return {
    incomeYen, ages: [...ages], case: kase, below, above, lastStepYen: last,
    owners: { value: o.value, method: o.method, alpha: o.alpha },
    renters: { value: r.value, method: r.method, alpha: r.alpha },
    total: { value: total, alpha: eff },
    alphaTop: { value: alphaTop, fromSettings, note },
  };
}

/**
 * Income distribution by survey band for the ticked age groups (all ages by default).
 * Returns { bands: [{ minYen, maxYen (null = open top), owners, renters, households }],
 *           alphas: [{ fromYen, toYen, alpha }], total }.
 */
export function incomeDistribution(data, options = {}) {
  const ages = checkAges(data, options.ages);
  const steps = data.income.steps;
  const cum = (ten) => steps.map((_, i) => ages.reduce((t, a) => t + data.income.counts[a][ten][i], 0));
  const o = cum("owner"), r = cum("renter");
  const bands = steps.map((s, i) => {
    const nextO = i + 1 < steps.length ? o[i + 1] : 0;
    const nextR = i + 1 < steps.length ? r[i + 1] : 0;
    const owners = o[i] - nextO, renters = r[i] - nextR;
    return { minYen: s, maxYen: i + 1 < steps.length ? steps[i + 1] : null, owners, renters,
      households: owners + renters };
  });
  const alphas = [];
  for (let i = 1; i + 1 < steps.length; i++) {
    const a = o[i] + r[i], b = o[i + 1] + r[i + 1];
    alphas.push({ fromYen: steps[i], toYen: steps[i + 1],
      alpha: a > 0 && b > 0 ? Math.log(a / b) / Math.log(steps[i + 1] / steps[i]) : null });
  }
  alphas.push({ fromYen: steps[steps.length - 1], toYen: null,
    alpha: data.settings.income_alpha_above_top });
  return { bands, alphas, total: o[0] + r[0] };
}

// ------------------------------------------------------------------ parking

function lotSelected(l, areas, buildings) {
  if (areas !== "all" && !areas.includes(l.area)) return false;
  if (buildings !== "all" && !buildings.includes(l.building)) return false;
  return true;
}

const pos = (v) => v !== null && v > 0;

/**
 * Share of mechanical lots that fail for the car under a rule.
 * car: { weightKg, widthMm, lengthMm, heightMm }; rule: "any" | "every" | "every_size".
 * options: { areas: "all" | [area_group...], buildings: "all" | [building_group...] }
 * (default areas "all", buildings ["housing"]).
 * A limit equal to the car's value passes. Lots without a weight limit are left out; for
 * every_size also lots without a width, length or height limit.
 * Returns { share, failLots, baseLots }.
 */
export function lotFailShare(data, car, rule, options = {}) {
  const r = parseRule(rule);
  const areas = options.areas === undefined ? "all" : options.areas;
  const buildings = options.buildings === undefined ? ["housing"] : options.buildings;
  let base = 0, fail = 0;
  for (const l of data.lots) {
    if (!lotSelected(l, areas, buildings)) continue;
    if (!pos(l.weightBest)) continue;
    let fails;
    if (r === "any") {
      const tight = l.weightTightest ?? l.weightBest;
      fails = tight < car.weightKg;
    } else if (r === "every") {
      fails = l.weightBest < car.weightKg;
    } else {
      if (!(pos(l.widthBest) && pos(l.lengthBest) && pos(l.heightBest))) continue;
      fails = !(l.weightBest >= car.weightKg && l.widthBest >= car.widthMm &&
        l.lengthBest >= car.lengthMm && l.heightBest >= car.heightMm);
    }
    base += l.lots;
    if (fails) fail += l.lots;
  }
  return { share: base > 0 ? fail / base : 0, failLots: fail, baseLots: base };
}

/**
 * Passing share of lots against weight or width, the other car values held fixed.
 * options: { by: "weight" | "width", values: [...], car, rule, areas, buildings }
 * Returns [{ value, passShare, failShare, baseLots }].
 */
export function lotPassCurve(data, options) {
  const by = options.by ?? "weight";
  const values = options.values ?? (by === "weight" ? range(1000, 3000, 50) : range(1600, 2200, 10));
  const car = options.car;
  const rule = options.rule ?? (by === "width" ? "every_size" : "any");
  return values.map((v) => {
    const c = by === "weight" ? { ...car, weightKg: v } : { ...car, widthMm: v };
    const f = lotFailShare(data, c, rule, options);
    return { value: v, passShare: f.baseLots > 0 ? 1 - f.share : null, failShare: f.share,
      baseLots: f.baseLots };
  });
}

/** Area groups and building groups found in the parking table, with lot counts. */
export function lotGroups(data) {
  const areas = {}, buildings = {};
  for (const l of data.lots) {
    areas[l.area] = (areas[l.area] ?? 0) + l.lots;
    buildings[l.building] = (buildings[l.building] ?? 0) + l.lots;
  }
  return { areas, buildings };
}

function range(a, b, step) {
  const out = [];
  for (let v = a; v <= b + 1e-9; v += step) out.push(v);
  return out;
}

// ------------------------------------------------------------------ charging

/**
 * Share of apartment buildings with a public charger within distanceM (straight line).
 * Exact at the table distances; straight line between them (and from 0 at 0 m below the
 * first); the last value beyond the last distance.
 */
export function chargerShare(data, distanceM, countDealers = true) {
  const t = data.charger;
  const val = (r) => (countDealers ? r.withDealers : r.withoutDealers);
  if (distanceM <= 0) return 0;
  if (distanceM <= t[0].distanceM) return val(t[0]) * distanceM / t[0].distanceM;
  for (let i = 0; i + 1 < t.length; i++) {
    if (distanceM >= t[i].distanceM && distanceM <= t[i + 1].distanceM) {
      const a = t[i], b = t[i + 1];
      return val(a) + (val(b) - val(a)) * (distanceM - a.distanceM) / (b.distanceM - a.distanceM);
    }
  }
  return val(t[t.length - 1]);
}

/** The charger table: [{ distanceM, label, withDealers, withoutDealers }]. */
export function chargerTable(data) {
  return data.charger.map((r) => ({ distanceM: r.distanceM, label: r.label,
    withDealers: r.withDealers, withoutDealers: r.withoutDealers }));
}

// ------------------------------------------------------------------ funnel

function pick(v, dflt) {
  return v === undefined || v === null ? dflt : v;
}

// A rate filter can be a number, or "rate" / "low" / "high" / "strict" to pick a column
// of the steps tab. Missing = "rate".
function stepRate(data, key, choice) {
  const row = data.stepRates[key];
  if (choice === undefined || choice === null || choice === "rate") return row.rate;
  if (typeof choice === "number") return choice;
  if (["low", "high", "strict"].includes(choice)) {
    if (row[choice] === null) throw new DataError(`steps.${key} has no ${choice} value`);
    return row[choice];
  }
  throw new DataError(`unknown rate choice ${JSON.stringify(choice)} for ${key}`);
}

/**
 * Run the funnel. filters: see defaultFilters(); any missing field takes its default.
 *   incomeYen, ages, car {weightKg,widthMm,lengthMm,heightMm}, parkingRule,
 *   lotAreas, lotBuildings, chargerDistanceM, countDealers,
 *   steps: { [stepKey]: boolean }  (false = that step passes everyone)
 *   rates: { [rate step key]: a number or "rate" | "low" | "high" | "strict" }
 *          (default: the steps tab "rate")
 *   overrides: { shareApartmentsWithParking, mechShare, ownChargerShare, housesPassShare,
 *                flatSpacesPassShare }  (default: settings tab)
 * Returns { start, steps, result, branches, income, params } (see README).
 */
export function computeFunnel(data, filters = {}) {
  const d = defaultFilters(data);
  const f = {
    ...d, ...filters,
    car: { ...d.car, ...(filters.car ?? {}) },
    steps: { ...d.steps, ...(filters.steps ?? {}) },
    rates: { ...(filters.rates ?? {}) },
    overrides: { ...(filters.overrides ?? {}) },
  };
  const s = data.settings, o = f.overrides;
  // "afford" was the income step's key before the age step was split off; still accepted
  if (filters.steps && filters.steps.afford !== undefined && filters.steps.income === undefined) {
    f.steps.income = filters.steps.afford;
  }
  delete f.steps.afford;
  const on = (k) => f.steps[k] !== false;
  const P = {
    shareApartmentsWithParking: pick(o.shareApartmentsWithParking, s.share_apartments_with_parking),
    mechShare: pick(o.mechShare, s.mech_share),
    ownChargerShare: pick(o.ownChargerShare, s.own_charger_share),
    housesPassShare: pick(o.housesPassShare, s.houses_pass_share),
    flatSpacesPassShare: pick(o.flatSpacesPassShare, s.flat_spaces_pass_share),
    stepRates: Object.fromEntries(rateStepKeys(data).map((k) => [k, stepRate(data, k, f.rates[k])])),
    parkingRule: parseRule(f.parkingRule),
    lotFail: null, chargerShare: null,
  };

  // First two steps: the main earner's age (ticked groups, any income), then the income line.
  // Age off = all six groups; income off = income line 0; both off = every household passes.
  // Households whose income or age the survey did not record drop out at the first of the
  // two steps that is on (`gap`).
  const all = s.all_households;
  const ageOn = on("age"), incOn = on("income");
  const agesUsed = ageOn ? f.ages : "all";
  let income = null, houses, apartmentsAll, ageAfter;
  if (ageOn || incOn) {
    income = householdsAtOrAbove(data, incOn ? f.incomeYen : 0, { ages: agesUsed });
    houses = income.houses;
    apartmentsAll = income.apartments + income.other;
    ageAfter = ageOn ? householdsAtOrAbove(data, 0, { ages: agesUsed }).total : all;
  } else {
    houses = s.all_households_houses;
    apartmentsAll = all - houses;
    ageAfter = all;
  }
  const afford = houses + apartmentsAll;
  const cov = incomeCoverage(data);
  const gap = { households: ageOn || incOn ? cov.unknown : 0, step: ageOn ? "age" : incOn ? "income" : null };

  const withParking = on("apt_parking") ? apartmentsAll * P.shareApartmentsWithParking : apartmentsAll;

  let parkingFits = withParking;
  if (on("apt_parking_fits")) {
    P.lotFail = lotFailShare(data, f.car, P.parkingRule,
      { areas: f.lotAreas, buildings: f.lotBuildings });
    parkingFits = withParking * (P.mechShare * (1 - P.lotFail.share) +
      (1 - P.mechShare) * P.flatSpacesPassShare);
  }

  let publicCharger = null, ownCharger = null, apartmentsPass = parkingFits;
  if (on("apt_charging")) {
    P.chargerShare = chargerShare(data, f.chargerDistanceM, f.countDealers);
    publicCharger = parkingFits * P.chargerShare;
    ownCharger = (parkingFits - publicCharger) * P.ownChargerShare;
    apartmentsPass = publicCharger + ownCharger;
  }

  const housesPass = on("houses_pass") ? houses * P.housesPassShare : houses;
  const canParkCharge = housesPass + apartmentsPass;
  // the rate steps, one after the other on all households that are left
  const totals = {
    age: [all, ageAfter],
    income: [ageAfter, afford],
    apt_parking: [afford, houses + withParking],
    apt_parking_fits: [houses + withParking, houses + parkingFits],
    apt_charging: [houses + parkingFits, houses + apartmentsPass],
    houses_pass: [houses + apartmentsPass, canParkCharge],
  };
  let level = canParkCharge;
  for (const k of rateStepKeys(data)) {
    const after = on(k) ? level * P.stepRates[k] : level;
    totals[k] = [level, after];
    level = after;
  }
  const rateOf = {
    age: null, income: null, apt_parking: P.shareApartmentsWithParking,
    apt_parking_fits: P.lotFail ? P.mechShare * (1 - P.lotFail.share) +
      (1 - P.mechShare) * P.flatSpacesPassShare : null,
    apt_charging: P.chargerShare === null ? null :
      P.chargerShare + (1 - P.chargerShare) * P.ownChargerShare,
    houses_pass: P.housesPassShare, ...P.stepRates,
  };
  const steps = funnelSteps(data).map((st) => {
    const [before, after] = totals[st.key];
    const label = data.stepRates[st.key]?.label ?? st.label;
    return {
      key: st.key, label, branch: st.branch, rateStep: st.rateStep, on: on(st.key), before, after,
      change: after - before, shareKept: before > 0 ? after / before : null,
      rate: on(st.key) ? rateOf[st.key] : null,
      status: data.stepRates[st.key]?.status ?? "data",
    };
  });

  return {
    start: { key: "all", label: "All households", households: all },
    steps,
    result: { key: steps[steps.length - 1].key, label: steps[steps.length - 1].label, households: level },
    branches: {
      houses: { afford: houses, pass: housesPass },
      apartments: { afford: apartmentsAll, withParking, parkingFits, publicCharger,
        ownCharger, pass: apartmentsPass },
      canParkCharge,
    },
    income,
    gap,
    params: P,
    filters: f,
  };
}

// ------------------------------------------------------------------ comparison method

function seriesValue(data, key) {
  const r = data.comparison.series.find((x) => x.key === key);
  return r ? r : null;
}

/** Comparison series rows, optionally filtered: { group, market, model, fuel }. */
export function comparisonSeries(data, filter = {}) {
  return data.comparison.series.filter((r) =>
    Object.entries(filter).every(([k, v]) => v === undefined || r[k] === v));
}

/**
 * Where the comparison method's starting number comes from: the yearly sales in Japan of the
 * petrol model it replaces (comparison_series group japan_petrol_model).
 * Returns { rows: [{ key, year, sales, used, note, source }], average (of the used rows), years: [first,
 * last] of the used rows, value (the setting petrol_sales_per_year_japan) } or null.
 */
export function startingNumber(data) {
  const rows = comparisonSeries(data, { group: "japan_petrol_model" }).slice().sort((a, b) => a.year - b.year)
    .map((r) => ({ key: r.key, year: r.year, sales: r.sales, used: r.used, note: r.note, source: r.source }));
  if (!rows.length) return null;
  const used = rows.filter((r) => r.used);
  const average = used.length ? used.reduce((a, r) => a + r.sales, 0) / used.length : null;
  const v = data.settings.petrol_sales_per_year_japan;
  return { rows, average, years: used.length ? [used[0].year, used[used.length - 1].year] : null,
    value: isNum(v) ? v : null };
}

/** The comparison inputs, read from the settings tab (empty cells = null). */
export function defaultComparisonInputs(data) {
  const s = data.settings;
  return {
    japanKeepRate: s.japan_keep_rate ?? null,
    petrolSalesPerYear: s.petrol_sales_per_year_japan ?? null,
    supplyCapPerYear: s.supply_cap_per_year ?? null,
  };
}

function blank(v) {
  return v === undefined || v === null || v === "" || (typeof v === "number" && !Number.isFinite(v));
}

/**
 * Comparison method, per year. inputs (all optional; defaults from the settings tab, which is
 * where the values live): japanKeepRate, petrolSalesPerYear, supplyCapPerYear (null = empty)
 * Keep rate = electric sales / petrol sales before the switch. The high and low cases set
 * the range; the "adjust" case (worldwide) only adjusts the high case when japanKeepRate is
 * given: high for Japan = high x (japanKeepRate / adjust case keep rate). "warning" cases are
 * reported but never enter the range.
 * Returns { cases, low, high, japanFactor, range, warning, afterLaunch,
 *           per100: { perYear: {low, high} },
 *           cars: null | { petrolSalesPerYear, supplyCapPerYear, perYear: {low, high},
 *                          uncapped: { perYear }, capped: {low, high} },
 *           unit, status }.
 */
export function computeComparison(data, inputs = {}) {
  const d = defaultComparisonInputs(data);
  const inp = { ...d };
  for (const [k, v] of Object.entries(inputs)) if (v !== undefined) inp[k] = v;
  const cases = data.comparison.cases.map((c) => ({ ...c, setsRange: c.role === "low" || c.role === "high" }));
  const lowCase = cases.find((c) => c.role === "low");
  const highCase = cases.find((c) => c.role === "high");
  const adjustCase = cases.find((c) => c.role === "adjust") ?? null;
  const warnings = cases.filter((c) => c.role === "warning");

  let japanFactor = null, highUsed = highCase.keepRate, adjusted = false;
  if (!blank(inp.japanKeepRate) && adjustCase && adjustCase.keepRate > 0) {
    japanFactor = inp.japanKeepRate / adjustCase.keepRate;
    highUsed = highCase.keepRate * japanFactor;
    adjusted = true;
  }
  const lo = Math.min(lowCase.keepRate, highUsed), hi = Math.max(lowCase.keepRate, highUsed);

  const per100 = { perYear: { low: 100 * lo, high: 100 * hi } };

  let cars = null;
  if (!blank(inp.petrolSalesPerYear)) {
    const n = inp.petrolSalesPerYear;
    const uncapped = { perYear: { low: n * lo, high: n * hi } };
    const cap = blank(inp.supplyCapPerYear) ? null : inp.supplyCapPerYear;
    const capY = (x) => (cap === null ? x : Math.min(x, cap));
    cars = {
      petrolSalesPerYear: n, supplyCapPerYear: cap,
      perYear: { low: capY(uncapped.perYear.low), high: capY(uncapped.perYear.high) },
      uncapped,
      capped: { low: cap !== null && uncapped.perYear.low > cap,
        high: cap !== null && uncapped.perYear.high > cap },
    };
  }

  // warning: electric sales after the petrol version came back (Dodge, Jan-Sep)
  const w25 = seriesValue(data, "us_dodge_charger_electric_2025_jan_sep");
  const w26 = seriesValue(data, "us_dodge_charger_electric_2026_jan_sep");
  const warning = warnings.map((c) => ({ key: c.key, label: c.label, keepRate: c.keepRate,
    note: c.note,
    afterReturn: c.key === "dodge_charger_us" && w25 && w26 ? {
      before: w25.sales, after: w26.sales, period: w25.period,
      change: w25.sales > 0 ? w26.sales / w25.sales - 1 : null } : null }));

  // after launch: electric Macan in Germany, cars a month
  const a25 = seriesValue(data, "de_macan_electric_2025");
  const a26 = comparisonSeries(data, { group: "germany_registrations", model: "Macan",
    fuel: "electric" }).filter((r) => r.year === 2026)[0] ?? null;
  const afterLaunch = a25 && a26 ? {
    perMonthFirst: a25.sales / a25.months, perMonthSecond: a26.sales / a26.months,
    firstPeriod: `${a25.year} ${a25.period}`, secondPeriod: `${a26.year} ${a26.period}`,
    change: (a26.sales / a26.months) / (a25.sales / a25.months) - 1,
    source: a25.source === a26.source ? a25.source : `${a25.source},${a26.source}` } : null;

  return {
    cases,
    low: { key: lowCase.key, label: lowCase.label, keepRate: lowCase.keepRate },
    high: { key: highCase.key, label: highCase.label, keepRateUnadjusted: highCase.keepRate,
      keepRate: highUsed, adjustedForJapan: adjusted },
    adjust: adjustCase ? { key: adjustCase.key, label: adjustCase.label,
      keepRate: adjustCase.keepRate } : null,
    japanKeepRate: blank(inp.japanKeepRate) ? null : inp.japanKeepRate,
    japanFactor,
    range: { low: lo, high: hi, swapped: lowCase.keepRate > highUsed },
    warning, afterLaunch,
    per100, cars,
    unit: cars ? "cars a year" : "cars per 100 petrol cars a year",
    status: cars ? "cars" : "per_100",
  };
}

// ------------------------------------------------------------------ overview: the market funnel

/** Years a buyer keeps a car: the settings value (optional; null when missing or not > 0). */
export function defaultYearsBuyerKeepsCar(data) {
  const v = data.settings.years_buyer_keeps_car;
  return isNum(v) && v > 0 ? v : null;
}

/**
 * The three methods as three levels of one market funnel, in households (full precision, no
 * rounding):
 *   tam  "Could buy"        top-down:   households that can afford, park, charge and already
 *                                       have a car (computeFunnel's result; needs no years)
 *   sam  "We target"        bottom-up:  households that fit the target customer profiles (a
 *                                       plain count); not counted yet
 *   som  "Expected to buy"  comparison: households expected to own one = cars a year x years
 * options: { topDown: filters for computeFunnel, comparison: inputs for computeComparison,
 *            yearsBuyerKeepsCar (default: the settings value; null = not known) }
 * Cars a year stays as each level's second figure: TAM households / years (null without
 * years); SOM the comparison range itself (held to the supply cap; per 100 petrol cars when the
 * petrol sales are missing).
 * Returns { yearsBuyerKeepsCar, unit: "households", levels: [tam, sam, som], share }:
 *   tam { key, method: "top_down", status: "ok", households: { value },
 *         carsPerYear: { status: "ok"|"needs_years", value } }
 *   sam { key, method: "bottom_up", status: "not counted yet", households: { value: null },
 *         carsPerYear: { value: null }, bounds: { low, high } }   (where the count must land:
 *         between the SOM high end and TAM; low is null when SOM is not known)
 *   som { key, method: "comparison", status: "ok"|"needs_years"|"needs_sales",
 *         households: { low, high } (null unless "ok"),
 *         carsPerYear: { status: "cars"|"needs_sales", low, high, capped, supplyCap, per100,
 *                        petrolSalesPerYear } }
 *   share: SOM households as a share of TAM households, { low, high } (null when either is
 *          missing or TAM is 0).
 */
export function computeMarketLevels(data, options = {}) {
  const c = computeComparison(data, options.comparison ?? {});
  const yk = options.yearsBuyerKeepsCar === undefined ? defaultYearsBuyerKeepsCar(data) : options.yearsBuyerKeepsCar;
  const years = isNum(yk) && yk > 0 ? yk : null;
  const households = computeFunnel(data, options.topDown ?? {}).result.households;

  const tam = { key: "tam", method: "top_down", status: "ok", households: { value: households },
    carsPerYear: { status: years === null ? "needs_years" : "ok", value: years === null ? null : households / years } };

  const cars = c.cars
    ? { status: "cars", low: c.cars.perYear.low, high: c.cars.perYear.high, capped: c.cars.capped,
        supplyCap: c.cars.supplyCapPerYear, per100: c.per100.perYear, petrolSalesPerYear: c.cars.petrolSalesPerYear }
    : { status: "needs_sales", low: null, high: null, capped: null, supplyCap: null, per100: c.per100.perYear,
        petrolSalesPerYear: null };
  const somStatus = !c.cars ? "needs_sales" : years === null ? "needs_years" : "ok";
  const som = { key: "som", method: "comparison", status: somStatus,
    households: somStatus === "ok" ? { low: cars.low * years, high: cars.high * years } : { low: null, high: null },
    carsPerYear: cars };

  const sam = { key: "sam", method: "bottom_up", status: "not counted yet", households: { value: null },
    carsPerYear: { value: null }, bounds: { low: som.households.high, high: households } };

  const share = som.status === "ok" && households > 0
    ? { low: som.households.low / households, high: som.households.high / households }
    : { low: null, high: null };
  return { yearsBuyerKeepsCar: years, unit: "households", levels: [tam, sam, som], share };
}

// ------------------------------------------------------------------ income coverage and slider

/**
 * Households with a known income and age (the survey's income table, all ages, income 0 or
 * more) against all households. The gap is households whose income or age the survey did
 * not record; they are never counted by the income step.
 * Returns { all, known, unknown }.
 */
export function incomeCoverage(data) {
  const all = data.settings.all_households;
  let known = 0;
  for (const a of data.ages) known += data.income.counts[a].owner[0] + data.income.counts[a].renter[0];
  return { all, known, unknown: all - known };
}

/**
 * Range of the income line slider: { min: 0, max, step, steps } (yen). max and step come from
 * the settings tab (income_slider_max_yen, income_slider_step_yen); when a setting is missing
 * they are worked out from the survey steps (2.5 x the top step; the smallest gap between
 * steps). steps = the survey's own steps (band edges) within the range.
 */
export function incomeSliderRange(data) {
  const st = data.income.steps;
  const s = data.settings;
  const top = st[st.length - 1];
  let gap = Infinity;
  for (let i = 1; i < st.length; i++) gap = Math.min(gap, st[i] - st[i - 1]);
  const max = isNum(s.income_slider_max_yen) && s.income_slider_max_yen > 0 ? s.income_slider_max_yen : top * 2.5;
  const step = isNum(s.income_slider_step_yen) && s.income_slider_step_yen > 0 ? s.income_slider_step_yen : gap;
  return { min: 0, max, step, steps: st.filter((v) => v <= max) };
}
