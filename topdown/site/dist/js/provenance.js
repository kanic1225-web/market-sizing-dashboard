// Where a value on the page comes from, for the hover card. No DOM code (the Node tests import it).
//
// A value carries a short spec (data-prov), or is found through its element key (data-el):
//   el:<route>#<element>   the element's sources (the sources tab's used_in), or, when the
//                          element is a worked-out value (DERIVED below), what it is worked out from
//   src:<key>[,<key>]      the sources named by a data row (step_figures, comparison_cases,
//                          comparison_series, steps)
//   funnel:<step>|end      households after a funnel step: the sources of every step that is on,
//                          up to and including that step, plus our assumptions in those steps
//   cars                   top-down cars a year: the funnel result and the years a buyer keeps a car
//   cmp                    the comparison result (cars a year): its cases and its starting number
//   som                    households expected to buy (SOM): cmp and the years a buyer keeps a car
//   methods                the Overview funnel and SOM as a share of TAM: cars and cmp together
//   as:<assumption>        one of our assumptions or example inputs (ASSUMPTIONS below)
// The source lists come only from the data; nothing here names a source.
import { funnelSteps, computeComparison, startingNumber } from "./engine.js";

/** Our own assumptions and example inputs (not sources). kind: "assumption" | "example". */
export const ASSUMPTIONS = {
  years: { kind: "assumption", text: "Years a buyer keeps a car: our assumption" },
  car: { kind: "example", text: "The car's weight and size: example values, not a real car" },
  houses_pass: { kind: "assumption", text: "Every house can park and charge: our assumption" },
  flat_spaces: { kind: "assumption", text: "Flat parking spaces take any car: our assumption" },
};
/** Assumptions that a funnel step uses, by step key (they show with the step's sources). */
export const STEP_ASSUMPTIONS = { apt_parking_fits: ["flat_spaces", "car"], houses_pass: ["houses_pass"] };

/** Elements whose value is worked out from several inputs: element -> spec. */
export function derivedSpec(route, element, data) {
  if (route === "top-down/overview") {
    if (element === "result" || element === "waterfall") return "funnel:end";
    if (element === "kpi-age") return "funnel:age";
    if (element === "kpi-income") return "funnel:income";
    if (element === "kpi-park-charge" || element === "branches") return "funnel:houses_pass";
    if (element.startsWith("step-") && funnelSteps(data).some((s) => `step-${s.key}` === element)) return `funnel:${element.slice(5)}`;
  }
  if (route === "top-down/charging" && element === "apt-can-charge") return "funnel:apt_charging";
  if (route === "top-down/income" && element === "income-total") return "funnel:income";
  if (element === "after") {
    const st = funnelSteps(data).find((s) => `top-down/${s.key.replace(/_/g, "-")}` === route);
    if (st) return `funnel:${st.key}`;
  }
  if (route === "overview" && element === "td-result") return "cars";
  if (route === "overview" && element === "range-chart") return "methods";
  if (route === "overview" && element === "cmp-result") return "som";
  if (route === "comparison/overview" && element === "result") return "cmp";
  // the panel's assumption filters, on whichever page shows them
  if (element === "filter-years") return "as:years";
  if (element === "filter-car") return "as:car";
  return null;
}

/** The sources whose used_in names this element. */
export function elementSources(data, route, element) {
  return (data.sources ?? []).filter((s) => s.usedIn.some((u) => u.route === route && u.element === element)).map((s) => s.key);
}

const uniq = (a) => [...new Set(a)];

/** Sources and assumptions of the funnel up to a step ("end" = every step), for the steps that are on. */
export function funnelInputs(data, upTo, stepsOn = {}) {
  const steps = funnelSteps(data);
  const last = upTo === "end" ? steps.length - 1 : steps.findIndex((s) => s.key === upTo);
  if (last < 0) return { sources: [], assumptions: [] };
  // every funnel value starts from all households
  let sources = elementSources(data, "top-down/overview", "all-households");
  let assumptions = [];
  for (const st of steps.slice(0, last + 1)) {
    if (stepsOn[st.key] === false) continue;
    sources = sources.concat(elementSources(data, "top-down/overview", `step-${st.key}`));
    assumptions = assumptions.concat(STEP_ASSUMPTIONS[st.key] ?? []);
  }
  return { sources: uniq(sources), assumptions: uniq(assumptions) };
}

/** Sources of the comparison result: the low and high cases (and the adjust case when it is used) and the starting number. */
export function comparisonInputs(data) {
  const k = computeComparison(data);
  const cases = data.comparison.cases;
  const keys = [cases.find((c) => c.role === "low")?.source, cases.find((c) => c.role === "high")?.source];
  if (k.high.adjustedForJapan) keys.push(cases.find((c) => c.role === "adjust")?.source);
  const st = startingNumber(data);
  if (k.cars && st) keys.push(...st.rows.filter((r) => r.used).map((r) => r.source));
  return uniq(keys.filter(Boolean));
}

/**
 * Resolve a spec. state: { steps: {key: on}, yearsKept } (the viewer's current state).
 * Returns { heading, derived, sources: [{ key, name }], assumptions: [{ kind, text }] } or null.
 */
export function resolveProv(spec, data, state = {}) {
  if (!spec) return null;
  const by = Object.fromEntries((data.sources ?? []).map((s) => [s.key, s]));
  const src = (keys) => uniq(keys).filter((k) => by[k]).map((k) => ({ key: k, name: by[k].name ?? k }));
  const asm = (keys) => uniq(keys).filter((k) => ASSUMPTIONS[k]).map((k) => ({ key: k, ...ASSUMPTIONS[k] }));
  const steps = state.steps ?? {};
  let sources = [], assumptions = [], derived = false;
  const [kind, rest = ""] = [spec.slice(0, spec.indexOf(":") < 0 ? spec.length : spec.indexOf(":")), spec.includes(":") ? spec.slice(spec.indexOf(":") + 1) : ""];
  if (kind === "el") {
    const i = rest.indexOf("#");
    const route = rest.slice(0, i), element = rest.slice(i + 1);
    const d = derivedSpec(route, element, data);
    if (d) return resolveProv(d, data, state);
    sources = elementSources(data, route, element);
  } else if (kind === "src") {
    sources = rest.split(",").map((x) => x.trim()).filter(Boolean);
  } else if (kind === "funnel") {
    const f = funnelInputs(data, rest, steps);
    sources = f.sources; assumptions = f.assumptions; derived = true;
  } else if (kind === "cars") {
    const f = funnelInputs(data, "end", steps);
    sources = f.sources; assumptions = [...f.assumptions, "years"]; derived = true;
  } else if (kind === "cmp") {
    sources = comparisonInputs(data); derived = true;
  } else if (kind === "som") {
    sources = comparisonInputs(data); assumptions = ["years"]; derived = true;
  } else if (kind === "methods") {
    const f = funnelInputs(data, "end", steps);
    sources = [...f.sources, ...comparisonInputs(data)]; assumptions = [...f.assumptions, "years"]; derived = true;
  } else if (kind === "as") {
    assumptions = [rest];
  } else return null;
  const S = src(sources), A = asm(assumptions);
  if (!S.length && !A.length) return null;
  const many = S.length + A.length > 1;
  const heading = derived && many ? "Worked out from" : S.length ? (S.length > 1 ? "Sources" : "Source")
    : A[0].kind === "example" ? "Example value" : "Our assumption";
  return { heading, derived: derived && many, sources: S, assumptions: A };
}
