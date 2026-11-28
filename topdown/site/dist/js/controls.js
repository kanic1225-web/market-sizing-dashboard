// Shared form controls (HTML builders and their update functions).
import { esc } from "./dom.js";
import { fmtRate as fmtPct, fmtM } from "./format.js";

let uid = 0;
export const nextId = (p = "c") => `${p}${++uid}`;

/** Segmented single choice. options: [{ value, label }]. */
export function segHtml(name, options, value, cls = "", attrs = "") {
  return `<div class="seg ${cls}" role="radiogroup" ${attrs}>` + options.map((o) =>
    `<label><input type="radio" name="${esc(name)}" value="${esc(o.value)}"${String(o.value) === String(value) ? " checked" : ""}><span>${esc(o.label)}</span></label>`).join("") + "</div>";
}
export function segSet(root, name, value) {
  root.querySelectorAll(`input[name="${CSS.escape(name)}"]`).forEach((i) => { i.checked = i.value === String(value); });
}

export function switchHtml(label, checked, attrs = "", lblCls = "") {
  return `<label class="switch" ${attrs}><input type="checkbox"${checked ? " checked" : ""}><span class="track" aria-hidden="true"></span><span class="lbl ${lblCls}">${esc(label)}</span></label>`;
}

/** Marks of a step rate: [{ key, label, value }] from the steps tab. */
export function rateMarks(data, step) {
  const r = data.stepRates[step];
  const m = [];
  if (r.strict !== null) m.push({ key: "strict", label: "strict", value: r.strict });
  if (r.low !== null) m.push({ key: "low", label: "low", value: r.low });
  m.push({ key: "rate", label: "start", value: r.rate });
  if (r.high !== null) m.push({ key: "high", label: "high", value: r.high });
  return m.sort((a, b) => a.value - b.value);
}

/**
 * Rate slider with marks. Positions are shares of 0 to 100%. minGap: the smallest distance
 * (in % of the width) two mark labels may have on one row; closer marks go to a second row.
 */
export function rateSliderHtml(data, step, value, { big = false, minGap = 16, attrs = "", label = "" } = {}) {
  const marks = rateMarks(data, step);
  const rows = [];
  const lastX = [-1e9, -1e9];
  for (const m of marks) {
    const x = m.value * 100;
    const row = x - lastX[0] >= minGap ? 0 : x - lastX[1] >= minGap ? 1 : 0;
    lastX[row] = x;
    rows.push(row);
  }
  const two = rows.includes(1);
  const h = (big ? 42 : 34) + (two ? (big ? 34 : 31) : 0);
  const btns = marks.map((m, i) => {
    const x = m.value * 100;
    const shift = x > 92 ? "-88%" : x < 8 ? "-12%" : "-50%";
    return `<button type="button" class="mark ${m.key}" data-v="${m.value}" style="left:${x}%;top:${rows[i] * (big ? 34 : 31)}px;transform:translateX(${shift})" aria-label="Set to ${m.label}: ${fmtPct(m.value)}"><b>${fmtPct(m.value)}</b>${esc(m.label)}</button>`;
  }).join("");
  return `<div class="slider" data-step="${step}" ${attrs}>` +
    `<input type="range" min="0" max="1000" step="1" value="${Math.round(value * 1000)}" aria-label="${esc(label)}" style="--fill:${value * 100}%">` +
    `<div class="marks${big ? " big" : ""}" style="height:${h}px">${btns}</div></div>`;
}

/** Bind a rate slider: onChange(share). Returns update(share). */
export function bindRateSlider(root, onChange) {
  const inp = root.querySelector('input[type="range"]');
  const fire = () => onChange(Number(inp.value) / 1000);
  inp.addEventListener("input", fire);
  root.querySelectorAll(".mark").forEach((b) => b.addEventListener("click", () => onChange(Number(b.dataset.v))));
  return (v) => {
    const n = String(Math.round(v * 1000));
    if (inp.value !== n) inp.value = n;
    inp.style.setProperty("--fill", `${v * 100}%`);
    inp.setAttribute("aria-valuetext", fmtPct(v));
  };
}

/** Set an input's value unless the viewer is typing in it. */
export function setInput(inp, text) {
  if (!inp || document.activeElement === inp) return;
  if (inp.value !== text) inp.value = text;
}

/**
 * Income line slider: range and step from the settings tab; the survey's own steps are marked
 * under the track (and offered to the browser as snap points).
 */
export function incomeSliderHtml(range, id, value, attrs = "") {
  const pct = (v) => (v - range.min) / (range.max - range.min) * 100;
  let lastLabel = -1e9;
  const marks = range.steps.map((v) => `<i style="left:${pct(v)}%"></i>`).join("");
  const labels = [...range.steps, range.max].filter((v, i, a) => a.indexOf(v) === i).map((v) => {
    const x = pct(v);
    if (x - lastLabel < 18 && v !== range.max) return "";
    if (v === range.max && x - lastLabel < 12) return "";
    lastLabel = x;
    const shift = x > 92 ? "-100%" : x < 4 ? "0" : "-50%";
    return `<span style="left:${x}%;transform:translateX(${shift})">${v === 0 ? "0" : fmtM(v)}</span>`;
  }).join("");
  const list = range.steps.map((v) => `<option value="${v}"></option>`).join("");
  return `<div class="slider income" ${attrs}>` +
    `<input type="range" id="${id}" min="${range.min}" max="${range.max}" step="${range.step}" value="${value}" list="${id}-dl" style="--fill:${pct(value)}%">` +
    `<datalist id="${id}-dl">${list}</datalist>` +
    `<div class="iticks" aria-hidden="true">${marks}</div><div class="ilabels" aria-hidden="true">${labels}</div></div>`;
}

/** Bind the income slider; changes are passed on at most once a frame while dragging. */
export function bindIncomeSlider(root, range, onChange) {
  const inp = root.querySelector('input[type="range"]');
  let raf = 0;
  inp.addEventListener("input", () => {
    inp.style.setProperty("--fill", `${(Number(inp.value) - range.min) / (range.max - range.min) * 100}%`);
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; onChange(Number(inp.value)); });
  });
  return (v, text) => {
    if (document.activeElement !== inp || inp.value === String(v)) inp.value = String(v);
    inp.style.setProperty("--fill", `${(Math.min(v, range.max) - range.min) / (range.max - range.min) * 100}%`);
    inp.setAttribute("aria-valuetext", text);
  };
}
