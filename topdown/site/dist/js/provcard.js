// The source card: hovering (or focusing, or tapping) a value on a page shows where it comes
// from, worked out by provenance.js from the data. One card for the page.
//
// - Mouse: shows after a short delay; stays while the pointer is over the value or the card;
//   closes on leaving or Escape.
// - Keyboard: the value boxes of a page (its key numbers and charts, the elements with data-el)
//   are tab stops; focusing one shows its card, and Tab moves into the card's links. Values that
//   hold a control already (the step table's switches, the filters) show the card when that
//   control is focused. Single chart parts are mouse and touch only; their element's card
//   (on focus) lists the sources of all its parts.
// - Touch: a tap on a value opens the card, a tap elsewhere closes it; taps on links, buttons,
//   switches and the map keep their own actions.
import { resolveProv } from "./provenance.js";
import { esc } from "./dom.js";

const SHOW_MS = 300, HIDE_MS = 160, FIRST = 3;
// pages without source hovers (their rows are sources and limits themselves)
const NO_HOVER = (route) => route === "sources" || /\/limits$/.test(route);
const SKIP = "a, button, input, select, label, canvas, .help, .mapholder, .provcard";

export function installProvCard({ getRoute, getState, getData, href }) {
  const card = document.createElement("div");
  card.className = "provcard";
  card.setAttribute("role", "dialog");
  card.hidden = true;
  document.body.appendChild(card);
  let owner = null, showT = 0, hideT = 0, pointer = null, refocus = false;

  /** The value under an element, with its spec, or null. */
  function targetOf(el) {
    if (!(el instanceof Element) || NO_HOVER(getRoute())) return null;
    if (el.closest(".help")) return null;
    const inPage = el.closest("#page"), inPanel = el.closest("#filters");
    if (!inPage && !inPanel) return null;
    const p = el.closest("[data-prov]");
    if (p && (inPage ? p.closest("#page") : p.closest("#filters"))) return { node: p, spec: p.dataset.prov };
    const d = el.closest("[data-el]");
    if (!d || d.dataset.el === "map" || /^(src|limit)-/.test(d.dataset.el)) return null;
    const spec = `el:${getRoute()}#${d.dataset.el}`;
    // the panel: only our assumptions (example car, years kept); the help marks explain the rest
    if (inPanel) return /^el:/.test(spec) && resolveProv(spec, getData(), getState())?.sources.length === 0 ? { node: d, spec } : null;
    return { node: d, spec };
  }

  function render(info) {
    const items = [
      ...info.sources.map((s) => `<li class="pc-s"><span class="pc-n">${esc(s.name)}</span>` +
        `<a class="pc-go" href="${esc(href("sources", `src-${s.key}`))}">See in Sources</a></li>`),
      ...info.assumptions.map((a) => `<li class="pc-a">${esc(a.text)}</li>`),
    ];
    const more = items.length - FIRST;
    card.setAttribute("aria-label", info.heading);
    card.innerHTML = `<div class="pc-h">${esc(info.heading)}</div><ul class="pc-l">` +
      items.map((x, i) => (i >= FIRST && more > 1 ? x.replace("<li ", "<li hidden ") : x)).join("") + `</ul>` +
      (more > 1 ? `<button type="button" class="pc-more">+ ${more} more</button>` : "");
  }

  function place() {
    if (!owner) return;
    const vw = document.documentElement.clientWidth, vh = window.innerHeight;
    const w = Math.min(300, vw - 16);
    card.style.width = `${w}px`;
    let r = owner.node.getBoundingClientRect();
    // a big value (a whole chart): place next to the pointer, not over the whole box
    if (r.height > 140 && pointer && pointer.x >= r.left && pointer.x <= r.right && pointer.y >= r.top && pointer.y <= r.bottom) {
      r = { left: pointer.x - 10, right: pointer.x + 10, top: pointer.y - 14, bottom: pointer.y + 14, width: 20 };
    }
    card.style.maxHeight = "";
    card.classList.remove("scroll");
    let h = card.offsetHeight, top, left;
    const below = vh - r.bottom - 16, above = r.top - 16;
    const centred = () => Math.max(8, Math.min(vw - w - 8, r.left + Math.min(r.width, 260) / 2 - w / 2));
    if (h <= below) { top = r.bottom + 8; left = centred(); }                  // below the value
    else if (h <= above) { top = r.top - h - 8; left = centred(); }            // above it
    else if (r.right + 8 + w <= vw - 8 || r.left - w - 8 >= 8) {               // beside it
      left = r.right + 8 + w <= vw - 8 ? r.right + 8 : r.left - w - 8;
      top = Math.max(8, Math.min(vh - h - 8, r.top));
    } else {                                                                     // a long list on a small screen: scroll inside
      const room = Math.max(below, above);
      card.style.maxHeight = `${Math.max(120, room)}px`;
      card.classList.add("scroll");
      h = card.offsetHeight;
      top = below >= above ? r.bottom + 8 : Math.max(8, r.top - h - 8);
      left = centred();
    }
    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
  }

  function show(t) {
    clearTimeout(hideT); clearTimeout(showT);
    const info = resolveProv(t.spec, getData(), getState());
    if (!info) return;
    if (owner && owner.node !== t.node) owner.node.classList.remove("prov-on");
    owner = t;
    t.node.classList.add("prov-on");
    render(info);
    card.hidden = false;
    place();
    requestAnimationFrame(() => card.classList.add("on"));
  }
  function hide(now = false) {
    clearTimeout(showT); clearTimeout(hideT);
    const go = () => {
      card.classList.remove("on"); card.hidden = true;
      if (owner) owner.node.classList.remove("prov-on");
      owner = null;
    };
    if (now) go(); else hideT = setTimeout(go, HIDE_MS);
  }

  // mouse
  document.addEventListener("pointerover", (e) => {
    if (e.pointerType !== "mouse") return;
    if (card.contains(e.target)) { clearTimeout(hideT); return; }
    const t = targetOf(e.target);
    if (!t) { if (owner) hide(); else clearTimeout(showT); return; }
    t.node.classList.add("prov-hint");
    if (owner && owner.node === t.node) { clearTimeout(hideT); return; }
    clearTimeout(showT);
    showT = setTimeout(() => show(t), owner ? 120 : SHOW_MS);
  });
  document.addEventListener("pointerout", (e) => {
    if (e.pointerType !== "mouse") return;
    const t = targetOf(e.target);
    if (t && !(e.relatedTarget instanceof Node && t.node.contains(e.relatedTarget))) t.node.classList.remove("prov-hint");
  });
  document.addEventListener("pointermove", (e) => { if (e.pointerType === "mouse") pointer = { x: e.clientX, y: e.clientY }; }, { passive: true });
  card.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") hide(); });

  // touch: a tap opens, a tap elsewhere closes; nothing is prevented, so scrolling and other taps work
  document.addEventListener("click", (e) => {
    if (e.target instanceof Element && e.target.closest(".pc-more")) {
      const shown = [...card.querySelectorAll("li[hidden]")];
      shown.forEach((li) => { li.hidden = false; });
      // keep the focus in the card (removing the focused button would close it)
      const next = shown[0]?.querySelector("a") ?? card.querySelector("a");
      if (next) next.focus({ preventScroll: true, focusVisible: false });
      e.target.closest(".pc-more").remove();
      place();
      return;
    }
    if (card.contains(e.target)) { if (e.target.closest("a")) hide(true); return; }
    if (e.pointerType !== "touch" && e.pointerType !== "pen") return;
    const t = e.target instanceof Element && !e.target.closest(SKIP) ? targetOf(e.target) : null;
    if (t) { pointer = { x: e.clientX, y: e.clientY }; show(t); } else if (owner) hide(true);
  });

  // keyboard
  document.addEventListener("focusin", (e) => {
    if (card.contains(e.target)) { clearTimeout(hideT); return; }
    if (refocus) { refocus = false; return; }          // focus given back after Escape: stay closed
    const t = targetOf(e.target);
    if (t) {
      pointer = null;
      show(t);
      // Tab from the value goes into the card's links
      if (t.node === e.target && t.node.nextSibling !== card && !t.node.closest("svg, table")) t.node.after(card);
    } else if (owner) hide(true);
  });
  document.addEventListener("focusout", (e) => {
    if (!owner) return;
    if (e.relatedTarget instanceof Node && (card.contains(e.relatedTarget) || owner.node.contains(e.relatedTarget))) return;
    hide();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && owner) {
      const n = owner.node, back = card.contains(document.activeElement);
      hide(true);
      if (back && n.tabIndex >= 0) { refocus = true; n.focus(); }
    }
  });
  window.addEventListener("scroll", () => { if (owner) place(); }, { passive: true, capture: true });
  window.addEventListener("resize", () => { if (owner) place(); });

  return {
    /** After a page is drawn: its value boxes become tab stops (unless they hold a control). */
    decorate(root) {
      if (!card.hidden) hide(true);
      if (card.parentNode !== document.body) document.body.appendChild(card);
      if (NO_HOVER(getRoute())) return;
      root.querySelectorAll("[data-el]").forEach((el) => {
        if (el.dataset.el === "map" || el.matches("tr") || el.querySelector("a, button, input, select, canvas")) return;
        if (!resolveProv(`el:${getRoute()}#${el.dataset.el}`, getData(), getState())) return;
        if (!el.hasAttribute("tabindex")) el.tabIndex = 0;
      });
    },
    hide: () => hide(true),
  };
}
