// Overview (the market as nested circles: three levels, in households), Bottom-up (who we
// target: not counted yet, with where the count must land), Limits (the weak points of a
// method, from the limits tab), Sources (each source, where it is used, and its terms of use).
import { esc, tweenText, swap, drawSvg, widthOf } from "./dom.js";
import { fmtInt, fmtHH, fmt1, fmtSmallPct, fmtOneIn } from "./format.js";
import { ELEMENTS, pageOf, targetLabel, methodOf, targetExists } from "./registry.js";
import { limitsOf, LIMIT_EFFECTS } from "./engine.js";
import { circleNodes, circleLayout, DIA_PAD, landNodes, LAND_H } from "./charts_overview.js";
import { helpBtn } from "./help.js";

const q = (root, sel) => root.querySelector(sel);
const svgEl = (label = "") => `<svg class="chart" role="img" aria-label="${esc(label)}"></svg>`;
const range = (lo, hi) => (fmtInt(lo) === fmtInt(hi) ? fmtInt(lo) : `${fmtInt(lo)} to ${fmtInt(hi)}`);
const hhRange = (lo, hi) => (fmtHH(lo) === fmtHH(hi) ? fmtHH(lo) : `${fmtHH(lo)} to ${fmtHH(hi)}`);
const known = (v) => typeof v === "number" && Number.isFinite(v);

// ================================================================== Overview

/** The three levels, outer to inner: tag, plain name, method, the page it links to, its element key. */
const LEVELS = [
  { key: "tam", tag: "TAM", name: "Could buy", method: "Top-down", go: "top-down/overview", el: 'data-el="td-result"' },
  { key: "sam", tag: "SAM", name: "We target", method: "Bottom-up", go: "bottom-up", el: null },
  { key: "som", tag: "SOM", name: "Expected to buy", method: "Comparison", go: "comparison/overview", el: 'data-el="cmp-result"' },
];
// sources of each figure (provenance.js): TAM households need no years; SOM households do
const PROV = { tam: { hh: "funnel:end", cars: "cars" }, sam: { hh: null, cars: null }, som: { hh: "som", cars: "cmp" } };
const levelRow = (L) => `
  <div class="fn-row fn-${L.key}" data-level="${L.key}"${L.el ? ` ${L.el}` : ""}>
    <div class="fn-text">
      <div class="fn-tagrow"><span class="fn-key fn-key-${L.key}" aria-hidden="true"></span><span class="fn-tag fn-tag-${L.key}">${L.tag}</span>${helpBtn(L.key, `${L.name.toLowerCase()} (${L.tag})`)}</div>
      <h3 class="fn-name">${L.name}</h3>
      <a class="fn-go" href="#" data-go="${L.go}">${L.method} <span aria-hidden="true">→</span></a>
    </div>
    <div class="fn-fig">
      <div class="fn-hh"><span class="fn-about" data-v="${L.key}-about"></span><b class="num" data-v="${L.key}-hh"${PROV[L.key].hh ? ` data-prov="${PROV[L.key].hh}"` : ""}></b> <span data-v="${L.key}-u"></span><span class="fn-range" data-v="${L.key}-range"></span></div>
      <div class="fn-cars" data-v="${L.key}-cars"${PROV[L.key].cars ? ` data-prov="${PROV[L.key].cars}"` : ""}></div>
    </div>
  </div>`;

/**
 * The texts of the SOM row and the share line (no DOM): the base case first, then the likely
 * range (2 chances in 3; the low and high cases when there is no likely range).
 * -> { households: number | null (the base case; null = waiting), range: "(2,100 to 4,500)",
 *      waiting (the message when there is no number), cars, share, likely (true = the ranges
 *      are the likely range) }
 */
