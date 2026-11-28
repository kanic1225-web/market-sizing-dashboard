// Overview (the methods on one line of cars a year, each also in its own unit),
// Bottom-up (not done yet), Limits (the weak points of a method, from the limits tab),
// Sources (each source, where it is used, and its terms of use).
import { esc, tweenText, swap, drawSvg, widthOf } from "./dom.js";
import { fmtInt, fmtHH, fmt1, affordWords } from "./format.js";
import { ELEMENTS, pageOf, targetLabel, methodOf, targetExists } from "./registry.js";
import { limitsOf, LIMIT_EFFECTS } from "./engine.js";
import { oneLineNodes, ONE_LINE_H } from "./charts_overview.js";

const q = (root, sel) => root.querySelector(sel);
const svgEl = (label = "") => `<svg class="chart" role="img" aria-label="${esc(label)}"></svg>`;
const range = (lo, hi) => (fmtInt(lo) === fmtInt(hi) ? fmtInt(lo) : `${fmtInt(lo)}–${fmtInt(hi)}`);
const stepOn = (f, keys) => { const st = f.steps.find((x) => keys.includes(x.key)); return st ? st.on : true; };

// ================================================================== Overview

export const overview = {
  head: () => ({ eyebrow: "Overview", title: "How many could buy the car?",
    msg: "All methods on one line of cars a year. Each also keeps its own unit." }),
  mount(root) {
    root.innerHTML = `
      <section class="block" aria-labelledby="h-ovr">
        <div class="bhead"><h2 id="h-ovr">Cars a year</h2><span class="bnote" data-v="scale"></span></div>
        <div class="bbody ov-line" data-el="range-chart">${svgEl()}</div>
        <ul class="ov-methods">
          <li class="ov-m" data-el="td-result">
            <i class="ov-key ov-key-td" aria-hidden="true"></i>
            <div class="ov-m-body">
              <div class="ov-m-name">Top-down</div>
              <div class="ov-m-head"><b class="num" data-v="tdc"></b> <span data-v="tdcu"></span></div>
              <div class="ov-m-sub"><span class="num" data-v="td"></span> households. <span data-v="tdw"></span></div>
              <a class="ov-m-go" href="#" data-go="top-down/overview">See the steps <span aria-hidden="true">→</span></a>
            </div>
          </li>
          <li class="ov-m" data-el="cmp-result">
            <i class="ov-key ov-key-cm" aria-hidden="true"></i>
            <div class="ov-m-body">
              <div class="ov-m-name">Comparison</div>
              <div class="ov-m-head"><b class="num" data-v="cmc"></b> <span data-v="cmu"></span></div>
              <div class="ov-m-sub" data-v="cms"></div>
              <a class="ov-m-go" href="#" data-go="comparison/overview">See the cases <span aria-hidden="true">→</span></a>
            </div>
          </li>
          <li class="ov-m">
            <i class="ov-key ov-key-none" aria-hidden="true"></i>
            <div class="ov-m-body">
              <div class="ov-m-name">Bottom-up</div>
              <div class="ov-m-head muted">Not done yet</div>
              <a class="ov-m-go" href="#" data-go="bottom-up">Open <span aria-hidden="true">→</span></a>
            </div>
          </li>
        </ul>
        <p class="ov-conv" data-v="conv"></p>
      </section>`;
    return {
      update(c) {
        const r = c.range();
        const [td, cm] = r.lanes;
        const ff = c.funnel();
        const years = r.yearsBuyerKeepsCar;
        root.querySelectorAll("[data-go]").forEach((a) => { a.href = c.href(a.dataset.go); });

        // the methods, each with its own unit next to cars a year
        tweenText(q(root, '[data-v="td"]'), td.households.value, fmtHH);
        const incOn = stepOn(ff, ["income", "afford"]), ageOn = stepOn(ff, ["age"]);
        swap(q(root, '[data-v="tdw"]'), affordWords(incOn ? ff.filters.incomeYen : 0, ageOn ? ff.filters.ages : c.data.ages, c.data.ages) + ".");
        if (td.status === "ok") {
          tweenText(q(root, '[data-v="tdc"]'), td.value, fmtInt);
          swap(q(root, '[data-v="tdcu"]'), "cars a year");
        } else {
          swap(q(root, '[data-v="tdc"]'), "");
          swap(q(root, '[data-v="tdcu"]'), "Type the years a buyer keeps a car in the filters.");
        }
        const per100 = `${range(cm.per100.low, cm.per100.high)} per 100 petrol cars sold a year`;
        if (cm.status === "cars") {
          swap(q(root, '[data-v="cmc"]'), range(cm.low, cm.high));
          swap(q(root, '[data-v="cmu"]'), "cars a year");
          swap(q(root, '[data-v="cms"]'), `${per100}${cm.capped && cm.capped.high ? ", held to the supply cap" : ""}.`);
        } else {
          swap(q(root, '[data-v="cmc"]'), "");
          swap(q(root, '[data-v="cmu"]'), "Waiting for the petrol model's sales in Japan");
          swap(q(root, '[data-v="cms"]'), `${per100}.`);
        }
        q(root, '[data-el="cmp-result"]').classList.toggle("is-waiting", cm.status !== "cars");

        // the one line
        const box = q(root, '[data-el="range-chart"]');
        const w = widthOf(box, 720);
        const { nodes, sc, label } = oneLineNodes(r.lanes, w);
        drawSvg(box.querySelector("svg"), w, ONE_LINE_H, nodes, label);
        // only the log scale is named (its spacing would mislead otherwise); a straight scale needs no note
        swap(q(root, '[data-v="scale"]'), sc.log ? "Log scale" : "");
        const yTxt = years === null ? "the years a buyer keeps a car" : `${fmt1(years)} years a buyer keeps a car`;
        const capTxt = cm.status === "cars" && cm.supplyCap !== null ? ", held to the supply cap" : "";
        const salesTxt = cm.status === "cars" ? ` (${fmtInt(cm.petrolSalesPerYear)} a year)` : "";
        swap(q(root, '[data-v="conv"]'), `Cars a year = households ÷ ${yTxt} (top-down), or the yearly sales in Japan of the petrol model it replaces${salesTxt} × keep rate${capTxt} (comparison).`);
      },
    };
  },
};


// ================================================================== Bottom-up

export const bottomUp = {
  head: { eyebrow: "Bottom-up", title: "Bottom-up", msg: "" },
  mount(root) {
    root.innerHTML = `<div class="calm"><div class="big">Not done yet</div></div>`;
    return {};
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
