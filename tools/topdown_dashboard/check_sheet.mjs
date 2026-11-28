// Check the live Google Sheet against the saved copy (topdown/site/dist/data/snapshot.json).
// Reads the sheet the way the Worker does (loadFromSheet in topdown/site/src/sheet_data.js),
// then compares tab by tab: same tabs, same number of rows, every row the same (same keys,
// same values, same types; a key missing on one side and null on the other is a difference).
//
// The sheet id comes from the environment variable SHEET_ID only, and is never printed
// (error texts are scrubbed). Run from the project folder:
//   SHEET_ID=... node tools/topdown_dashboard/check_sheet.mjs
// Exit code: 0 = everything matches, 1 = differences, 2 = the sheet could not be read.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadFromSheet, scrubSecret } from "../../topdown/site/src/sheet_data.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SNAPSHOT = path.join(ROOT, "topdown/site/dist/data/snapshot.json");
const MISSING = Symbol("missing");
const SHOW_PER_TAB = 5;

function same(a, b) {
  if (a === MISSING || b === MISSING) return false;
  if (typeof a !== typeof b) return false;
  if (a === null || b === null) return a === b;
  if (typeof a === "object") return JSON.stringify(a) === JSON.stringify(b);
  return Object.is(a, b) || a === b;
}

/**
 * Compare two { tab: rows[] } objects. Returns
 * { ok, tabs: [{ tab, sheetRows, snapRows, diffRows, diffs: [{ row, column, sheet, snapshot }] }] }
 * where row is the 1-based data row (row 1 = the first row under the header), a missing
 * tab has rows null, and sheet / snapshot values are MISSING when the key (or row) is absent.
 */
export function compareTabs(sheetTabs, snapTabs) {
  const names = [...Object.keys(snapTabs)];
  for (const t of Object.keys(sheetTabs)) if (!names.includes(t)) names.push(t);
  const tabs = [];
  for (const tab of names) {
    const a = sheetTabs[tab], b = snapTabs[tab];
    const res = { tab, sheetRows: a ? a.length : null, snapRows: b ? b.length : null, diffRows: 0, diffs: [] };
    if (!a || !b) { res.diffRows = (a || b).length; tabs.push(res); continue; }
    const n = Math.max(a.length, b.length);
    for (let i = 0; i < n; i++) {
      const ra = a[i], rb = b[i];
      const keys = [...Object.keys(rb ?? {})];
      for (const k of Object.keys(ra ?? {})) if (!keys.includes(k)) keys.push(k);
      let bad = false;
      if (!ra || !rb) bad = true;
      for (const k of keys) {
        const va = ra && Object.hasOwn(ra, k) ? ra[k] : MISSING;
        const vb = rb && Object.hasOwn(rb, k) ? rb[k] : MISSING;
        if (!same(va, vb)) { bad = true; res.diffs.push({ row: i + 1, column: k, sheet: va, snapshot: vb }); }
      }
      if (!ra || !rb) res.diffs.push({ row: i + 1, column: "(row)", sheet: ra ?? MISSING, snapshot: rb ?? MISSING });
      if (bad) res.diffRows++;
    }
    tabs.push(res);
  }
  return { ok: tabs.every((t) => t.diffRows === 0 && t.sheetRows !== null && t.snapRows !== null), tabs };
}

function show(v) {
  const s = v === MISSING ? "(missing)" : JSON.stringify(v);
  return s.length > 80 ? s.slice(0, 77) + "..." : s;
}

/** Report text (lines) for a compareTabs result. */
export function report(result) {
  const pad = (s, n) => String(s).padEnd(n);
  const lines = [pad("tab", 20) + pad("sheet", 8) + pad("snapshot", 10) + "result"];
  for (const t of result.tabs) {
    const status = t.sheetRows === null ? "missing in sheet"
      : t.snapRows === null ? "not in snapshot"
      : t.diffRows === 0 ? "OK" : `${t.diffRows} row(s) differ`;
    lines.push(pad(t.tab, 20) + pad(t.sheetRows ?? "-", 8) + pad(t.snapRows ?? "-", 10) + status);
  }
  for (const t of result.tabs) {
    if (!t.diffs.length) continue;
    lines.push("", `${t.tab}: first differences (row = data row under the header)`);
    for (const d of t.diffs.slice(0, SHOW_PER_TAB)) {
      lines.push(`  row ${d.row}, ${d.column}: sheet ${show(d.sheet)} | snapshot ${show(d.snapshot)}`);
    }
    if (t.diffs.length > SHOW_PER_TAB) lines.push(`  ... ${t.diffs.length - SHOW_PER_TAB} more`);
  }
  lines.push("", result.ok ? "All tabs match." : "The sheet differs from the snapshot.");
  return lines;
}

async function main() {
  const id = String(process.env.SHEET_ID ?? "").trim();
  if (!id) {
    console.error("Set the environment variable SHEET_ID (the sheet id is never taken from an argument).");
    return 2;
  }
  let doc;
  try {
    doc = await loadFromSheet(id);
  } catch (e) {
    console.error("Cannot read the sheet: " + scrubSecret(String(e && e.message ? e.message : e), id));
    return 2;
  }
  const snap = JSON.parse(fs.readFileSync(SNAPSHOT, "utf8"));
  const result = compareTabs(doc.tabs, snap.tabs);
  for (const l of report(result)) console.log(scrubSecret(l, id));
  return result.ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().then((code) => { process.exitCode = code; }, (e) => {
    console.error("Error: " + scrubSecret(String(e && e.message ? e.message : e), process.env.SHEET_ID));
    process.exitCode = 2;
  });
}
