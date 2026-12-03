// The filters panel (right). It shows only the filters that change what the current page
// shows: all of the method's filters on Top-down > Overview, a few on each sub-page, the
// years-kept assumption on the top-level Overview, and nothing elsewhere (the panel then
// collapses). Every control lives only here; the pages hold none.
// The car's weight and size may be confidential: they stay in memory (autocomplete off, not
// inside a form, never written to the address).

import { PARKING_RULES, incomeSliderRange } from "./engine.js";
import { esc } from "./dom.js";
import { fmtInt, fmtRate, parseCount } from "./format.js";
import { segHtml, segSet, switchHtml, rateSliderHtml, bindRateSlider, setInput, nextId, incomeSliderHtml, bindIncomeSlider } from "./controls.js";
import { helpBtn } from "./help.js";
import { defaultState } from "./state.js";
import { STEP_PAGES } from "./registry.js";

const NOAUTO = 'autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"';

/** Which filter groups each page shows (in this order). Pages not listed show none. The rate
 *  steps (registry STEP_PAGES, from the steps tab) add their rate filter to Top-down >
 *  Overview and to their own page. */
export const PANEL_BY_ROUTE = {
  "overview": ["years"],
  "top-down/overview": ["income", "ages", "car", "rule", "distance", "dealers"],
  "top-down/income": ["income", "ages"],
  "top-down/parking": ["car", "rule"],
  "top-down/charging": ["distance", "dealers"],
};
export function panelGroups(route) {
  if (route === "top-down/overview") return [...PANEL_BY_ROUTE[route], ...STEP_PAGES.map((p) => p.key)];
  const st = STEP_PAGES.find((p) => p.route === route);
  return st ? [st.key] : PANEL_BY_ROUTE[route] ?? [];
}

// ------------------------------------------------------------------ one builder per group
// Each returns { html(c), bind(root, set), update(root, c, force), reset(state, defaults) }.

