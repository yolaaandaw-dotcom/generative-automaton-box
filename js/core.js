// core.js - stroke -> linkage angles -> cam profiles. No DOM, no dependencies (runs in the browser and in Node).
// World frame (mm): origin on the camshaft axis, x to the right, y away from the user, z up. The paper is at y < 0.
// Mechanism: two cams on one shaft; each swings a rocker about the common pivot O; the rockers are the first two
// sides of a rhombus linkage (4 equal links of length L) whose far corner carries the pen:
//   P = O + L*e(thA) + L*e(thB)
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DBCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const TAU = Math.PI * 2, RAD = Math.PI / 180, N = 720;

  const CFG = {
    // drive: crank pinion -> gear cut into the rim of cam A. zCam / zPin crank turns = one drawing.
    gearM: 1.5, zCam: 64, zPin: 16, gearSlack: 0.25, toothThin: 0.1, pinionDeg: 70,
    // cams: face groove, the follower pin is held on both sides (no spring)
    camR: 46, rhoMin: 13.2, rhoMax: 40.5, pinR: 2.5, grooveClear: 0.4, grooveDepth: 4.5, camBase: 4,
    hubR: 6.5, shaftR: 4, dFlat: 1.3, fit: 0.3,
    // rockers and arms
    O: [0, -34], rf: 16.5, eta: [36, 100], L: 80, swing: 32, margin: 1.5, thA0: -135, thB0: -45, deltaMin: 14,
    armW: 8, linkT: 5, bendR: 42, jointR: 2.5, eyeR: 6.5, postR: 3,
    // box
    wall: 2.4, inX: 52, inYf: -51, inYb: 72, pillar: 7, ledge: 4, pegR: 2, slotClear: 1,
    z: { floor: 3, rockT: 5.4, gap: 0.6, midGap: 1, midT: 3, lidGap: 1, lidT: 3 },
    // pen + lid picture
    penD: 11.5, tubeWall: 1.6, emboss: 1.2, embossW: 2.2, embossBox: [-42, -44, 42, 40], maxDraw: 95,
  };

  const e = (a) => [Math.cos(a), Math.sin(a)];
  const wrap = (i, n) => ((i % n) + n) % n;

  function derive(cfg) {
    const z = cfg.z, a = cfg.gearM * (cfg.zCam + cfg.zPin) / 2 + cfg.gearSlack;
    const zRockA = z.floor, zCamA = zRockA + z.rockT + z.gap, zCamA1 = zCamA + cfg.grooveDepth + cfg.camBase;
    const zMid = zCamA1 + z.midGap, zRockB = zMid + z.midT, zCamB = zRockB + z.rockT + z.gap, zCamB1 = zCamB + cfg.grooveDepth + cfg.camBase;
    const zLid = zCamB1 + z.lidGap, zTop = zLid + z.lidT;
    return {
      a, pinion: [a * Math.cos(cfg.pinionDeg * RAD), a * Math.sin(cfg.pinionDeg * RAD)], ratio: cfg.zCam / cfg.zPin,
      thA: [(cfg.thA0 - cfg.swing) * RAD, (cfg.thA0 + cfg.swing) * RAD],
      thB: [(cfg.thB0 - cfg.swing) * RAD, (cfg.thB0 + cfg.swing) * RAD],
      // fixed angle between a rocker's output arm and its follower arm (rocker B is the mirror image of rocker A)
      kapA: (90 - cfg.eta[1]) * RAD - (cfg.thA0 - cfg.swing) * RAD,
      kapB: (90 + cfg.eta[0]) * RAD - (cfg.thB0 - cfg.swing) * RAD,
      grooveHalf: cfg.pinR + cfg.grooveClear, pinLen: z.gap + cfg.grooveDepth - 0.5,
      zRockA, zCamA, zCamA1, zMid, zRockB, zCamB, zCamB1, zLid, zTop,
    };
  }

  // ---------------------------------------------------------------- linkage
  function ik(cfg, x, y) {
    const vx = x - cfg.O[0], vy = y - cfg.O[1], r = Math.hypot(vx, vy), c = r / (2 * cfg.L);
    if (c >= 1 || r < 1e-6) return null;
    const sg = Math.atan2(vy, vx), d = Math.acos(c);
    return { thA: sg - d, thB: sg + d, delta: d };
  }
  function inside(cfg, D, x, y) {
    if (cfg.box && (x < cfg.box[0] || x > cfg.box[2] || y < cfg.box[1] || y > cfg.box[3])) return false;   // optional: also stay inside a rectangle
    const k = ik(cfg, x, y); if (!k) return false;
    const m = cfg.margin * RAD;
    return k.thA >= D.thA[0] + m && k.thA <= D.thA[1] - m && k.thB >= D.thB[0] + m && k.thB <= D.thB[1] - m && k.delta >= cfg.deltaMin * RAD;
  }
  function pose(cfg, D, thA, thB) {
    const O = cfg.O, L = cfg.L, ea = e(thA), eb = e(thB), qa = e(thA + D.kapA), qb = e(thB + D.kapB);
    const EA = [O[0] + L * ea[0], O[1] + L * ea[1]], EB = [O[0] + L * eb[0], O[1] + L * eb[1]];
    return { thA, thB, EA, EB, P: [EA[0] + L * eb[0], EA[1] + L * eb[1]],
      QA: [O[0] + cfg.rf * qa[0], O[1] + cfg.rf * qa[1]], QB: [O[0] + cfg.rf * qb[0], O[1] + cfg.rf * qb[1]] };
  }
  function workspaceOutline(cfg, D, n = 24) {          // boundary of the reachable area (with margin), for display
    const m = cfg.margin * RAD, a0 = D.thA[0] + m, a1 = D.thA[1] - m, b0 = D.thB[0] + m, b1 = D.thB[1] - m, out = [];
    const add = (a, b) => { if ((b - a) / 2 >= cfg.deltaMin * RAD) out.push(pose(cfg, D, a, b).P); };
    for (let i = 0; i <= n; i++) add(a0 + (a1 - a0) * i / n, b0);
    for (let i = 0; i <= n; i++) add(a1, b0 + (b1 - b0) * i / n);
    for (let i = 0; i <= n; i++) add(a1 - (a1 - a0) * i / n, b1);
    for (let i = 0; i <= n; i++) add(a0, b1 - (b1 - b0) * i / n);
    return out;
  }

  // ---------------------------------------------------------------- stroke handling
  function normalize(raw) {            // canvas points (y down) -> y up, centred, largest side = 1
    const pts = [];
    for (const p of raw) { const l = pts[pts.length - 1]; if (!l || Math.hypot(p[0] - l[0], -p[1] - l[1]) > 1e-9) pts.push([p[0], -p[1]]); }
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const s = Math.max(x1 - x0, y1 - y0); if (!(s > 0)) return null;
    return { pts: pts.map((p) => [(p[0] - (x0 + x1) / 2) / s, (p[1] - (y0 + y1) / 2) / s]), cx: (x0 + x1) / 2, cy: -(y0 + y1) / 2, s };
  }
  // the cam turns forever, so the pen has to come back to where it started
  function closeStroke(pts, mode) {
    const a = pts[0], b = pts[pts.length - 1], gap = Math.hypot(a[0] - b[0], a[1] - b[1]);
    const m = mode === 'line' || mode === 'retrace' ? mode : (gap < 0.15 ? 'line' : 'retrace');
    const out = pts.slice();
    if (m === 'retrace') for (let i = pts.length - 2; i >= 1; i--) out.push(pts[i]);
    return { pts: out, mode: m, gap };
  }
  function perimeter(pts) { let s = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; s += Math.hypot(q[0] - p[0], q[1] - p[1]); } return s; }
  function resampleClosed(pts, n) {    // even spacing along the closed polyline (from gear-generator's resampleLoop)
    const m = pts.length, cum = [0];
    for (let i = 0; i < m; i++) { const p = pts[i], q = pts[(i + 1) % m]; cum.push(cum[i] + Math.hypot(q[0] - p[0], q[1] - p[1])); }
    const P = cum[m], out = []; let j = 0;
    for (let i = 0; i < n; i++) {
      const s = i / n * P; while (j < m - 1 && cum[j + 1] < s) j++;
      const L = cum[j + 1] - cum[j], f = L > 0 ? (s - cum[j]) / L : 0, p = pts[j], q = pts[(j + 1) % m];
      out.push([p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f]);
    }
    return out;
  }
  function gaussKernel(sig) { const R = Math.max(1, Math.ceil(sig * 3)), k = []; let s = 0; for (let i = -R; i <= R; i++) { const v = Math.exp(-i * i / (2 * sig * sig)); k.push(v); s += v; } return { R, k: k.map((v) => v / s) }; }
  function smooth1(arr, sig) {         // periodic Gaussian
    if (sig < 0.3) return Array.from(arr);
    const n = arr.length, { R, k } = gaussKernel(sig), out = new Array(n);
    for (let i = 0; i < n; i++) { let s = 0; for (let j = -R; j <= R; j++) s += arr[wrap(i + j, n)] * k[j + R]; out[i] = s; }
    return out;
  }
  function smoothClosed(pts, sig) { const xs = smooth1(pts.map((p) => p[0]), sig), ys = smooth1(pts.map((p) => p[1]), sig); return xs.map((x, i) => [x, ys[i]]); }

  // largest scale (mm per unit) and position at which the whole shape stays inside the reachable area
  function fitShape(cfg, D, unit, maxDim) {
    const sub = [], step = Math.max(1, Math.floor(unit.length / 120));
    for (let i = 0; i < unit.length; i += step) sub.push(unit[i]);
    const kAt = (tx, ty) => {
      if (!inside(cfg, D, tx, ty)) return 0;
      let k = maxDim;
      for (const p of sub) {
        const len = Math.hypot(p[0], p[1]); if (len < 1e-6) continue;
        let lo = 0, hi = k, cur = 0, exit = false; const dk = 3 / len;
        while (cur < hi) { const nx = Math.min(hi, cur + dk); if (!inside(cfg, D, tx + nx * p[0], ty + nx * p[1])) { lo = cur; hi = nx; exit = true; break; } cur = nx; }
        if (exit) { for (let b = 0; b < 7; b++) { const mid = (lo + hi) / 2; if (inside(cfg, D, tx + mid * p[0], ty + mid * p[1])) lo = mid; else hi = mid; } k = lo; }
        if (k <= 0) return 0;
      }
      return k;
    };
    let best = { k: 0, tx: cfg.O[0], ty: cfg.O[1] - 1.4 * cfg.L };
    for (let ty = cfg.O[1] - 30; ty >= cfg.O[1] - 2 * cfg.L; ty -= 6) for (let tx = -36; tx <= 36; tx += 6) { const k = kAt(tx, ty); if (k > best.k) best = { k, tx, ty }; }
    for (const st of [2, 0.7]) { const c = best; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const tx = c.tx + dx * st, ty = c.ty + dy * st, k = kAt(tx, ty); if (k > best.k) best = { k, tx, ty }; } }
    return best;
  }

  // ---------------------------------------------------------------- cam timing
  // Follower geometry at one instant: rho = pin distance from the shaft, c / x = cos / |sin| of the angle
  // between the follower arm and the radius through the pin.
  function followerGeo(cfg, psi) {
    const ex = Math.cos(psi), ey = Math.sin(psi), qx = cfg.O[0] + cfg.rf * ex, qy = cfg.O[1] + cfg.rf * ey, rho = Math.hypot(qx, qy);
    return { qx, qy, rho, c: (ex * qx + ey * qy) / rho, x: Math.abs(qx * ey - qy * ex) / rho };
  }
  // Pressure angle a: with k = (dpsi/dphi)*rf/rho,  cos a = x / sqrt(k^2 - 2kc + 1).
  // So a <= limit  <=>  |k - c| <= x*tan(limit), i.e. |k| <= x*tan(limit) + sign(k)*c: the least cam rotation each step needs.
  function timing(cfg, D, th, goalDeg) {
    const n = th.A.length, geo = [[th.A, D.kapA], [th.B, D.kapB]].map(([arr, kap]) => {
      const g = new Float64Array(n), f = [];
      for (let i = 0; i < n; i++) { f.push(followerGeo(cfg, arr[i] + kap)); g[i] = arr[wrap(i + 1, n)] - arr[i]; }
      return { g, f };
    });
    const need = (t) => {              // cam angle each interval i -> i+1 needs so that the pressure angle stays under atan(t)
      const w = new Float64Array(n); let sum = 0;
      for (let i = 0; i < n; i++) {
        let m = 0;
        for (const G of geo) {
          const gi = G.g[i]; if (gi === 0) continue;
          for (const f of [G.f[i], G.f[(i + 1) % n]]) { const den = f.rho * (f.x * t + Math.sign(gi) * f.c), v = den > 1e-9 ? Math.abs(gi) * cfg.rf / den : 1e6; if (v > m) m = v; }
        }
        w[i] = m; sum += m;
      }
      return { w, sum };
    };
    let lo = Math.tan(3 * RAD), hi = Math.tan(88 * RAD);
    for (let b = 0; b < 40; b++) { const mid = Math.sqrt(lo * hi); if (need(mid).sum <= TAU * 0.97) hi = mid; else lo = mid; }
    const alphaStar = Math.atan(hi) / RAD;              // best achievable worst-case pressure angle for this path
    const wmin = need(Math.max(hi, Math.tan(goalDeg * RAD))).w;
    let l0 = 0, l1 = TAU;                               // water-filling: pen speed as even as the limit allows
    for (let b = 0; b < 40; b++) { const lam = (l0 + l1) / 2; let s = 0; for (let i = 0; i < n; i++) s += Math.max(wmin[i], lam); if (s > TAU) l1 = lam; else l0 = lam; }
    const w = Array.from(wmin, (v) => Math.max(v, l0)); let sum = 0;
    for (const v of w) sum += v;
    return { alphaStar, w: w.map((v) => v * TAU / sum) };
  }
  function pressure(cfg, th, kap) {    // degrees, on a grid that is uniform in cam angle
    const n = th.length, out = new Float64Array(n), dphi = TAU / n;
    for (let j = 0; j < n; j++) {
      const f = followerGeo(cfg, th[j] + kap), k = (th[wrap(j + 1, n)] - th[wrap(j - 1, n)]) / (2 * dphi) * cfg.rf / f.rho;
      out[j] = Math.acos(Math.min(1, f.x / Math.sqrt(k * k - 2 * k * f.c + 1))) / RAD;
    }
    return out;
  }

  // ---------------------------------------------------------------- the whole pipeline
  // What to try, in order, when a stroke asks more of the cams than they can give: [size factor, smoothing length mm]
  const STEPS = [[1, 0.7], [1, 1.4], [0.86, 1.4], [0.74, 1.4], [0.74, 2.6], [0.64, 2.6], [0.55, 2.6], [0.55, 4.7], [0.55, 8.5], [0.55, 15.5]];
  function solve(raw, opts) {
    opts = opts || {};
    const cfg = opts.cfg || CFG, D = derive(cfg), alphaMax = opts.alphaMax || 50;
    const norm = raw && raw.length >= 8 ? normalize(raw) : null; if (!norm) return { ok: false, reason: 'short' };
    const cl = closeStroke(norm.pts, opts.close), base = resampleClosed(cl.pts, N), per = perimeter(base);
    if (!(per > 0.5)) return { ok: false, reason: 'short' };
    const unitRef = smoothClosed(base, 0.7 / (70 * per / N)), fit = fitShape(cfg, D, unitRef, cfg.maxDraw);
    if (!(fit.k > 8)) return { ok: false, reason: 'fit' };
    let cur = null;
    for (const [scale, sigma] of STEPS) {
      let k = fit.k * 0.97 * Math.max(scale, Math.min(1, 40 / fit.k)), world = null;
      const unit = smoothClosed(base, sigma / (k * per / N));
      for (let t = 0; t < 30; t++) { world = unit.map((p) => [fit.tx + k * p[0], fit.ty + k * p[1]]); if (world.every((p) => inside(cfg, D, p[0], p[1]))) break; k *= 0.98; }
      const th = { A: new Float64Array(N), B: new Float64Array(N) };
      for (let i = 0; i < N; i++) { const q = ik(cfg, world[i][0], world[i][1]); th.A[i] = q.thA; th.B[i] = q.thB; }
      cur = { scale, sigma, unit, world, tm: timing(cfg, D, th, 30), k };
      if (cur.tm.alphaStar <= alphaMax) break;
    }
    // re-sample so that index j <-> cam angle j*TAU/N
    const { world, tm } = cur, phi = new Float64Array(N + 1);
    for (let i = 0; i < N; i++) phi[i + 1] = phi[i] + tm.w[i];
    const path = [], thA = new Float64Array(N), thB = new Float64Array(N), camA = [], camB = [];
    let i = 0;
    for (let j = 0; j < N; j++) {
      const target = j / N * phi[N]; while (i < N - 1 && phi[i + 1] <= target) i++;
      const f = (target - phi[i]) / ((phi[i + 1] - phi[i]) || 1), p = world[i], q = world[(i + 1) % N];
      const pt = [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f], a = ik(cfg, pt[0], pt[1]), ps = pose(cfg, D, a.thA, a.thB);
      path.push(pt); thA[j] = a.thA; thB[j] = a.thB;
      const ang = -j * TAU / N, cs = Math.cos(ang), sn = Math.sin(ang);          // pin position seen from the turning cam
      camA.push([ps.QA[0] * cs - ps.QA[1] * sn, ps.QA[0] * sn + ps.QA[1] * cs]);
      camB.push([ps.QB[0] * cs - ps.QB[1] * sn, ps.QB[0] * sn + ps.QB[1] * cs]);
    }
    const alphaA = pressure(cfg, thA, D.kapA), alphaB = pressure(cfg, thB, D.kapB);
    let aMax = 0, dMean = 0, dMax = 0, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let j = 0; j < N; j++) {
      aMax = Math.max(aMax, alphaA[j], alphaB[j]);
      const d = cur.k * Math.hypot(cur.unit[j][0] - unitRef[j][0], cur.unit[j][1] - unitRef[j][1]); dMean += d / N; dMax = Math.max(dMax, d);
      x0 = Math.min(x0, path[j][0]); x1 = Math.max(x1, path[j][0]); y0 = Math.min(y0, path[j][1]); y1 = Math.max(y1, path[j][1]);
    }
    return { ok: true, cfg, D, mode: cl.mode, gap: cl.gap, sigma: cur.sigma, smoothed: cur.sigma > 1.5, shrunk: cur.scale < 1, scale: cur.scale, alphaStar: tm.alphaStar,
      tooComplex: tm.alphaStar > alphaMax, alphaA, alphaB, alphaMax: aMax, path, orig: unitRef.map((p) => [fit.tx + cur.k * p[0], fit.ty + cur.k * p[1]]), thA, thB, camA, camB,
      fit: { k: cur.k, tx: fit.tx, ty: fit.ty }, norm: { cx: norm.cx, cy: norm.cy, s: norm.s }, size: { w: x1 - x0, h: y1 - y0, x0, x1, y0, y1 }, dev: { mean: dMean, max: dMax } };
  }
  function stateAt(sol, phi) {         // everything that moves, at cam angle phi
    const f = ((phi % TAU) + TAU) % TAU / TAU * N, i = Math.floor(f) % N, g = f - Math.floor(f), j = (i + 1) % N;
    const ps = pose(sol.cfg, sol.D, sol.thA[i] * (1 - g) + sol.thA[j] * g, sol.thB[i] * (1 - g) + sol.thB[j] * g);
    ps.phi = phi; ps.crank = -phi * sol.D.ratio; ps.index = f;
    return ps;
  }

  // ---------------------------------------------------------------- demo strokes (canvas-style points, y down)
  function demo(name) {
    const out = [], M = 240;
    for (let i = 0; i <= M; i++) {
      const t = i / M * TAU;
      if (name === 'star') { const k = i / M * 5, a = -Math.PI / 2 + Math.floor(k) * TAU * 2 / 5, b = a + TAU * 2 / 5, f = k - Math.floor(k); if (i < M) out.push([Math.cos(a) * (1 - f) + Math.cos(b) * f, Math.sin(a) * (1 - f) + Math.sin(b) * f]); }
      else if (name === 'spiral') out.push([(0.15 + 0.85 * i / M) * Math.cos(2.5 * t), (0.15 + 0.85 * i / M) * Math.sin(2.5 * t)]);
      else if (name === 'wave') out.push([i / M * 2 - 1, 0.35 * Math.sin(3 * t)]);
      else if (i < M) out.push([16 * Math.pow(Math.sin(t), 3), -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))]);   // heart
    }
    return out;
  }

  return { CFG, N, TAU, RAD, derive, ik, inside, pose, workspaceOutline, normalize, closeStroke, resampleClosed, smoothClosed, smooth1,
    perimeter, fitShape, timing, pressure, followerGeo, solve, stateAt, demo };
});
