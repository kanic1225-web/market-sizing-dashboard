// Number formats and input parsing for the interface. No DOM code (the Node tests import it).
import { roundTo100 } from "./engine.js";

export const MINUS = "−";
const NF = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** Whole number with thousands separators. */
export function fmtInt(n) {
  if (n === null || n === undefined || !Number.isFinite(n)) return "–";
  const r = Math.round(n);
  return (r < 0 ? MINUS : "") + NF.format(Math.abs(r));
}

/** Households: rounded to the nearest 100, with separators. */
export function fmtHH(n) {
  return fmtInt(roundTo100(n));
}

/** A step's change as shown: roundTo100(after) - roundTo100(before), signed. */
export function stepChange(before, after) {
  return roundTo100(after) - roundTo100(before);
}

export function fmtSigned(n) {
  if (!Number.isFinite(n)) return "–";
  if (n === 0) return "0";
  return (n > 0 ? "+" : MINUS) + NF.format(Math.abs(Math.round(n)));
}

/** 0.3630 -> "36.3%" (digits = 1 by default). */
export function fmtPct(share, digits = 1) {
  if (share === null || share === undefined || !Number.isFinite(share)) return "–";
  const v = share * 100;
  const s = v.toFixed(digits);
  return (s.startsWith("-") ? MINUS + s.slice(1) : s) + "%";
}

/** A small share as a percent: one decimal, two below 0.1%: 0.00534 -> "0.5%", 0.00042 -> "0.04%". */
export function fmtSmallPct(share) {
  if (share === null || share === undefined || !Number.isFinite(share)) return "\u2013";
  return fmtPct(share, share > 0 && share < 0.001 ? 2 : 1);
}

/** A share as "1 in N", N = 1 / share, rounded to two significant figures from 100 up:
 *  0.00534 -> "1 in 190", 0.0217 -> "1 in 46". */
export function fmtOneIn(share) {
  if (!(share > 0) || !Number.isFinite(share)) return "\u2013";
  const n = 1 / share;
  const p = n < 100 ? 1 : Math.pow(10, Math.floor(Math.log10(n)) - 1);
  return `1 in ${fmtInt(Math.max(1, Math.round(n / p) * p))}`;
}

/** A rate as a percent, with one decimal only when it has one: 0.32 -> "32%", 0.876 -> "87.6%". */
export function fmtRate(share) {
  if (share === null || share === undefined || !Number.isFinite(share)) return "\u2013";
  const v = Math.round(share * 1000) / 10;
  return (Number.isInteger(v) ? String(v) : v.toFixed(1)) + "%";
}

/** One decimal at most, no trailing ".0": 21.2 -> "21.2", 42.0 -> "42". */
export function fmt1(n) {
  if (!Number.isFinite(n)) return "–";
  const s = (Math.round(n * 10) / 10).toFixed(1).replace(/\.0$/, "");
  return s.startsWith("-") ? MINUS + s.slice(1) : s;
}

/** 20000000 -> "20M", 23500000 -> "23.5M", 750000 -> "0.75M". */
export function fmtM(yen) {
  if (!Number.isFinite(yen)) return "–";
  const m = yen / 1e6;
  const s = String(Math.round(m * 1000) / 1000);
  return s + "M";
}

/** 500 -> "500 m", 1000 -> "1 km", 1500 -> "1.5 km" */
export function fmtDist(m) {
  if (!Number.isFinite(m)) return "–";
  return m < 1000 ? `${Math.round(m)} m` : `${Math.round(m / 100) / 10} km`;
}

/** A count as typed: "1,200" -> 1200. Empty -> null; not a number >= 0 -> NaN. */
export function parseCount(text) {
  const t = String(text ?? "").trim().replace(/[\s,_]/g, "");
  if (t === "") return null;
  if (!/^\d+(?:\.\d+)?$/.test(t)) return NaN;
  return Number(t);
}

/** Round axis ticks: about `count` steps from 0 to at least max. */
export function niceTicks(max, count = 4) {
  if (!(max > 0)) return [0, 1];
  const raw = max / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
  const out = [];
  for (let v = 0; v <= max + step * 1e-9; v += step) out.push(Math.round(v * 1e6) / 1e6);
  if (out[out.length - 1] < max - 1e-9) out.push(Math.round((out[out.length - 1] + step) * 1e6) / 1e6);
  return out;
}

// Age groups as written in the data: "under 25", "25 to 34", ..., "65 or more".
function ageSpan(label) {
  let m = /^under (\d+)$/.exec(label);
  if (m) return [0, Number(m[1]) - 1];
  m = /^(\d+) to (\d+)$/.exec(label);
  if (m) return [Number(m[1]), Number(m[2])];
  m = /^(\d+) or more$/.exec(label);
  if (m) return [Number(m[1]), Infinity];
  return null;
}

/**
 * The ticked age groups in words: "all ages", "under 45", "25 to 54", "45 or more", or a short
 * list when the groups are not next to each other ("under 25 or 45 to 54"). allAges: the
 * groups in order, from the data.
 */
export function ageWords(ticked, allAges) {
  const on = allAges.filter((a) => ticked.includes(a));
  if (on.length === 0) return "no age group";
  if (on.length === allAges.length) return "all ages";
  const spans = on.map(ageSpan);
  if (spans.some((x) => !x)) return on.join(", ");
  // join groups that are next to each other in the list
  const runs = [];
  allAges.forEach((a, i) => {
    if (!ticked.includes(a)) return;
    const last = runs[runs.length - 1];
    if (last && last.end === i - 1) last.end = i; else runs.push({ start: i, end: i });
  });
  const words = runs.map((r) => {
    const lo = ageSpan(allAges[r.start])[0], hi = ageSpan(allAges[r.end])[1];
    if (lo === 0) return `under ${hi + 1}`;
    if (hi === Infinity) return `${lo} or more`;
    return `${lo} to ${hi}`;
  });
  return words.length === 1 ? words[0] : words.slice(0, -1).join(", ") + " or " + words[words.length - 1];
}

/** Label of the age step: "Main earner under 45", "All ages", "No age group ticked". */
export function ageStepWords(ticked, allAges) {
  const a = ageWords(ticked, allAges);
  return a === "all ages" ? "All ages" : a === "no age group" ? "No age group ticked" : `Main earner ${a}`;
}

/** "Income 20,000,000 yen or more, main earner under 45" (both conditions together). */
export function affordWords(incomeYen, ticked, allAges, { short = false } = {}) {
  const a = ageWords(ticked, allAges);
  const age = a === "all ages" ? "all ages" : a === "no age group" ? "no age group ticked" : `main earner ${a}`;
  if (!(incomeYen > 0)) return `Any income, ${age}`;
  const inc = short ? `${fmtM(incomeYen)} yen or more` : `${fmtInt(incomeYen)} yen or more`;
  return `Income ${inc}, ${age}`;
}

/** 3235400 -> "3.2 million" (one decimal), 820000 -> "820,000". */
export function fmtMillion(n) {
  if (!Number.isFinite(n)) return "\u2013";
  return n >= 1e6 ? `${Math.round(n / 1e5) / 10} million` : fmtInt(n);
}
