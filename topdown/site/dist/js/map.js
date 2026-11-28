// Map of Tokyo's 23 wards: every public charger, the area within the chosen distance, and
// every apartment building coloured inside or outside it. Ported from the charger page
// (tools/charger_reach/template.html); the data is a copy made by
// tools/topdown_dashboard/copy_map.py. The 1.9 MB building file is loaded only when this map
// is first shown. Distance and "count dealers" come from the dashboard's filters.

import { esc } from "./dom.js";
import { fmtInt, fmtPct, fmtDist } from "./format.js";

// ---------------------------------------------------------------- distance core (as build.py)
function gridKey(ci, cj) { return (ci + 4096) * 16384 + (cj + 4096); }
function buildGrid(xs, ys, cell) {
  const g = new Map();
  for (let i = 0; i < xs.length; i++) {
    const k = gridKey(Math.floor(xs[i] / cell), Math.floor(ys[i] / cell));
    let a = g.get(k);
    if (!a) { a = []; g.set(k, a); }
    a.push(xs[i], ys[i]);
  }
  return g;
}
function nearestD2(g, x, y, cap, cell) {
  const ci = Math.floor(x / cell), cj = Math.floor(y / cell);
  let best = Infinity;
  const kmax = Math.floor(cap / cell) + 1;
  for (let k = 0; k <= kmax; k++) {
    for (let i = ci - k; i <= ci + k; i++) {
      const edge = (i === ci - k || i === ci + k);
      const step = edge ? 1 : 2 * k;
      for (let j = cj - k; j <= cj + k; j += (step || 1)) {
        const a = g.get(gridKey(i, j));
        if (a) {
          for (let p = 0; p < a.length; p += 2) {
            const dx = a[p] - x, dy = a[p + 1] - y;
            const d2 = dx * dx + dy * dy;
            if (d2 < best) best = d2;
          }
        }
      }
    }
    if (best <= (k * cell) * (k * cell)) break;
  }
  return best <= cap * cap ? best : 0xFFFFFFFF;
}
function stepOf(d2, stepM, nsteps, cap) {
  if (d2 > cap * cap) return nsteps + 1;
  let j = Math.floor(Math.floor(Math.sqrt(d2)) / stepM);
  while ((j * stepM) * (j * stepM) < d2) j++;
  return j;
}

// ---------------------------------------------------------------- loading (once per page view)
let loadPromise = null;
const tick = () => new Promise((r) => setTimeout(r, 0));
const NSET_USED = 2;   // sets 0 and 1: all chargers with dealers, without dealers

function loadAll(progress) {
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    const dres = await fetch("map/map_data.json", { credentials: "omit", referrerPolicy: "no-referrer" });
    if (!dres.ok) throw new Error(`map data: HTTP ${dres.status}`);
    const D = await dres.json();
    const bres = await fetch("map/buildings.bin", { credentials: "omit", referrerPolicy: "no-referrer" });
    if (!bres.ok) throw new Error(`buildings: HTTP ${bres.status}`);
    const buf = await bres.arrayBuffer();
    const N = D.n;
    if (buf.byteLength !== 6 * N) throw new Error("building file has the wrong size");
    const BX = new Uint16Array(buf, 0, N), BY = new Uint16Array(buf, 2 * N, N), BW = new Uint16Array(buf, 4 * N, N);
    const NW = D.wards.length, NSTEP = D.nsteps;
    const wardStart = new Int32Array(NW + 1);
    D.wards.forEach((w, i) => { wardStart[i + 1] = wardStart[i] + w.n; });
    const STEPS = [];
    const CH = 40000;
    for (let s = 0; s < NSET_USED; s++) {
      const xs = [], ys = [];
      for (const t of D.sites) if (t[2] >> s & 1) { xs.push(t[0]); ys.push(t[1]); }
      const grid = buildGrid(xs, ys, D.cell);
      const out = new Uint8Array(N);
      for (let a = 0; a < N; a += CH) {
        const to = Math.min(N, a + CH);
        for (let i = a; i < to; i++) out[i] = stepOf(nearestD2(grid, BX[i], BY[i], D.cap, D.cell), D.step, NSTEP, D.cap);
        progress(Math.round(100 * (s * N + to) / (NSET_USED * N)));
        await tick();
      }
      STEPS.push(out);
    }
    // cumulative counts per set and step
    const CUM = [];
    for (let s = 0; s < NSET_USED; s++) {
      const cnt = new Int32Array(NSTEP + 2);
      for (let i = 0; i < N; i++) { const st = STEPS[s][i]; if (st <= NSTEP) cnt[st]++; }
      for (let j = 1; j <= NSTEP + 1; j++) cnt[j] += cnt[j - 1];
      CUM.push(cnt);
    }
    let ok = true;
    for (let s = 0; s < NSET_USED; s++) if (CUM[s][D.check.step] !== D.check.total[s]) ok = false;
    if (!ok) console.error("map numbers differ from the build report");
    const sorted = Float64Array.from(BW).sort();
    const med = Math.max(1, sorted[sorted.length >> 1]);
    const SF = new Float32Array(N);
    for (let i = 0; i < N; i++) SF[i] = Math.min(3.2, Math.max(0.3, Math.sqrt(BW[i] / med)));
    return { D, N, BX, BY, SF, STEPS, CUM, ok, wardStart };
  })();
  loadPromise.catch(() => { loadPromise = null; });
  return loadPromise;
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const RGB_IN = [0, 32, 96], RGB_OUT = [191, 191, 191];   // navy, grey BF

