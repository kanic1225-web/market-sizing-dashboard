// Print the funnel table for the default filters (or JSON filters given as the first argument).
//   node tools/topdown_dashboard/print_funnel.mjs ['{"ages":"all"}']
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as E from "../../topdown/site/dist/js/engine.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const snap = JSON.parse(fs.readFileSync(path.join(root, "topdown/site/dist/data/snapshot.json"), "utf8"));
const data = E.dataFromTabs(snap);
const filters = process.argv[2] ? JSON.parse(process.argv[2]) : {};
const f = E.computeFunnel(data, filters);
const n = (x) => (x === null ? "" : E.roundTo100(x).toLocaleString("en-US"));
const pct = (x) => (x === null ? "" : (100 * x).toFixed(1) + "%");
const pad = (s, w, right = true) => (right ? String(s).padStart(w) : String(s).padEnd(w));
console.log(`Filters: income >= ${f.filters.incomeYen.toLocaleString("en-US")} yen; ages ${JSON.stringify(f.filters.ages)}; ` +
  `car ${JSON.stringify(f.filters.car)}; rule ${f.params.parkingRule}; charger ${f.filters.chargerDistanceM} m, dealers ${f.filters.countDealers}`);
console.log(pad("step", 32, false) + pad("on", 5) + pad("before", 13) + pad("after", 13) + pad("change", 13) + pad("rate", 9) + pad("kept", 9));
console.log(pad(f.start.label, 32, false) + pad("", 5) + pad("", 13) + pad(n(f.start.households), 13));
for (const s of f.steps) {
  console.log(pad(s.label, 32, false) + pad(s.on ? "yes" : "no", 5) + pad(n(s.before), 13) + pad(n(s.after), 13) +
    pad(n(s.after) === "" ? "" : (E.roundTo100(s.after) - E.roundTo100(s.before)).toLocaleString("en-US"), 13) +
    pad(pct(s.rate), 9) + pad(pct(s.shareKept), 9));
}
if (f.gap.step) console.log(`  of which, income or age not recorded in the survey: ${n(f.gap.households)} (drops at the ${f.gap.step} step)`);
if (f.income) {
  const q = E.incomeEquation(data, f.income.incomeYen, { ages: f.income.ages });
  const a = (x) => (x === null ? "-" : x.toFixed(4));
  console.log(`Income curve at ${q.incomeYen.toLocaleString("en-US")} yen (${q.case}): below ${q.below ? q.below.yen.toLocaleString("en-US") + " = " + n(q.below.total) : "-"}; ` +
    `above ${q.above ? q.above.yen.toLocaleString("en-US") + " = " + n(q.above.total) : "-"}; alpha owners ${a(q.owners.alpha)}, renters ${a(q.renters.alpha)}, ` +
    `total (effective) ${a(q.total.alpha)}; alpha above the top step ${a(q.alphaTop.value)}; result ${n(q.total.value)}`);
}
const b = f.branches;
console.log(`Houses: ${n(b.houses.afford)} -> ${n(b.houses.pass)}; apartments (incl. other): ${n(b.apartments.afford)} -> with parking ${n(b.apartments.withParking)} -> parking takes the car ${n(b.apartments.parkingFits)} -> public charger ${n(b.apartments.publicCharger)} + own charger ${n(b.apartments.ownCharger)} = ${n(b.apartments.pass)}`);
console.log(`Lot fail share ${f.params.lotFail ? pct(f.params.lotFail.share) + " (" + f.params.lotFail.failLots + " of " + f.params.lotFail.baseLots + " lots)" : "off"}; charger share ${pct(f.params.chargerShare)}`);
console.log(`Result: ${n(f.result.households)} households (full precision ${f.result.households.toFixed(1)})`);
