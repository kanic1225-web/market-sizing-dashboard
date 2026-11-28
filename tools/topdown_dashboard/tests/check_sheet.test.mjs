// Node tests for check_sheet.mjs's compare (made-up tabs, no network). Run from the project folder:
//   node --test tools/topdown_dashboard/tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compareTabs, report } from "../check_sheet.mjs";

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../check_sheet.mjs");
const SNAP = {
  settings: [{ key: "a", value: 1, note: "x" }, { key: "b", value: "word", note: null }],
  steps: [{ key: "two_cars", rate: 0.369 }],
};
const copy = (o) => JSON.parse(JSON.stringify(o));

test("compareTabs: identical tabs are OK", () => {
  const r = compareTabs(copy(SNAP), SNAP);
  assert.equal(r.ok, true);
  assert.deepEqual(r.tabs.map((t) => [t.tab, t.sheetRows, t.snapRows, t.diffRows]),
    [["settings", 2, 2, 0], ["steps", 1, 1, 0]]);
  assert.match(report(r).at(-1), /All tabs match/);
});

test("compareTabs: value, type, missing key vs null, extra row, missing tab", () => {
  const sheet = copy(SNAP);
  sheet.settings[0].value = "1";            // same text, other type
  delete sheet.settings[1].note;            // missing key vs null in the snapshot
  sheet.settings.push({ key: "c", value: 2, note: null }); // extra row
  delete sheet.steps;                       // missing tab
  sheet.extra = [{ k: 1 }];                 // tab not in the snapshot
  const r = compareTabs(sheet, SNAP);
  assert.equal(r.ok, false);
  const s = r.tabs.find((t) => t.tab === "settings");
  assert.equal(s.sheetRows, 3);
  assert.equal(s.diffRows, 3);
  assert.deepEqual(s.diffs.slice(0, 2).map((d) => [d.row, d.column, d.sheet, d.snapshot]),
    [[1, "value", "1", 1], [2, "note", s.diffs[1].sheet, null]]);
  assert.equal(typeof s.diffs[1].sheet, "symbol");
  assert.equal(r.tabs.find((t) => t.tab === "steps").sheetRows, null);
  assert.equal(r.tabs.find((t) => t.tab === "extra").snapRows, null);
  const text = report(r).join("\n");
  assert.match(text, /settings\s+3\s+2\s+3 row\(s\) differ/);
  assert.match(text, /steps\s+-\s+1\s+missing in sheet/);
  assert.match(text, /row 2, note: sheet \(missing\) \| snapshot null/);
  assert.match(text, /differs/);
});

test("report cuts long values to 80 characters", () => {
  const sheet = copy(SNAP);
  sheet.settings[0].note = "y".repeat(500);
  const line = report(compareTabs(sheet, SNAP)).find((l) => l.includes("row 1, note"));
  for (const part of line.split(" | ")) assert.ok(part.replace(/^.*?sheet |^snapshot /, "").length <= 80);
});

test("check_sheet without SHEET_ID exits 2 and does not touch the network", () => {
  const env = { ...process.env }; delete env.SHEET_ID;
  const r = spawnSync(process.execPath, [SCRIPT], { env, encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /SHEET_ID/);
});

test("check_sheet: an error text holding the sheet URL does not print the id", () => {
  const id = "1FakeSheetIdForTheTest_abcdefghijklmnop-XYZ";
  const preload = "data:text/javascript," + encodeURIComponent(
    "globalThis.fetch = async (u) => { throw new TypeError('fetch failed for ' + u); };");
  const r = spawnSync(process.execPath, ["--import", preload, SCRIPT],
    { env: { ...process.env, SHEET_ID: id }, encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Cannot read the sheet: cannot reach the sheet .*\(sheet id\)/);
  assert.ok(!(r.stdout + r.stderr).includes(id));
});
