// The dashboard shell: data loading, the address, the sidebar, the filters panel, pages and
// the highlight of jump targets. Every number shown comes from the data or the engine.

import { dataFromTabs, computeFunnel, computeComparison, computeMarketLevels } from "./engine.js";
import { pageOf, PANEL_ELEMENTS, registerSteps } from "./registry.js";
import { defaultState, applyHash, stateToHash, funnelFilters, comparisonInputs, resetAllState } from "./state.js";
import { esc, reduceMotion } from "./dom.js";
import { mountFilters, panelGroups } from "./filters.js";
import { PAGE_MODULES, addStepPages } from "./pages.js";
import { mountNav } from "./nav.js";
import { installHelp } from "./help.js";
import { mountSearch } from "./searchbox.js";
import { installProvCard } from "./provcard.js";

const $ = (id) => document.getElementById(id);

const app = {
  data: null,
  state: null,
  version: 0,
  page: null,          // { route, inst }
  filters: null,
  memo: {},
  meta: null,          // { source, when, reason } (not shown; kept for the console and tests)
};

// ------------------------------------------------------------------ data

async function loadData() {
  let reasonLive = null;
  try {
    const res = await fetch("/api/data", { headers: { accept: "application/json" }, cache: "no-store",
      credentials: "omit", referrerPolicy: "no-referrer" });
    if (!res.ok) throw new Error(`the data service answered ${res.status}`);
    const json = await res.json();
    const data = dataFromTabs(json);
    return { data, meta: { source: json.source === "sheet" ? "sheet" : "snapshot",
      when: json.fetched_at ?? json.built_at ?? null, reason: json.reason ?? null } };
  } catch (e) {
    reasonLive = e && e.message ? e.message : String(e);
  }
  const res = await fetch("data/snapshot.json", { credentials: "omit", referrerPolicy: "no-referrer" });
  if (!res.ok) throw new Error(`no data (${reasonLive}; saved copy: ${res.status})`);
  const json = await res.json();
  return { data: dataFromTabs(json), meta: { source: "snapshot", when: json.built_at ?? null,
    reason: `the data service could not be used (${reasonLive})` } };
}

// ------------------------------------------------------------------ context for pages

function ctx() {
  const v = app.version;
  const m = app.memo;
  if (m.v !== v) { app.memo = { v }; }
  const memo = app.memo;
  return {
    data: app.data,
    state: app.state,
    version: v,
    funnel: () => (memo.funnel ??= computeFunnel(app.data, funnelFilters(app.state))),
    comparison: () => (memo.cmp ??= computeComparison(app.data, comparisonInputs(app.state))),
    // the market levels (top-level Overview circles and Bottom-up)
    levels: () => (memo.levels ??= computeMarketLevels(app.data, { topDown: funnelFilters(app.state),
      comparison: comparisonInputs(app.state), yearsBuyerKeepsCar: app.state.yearsKept })),
    funnelWith: (f) => computeFunnel(app.data, { ...funnelFilters(app.state), ...f }),
    set,
    href,
  };
}

/** Change the state. fn gets a copy to change. Pages and the panel update at once. */
function set(fn) {
  const next = structuredClone(app.state);
  fn(next);
  next.hl = null;
  app.state = next;
  app.version++;
  writeHash();
  refresh();
}

function href(route, hl) {
  return stateToHash(app.state, app.data, { route, hl: hl ?? null });
}

let writing = false;
function writeHash() {
  const h = stateToHash(app.state, app.data, { hl: null });
  if (location.hash !== h) {
    writing = true;
    try { history.replaceState(null, "", h); } catch (e) { /* ignore */ }
    writing = false;
  }
}

// ------------------------------------------------------------------ Reset all

// "Reset all" (beside the name in the sidebar, and in the top bar on phones): every filter on
// every page back to the defaults from the data, on the same page, through the same update
// path as any filter change. The panel's own "Reset" (filters.js) is separate.
let doneTimer = 0, sayTimer = 0;
function resetAll() {
  set((s) => Object.assign(s, resetAllState(s, app.data)));
  delete document.documentElement.dataset.hl;
  $("filters-body").querySelectorAll("input.inp").forEach((i) => i.blur());
  app.filters.update(ctx(), true);           // typed boxes (car size, years) show the defaults too
  // feedback: the label reads "Done" for a moment, and screen readers hear one message
  const btns = document.querySelectorAll("[data-reset-all]");
  btns.forEach((b) => b.classList.add("done"));
  clearTimeout(doneTimer);
  doneTimer = setTimeout(() => btns.forEach((b) => b.classList.remove("done")), 1200);
  const say = $("reset-all-status");
  say.textContent = "";
  clearTimeout(sayTimer);
  sayTimer = setTimeout(() => { say.textContent = "All filters are back to standard."; }, 60);
}

