// Route -> page module. Each module: { head, mount(root, ctx) -> { update(ctx), destroy() } }.
// The rate steps' pages come from the steps tab (addStepPages, called once the data is loaded).
import { overview, bottomUp, sources, limitsPage } from "./pages_misc.js";
import { tdOverview, tdIncome, tdParking, tdCharging, stepPage } from "./pages_topdown.js";
import { cmpOverview, cmpHigh, cmpLow, cmpAdjust, cmpWarning, cmpAfter } from "./pages_comparison.js";
import { STEP_PAGES } from "./registry.js";

export const PAGE_MODULES = {
  "overview": overview,
  "top-down/overview": tdOverview,
  "top-down/income": tdIncome,
  "top-down/parking": tdParking,
  "top-down/charging": tdCharging,
  "top-down/limits": limitsPage("top-down"),
  "bottom-up": bottomUp,
  "comparison/overview": cmpOverview,
  "comparison/high": cmpHigh,
  "comparison/low": cmpLow,
  "comparison/adjust": cmpAdjust,
  "comparison/warning": cmpWarning,
  "comparison/after-launch": cmpAfter,
  "comparison/limits": limitsPage("comparison"),
  "sources": sources,
};

/** A page for each rate step registered from the data (registry.registerSteps). */
export function addStepPages() {
  for (const p of STEP_PAGES) PAGE_MODULES[p.route] ??= stepPage(p.key);
}