export function somTexts(m) {
  const som = m.levels[2], cy = som.carsPerYear, lk = som.likely;
  const ok = som.status === "ok";
  // the range shown: the likely range when there is one, else the end cases
  const hh = lk && lk.households ? lk.households : som.households;
  const cars = lk && lk.carsPerYear ? lk.carsPerYear : cy;
  const p100 = lk ? lk.per100 : cy.per100;
  const sh = m.share.likely ? { ...m.share.likely, base: m.share.base } : m.share;
  const capped = (cy.capped && cy.capped.base) || (cars.capped && cars.capped.high);
  const pct = known(sh.low) && known(sh.high)
    ? (fmtSmallPct(sh.low) === fmtSmallPct(sh.high) ? fmtSmallPct(sh.low) : `${fmtSmallPct(sh.low)} to ${fmtSmallPct(sh.high)}`) : "";
  return {
    likely: !!lk,
    households: ok ? som.households.base : null,
    range: ok ? `(${hhRange(hh.low, hh.high)})` : "",
    waiting: ok ? "" : som.status === "needs_years" ? "Type the years a buyer keeps a car in the filters." : "Waiting for the petrol model's sales in Japan",
    cars: cy.status === "cars"
      ? `about ${fmtInt(cy.base)} cars a year (${range(cars.low, cars.high)})${capped ? ", held to the supply cap" : ""}`
      : `about ${fmtInt(cy.per100.base)} per 100 petrol cars sold a year (${range(p100.low, p100.high)})`,
    share: known(sh.base) && pct
      ? `Expected to buy is about ${fmtSmallPct(sh.base)} of the households that could buy (${pct}): about ${fmtOneIn(sh.base)}.` : "",
  };
}

export const overview = {
  head: () => ({ eyebrow: "Overview", title: "How big is the market?",
    msg: "Three levels: households that could buy, households we target, households expected to buy." }),
  mount(root) {
    root.innerHTML = `
      <section class="block" aria-labelledby="h-ovr">
        <div class="bhead"><h2 id="h-ovr">Market size</h2><span class="bnote">Households · circle areas to scale</span></div>
        <div class="fn" data-el="range-chart">
          <svg class="chart fn-svg" role="img" aria-label=""></svg>
          <div class="fn-dia" aria-hidden="true"></div>
          <div class="fn-list">${LEVELS.map(levelRow).join("")}</div>
        </div>
        <p class="fn-share" data-v="share" data-prov="methods"></p>
        <p class="fn-conv" data-v="conv"></p>
      </section>`;
    const v = (k) => q(root, `[data-v="${k}"]`);
    /** A level's households: a number (counts up), or no number and a short message; with
     *  "about" before it and a range after it when given (SOM: the base case, then low to high). */
    const setHH = (key, num, unit, { about = false, range: rng = "" } = {}) => {
      if (typeof num === "number") tweenText(v(`${key}-hh`), num, fmtHH); else swap(v(`${key}-hh`), num);
      swap(v(`${key}-about`), about ? "about" : "");
      swap(v(`${key}-u`), unit);
      swap(v(`${key}-range`), rng);
      q(root, `[data-level="${key}"]`).classList.toggle("is-waiting", num === "");
    };
    return {
      update(c) {
        const m = c.levels();
        const [tam, sam, som] = m.levels;
        const years = m.yearsBuyerKeepsCar;
        root.querySelectorAll("[data-go]").forEach((a) => { a.href = c.href(a.dataset.go); });

        // TAM: households (no assumption), then cars a year (needs the years)
        setHH("tam", tam.households.value, "households");
        swap(v("tam-cars"), tam.carsPerYear.status === "ok"
          ? `about ${fmtInt(tam.carsPerYear.value)} buy a car each year` : "Type the years a buyer keeps a car in the filters.");
        // SAM: not counted yet (drawn and shown like TAM once the engine has a count)
        if (known(sam.households.value)) setHH("sam", sam.households.value, "households");
        else setHH("sam", "", "Not counted yet");
        swap(v("sam-cars"), known(sam.carsPerYear.value) ? `about ${fmtInt(sam.carsPerYear.value)} buy a car each year` : "");
        // SOM: the base case first, the likely range beside it (the end cases when there is none)
        const st = somTexts(m);
        if (st.households !== null) setHH("som", st.households, "households", { about: true, range: st.range });
        else setHH("som", "", st.waiting);
        const cy = som.carsPerYear;
        swap(v("som-cars"), st.cars);
        swap(v("share"), st.share);

        // the formula
        const yTxt = years === null ? "the years a buyer keeps a car" : `${fmt1(years)} years a buyer keeps a car`;
        const salesTxt = cy.status === "cars" ? ` (${fmtInt(cy.petrolSalesPerYear)} a year)` : "";
        const capTxt = cy.status === "cars" && cy.supplyCap !== null ? ", held to the supply cap" : "";
        swap(v("conv"), `Households expected to buy = cars a year × ${yTxt}. Cars a year = the yearly sales in Japan of the petrol model it replaces${salesTxt} × keep rate${capTxt}.`);

        // the circles: the layout follows the box's width; the circles sit in the diagram's box
        // and (wide layout) leader lines run to each row's tag
        const box = q(root, ".fn");
        const w = widthOf(box, 720);
        const { wide, D } = circleLayout(w);
        box.dataset.layout = wide ? "wide" : "narrow";
        const dia = q(box, ".fn-dia");
        dia.style.width = dia.style.height = `${D + 2 * DIA_PAD}px`;
        const br = box.getBoundingClientRect();
        const dr = dia.getBoundingClientRect();
        const anchors = {};
        if (wide) {
          for (const L of LEVELS) {
            const row = q(root, `[data-level="${L.key}"]`).getBoundingClientRect();
            const tag = q(root, `.fn-tag-${L.key}`).getBoundingClientRect();
            anchors[L.key] = { x: row.left - br.left - 8, y: tag.top - br.top + tag.height / 2 };
          }
        }
        const g = { cx: dr.left - br.left + dr.width / 2, bottom: dr.bottom - br.top - DIA_PAD, R: D / 2, wide, anchors };
        const { nodes, label } = circleNodes(m, g);
        drawSvg(q(box, "svg"), w, Math.max(1, box.clientHeight), nodes, label);
      },
    };
  },
};