const GROUPS = {
  income(data, id) {
    const range = incomeSliderRange(data);
    let upd = null;
    return {
      html: (c) => `<div class="fgroup" data-el="filter-income">
        <div class="fhead"><span class="hgroup"><label class="flabel" for="${id}-inc">Income line</label>${helpBtn("income", "the income line")}</span></div>
        <div class="bigvalue" data-v="inc"></div>
        ${incomeSliderHtml(range, `${id}-inc`, c.state.td.incomeYen)}</div>`,
      bind(root, set) { upd = bindIncomeSlider(root.querySelector(".slider.income"), range, (v) => set((s) => { s.td.incomeYen = v; })); },
      update(root, c) {
        const v = c.state.td.incomeYen;
        const text = v > 0 ? `${fmtInt(v)} yen or more` : "Any income";
        root.querySelector('[data-v="inc"]').textContent = text;
        upd(v, text);
      },
      reset(s, d) { s.td.incomeYen = d.td.incomeYen; },
    };
  },
  ages(data, id) {
    const boxes = data.ages.map((a, i) =>
      `<label class="check"><input type="checkbox" value="${i}"><span class="box" aria-hidden="true"></span><span>${esc(a)}</span></label>`).join("");
    return {
      html: () => `<div class="fgroup" data-el="filter-ages">
        <div class="fhead"><span class="hgroup"><span class="flabel" id="${id}-ages">Age of main earner</span>${helpBtn("ages", "the age of the main earner")}</span></div>
        <div class="checks" role="group" aria-labelledby="${id}-ages">${boxes}</div></div>`,
      bind(root, set) {
        root.querySelectorAll(".checks input").forEach((cb) => cb.addEventListener("change", () => {
          const idx = [...root.querySelectorAll(".checks input")].filter((x) => x.checked).map((x) => Number(x.value));
          set((s) => { s.td.ages = data.ages.filter((_, i) => idx.includes(i)); });
        }));
      },
      update(root, c) {
        const t = c.state.td;
        root.querySelectorAll(".checks input").forEach((cb) => { cb.checked = t.ages.includes(data.ages[Number(cb.value)]); });
      },
      reset(s, d) { s.td.ages = [...d.td.ages]; },
    };
  },
  car() {
    const field = (k, label, unit) =>
      `<div class="field"><span class="sublabel">${label}</span><div class="inpwrap"><input class="inp" data-car="${k}" inputmode="numeric" ${NOAUTO} aria-label="${label} (${unit})"><span class="unit">${unit}</span></div></div>`;
    return {
      html: () => `<div class="fgroup" data-el="filter-car">
        <div class="fhead"><span class="hgroup"><span class="flabel">Car weight and size</span>${helpBtn("car", "the car's weight and size")}</span></div>
        <div class="grid2">${field("weightKg", "Weight", "kg")}${field("widthMm", "Width", "mm")}${field("lengthMm", "Length", "mm")}${field("heightMm", "Height", "mm")}</div></div>`,
      bind(root, set) {
        root.querySelectorAll("[data-car]").forEach((inp) => inp.addEventListener("input", () => {
          const v = parseCount(inp.value);
          const ok = v !== null && Number.isFinite(v) && v > 0;
          inp.classList.toggle("bad", !ok);
          if (ok) set((s) => { s.td.car[inp.dataset.car] = v; });
        }));
      },
      update(root, c, force) {
        root.querySelectorAll("[data-car]").forEach((inp) => {
          const text = fmtInt(c.state.td.car[inp.dataset.car]);
          if (force) { inp.value = text; inp.classList.remove("bad"); } else if (!inp.classList.contains("bad")) setInput(inp, text);
        });
      },
      reset(s, d) { s.td.car = { ...d.td.car }; },
    };
  },
  rule(data, id) {
    const rules = Object.entries(PARKING_RULES).map(([value, label]) => ({ value, label }));
    return {
      html: () => `<div class="fgroup" data-el="filter-rule">
        <div class="fhead"><span class="hgroup"><span class="flabel" id="${id}-rule">A parking lot fails when</span>${helpBtn("rule", "the parking rule")}</span></div>
        ${segHtml(`${id}-rule`, rules, "", "stack", `aria-labelledby="${id}-rule"`)}</div>`,
      bind(root, set) {
        root.querySelectorAll(`input[name="${id}-rule"]`).forEach((r) => r.addEventListener("change", () => {
          if (r.checked) set((s) => { s.td.parkingRule = r.value; });
        }));
      },
      update(root, c) { segSet(root, `${id}-rule`, c.state.td.parkingRule); },
      reset(s, d) { s.td.parkingRule = d.td.parkingRule; },
    };
  },
  distance(data, id) {
    const dists = data.charger.map((r) => ({ value: r.distanceM, label: r.label }));
    return {
      html: () => `<div class="fgroup" data-el="filter-distance">
        <div class="fhead"><span class="hgroup"><span class="flabel" id="${id}-dist">Charger within</span>${helpBtn("distance", "the charger distance")}</span></div>
        ${segHtml(`${id}-dist`, dists, "", "grid4", `aria-labelledby="${id}-dist"`)}</div>`,
      bind(root, set) {
        root.querySelectorAll(`input[name="${id}-dist"]`).forEach((r) => r.addEventListener("change", () => {
          if (r.checked) set((s) => { s.td.chargerDistanceM = Number(r.value); });
        }));
      },
      update(root, c) { segSet(root, `${id}-dist`, c.state.td.chargerDistanceM); },
      reset(s, d) { s.td.chargerDistanceM = d.td.chargerDistanceM; },
    };
  },
  dealers() {
    return {
      html: () => `<div class="fgroup" data-el="filter-dealers"><div class="hrow">${switchHtml("Count car dealers' chargers", true, 'data-v="dealers"')}${helpBtn("dealers", "counting dealers' chargers")}</div></div>`,
      bind(root, set) {
        const cb = root.querySelector('[data-v="dealers"] input');
        cb.addEventListener("change", () => set((s) => { s.td.countDealers = cb.checked; }));
      },
      update(root, c) { root.querySelector('[data-v="dealers"] input').checked = c.state.td.countDealers; },
      reset(s, d) { s.td.countDealers = d.td.countDealers; },
    };
  },
  years(data, id) {
    return {
      html: () => `<div class="fgroup" data-el="filter-years">
        <div class="fhead"><span class="hgroup"><label class="flabel" for="${id}-years">Years a buyer keeps a car</label>${helpBtn("years", "the years a buyer keeps a car")}</span></div>
        <div class="inpwrap"><input class="inp" id="${id}-years" data-v="years" inputmode="decimal" ${NOAUTO}><span class="unit">years</span></div>
        <div class="hint err" data-v="yearsErr" hidden></div></div>`,
      bind(root, set) {
        const inp = root.querySelector('[data-v="years"]'), err = root.querySelector('[data-v="yearsErr"]');
        inp.addEventListener("input", () => {
          const raw = inp.value.trim();
          const v = raw === "" ? null : Number(raw.replace(",", "."));
          const bad = v !== null && !(Number.isFinite(v) && v > 0 && v <= 100);
          inp.classList.toggle("bad", bad);
          err.hidden = !bad;
          err.textContent = bad ? "Type a number of years, for example 5." : "";
          if (!bad) set((s) => { s.yearsKept = v; });
        });
      },
      update(root, c, force) {
        const inp = root.querySelector('[data-v="years"]');
        const v = c.state.yearsKept;
        const text = v === null ? "" : String(v);
        if (force) { inp.value = text; inp.classList.remove("bad"); root.querySelector('[data-v="yearsErr"]').hidden = true; }
        else if (!inp.classList.contains("bad")) setInput(inp, text);
      },
      reset(s, d) { s.yearsKept = d.yearsKept; },
    };
  },
};

