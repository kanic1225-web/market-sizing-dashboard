// Question-mark help next to hard labels (button.help), and the same explanation on hover or
// focus of a few plain buttons that carry data-tip="<key>" (their clicks are left alone). Hover, keyboard focus or a tap shows a short
// explanation; it closes on leaving, Escape, or a tap elsewhere. One popover for the page,
// placed above the label (or below the control when there is no room above), so it never
// covers the control it explains, and kept inside the screen.
import { incomeCoverage, PARKING_RULES } from "./engine.js";
import { esc } from "./dom.js";
import { fmtInt, fmtRate, fmtMillion } from "./format.js";

const PRIVATE = "What you type stays on this device. It is never saved or sent.";

/** The explanations. Numbers in them come from the data. */
export function helpTexts(data) {
  const cov = incomeCoverage(data);
  const r = data.stepRates;
  return {
    income: `Households whose yearly income, before tax, is at or above this line. ` +
      `About ${fmtMillion(cov.unknown)} households (${fmtInt(cov.unknown)}) did not report their income or age in the survey, so they are never counted.`,
    ages: "The age of the person who earns the most in the household. Only the ticked age groups are counted.",
    car: `Weight and size of the car, used to check mechanical parking. The numbers shown are examples, not a real car. ${PRIVATE}`,
    rule: `A mechanical lot has many spaces with different limits. ${PARKING_RULES.any}: the lot fails if even one space cannot take the car's weight. ` +
      `${PARKING_RULES.every}: it fails only if no space can take the weight. ${PARKING_RULES.every_size}: the same, checking weight, width, length and height.`,
    distance: "An apartment can charge if a public charger is within this straight-line distance. The share comes from Tokyo's 23 wards and is used for all of Japan.",
    dealers: "Many public chargers are at car dealers, and some are open only in business hours. Switch this off to leave them out.",
    ...Object.fromEntries(Object.values(r).map((st) => [st.key, stepHelp(st)])),
    steps: "Switch a step off to let every household pass it. This shows how much one step matters.",
    reset: "Reset puts back the starting values of only the filters shown on this page. Filters of other pages are not changed. To reset everything, use Reset all at the top.",
    reset_all: "Reset puts back the starting values of only the filters shown on this page, and switches every step back on. Filters of other pages are not changed. To reset everything, use Reset all at the top.",
    reset_everything: "Puts every filter on every page back to its standard value.",
    years: "How many years a buyer keeps a car before buying the next one. It turns cars a year into households that own one (cars a year \u00d7 years), and households into cars a year (households \u00f7 years). This is our own assumption, not taken from a source.",
    tam: "TAM, the whole market: every household that could buy the car. It can pay for it, can park and charge it, and already has a car. Counted with the top-down method.",
    sam: "SAM, the part of the market we aim at: the households that fit the profiles of the customers we target. A plain count, with no guess of who will buy. Counted with the bottom-up method once the profiles are set.",
    som: "SOM, the part of the market we expect to win: the households expected to own the car. Cars sold a year, from the comparison method, \u00d7 the years a buyer keeps a car.",
  };
}

/** The question mark of a rate step, from its row of the steps tab. */
function stepHelp(st) {
  const marks = [["low", st.low], ["start", st.rate], ["high", st.high]].filter(([, v]) => v !== null)
    .map(([k, v]) => `${k} (${fmtRate(v)})`);
  const list = marks.length > 1 ? `${marks.slice(0, -1).join(", ")} and ${marks[marks.length - 1]}` : marks[0];
  const what = st.help || `Share of households kept by the step "${st.label}".`;
  return `${what} ${list.charAt(0).toUpperCase()}${list.slice(1)} come from surveys; see the ${st.label} page.` +
    (st.strict !== null ? ` Strict (${fmtRate(st.strict)}) is a stricter reading of the same survey.` : "");
}

let TEXTS = {};
let tip = null, owner = null, hideT = 0;