// ================================================================== Bottom-up

export const bottomUp = {
  head: { eyebrow: "Bottom-up", title: "Who we target",
    msg: "Households that fit the target customer profiles. Counted once the profiles are set." },
  mount(root) {
    root.innerHTML = `
      <section class="block" aria-labelledby="h-land">
        <div class="bhead"><h2 id="h-land">Where the count must land</h2><span class="bnote">Households, drawn to scale</span></div>
        <div class="bbody bu-land">${svgEl()}</div>
      </section>`;
    return {
      update(c) {
        const box = q(root, ".bu-land");
        const w = widthOf(box, 720);
        const m = c.levels();
        const { nodes, label } = landNodes(m.levels[1].bounds, w, { likely: !!(m.levels[2].likely && m.levels[2].likely.households) });
        drawSvg(q(box, "svg"), w, LAND_H, nodes, label);
      },
    };
  },
};

// ================================================================== Limits

const EFFECT_MARK = { too_high: "↑", too_low: "↓", either: "↕" };
const METHOD_NAMES = { "top-down": "Top-down", "comparison": "Comparison" };
const effTag = (e) => `<span class="eff eff-${e}"><span class="eff-m" aria-hidden="true">${EFFECT_MARK[e]}</span>${esc(LIMIT_EFFECTS[e])}</span>`;

/** "{years_buyer_keeps_car}" in a limit's text -> that setting's value (so the text never goes stale). */
function fillSettings(text, settings) {
  return String(text).replace(/\{([a-z0-9_]+)\}/g, (m, k) => {
    const v = settings[k];
    if (typeof v === "number" && Number.isFinite(v)) return v.toLocaleString("en-US", { maximumFractionDigits: 2 });
    return v === null || v === undefined || v === "" ? "our" : String(v);
  });
}

