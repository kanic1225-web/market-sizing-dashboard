// The search field at the top of the sidebar. While a query is typed, the results replace the
// page list; choosing one goes to its page and, for an element, jumps to it and highlights it
// (the same address form as the Sources links). The matching is in search.js. The query is
// never written to the address or to any storage, and nothing is sent.
import { buildIndex, search, KIND_LABEL } from "./search.js";
import { esc } from "./dom.js";

const MAX = 8;

/** Text with the marked ranges wrapped in <mark>. */
function marked(text, ranges) {
  let out = "", at = 0;
  for (const [a, b] of ranges) { out += esc(text.slice(at, a)) + `<mark>${esc(text.slice(a, b))}</mark>`; at = b; }
  return out + esc(text.slice(at));
}

/**
 * input, clear button, results box, the nav list (hidden while results show).
 * go(route, element): navigate (and highlight). onOpen(): called before "/" focuses the field
 * (opens the phone drawer).
 */
export function mountSearch({ input, clear, box, nav, status, data, go, onOpen }) {
  const index = buildIndex(data);
  let results = [], sel = -1;

  function render() {
    const q = input.value;
    const on = q.trim() !== "";
    clear.hidden = q === "";
    nav.hidden = on;
    box.hidden = !on;
    input.setAttribute("aria-expanded", String(on));
    if (!on) { results = []; sel = -1; box.innerHTML = ""; input.removeAttribute("aria-activedescendant"); status.textContent = ""; return; }
    const all = search(index, q);
    results = all.slice(0, MAX);
    sel = results.length ? 0 : -1;
    box.innerHTML = results.length
      ? results.map((r, i) => `<li class="res" role="option" id="res-${i}" aria-selected="${i === sel}" data-i="${i}">` +
          `<span class="res-t">${marked(r.item.title, r.marks)}</span>` +
          `<span class="res-w">${esc(r.item.where || "Page")}<span class="res-k">${esc(KIND_LABEL[r.item.kind])}</span></span></li>`).join("") +
        (all.length > MAX ? `<li class="res-more" aria-hidden="true">${all.length - MAX} more: add a word to narrow the search</li>` : "")
      : `<li class="res-none" aria-hidden="true">No results</li>`;
    syncSel();
    status.textContent = results.length ? `${all.length} result${all.length === 1 ? "" : "s"}` : "No results";
  }
  function syncSel() {
    box.querySelectorAll(".res").forEach((li, i) => li.setAttribute("aria-selected", String(i === sel)));
    if (sel >= 0) {
      input.setAttribute("aria-activedescendant", `res-${sel}`);
      box.querySelector(`#res-${sel}`)?.scrollIntoView({ block: "nearest" });
    } else input.removeAttribute("aria-activedescendant");
  }
  function choose(i) {
    const r = results[i];
    if (!r) return;
    input.value = "";
    render();
    input.blur();
    go(r.item.route, r.item.element);
  }

  input.addEventListener("input", render);
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!results.length) return;
      e.preventDefault();
      sel = (sel + (e.key === "ArrowDown" ? 1 : -1) + results.length) % results.length;
      syncSel();
    } else if (e.key === "Enter") {
      if (sel >= 0) { e.preventDefault(); choose(sel); }
    } else if (e.key === "Escape") {
      if (input.value) { e.preventDefault(); e.stopPropagation(); input.value = ""; render(); }
    }
  });
  clear.addEventListener("click", () => { input.value = ""; render(); input.focus(); });
  // mousedown, so the choice is made before the field loses focus
  box.addEventListener("mousedown", (e) => { const li = e.target.closest(".res"); if (li) { e.preventDefault(); choose(Number(li.dataset.i)); } });
  box.addEventListener("mousemove", (e) => {
    const li = e.target.closest(".res");
    if (li && Number(li.dataset.i) !== sel) { sel = Number(li.dataset.i); syncSel(); }
  });

  // "/" or Cmd/Ctrl+K focuses the field from anywhere, except while typing in another field
  document.addEventListener("keydown", (e) => {
    const t = e.target;
    const typing = t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    const slash = e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey;
    const k = (e.key === "k" || e.key === "K") && (e.metaKey || e.ctrlKey) && !e.altKey;
    if ((slash && !typing) || (k && t !== input)) {
      e.preventDefault();
      if (onOpen) onOpen();
      setTimeout(() => { input.focus(); input.select(); }, onOpen ? 40 : 0);
    }
  }, true);
  render();
}