/** The question-mark button for a help key. */
export function helpBtn(key, about = "") {
  return `<button type="button" class="help" data-help="${esc(key)}" aria-label="What is ${esc(about || "this")}?" aria-expanded="false">?</button>`;
}

function place(btn) {
  const vw = document.documentElement.clientWidth, vh = window.innerHeight;
  const w = Math.min(300, vw - 24);
  tip.style.width = `${w}px`;
  const b = btn.getBoundingClientRect();
  // the control the button explains: its group (or the label row when there is none)
  const group = btn.closest(".fgroup") ?? btn.closest(".field, .bhead, .lane-label, .filters-head") ?? btn.parentElement;
  const g = group.getBoundingClientRect();
  const h = tip.offsetHeight;
  let top = b.top - h - 10;                                     // above the question mark
  let below = false;
  if (top < 8) { top = Math.min(vh - h - 8, g.bottom + 10); below = true; }   // below the whole control
  let left = b.left + b.width / 2 - w / 2;
  left = Math.max(12, Math.min(vw - w - 12, left));
  tip.style.left = `${left}px`;
  tip.style.top = `${Math.max(8, top)}px`;
  tip.classList.toggle("below", below);
  tip.style.setProperty("--ax", `${Math.max(12, Math.min(w - 12, b.left + b.width / 2 - left))}px`);
}

function show(btn) {
  clearTimeout(hideT);
  const key = btn.dataset.help ?? btn.dataset.tip;
  if (!TEXTS[key]) return;
  if (owner && owner !== btn && owner.dataset.help) owner.setAttribute("aria-expanded", "false");
  owner = btn;
  tip.textContent = TEXTS[key];
  tip.hidden = false;
  if (btn.dataset.help) btn.setAttribute("aria-expanded", "true");
  btn.setAttribute("aria-describedby", "helptip");
  place(btn);
  requestAnimationFrame(() => tip.classList.add("on"));
}
function hide(now = false) {
  clearTimeout(hideT);
  const go = () => {
    if (!tip) return;
    tip.classList.remove("on");
    tip.hidden = true;
    if (owner) { if (owner.dataset.help) owner.setAttribute("aria-expanded", "false"); owner.removeAttribute("aria-describedby"); }
    owner = null;
  };
  if (now) go(); else hideT = setTimeout(go, 120);
}

/** Install once: one popover and the event handlers for every question mark. */
export function installHelp(data) {
  TEXTS = helpTexts(data);
  if (tip) return;
  tip = document.createElement("div");
  tip.className = "helptip";
  tip.id = "helptip";
  tip.setAttribute("role", "tooltip");
  tip.hidden = true;
  document.body.appendChild(tip);
  const isHelp = (e) => e.target instanceof Element && e.target.closest("button.help");
  const isTip = (e) => e.target instanceof Element && e.target.closest("[data-tip]");
  const either = (e) => isHelp(e) || isTip(e);
  document.addEventListener("pointerover", (e) => { const b = either(e); if (b && e.pointerType === "mouse") show(b); });
  document.addEventListener("pointerout", (e) => { const b = either(e); if (b && e.pointerType === "mouse" && b === owner) hide(); });
  document.addEventListener("focusin", (e) => { const b = either(e); if (b && (b.matches("button.help") || b.matches(":focus-visible"))) show(b); });
  document.addEventListener("focusout", (e) => { const b = either(e); if (b && b === owner) hide(); });
  document.addEventListener("click", (e) => {
    const b = isHelp(e);
    if (b) { e.preventDefault(); if (owner === b && !tip.hidden && e.pointerType !== "mouse") hide(true); else show(b); return; }
    if (owner) hide(true);
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && owner) { const b = owner; hide(true); b.focus(); e.stopPropagation(); } }, true);
  window.addEventListener("scroll", () => { if (owner) place(owner); }, { passive: true, capture: true });
  window.addEventListener("resize", () => { if (owner) place(owner); });
}