/** The Limits page of a method: its weak points in plain words, from the limits tab. */
export function limitsPage(method) {
  return {
    head: { eyebrow: METHOD_NAMES[method], title: "Limits of this method",
      msg: "Where this method could be wrong, and which way each weak point would push the result." },
    mount(root, c) {
      const rows = limitsOf(c.data, method);
      if (!rows.length) {
        root.innerHTML = `<p class="empty" data-v="limits" data-rows="0">No limits are listed for this method.</p>`;
        return {};
      }
      const count = (e) => rows.filter((r) => r.effect === e).length;
      const sum = Object.keys(LIMIT_EFFECTS).map((e) => `<li><b class="num">${count(e)}</b>${effTag(e)}</li>`).join("");
      let nLinks = 0;
      const items = rows.map((r, i) => {
        const links = r.where.filter((u) => targetExists(u.route, u.element)).map((u) => {
          nLinks++;
          return `<a href="#" data-route="${esc(u.route)}" data-el-target="${esc(u.element)}" data-jump="${esc(u.route)}#${esc(u.element)}">${esc(targetLabel(u.route, u.element))}</a>`;
        });
        return `<li class="lim" data-el="limit-${r.order}">
          <span class="lim-n num" aria-hidden="true">${i + 1}</span>
          <div class="lim-body">
            <h3>${esc(r.title)}</h3>
            <p>${esc(fillSettings(r.text, c.data.settings))}</p>
            <div class="lim-foot">${effTag(r.effect)}${links.length ? `<span class="lim-see"><span class="lim-see-k">See it</span>${links.join("")}</span>` : ""}</div>
          </div></li>`;
      }).join("");
      root.innerHTML = `<ul class="lim-sum" aria-label="Weak points by effect">${sum}</ul>
        <ol class="lim-list" data-v="limits" data-rows="${rows.length}">${items}</ol>`;
      q(root, ".lim-list").dataset.links = String(nLinks);
      const setLinks = (cc) => root.querySelectorAll("a[data-el-target]").forEach((a) => { a.href = cc.href(a.dataset.route, a.dataset.elTarget); });
      setLinks(c);
      return { update: setLinks };
    },
  };
}

// ================================================================== Sources

const METHOD_TITLES = { "top-down": "Top-down", "comparison": "Comparison", "bottom-up": "Bottom-up" };
const COMMERCIAL_ORDER = ["Allowed", "Not addressed", "Quoted figures only"];
const USE_CLASS = { "Allowed": "ok", "Not addressed": "none", "Quoted figures only": "quote" };
const USE_NOTE = {
  "Allowed": "the terms say commercial use is allowed",
  "Not addressed": "the terms say nothing about it, or no terms are published",
  "Quoted figures only": "we quote single published figures with the source named, and copy no tables or charts",
};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-11-28" -> "28 Nov 2026" */
const dateText = (d) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d ?? ""));
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : String(d ?? "");
};
const useTag = (state) => `<span class="use-tag ${USE_CLASS[state] ?? "none"}">${esc(state)}</span>`;