// ---------------------------------------------------------------- the map widget
export function mountMap(holder, opts = {}) {
  holder.innerHTML = `
    <div class="mapbox">
      <canvas tabindex="0" role="img" aria-label="Map of Tokyo's 23 wards with every apartment building as a dot and every counted public charger. Arrow keys move, plus and minus zoom, 0 resets."></canvas>
      <div class="maptag"><b>Example area</b>Tokyo's 23 wards</div>
      <div class="mapbtns">
        <button type="button" data-z="in" aria-label="Zoom in">+</button>
        <button type="button" data-z="out" aria-label="Zoom out">−</button>
        <button type="button" data-z="fit" aria-label="Show the whole map"><svg width="13" height="13" viewBox="0 0 14 14" aria-hidden="true"><path d="M1 5V1h4M9 1h4v4M13 9v4H9M5 13H1V9" fill="none" stroke="currentColor" stroke-width="1.6"/></svg></button>
      </div>
      <div class="maploading" role="status">Loading the map…</div>
      <div class="tip" hidden></div>
      <div class="zhint" hidden aria-hidden="true">Hold Ctrl or ⌘ and scroll to zoom</div>
    </div>
    <ul class="maplegend">
      <li><span class="k-in"></span><span>Charger close by: <b data-lg="in">…</b></span></li>
      <li><span class="k-out"></span><span>No charger close by: <b data-lg="out">…</b></span></li>
      <li><span class="k-zone"></span><span data-lg="zone"></span></li>
      <li><span class="k-site"></span><span data-lg="site"></span></li>
    </ul>`;
  const box = holder.querySelector(".mapbox");
  const cv = holder.querySelector("canvas");
  const ctx = cv.getContext("2d");
  const loading = holder.querySelector(".maploading");
  const mtip = holder.querySelector(".tip");
  const zhint = holder.querySelector(".zhint");
  const lg = (k) => holder.querySelector(`[data-lg="${k}"]`);
  const zoneC = document.createElement("canvas"), zctx = zoneC.getContext("2d");
  const edgeC = document.createElement("canvas"), ectx = edgeC.getContext("2d");
  const dotC = document.createElement("canvas"), dctx = dotC.getContext("2d");

  const S = { distanceM: 500, countDealers: true };
  let M = null, D = null, wardPaths = null, contextPath = null, borderPath = null;
  let W = 0, H = 0, dpr = 1, view = null, fitK = 1, img = null, img32 = null, accIn = null, accOut = null;
  let needDraw = false, dead = false;

  const setIdx = () => (S.countDealers ? 0 : 1);
  const J = () => (D ? Math.round(S.distanceM / D.step) : 0);

  function sizeMap() {
    if (!D) return;
    const w = box.clientWidth;
    if (!w) return;
    const ratio = (D.wardBox[3] - D.wardBox[1]) / (D.wardBox[2] - D.wardBox[0]);
    const h = w < 600 ? Math.round(w * ratio / 0.95 + 8) : Math.round(clamp(Math.min(window.innerHeight * 0.72, w * 0.8), 380, 760));
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (w === W && h === H && cv.width === Math.round(w * dpr)) return;
    const old = view ? { cx: (W / 2 - view.tx) / view.k, cy: (H / 2 - view.ty) / view.k, rel: view.k / fitK } : null;
    W = w; H = h;
    cv.style.height = h + "px";
    for (const c of [cv, zoneC, edgeC]) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    img = null;
    fitK = Math.min(W / (D.wardBox[2] - D.wardBox[0]), H / (D.wardBox[3] - D.wardBox[1])) * 0.95;
    if (!old) fit();
    else { const k = fitK * old.rel; view = { k, tx: W / 2 - old.cx * k, ty: H / 2 - old.cy * k }; }
    schedule();
  }
  function fit() {
    const b = D.wardBox, bw = b[2] - b[0], bh = b[3] - b[1];
    const k = Math.min(W / bw, H / bh) * 0.95;
    view = { k, tx: W / 2 - (b[0] + bw / 2) * k, ty: H / 2 - (b[1] + bh / 2) * k };
  }
  function clampView() {
    view.k = clamp(view.k, fitK * 0.7, fitK * 60);
    const m = 80;
    view.tx = clamp(view.tx, m - D.frame[0] * view.k, W - m);
    view.ty = clamp(view.ty, m - D.frame[1] * view.k, H - m);
  }
  function zoomAt(f, sx, sy) {
    if (!view) return;
    const k0 = view.k, k1 = clamp(k0 * f, fitK * 0.7, fitK * 60);
    view.tx = sx - (sx - view.tx) * k1 / k0;
    view.ty = sy - (sy - view.ty) * k1 / k0;
    view.k = k1;
    clampView(); schedule();
  }
  function schedule() { if (!needDraw && !dead) { needDraw = true; requestAnimationFrame(draw); } }

  function circlesPath(s, R, x0, y0, x1, y1) {
    const p = new Path2D(), bit = 1 << s;
    for (const t of D.sites) {
      if (!(t[2] & bit)) continue;
      if (t[0] + R < x0 || t[0] - R > x1 || t[1] + R < y0 || t[1] - R > y1) continue;
      p.moveTo(t[0] + R, t[1]); p.arc(t[0], t[1], R, 0, Math.PI * 2);
    }
    return p;
  }

  function draw() {
    needDraw = false;
    if (!view || !D || dead) return;
    const k = view.k, s = setIdx(), R = S.distanceM;
    const cw = cv.width, ch = cv.height;
    const x0 = -view.tx / k, y0 = -view.ty / k, x1 = (W - view.tx) / k, y1 = (H - view.ty) / k;
    const T = [dpr * k, 0, 0, dpr * k, dpr * view.tx, dpr * view.ty];
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#F1F1F7"; ctx.fillRect(0, 0, cw, ch);
    ctx.setTransform(...T);
    ctx.fillStyle = "#E3E3E3"; ctx.fill(contextPath, "evenodd");
    ctx.fillStyle = "#FFFFFF"; ctx.strokeStyle = "#FFFFFF"; ctx.lineWidth = 0.8 / k;
    for (const p of wardPaths) { ctx.fill(p, "evenodd"); ctx.stroke(p); }
    const circ = circlesPath(s, R, x0, y0, x1, y1);
    zctx.setTransform(1, 0, 0, 1, 0, 0); zctx.clearRect(0, 0, cw, ch);
    zctx.setTransform(...T); zctx.fillStyle = "#4F63A8"; zctx.fill(circ, "nonzero");
    ectx.setTransform(1, 0, 0, 1, 0, 0); ectx.clearRect(0, 0, cw, ch);
    ectx.setTransform(...T); ectx.strokeStyle = "rgba(255,255,255,.95)"; ectx.lineWidth = 5 / k; ectx.stroke(circ);
    ectx.strokeStyle = "#4F63A8"; ectx.lineWidth = 2.4 / k; ectx.stroke(circ);
    ectx.globalCompositeOperation = "destination-out"; ectx.fill(circ, "nonzero"); ectx.globalCompositeOperation = "source-over";
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 0.16; ctx.drawImage(zoneC, 0, 0); ctx.globalAlpha = 1;
    ctx.setTransform(...T);
    ctx.strokeStyle = "rgba(38,38,38,.5)"; ctx.lineWidth = 1 / k; ctx.lineJoin = "round";
    ctx.stroke(borderPath);
    if (M) drawDots(s, k, x0, y0, x1, y1);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(edgeC, 0, 0);
    // ward names
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const fs = W < 600 ? 10 : 11.5;
    ctx.font = `600 ${fs}px "Helvetica Neue", Helvetica, Arial, sans-serif`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.lineJoin = "round"; ctx.lineWidth = 3; ctx.strokeStyle = "rgba(255,255,255,.92)"; ctx.fillStyle = "#262626";
    for (const w of D.wards) {
      const sx = w.label[0] * k + view.tx, sy = w.label[1] * k + view.ty;
      if (sx < -60 || sx > W + 60 || sy < -20 || sy > H + 20) continue;
      ctx.strokeText(w.en, sx, sy); ctx.fillText(w.en, sx, sy);
    }
    // chargers on top
    const bit = 1 << s;
    const rel = k / fitK;
    const rr = clamp((W < 600 ? 1.5 : 2) + 0.5 * rel, 2, 4.5);
    ctx.lineWidth = rr < 3 ? 1.1 : 1.5; ctx.strokeStyle = "#262626"; ctx.fillStyle = "#FFFFFF";
    const pc = new Path2D();
    for (const t of D.sites) {
      if (!(t[2] & bit)) continue;
      const sx = t[0] * k + view.tx, sy = t[1] * k + view.ty;
      if (sx < -8 || sx > W + 8 || sy < -8 || sy > H + 8) continue;
      pc.moveTo(sx + rr, sy); pc.arc(sx, sy, rr, 0, Math.PI * 2);
    }
    ctx.fill(pc); ctx.stroke(pc);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  function drawDots(s, k, x0, y0, x1, y1) {
    const { N, BX, BY, SF, STEPS } = M;
    const st = STEPS[s], j = J();
    const rBase = clamp(k * 7, 0.75, 5.5);
    if (rBase < 2.2) {
      const res = rBase < 1.2 ? 1 : dpr;
      const w = Math.round(W * res), h = Math.round(H * res), n = w * h;
      if (dotC.width !== w || dotC.height !== h) { dotC.width = w; dotC.height = h; }
      if (!img || img.width !== w || img.height !== h) {
        img = dctx.createImageData(w, h); img32 = new Uint32Array(img.data.buffer);
        accIn = new Float32Array(n); accOut = new Float32Array(n);
      }
      accIn.fill(0); accOut.fill(0);
      const t = clamp((rBase - 0.75) / 1.45, 0, 1);
      const narrow = W < 600 ? 0.6 : 1;
      const aIn = 0.3 * narrow + t * (0.9 - 0.3 * narrow), aOut = 0.2 * narrow + t * (0.7 - 0.2 * narrow);
      const lIn = -Math.log(1 - aIn), lOut = -Math.log(1 - aOut);
      for (let i = 0; i < N; i++) {
        const sx = (BX[i] * k + view.tx) * res, sy = (BY[i] * k + view.ty) * res;
        if (sx < -40 || sy < -40 || sx > w + 40 || sy > h + 40) continue;
        const inside = st[i] <= j, acc = inside ? accIn : accOut, a = inside ? aIn : aOut, la = inside ? lIn : lOut;
        const r = rBase * SF[i] * res;
        if (r < 0.8) {
          const px = sx | 0, py = sy | 0;
          if (px >= 0 && py >= 0 && px < w && py < h) acc[py * w + px] -= Math.log(1 - a * Math.min(1, Math.PI * r * r));
        } else {
          const Rr = Math.ceil(r), r2 = r * r, cx = Math.floor(sx), cy = Math.floor(sy);
          for (let dy = -Rr; dy <= Rr; dy++) {
            const py = cy + dy; if (py < 0 || py >= h) continue;
            const fy = py + 0.5 - sy;
            for (let dx = -Rr; dx <= Rr; dx++) {
              const px = cx + dx; if (px < 0 || px >= w) continue;
              const fx = px + 0.5 - sx;
              if (fx * fx + fy * fy <= r2) acc[py * w + px] += la;
            }
          }
        }
      }
      for (let p = 0; p < n; p++) {
        const ai0 = accIn[p], ao0 = accOut[p];
        if (ai0 === 0 && ao0 === 0) { img32[p] = 0; continue; }
        const ai = 1 - Math.exp(-ai0), ao = (1 - Math.exp(-ao0)) * (1 - ai);
        const A = ai + ao;
        const r = (RGB_IN[0] * ai + RGB_OUT[0] * ao) / A, g = (RGB_IN[1] * ai + RGB_OUT[1] * ao) / A, b = (RGB_IN[2] * ai + RGB_OUT[2] * ao) / A;
        img32[p] = ((A * 255) << 24) | (b << 16) | (g << 8) | r;
      }
      dctx.putImageData(img, 0, 0);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(dotC, 0, 0, cv.width, cv.height);
    } else {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const pad = 16 / k;
      const pin = new Path2D(), pout = new Path2D();
      for (let i = 0; i < N; i++) {
        const bx = BX[i], by = BY[i];
        if (bx < x0 - pad || bx > x1 + pad || by < y0 - pad || by > y1 + pad) continue;
        const sx = bx * k + view.tx, sy = by * k + view.ty;
        const r = Math.min(14, rBase * SF[i]);
        const p = st[i] <= j ? pin : pout;
        p.moveTo(sx + r, sy); p.arc(sx, sy, r, 0, Math.PI * 2);
      }
      ctx.lineWidth = 0.8; ctx.strokeStyle = "rgba(255,255,255,.85)";
      ctx.globalAlpha = 0.85; ctx.fillStyle = "#BFBFBF"; ctx.fill(pout); ctx.globalAlpha = 1; ctx.stroke(pout);
      ctx.globalAlpha = 0.9; ctx.fillStyle = "#002060"; ctx.fill(pin); ctx.globalAlpha = 1; ctx.stroke(pin);
    }
  }

  // ---- legend
  function legend() {
    if (!D) return;
    lg("zone").textContent = `Within ${fmtDist(S.distanceM)} of a charger`;
    lg("site").textContent = `Public charger (${fmtInt(D.siteCounts[setIdx()])} in Tokyo)`;
    if (M) {
      const inside = M.CUM[setIdx()][J()];
      lg("in").textContent = `${fmtInt(inside)} (${fmtPct(inside / M.N)})`;
      lg("out").textContent = fmtInt(M.N - inside);
    }
  }

  // ---- interaction: drag, wheel with Ctrl, pinch, keys, buttons
  const ptrs = new Map();
  let drag = null, moved = 0, hintTimer = 0;
  cv.addEventListener("pointerdown", (e) => {
    if (!view) return;
    cv.setPointerCapture(e.pointerId);
    ptrs.set(e.pointerId, [e.offsetX, e.offsetY]);
    moved = 0; startGesture();
  });
  function startGesture() {
    const p = [...ptrs.values()];
    if (p.length === 1) drag = { x: p[0][0], y: p[0][1], tx: view.tx, ty: view.ty };
    else if (p.length >= 2) {
      const d = Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]);
      drag = { pinch: true, d, cx: (p[0][0] + p[1][0]) / 2, cy: (p[0][1] + p[1][1]) / 2, k: view.k, tx: view.tx, ty: view.ty };
    }
    cv.classList.add("dragging");
  }
  cv.addEventListener("pointermove", (e) => {
    if (!view) return;
    if (!ptrs.has(e.pointerId)) { if (e.pointerType === "mouse") hoverSite(e.offsetX, e.offsetY, 12); return; }
    const prev = ptrs.get(e.pointerId);
    moved += Math.abs(e.offsetX - prev[0]) + Math.abs(e.offsetY - prev[1]);
    ptrs.set(e.pointerId, [e.offsetX, e.offsetY]);
    const p = [...ptrs.values()];
    if (drag && drag.pinch && p.length >= 2) {
      const d = Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]);
      const cx = (p[0][0] + p[1][0]) / 2, cy = (p[0][1] + p[1][1]) / 2;
      const k1 = clamp(drag.k * d / drag.d, fitK * 0.7, fitK * 60);
      view.k = k1; view.tx = cx - (drag.cx - drag.tx) * k1 / drag.k; view.ty = cy - (drag.cy - drag.ty) * k1 / drag.k;
      clampView(); schedule();
    } else if (drag && !drag.pinch) {
      view.tx = drag.tx + e.offsetX - drag.x; view.ty = drag.ty + e.offsetY - drag.y;
      clampView(); schedule();
    }
    if (moved > 4) hideTip();
  });
  function endPtr(e) {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.delete(e.pointerId);
    if (ptrs.size) startGesture();
    else {
      drag = null; cv.classList.remove("dragging");
      if (moved <= 4 && e.type === "pointerup") hoverSite(e.offsetX, e.offsetY, e.pointerType === "mouse" ? 12 : 20);
    }
  }
  cv.addEventListener("pointerup", endPtr);
  cv.addEventListener("pointercancel", endPtr);
  cv.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse" && !ptrs.size) hideTip(); });
  cv.addEventListener("wheel", (e) => {
    if (!view) return;
    if (!(e.ctrlKey || e.metaKey)) {
      zhint.hidden = false; clearTimeout(hintTimer);
      hintTimer = setTimeout(() => { zhint.hidden = true; }, 1500);
      return;
    }
    e.preventDefault(); zhint.hidden = true;
    zoomAt(Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0016)), e.offsetX, e.offsetY);
    hideTip();
  }, { passive: false });
  cv.addEventListener("dblclick", (e) => zoomAt(2, e.offsetX, e.offsetY));
  cv.addEventListener("keydown", (e) => {
    if (!view) return;
    const step = 80;
    if (e.key === "ArrowLeft") view.tx += step;
    else if (e.key === "ArrowRight") view.tx -= step;
    else if (e.key === "ArrowUp") view.ty += step;
    else if (e.key === "ArrowDown") view.ty -= step;
    else if (e.key === "+" || e.key === "=") { zoomAt(1.5, W / 2, H / 2); e.preventDefault(); return; }
    else if (e.key === "-" || e.key === "_") { zoomAt(1 / 1.5, W / 2, H / 2); e.preventDefault(); return; }
    else if (e.key === "0") { fit(); schedule(); e.preventDefault(); return; }
    else return;
    e.preventDefault(); clampView(); schedule();
  });
  holder.querySelectorAll("[data-z]").forEach((b) => b.addEventListener("click", () => {
    if (!view) return;
    if (b.dataset.z === "in") zoomAt(1.6, W / 2, H / 2);
    else if (b.dataset.z === "out") zoomAt(1 / 1.6, W / 2, H / 2);
    else { fit(); schedule(); hideTip(); }
  }));
  function hoverSite(mx, my, maxPx) {
    if (!D) return;
    const bit = 1 << setIdx();
    let best = -1, bd = maxPx * maxPx;
    for (let i = 0; i < D.sites.length; i++) {
      const t = D.sites[i];
      if (!(t[2] & bit)) continue;
      const dx = t[0] * view.k + view.tx - mx, dy = t[1] * view.k + view.ty - my;
      const d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = i; }
    }
    if (best < 0) { hideTip(); return; }
    const t = D.sites[best];
    mtip.innerHTML = `<h4>${esc(D.categories[t[5]])}</h4><table><tr><td>Fast chargers</td><td class="n">${fmtInt(t[6])}</td></tr>` +
      `<tr><td>Normal chargers</td><td class="n">${fmtInt(t[7])}</td></tr></table>` +
      (opts.sourceText ? `<p class="tip-src">${esc(opts.sourceText)}</p>` : "");
    mtip.hidden = false;
    const sx = t[0] * view.k + view.tx, sy = t[1] * view.k + view.ty;
    const tw = mtip.offsetWidth, th = mtip.offsetHeight;
    let lx = sx + 12, ly = sy + 12;
    if (lx + tw > W) lx = sx - tw - 12;
    if (ly + th > H) ly = sy - th - 12;
    mtip.style.left = clamp(lx, 0, Math.max(0, W - tw)) + "px";
    mtip.style.top = clamp(ly, 0, Math.max(0, H - th)) + "px";
    cv.style.cursor = "pointer";
  }
  function hideTip() { mtip.hidden = true; cv.style.cursor = ""; }

  const ro = window.ResizeObserver ? new ResizeObserver(() => sizeMap()) : null;
  if (ro) ro.observe(box); else window.addEventListener("resize", sizeMap);

  // ---- load: the map shapes first, then the buildings
  loadAll((p) => { if (!dead) loading.textContent = `Measuring distances… ${p}%`; }).then((res) => {
    if (dead) return;
    M = res; D = res.D;
    holder.dataset.check = res.ok ? "ok" : "mismatch";
    wardPaths = D.wardLand.map((d) => new Path2D(d));
    contextPath = new Path2D(D.context);
    borderPath = new Path2D(D.borders);
    loading.hidden = true;
    sizeMap(); legend(); schedule();
    holder.dataset.ready = "1";
  }).catch((err) => {
    if (dead) return;
    loading.textContent = "The map could not be loaded. Please reload the page.";
    holder.dataset.check = "error";
    console.error(err);
  });

  return {
    set(v) {
      const changed = v.distanceM !== S.distanceM || v.countDealers !== S.countDealers;
      Object.assign(S, v);
      if (changed || !M) { legend(); schedule(); }
    },
    destroy() { dead = true; if (ro) ro.disconnect(); },
    insideCount() { return M ? M.CUM[setIdx()][J()] : null; },
  };
}