// ------------------------------------------------------------------ sidebar

let nav = null;
function renderNav(openCurrent = false) {
  const p = pageOf(app.state.route);
  nav.update(app.state.route, p ? p.group : null, (r) => href(r), { openCurrent });
}

// ------------------------------------------------------------------ drawers

function setDrawer(which, open) {
  const el = which === "nav" ? $("sidebar") : $("filters");
  const btn = which === "nav" ? $("open-nav") : $("open-filters");
  el.classList.toggle("open", open);
  btn.setAttribute("aria-expanded", String(open));
  const any = $("sidebar").classList.contains("open") || $("filters").classList.contains("open");
  $("scrim").hidden = !any;
  if (open) {
    const f = which === "nav" ? (el.querySelector("#nav a[aria-current]") ?? el.querySelector("#nav a, #nav button"))
      : el.querySelector("button, input");
    // focus moves into the drawer without drawing the keyboard ring on a tap
    if (f) setTimeout(() => f.focus({ preventScroll: true, focusVisible: false }), 30);
  }
}
function closeDrawers() { setDrawer("nav", false); setDrawer("filters", false); }
const isDrawer = (el) => getComputedStyle(el).position === "fixed";

function bindDrawers() {
  $("open-nav").addEventListener("click", () => setDrawer("nav", true));
  $("close-nav").addEventListener("click", () => setDrawer("nav", false));
  $("open-filters").addEventListener("click", () => setDrawer("filters", true));
  $("close-filters").addEventListener("click", () => setDrawer("filters", false));
  $("scrim").addEventListener("click", closeDrawers);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeDrawers(); });
}

// ------------------------------------------------------------------ pages

let enterTimer = 0;
let prov = null;            // the source card (provcard.js)
let widthWatch = null;
function mountPage(route) {
  if (app.page && app.page.inst.destroy) app.page.inst.destroy();
  if (widthWatch) widthWatch.disconnect();
  const mod = PAGE_MODULES[route];
  const root = $("page");
  root.className = "page page-enter" + (mod.wide ? " wide" : "");
  const p = pageOf(route);
  const c = ctx();
  const head = typeof mod.head === "function" ? mod.head(c) : mod.head;
  root.innerHTML = `<header class="phead"><div class="eyebrow">${esc(head.eyebrow ?? (p.groupTitle || ""))}</div>` +
    `<h1>${esc(head.title ?? p.title)}</h1>${head.msg ? `<p class="msg" data-msg>${esc(head.msg)}</p>` : ""}</header>` +
    `<div class="pbody" id="pbody"></div>`;
  const inst = mod.mount($("pbody"), c) || {};
  app.page = { route, inst, mod };
  const pageName = ["Overview", "Limits"].includes(p.title) && p.groupTitle ? `${p.groupTitle} ${p.title.toLowerCase()}` : p.title;
  document.title = `${pageName} · Market size dashboard`;
  if (inst.update) inst.update(c);
  if (prov) prov.decorate($("pbody"));
  watchWidth($("pbody"), inst);
  clearTimeout(enterTimer);
  enterTimer = setTimeout(() => root.classList.remove("page-enter"), 700);
}

// Charts are drawn to the width of their box. The box changes width when the window does or
// when the filters panel opens or collapses, so the page redraws when its width changes. This
// is the one place that does it, for every page.
function watchWidth(box, inst) {
  widthWatch = null;
  if (!inst.update || typeof ResizeObserver !== "function") return;
  let w = box.clientWidth, raf = 0;
  widthWatch = new ResizeObserver(() => {
    if (box.clientWidth === w) return;
    w = box.clientWidth;
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => { if (app.page && app.page.inst === inst) inst.update(ctx()); });
  });
  widthWatch.observe(box);
}

function refresh() {
  const c = ctx();
  if (app.page && app.page.inst.update) app.page.inst.update(c);
  if (app.page && typeof app.page.mod.head === "function") {
    const msg = document.querySelector("#page [data-msg]");
    const h = app.page.mod.head(c);
    if (msg && h.msg && msg.textContent !== h.msg) msg.textContent = h.msg;
  }
  app.filters.update(c);
  renderNav();
}