export const sources = {
  head: { eyebrow: "Sources", title: "Sources", msg: "Where each number comes from, where it is used, and why we may use it." },
  wide: true,
  mount(root) {
    root.innerHTML = `<div data-v="groups"></div>
      <section class="block terms" aria-labelledby="h-terms" data-v="terms"></section>`;
    return {
      update(c) {
        const groups = {};
        for (const src of c.data.sources) {
          const methods = src.usedIn.map((u) => methodOf(u.route)).filter(Boolean);
          const m = methods[0] ?? "other";
          (groups[m] ??= []).push(src);
        }
        const order = ["top-down", "comparison", "bottom-up", "other"].filter((m) => groups[m]);
        let nLinks = 0;
        const html = order.map((m) => {
          const rows = groups[m].map((src) => {
            const links = src.usedIn.map((u) => {
              const ok = pageOf(u.route) && ELEMENTS[u.route] && u.element in ELEMENTS[u.route];
              nLinks++;
              return ok ? `<li><a href="${esc(c.href(u.route, u.element))}" data-jump="${esc(u.route)}#${esc(u.element)}">${esc(targetLabel(u.route, u.element))}</a></li>`
                : `<li>${esc(u.route)}#${esc(u.element)}</li>`;
            }).join("");
            const url = src.url ? `<a class="ext" href="${esc(src.url)}" target="_blank" rel="noopener noreferrer">${esc(shortUrl(src.url))}</a>`
              : `<span class="none">No public link. ${esc(src.used_for ?? "")}</span>`;
            return `<tr data-src="${esc(src.key)}" data-el="src-${esc(src.key)}">
              <td><div class="src-name">${esc(src.name ?? src.key)}</div><div class="src-credit">${esc(src.credit_line ?? "")}</div></td>
              <td class="src-url" data-th="Link">${url}</td>
              <td data-th="Used in"><ul class="uses">${links}</ul></td></tr>`;
          }).join("");
          return `<section class="block srcgroup" aria-labelledby="sg-${m}"><div class="bhead"><h2 id="sg-${m}">${esc(METHOD_TITLES[m] ?? "Other")}</h2><span class="bnote">${groups[m].length} source${groups[m].length > 1 ? "s" : ""}</span></div>
            <table class="srctable"><colgroup><col style="width:44%"><col style="width:24%"><col style="width:32%"></colgroup>
            <thead><tr><th>Source and credit</th><th>Link</th><th>Used in</th></tr></thead><tbody>${rows}</tbody></table></section>`;
        }).join("");
        const box = q(root, '[data-v="groups"]');
        box.innerHTML = html;
        box.dataset.sources = String(c.data.sources.length);
        box.dataset.links = String(nLinks);

        // terms of use: one row per source, in the same order as the lists above
        const all = order.flatMap((m) => groups[m]);
        const states = new Set(all.map((x) => x.terms.commercialUse));
        const termRows = all.map((src) => {
          const tm = src.terms;
          const name = tm.url ? `<a class="ext" href="${esc(tm.url)}" target="_blank" rel="noopener noreferrer">${esc(tm.name)}</a>` : esc(tm.name);
          return `<tr data-terms="${esc(src.key)}">
            <td><div class="src-name">${esc(src.name ?? src.key)}</div></td>
            <td data-th="Terms">${name}</td>
            <td data-th="Commercial use">${useTag(tm.commercialUse)}</td>
            <td data-th="What we do">${esc(tm.condition)}</td>
            <td data-th="Checked" class="terms-date">${esc(dateText(tm.checked))}</td></tr>`;
        }).join("");
        const tbox = q(root, '[data-v="terms"]');
        tbox.innerHTML = `<div class="bhead"><h2 id="h-terms">Terms of use</h2><span class="bnote">${all.length} sources</span></div>
          <p class="terms-lead">Our own reading of each source's terms, on the date shown.</p>
          <ul class="terms-key">${COMMERCIAL_ORDER.filter((x) => states.has(x)).map((x) => `<li>${useTag(x)}<span>${esc(USE_NOTE[x])}</span></li>`).join("")}</ul>
          <table class="srctable termstable"><colgroup><col style="width:26%"><col style="width:26%"><col style="width:14%"><col style="width:23%"><col style="width:11%"></colgroup>
          <thead><tr><th>Source</th><th>Terms</th><th>Commercial use</th><th>What we do</th><th>Checked</th></tr></thead><tbody>${termRows}</tbody></table>`;
        tbox.dataset.rows = String(all.length);
      },
    };
  },
};

function shortUrl(u) {
  try {
    const x = new URL(u);
    const path = x.pathname.length > 28 ? x.pathname.slice(0, 26) + "…" : x.pathname;
    return x.host.replace(/^www\./, "") + (path === "/" ? "" : path);
  } catch (e) { return u; }
}
