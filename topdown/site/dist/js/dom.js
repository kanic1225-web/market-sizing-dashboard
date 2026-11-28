// Small DOM helpers: HTML escaping, a keyed SVG patcher (so charts move smoothly when the
// numbers change instead of being redrawn), and a number tween for key figures.
//
// Animation convention for every page (so all pages feel the same):
//  - a number:            tweenText(el, value, format)  counts to the new value (~380 ms);
//                         the final text is always exactly format(value)
//  - a text that changes: swap(el, text)                fades the new text in (0.26 s)
//  - SVG chart parts:     s(tag, { key, ... }) / charts.t(key, x, y, text, attrs) then
//                         drawSvg(svg, w, h, nodes); parts with the same key glide to their new
//                         place (rect x/y/width/height, circle, text tx/ty, path with morph:true);
//                         a count-up label: t(key, x, y, null, { count: value, fmt })
//  - HTML bars:           keep the elements, change style.width/left; CSS uses var(--t), var(--ease)
//  - prefers-reduced-motion switches all of it off (css/app.css).

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const reduceMotion = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

const NS = "http://www.w3.org/2000/svg";

/** Virtual SVG node: s("rect", { key, x, y, ... }, ...children). Text children are strings. */
export function s(tag, attrs = {}, ...children) {
  return { tag, attrs, children: children.flat().filter((c) => c !== null && c !== undefined && c !== false) };
}

// Geometry set as CSS too, so it can transition (Chrome, Safari); the attribute is the fallback.
const GEOM = { rect: ["x", "y", "width", "height"], circle: ["cx", "cy", "r"] };
const r2 = (v) => (typeof v === "number" ? Math.round(v * 100) / 100 : v);

function setAttrs(el, tag, attrs, fresh) {
  const geom = GEOM[tag] || [];
  for (const [k, v0] of Object.entries(attrs)) {
    if (k === "key") continue;
    const v = r2(v0);
    if (k === "tx" || k === "ty" || k === "morph" || k === "count" || k === "fmt") continue;
    if (v === null || v === undefined || v === false) { el.removeAttribute(k); continue; }
    if (k === "text") { if (el.textContent !== String(v)) el.textContent = String(v); continue; }
    if (k === "style") { el.setAttribute("style", v); continue; }
    if (el.getAttribute(k) !== String(v)) el.setAttribute(k, String(v));
    if (geom.includes(k)) el.style.setProperty(k, v + "px");
    if (k === "d" && tag === "path" && attrs.morph) el.style.setProperty("d", `path("${v}")`);
  }
  if (attrs.count !== undefined && attrs.count !== null) tweenText(el, attrs.count, attrs.fmt ?? String);
  if ("tx" in attrs || "ty" in attrs) {
    el.style.transform = `translate(${r2(attrs.tx ?? 0)}px, ${r2(attrs.ty ?? 0)}px)`;
  }
  if (!fresh && !("class" in attrs) && el.hasAttribute("class")) el.removeAttribute("class");
}

/** Patch the children of `parent` (an SVG element) to match the virtual nodes. */
export function patch(parent, vnodes) {
  const old = new Map();
  let auto = 0;
  for (const c of Array.from(parent.childNodes)) {
    if (c.nodeType === 1 && c.dataset.k) old.set(c.dataset.k, c); else parent.removeChild(c);
  }
  const keep = new Set();
  let prev = null;
  for (const v of vnodes) {
    if (typeof v === "string") continue;
    const key = v.attrs.key !== undefined ? `k:${v.attrs.key}` : `a:${v.tag}:${auto++}`;
    let el = old.get(key);
    let fresh = false;
    if (!el || el.tagName !== v.tag) {
      el = document.createElementNS(NS, v.tag);
      el.dataset.k = key;
      fresh = true;
    }
    setAttrs(el, v.tag, v.attrs, fresh);
    const kids = v.children.filter((c) => typeof c !== "string");
    const texts = v.children.filter((c) => typeof c === "string");
    if (kids.length) patch(el, kids);
    else if (texts.length && (el.textContent !== texts.join("") || tweens.has(el))) setText(el, texts.join(""));
    const next = prev ? prev.nextSibling : parent.firstChild;
    if (next !== el) parent.insertBefore(el, next);
    prev = el;
    keep.add(key);
  }
  for (const [k, el] of old) if (!keep.has(k)) el.remove();
}

/** Render virtual nodes into an <svg> of the given pixel size. */
export function drawSvg(svg, w, h, vnodes, label) {
  svg.setAttribute("viewBox", `0 0 ${Math.round(w)} ${Math.round(h)}`);
  svg.setAttribute("width", String(Math.round(w)));
  svg.setAttribute("height", String(Math.round(h)));
  svg.style.width = `${Math.round(w)}px`;
  svg.style.maxWidth = "100%";
  if (label !== undefined) svg.setAttribute("aria-label", label);
  patch(svg, vnodes);
}

const tweens = new WeakMap();
/**
 * Set an element's text to format(value), counting from the value it showed before.
 * The final text is always exactly format(value).
 */
export function tweenText(el, value, format) {
  if (!el) return;
  const prev = tweens.get(el);
  const from = prev ? prev.value : null;
  if (prev && prev.raf) cancelAnimationFrame(prev.raf);
  const final = format(value);
  if (from === null || !Number.isFinite(from) || !Number.isFinite(value) || from === value || reduceMotion()) {
    el.textContent = final;
    tweens.set(el, { value, raf: 0 });
    return;
  }
  const t0 = performance.now(), dur = 380;
  const st = { value, raf: 0 };
  tweens.set(el, st);
  const step = (t) => {
    const k = Math.min(1, (t - t0) / dur);
    const e = 1 - Math.pow(1 - k, 3);
    el.textContent = k >= 1 ? final : format(from + (value - from) * e);
    if (k < 1) st.raf = requestAnimationFrame(step);
  };
  st.raf = requestAnimationFrame(step);
}

/**
 * Set a text that is not a single number (for example "21% to 86%"): when it changes, the
 * new text fades in briefly (no movement; nothing with reduced motion).
 */
export function swap(el, text) {
  if (!el) return;
  const prev = tweens.get(el);
  if (prev && prev.raf) cancelAnimationFrame(prev.raf);
  tweens.delete(el);
  if (el.textContent === text) return;
  const had = el.textContent !== "";
  el.textContent = text;
  if (had && !reduceMotion()) {
    el.classList.remove("swap");
    void el.offsetWidth;
    el.classList.add("swap");
  }
}

/** Set text without animation (and forget any tween). */
export function setText(el, text) {
  if (!el) return;
  const prev = tweens.get(el);
  if (prev && prev.raf) cancelAnimationFrame(prev.raf);
  tweens.delete(el);
  el.textContent = text;
}

/** Width available to a chart container (falls back when not laid out yet). */
export function widthOf(el, fallback = 640) {
  const w = el ? el.clientWidth : 0;
  return w > 0 ? w : fallback;
}

/** Rough text width for chart label layout (sans-serif, px). */
export function textW(str, size = 12, bold = false) {
  let w = 0;
  for (const ch of String(str)) {
    if ("0123456789".includes(ch)) w += 0.556;
    else if (".,:;' ".includes(ch)) w += 0.278;
    else if ("ilj|".includes(ch)) w += 0.24;
    else if ("mwMW".includes(ch)) w += 0.85;
    else if (ch === ch.toUpperCase() && /[A-Z]/.test(ch)) w += 0.67;
    else w += 0.53;
  }
  return w * size * (bold ? 1.07 : 1);
}