function route() {
  const prevRoute = app.page ? app.page.route : null;
  app.state = applyHash(location.hash, app.data, app.state);
  app.version++;
  const r = app.state.route;
  const p = pageOf(r);
  renderNav(r !== prevRoute);
  setPanel(r);
  const token = ++routeToken;
  const enter = () => {
    if (token !== routeToken) return;          // a newer navigation took over
    $("page").classList.remove("page-leave");
    mountPage(r);
    if (!app.state.hl) {
      window.scrollTo({ top: 0 });
      $("main").focus({ preventScroll: true });
    }
    if (app.state.hl) highlight(app.state.hl);
  };
  if (r !== prevRoute) {
    // the old page fades out quickly, then the new one rises in (no movement with reduced motion)
    if (prevRoute && !reduceMotion()) {
      $("page").classList.add("page-leave");
      setTimeout(enter, 110);
    } else enter();
  } else {
    refresh();
    if (app.state.hl) highlight(app.state.hl);
  }
}
let routeToken = 0;

/** The filters panel shows the current page's filters, or collapses when it has none. */
function setPanel(r) {
  const has = panelGroups(r).length > 0;
  $("app").classList.toggle("no-panel", !has);
  $("open-filters").hidden = !has;
  if (!has) setDrawer("filters", false);
  app.filters.setPage(r, ctx());
}

// ------------------------------------------------------------------ highlight of jump targets

let hlTimer = 0;
function highlight(key) {
  const sel = `[data-el="${CSS.escape(key)}"]`;
  const inPanel = PANEL_ELEMENTS.has(key);
  const el = inPanel ? $("filters").querySelector(sel) : $("page").querySelector(sel);
  if (!el) return;
  if (inPanel && isDrawer($("filters"))) setDrawer("filters", true);
  document.querySelectorAll(".is-hl").forEach((x) => x.classList.remove("is-hl"));
  clearTimeout(hlTimer);
  // wait a frame so the page has its final layout before scrolling
  requestAnimationFrame(() => requestAnimationFrame(() => {
    el.scrollIntoView({ block: "center", behavior: reduceMotion() ? "auto" : "smooth" });
    void el.offsetWidth;
    el.classList.add("is-hl");
    document.documentElement.dataset.hl = key;
    hlTimer = setTimeout(() => el.classList.remove("is-hl"), 2400);
  }));
}

/** A search result chosen: its page, and for an element the jump and highlight. */
function searchGo(route, element) {
  if (isDrawer($("sidebar"))) setDrawer("nav", false);
  const h = href(route, element ?? null);
  if (location.hash === h) { app.state.hl = element ?? null; if (element) highlight(element); }
  else location.hash = h;
}

// ------------------------------------------------------------------ start

async function start() {
  let loaded;
  try {
    loaded = await loadData();
  } catch (e) {
    $("page").innerHTML = `<div class="calm"><div class="big">The data could not be loaded.</div><p>Please reload the page.</p></div>`;
    console.error(e);
    return;
  }
  app.data = loaded.data;
  app.meta = loaded.meta;
  registerSteps(app.data);          // the rate steps' pages, elements and filters
  addStepPages();
  app.state = defaultState(app.data);
  installHelp(app.data);
  app.filters = mountFilters($("filters-body"), $("filters-method"), $("reset"), () => ctx());
  nav = mountNav($("nav"), app.data, { onNavigate: () => closeDrawers() });
  bindDrawers();
  document.querySelectorAll("[data-reset-all]").forEach((b) => b.addEventListener("click", resetAll));
  prov = installProvCard({ getRoute: () => app.state.route, getState: () => ({ steps: app.state.td.steps }),
    getData: () => app.data, href: (r, hl) => href(r, hl) });
  mountSearch({ input: $("nav-q"), clear: $("nav-q-clear"), box: $("nav-results"), nav: $("nav"), status: $("nav-q-status"),
    data: app.data, go: searchGo,
    onOpen: () => { if (isDrawer($("sidebar")) && !$("sidebar").classList.contains("open")) setDrawer("nav", true); } });
  window.addEventListener("hashchange", () => { if (!writing) route(); });
  route();
  document.documentElement.dataset.ready = "1";
}

start();

