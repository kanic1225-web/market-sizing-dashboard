// The sidebar: a compact list of pages. Top-level rows have a small two-tone filled icon (a
// darker and a lighter part, coloured by CSS: grey at rest, navy for the open group or the
// current page). Groups open and close with an animated height and a rotating chevron; their
// sub-pages are text only, beside a thin guide line. The current page sits on a soft
// light-grey rounded rectangle. Built once; update() only changes classes and links, so every
// change is animated by CSS.
import { NAV } from "./registry.js";
import { esc } from "./dom.js";

// d = darker part, l = lighter part (fills set in CSS)
const ico = (inner) => `<svg class="ico" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">${inner}</svg>`;

/** Two-tone icons of the top-level rows. */
export const TOP_ICONS = {
  "overview": ico('<rect class="d" x="3" y="3" width="6" height="6" rx="1.6"/><rect class="l" x="11" y="3" width="6" height="6" rx="1.6"/>' +
    '<rect class="l" x="3" y="11" width="6" height="6" rx="1.6"/><rect class="d" x="11" y="11" width="6" height="6" rx="1.6"/>'),
  "top-down": ico('<path class="l" d="M3.2 3.5h13.6a.8.8 0 0 1 .62 1.3L13.6 9.6H6.4L2.58 4.8a.8.8 0 0 1 .62-1.3z"/>' +
    '<path class="d" d="M7.6 11h4.8v4.3a1 1 0 0 1-.55.9l-3.1 1.55a.8.8 0 0 1-1.15-.72z"/>'),
  "bottom-up": ico('<rect class="l" x="7" y="2.5" width="6" height="4" rx="1.2"/><rect class="l" x="5" y="7.8" width="10" height="4" rx="1.2"/>' +
    '<rect class="d" x="3" y="13.1" width="14" height="4.4" rx="1.3"/>'),
  "comparison": ico('<rect class="l" x="3" y="8.5" width="5.5" height="9" rx="1.3"/><rect class="d" x="11.5" y="2.5" width="5.5" height="15" rx="1.3"/>'),
  "sources": ico('<rect class="l" x="5.5" y="2.5" width="11" height="15" rx="1.6"/><rect class="d" x="3.5" y="2.5" width="4" height="15" rx="1.3"/>' +
    '<rect class="d" x="9.5" y="6" width="5" height="1.7" rx=".85"/><rect class="d" x="9.5" y="9.3" width="3.6" height="1.7" rx=".85"/>'),
};

// points down when open; CSS turns it to point right when closed
const CHEV = '<svg class="chev" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5.5 7.75l4.5 4.5 4.5-4.5"/></svg>';

export function mountNav(ul, data, { onNavigate } = {}) {
  const caseLabel = (role) => data.comparison.cases.find((x) => x.role === role)?.label ?? "";
  const open = new Set();
  ul.innerHTML = NAV.map((n) => {
    const icon = TOP_ICONS[n.group ?? n.route] ?? "";
    if (!n.group || !n.children.length) {
      const tag = n.group === "bottom-up" ? '<span class="badge">Not done yet</span>' : "";
      return `<li class="top"><a class="row" href="#" data-route="${n.route}">${icon}<span class="lbl">${esc(n.title)}</span>${tag}</a></li>`;
    }
    // sub-pages: one short line each; a comparison case's name is in the tooltip (the page names it too)
    const sub = n.children.map((c) => {
      const tip = c.caseRole ? ` title="${esc(`${c.title}: ${caseLabel(c.caseRole)}`)}"` : "";
      return `<li><a class="subrow" href="#" data-route="${c.route}"${tip}>${esc(c.title)}</a></li>`;
    }).join("");
    return `<li class="grp" data-group="${n.group}"><button type="button" class="row grow" aria-expanded="false" aria-controls="grp-${n.group}">` +
      `${icon}<span class="lbl">${esc(n.title)}</span>${CHEV}</button>` +
      `<div class="grp-body" id="grp-${n.group}"><div class="grp-inner"><ul class="sub">${sub}</ul></div></div></li>`;
  }).join("");

  function setOpen(g, on) {
    const li = ul.querySelector(`li.grp[data-group="${g}"]`);
    if (!li) return;
    if (on) open.add(g); else open.delete(g);
    li.classList.toggle("open", on);
    li.querySelector(".grow").setAttribute("aria-expanded", String(on));
    // links in a closed group are out of the tab order
    li.querySelectorAll(".subrow").forEach((a) => { a.tabIndex = on ? 0 : -1; });
  }
  NAV.filter((n) => n.group && n.children.length).forEach((n) => setOpen(n.group, false));

  ul.addEventListener("click", (e) => {
    const b = e.target.closest("button.grow");
    if (b) { const g = b.closest("li.grp").dataset.group; setOpen(g, !open.has(g)); return; }
    if (e.target.closest("a[data-route]") && onNavigate) onNavigate();
  });

  return {
    /** route: current page; group: its group; href(route): link with the current filters. */
    update(route, group, href, { openCurrent = false } = {}) {
      if (openCurrent && group) setOpen(group, true);
      ul.querySelectorAll("a[data-route]").forEach((a) => {
        const r = a.dataset.route;
        const h = href(r);
        if (a.getAttribute("href") !== h) a.setAttribute("href", h);
        if (r === route) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
      });
      ul.querySelectorAll("li.grp").forEach((li) => li.classList.toggle("has-current", li.dataset.group === group));
    },
    setOpen,
    isOpen: (g) => open.has(g),
  };
}
