// Read the dashboard's tabs from a public Google Sheet (CSV export) into the snapshot shape.
// No dependencies. Used by worker.js and by the Node tests.

import { TAB_COLUMNS, OPTIONAL_TAB_COLUMNS, dataFromTabs } from "../dist/js/engine.js";

export const TABS = Object.keys(TAB_COLUMNS);
// Optional tabs: read when the sheet has them; left out (not an error) when missing,
// unreadable or without their columns.
export const OPTIONAL_TABS = Object.keys(OPTIONAL_TAB_COLUMNS);

/** CSV text -> array of rows (arrays of strings). Handles quotes, "" escapes, CRLF, BOM. */
export function parseCsv(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows = [];
  let row = [], cell = "", i = 0, quoted = false;
  while (i < text.length) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i += 2; continue; }
        quoted = false; i++; continue;
      }
      cell += ch; i++; continue;
    }
    if (ch === '"') { quoted = true; i++; continue; }
    if (ch === ",") { row.push(cell); cell = ""; i++; continue; }
    if (ch === "\r") { i++; continue; }
    if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; i++; continue; }
    cell += ch; i++;
  }
  if (quoted) throw new Error("CSV: unclosed quote");
  if (cell !== "" || row.length > 0) { row.push(cell); rows.push(row); }
  return rows;
}

const NUM = /^[+-]?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?([eE][+-]?\d+)?%?$|^[+-]?\.\d+%?$/;

/**
 * One cell's text -> value. Same rule as build_data.py's convert_cell:
 * "" -> null; TRUE/FALSE -> boolean; numbers with thousands separators ("1,800") or a
 * percent sign ("36.30%" -> 0.363) -> number; anything else -> trimmed text.
 */
export function convertCell(text) {
  const t = String(text ?? "").trim();
  if (t === "") return null;
  const up = t.toUpperCase();
  if (up === "TRUE" || up === "FALSE") return up === "TRUE";
  if (NUM.test(t)) {
    const pct = t.endsWith("%");
    let v = Number(t.replace(/%$/, "").replace(/,/g, ""));
    if (pct) v = v / 100;
    return v;
  }
  return t;
}

/** CSV text of one tab -> array of row objects (header row = column names). */
export function csvToRows(text) {
  const rows = parseCsv(text);
  if (rows.length === 0) return [];
  const head = rows[0].map((h) => h.trim());
  const out = [];
  for (const r of rows.slice(1)) {
    if (r.every((c) => c.trim() === "")) continue;
    const obj = {};
    head.forEach((h, j) => {
      if (h === "") return; // empty columns the sheet may add
      obj[h] = convertCell(r[j] ?? "");
    });
    out.push(obj);
  }
  return out;
}

/** Word that stands in for the sheet id in any text that may leave the Worker or a script. */
export const SECRET_WORD = "(sheet id)";

/**
 * Replace every copy of the secret sheet id in text (as typed and URL-encoded) with
 * SECRET_WORD. Empty secret: text unchanged. Use before cutting text short, so no part of
 * the id survives a cut.
 */
export function scrubSecret(text, secret) {
  let out = String(text ?? "");
  const id = String(secret ?? "").trim();
  if (!id) return out;
  for (const form of new Set([id, encodeURIComponent(id), encodeURIComponent(encodeURIComponent(id))])) {
    out = out.split(form).join(SECRET_WORD);
  }
  return out;
}

export function sheetCsvUrl(sheetId, tab) {
  return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}` +
    `/gviz/tq?tqx=out:csv&headers=1&sheet=${encodeURIComponent(tab)}`;
}

/**
 * Fetch every tab and return { schema, tabs }. Throws an Error with a short reason when a
 * tab cannot be fetched, is not CSV, or does not pass the engine's checks.
 * (gviz returns the FIRST tab when the name is unknown, so the column check is what
 * catches a missing tab.)
 */
export async function loadFromSheet(sheetId, fetchFn = fetch) {
  const texts = await Promise.all(TABS.map(async (tab) => {
    let res;
    try {
      res = await fetchFn(sheetCsvUrl(sheetId, tab), { headers: { accept: "text/csv" } });
    } catch (e) {
      throw new Error(`cannot reach the sheet (${tab}): ${e && e.message ? e.message : e}`);
    }
    if (!res.ok) throw new Error(`sheet tab ${tab}: HTTP ${res.status}`);
    const type = res.headers.get("content-type") || "";
    if (type.includes("text/html")) throw new Error(`sheet tab ${tab}: not public (got a web page)`);
    return [tab, await res.text()];
  }));
  const tabs = {};
  for (const [tab, text] of texts) {
    try {
      tabs[tab] = csvToRows(text);
    } catch (e) {
      throw new Error(`sheet tab ${tab}: ${e.message}`);
    }
  }
  for (const [tab, cols] of Object.entries(TAB_COLUMNS)) {
    const first = tabs[tab][0];
    if (!first) throw new Error(`sheet tab ${tab} is missing or empty`);
    const miss = cols.filter((c) => !(c in first));
    if (miss.length) throw new Error(`sheet tab ${tab} is missing or malformed (no column ${miss[0]})`);
  }
  const optional = await Promise.all(OPTIONAL_TABS.map(async (tab) => {
    try {
      const res = await fetchFn(sheetCsvUrl(sheetId, tab), { headers: { accept: "text/csv" } });
      if (!res.ok) return [tab, null];
      const type = res.headers.get("content-type") || "";
      if (type.includes("text/html")) return [tab, null];
      const rows = csvToRows(await res.text());
      const first = rows[0];
      // gviz answers an unknown tab name with the first tab: the column check catches it
      if (!first || OPTIONAL_TAB_COLUMNS[tab].some((c) => !(c in first))) return [tab, null];
      return [tab, rows];
    } catch (e) {
      return [tab, null];
    }
  }));
  for (const [tab, rows] of optional) if (rows) tabs[tab] = rows;
  // a bad required tab rejects the sheet; a bad optional tab is dropped on its own
  const required = Object.fromEntries(TABS.map((t) => [t, tabs[t]]));
  try {
    dataFromTabs({ schema: 1, tabs: required });
  } catch (e) {
    throw new Error(`sheet data malformed: ${e.message}`);
  }
  const out = { ...required };
  for (const tab of OPTIONAL_TABS) {
    if (!tabs[tab]) continue;
    try {
      dataFromTabs({ schema: 1, tabs: { ...required, [tab]: tabs[tab] } });
      out[tab] = tabs[tab];
    } catch (e) { /* left out: the page shows nothing for it */ }
  }
  return { schema: 1, tabs: out };
}