function rateGroup(data, step, title, elAttr) {
  let upd = null;
  return {
    html: (c) => `<div class="fgroup" ${elAttr}>
      <div class="fhead"><span class="hgroup"><span class="flabel">${esc(title)}</span>${helpBtn(step, `the rate of the step ${title}`)}</span><span class="fvalue" data-v="rate"></span></div>
      ${rateSliderHtml(data, step, c.state.td.rates[step], { label: `${title} rate` })}</div>`,
    bind(root, set) { upd = bindRateSlider(root.querySelector(`.slider[data-step="${step}"]`), (v) => set((s) => { s.td.rates[step] = v; })); },
    update(root, c) {
      const t = c.state.td;
      upd(t.rates[step]);
      root.querySelector('[data-v="rate"]').textContent = t.steps[step] === false ? "step off" : fmtRate(t.rates[step]);
    },
    reset(s, d) { s.td.rates[step] = d.td.rates[step]; },
  };
}

// ------------------------------------------------------------------ the panel

/**
 * The panel's "Reset": puts back the defaults of only the filter groups shown on this page
 * (panelGroups(route)); on Top-down > Overview it also switches every step back on. Changes
 * `s` in place. ("Reset all" in the page head resets everything: state.js resetAllState.)
 */
export function resetPage(s, data, route) {
  const d = defaultState(data);
  for (const key of panelGroups(route)) groupOf(key, data, "reset").reset(s, d);
  // on the method's overview page, Reset also switches every step back on
  if (route === "top-down/overview") s.td.steps = { ...d.td.steps };
}

const TITLES = { "overview": "Overview", "top-down/overview": "Top-down", "top-down/income": "Top-down · Income",
  "top-down/parking": "Top-down · Parking", "top-down/charging": "Top-down · Charging" };
const titleOf = (r) => TITLES[r] ?? (STEP_PAGES.find((p) => p.route === r) ? `Top-down · ${STEP_PAGES.find((p) => p.route === r).menu}` : "");
/** The group builder of a filter key: a fixed filter, or a rate step's rate. */
function groupOf(key, data, id) {
  if (GROUPS[key]) return GROUPS[key](data, id);
  const p = STEP_PAGES.find((x) => x.key === key);
  return rateGroup(data, key, p.label, `data-el="filter-${p.slug}"`);
}

export function mountFilters(body, methodEl, resetBtn, getCtx) {
  let route = undefined;
  let groups = [];          // [{ key, g, root }]

  resetBtn.addEventListener("click", () => {
    const c = getCtx();
    c.set((s) => resetPage(s, c.data, route));
    body.querySelectorAll("input.inp").forEach((i) => i.blur());
    update(getCtx(), true);
  });

  function setPage(r, c) {
    if (r === route) { update(c); return; }
    route = r;
    const keys = panelGroups(r);
    methodEl.textContent = titleOf(r);
    const id = nextId("f");
    groups = keys.map((key) => ({ key, g: groupOf(key, c.data, `${id}${key}`) }));
    body.innerHTML = groups.map((x) => `<div class="fwrap" data-group="${x.key}">${x.g.html(c)}</div>`).join("");
    const set = (fn) => getCtx().set(fn);
    for (const x of groups) { x.root = body.querySelector(`.fwrap[data-group="${x.key}"]`); x.g.bind(x.root, set); }
    const rh = document.querySelector('.filters-actions [data-help^="reset"]');
    if (rh) rh.dataset.help = r === "top-down/overview" ? "reset_all" : "reset";
    update(c, true);
  }
  function update(c, force = false) { for (const x of groups) x.g.update(x.root, c, force); }
  // force = true also rewrites typed boxes (car size, years), as after a reset
  return { setPage, update: (c, force = false) => update(c, force) };
}

