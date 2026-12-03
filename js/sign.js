// sign.js - the signing machine: several strokes, three cams. No DOM (browser and Node); builds on core.js.
// Cams A and B move the pen left-right / front-back through the two rockers and the rhombus arm, exactly as in
// core.js. Cam C lifts the pen between strokes. One turn of the cam shaft writes everything and brings the pen back:
//   stroke 1 (pen down) - lift - move through the air to stroke 2 - lower - stroke 2 - ... - lift - back to the start
// While the pen is being lifted or lowered the arm stands still, so each stroke costs two short pauses of the cam.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.DBSign = factory(root.DBCore);
})(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';
  const TAU = Math.PI * 2, RAD = Math.PI / 180, NOUT = 1440;
  // lift cam: the follower moves LIFT_H mm between "writing" and "in the air" on a circle of radius LIFT_R
  const LIFT_H = 1.0, LIFT_R = 30;
  const ramp = (s) => s - Math.sin(TAU * s) / TAU;                        // smooth 0 -> 1

  // ---------------------------------------------------------------- strokes
  function normalize(raw) {            // canvas strokes (y down) -> y up, centred, largest side = 1
    const S = [];
    for (const st of raw) {
      const pts = []; for (const p of st) { const l = pts[pts.length - 1]; if (!l || Math.hypot(p[0] - l[0], -p[1] - l[1]) > 1e-9) pts.push([p[0], -p[1]]); }
      if (pts.length) S.push(pts);
    }
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const st of S) for (const [x, y] of st) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const s = Math.max(x1 - x0, y1 - y0); if (!S.length || !(s > 0)) return null;
    const strokes = S.map((st) => { const u = st.map((p) => [(p[0] - (x0 + x1) / 2) / s, (p[1] - (y0 + y1) / 2) / s]); if (u.length === 1) u.push([u[0][0] + 0.006, u[0][1]]); return u; });   // a tap becomes a dot
    return { strokes, cx: (x0 + x1) / 2, cy: -(y0 + y1) / 2, s };
  }
  function resampleOpen(pts, ds) {     // points every ~ds along an open polyline, both ends kept
    const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const len = cum[cum.length - 1], n = Math.max(2, Math.ceil(len / ds) + 1), out = []; let j = 0;
    for (let i = 0; i < n; i++) { const s = i / (n - 1) * len; while (j < pts.length - 2 && cum[j + 1] < s) j++; const f = (s - cum[j]) / ((cum[j + 1] - cum[j]) || 1); out.push([pts[j][0] + (pts[j + 1][0] - pts[j][0]) * f, pts[j][1] + (pts[j + 1][1] - pts[j][1]) * f]); }
    return { pts: out, len };
  }
  function smoothOpen(pts, sig) {      // Gaussian along the stroke; the two ends stay exactly where they are
    if (sig < 0.3 || pts.length < 4) return pts.map((p) => p.slice());
    const n = pts.length, R = Math.min(n - 1, Math.ceil(sig * 3)), k = []; let ks = 0;
    for (let i = -R; i <= R; i++) { const v = Math.exp(-i * i / (2 * sig * sig)); k.push(v); ks += v; }
    const at = (i) => (i < 0 ? [2 * pts[0][0] - pts[Math.min(n - 1, -i)][0], 2 * pts[0][1] - pts[Math.min(n - 1, -i)][1]] : i >= n ? [2 * pts[n - 1][0] - pts[Math.max(0, 2 * (n - 1) - i)][0], 2 * pts[n - 1][1] - pts[Math.max(0, 2 * (n - 1) - i)][1]] : pts[i]);
    return pts.map((_, i) => { let x = 0, y = 0; for (let j = -R; j <= R; j++) { const q = at(i + j); x += q[0] * k[j + R]; y += q[1] * k[j + R]; } return [x / ks, y / ks]; });
  }

  // ---------------------------------------------------------------- cam timing with a budget
  // Same rule as core.timing (pressure angle of cams A and B), but only `budget` radians of the turn are available
  // for moving: the rest is spent standing still while the pen goes up or down.
  function timing(cfg, D, thA, thB, budget, goalDeg) {
    const m = thA.length, geo = [[thA, D.kapA], [thB, D.kapB]].map(([arr, kap]) => { const g = new Float64Array(m), f = []; for (let i = 0; i < m; i++) { f.push(C.followerGeo(cfg, arr[i] + kap)); g[i] = arr[(i + 1) % m] - arr[i]; } return { g, f }; });
    const need = (t) => { const w = new Float64Array(m); let sum = 0; for (let i = 0; i < m; i++) { let mx = 0; for (const G of geo) { const gi = G.g[i]; if (gi === 0) continue; for (const f of [G.f[i], G.f[(i + 1) % m]]) { const den = f.rho * (f.x * t + Math.sign(gi) * f.c), v = den > 1e-9 ? Math.abs(gi) * cfg.rf / den : 1e6; if (v > mx) mx = v; } } w[i] = mx; sum += mx; } return { w, sum }; };
    let lo = Math.tan(3 * RAD), hi = Math.tan(88 * RAD);
    for (let b = 0; b < 40; b++) { const mid = Math.sqrt(lo * hi); if (need(mid).sum <= budget * 0.97) hi = mid; else lo = mid; }
    const wmin = need(Math.max(hi, Math.tan(goalDeg * RAD))).w; let l0 = 0, l1 = budget;
    for (let b = 0; b < 40; b++) { const lam = (l0 + l1) / 2; let s = 0; for (let i = 0; i < m; i++) s += Math.max(wmin[i], lam); if (s > budget) l1 = lam; else l0 = lam; }
    const w = Array.from(wmin, (v) => Math.max(v, l0)); let sum = 0; for (const v of w) sum += v;
    return { alphaStar: Math.atan(hi) / RAD, w: w.map((v) => v * budget / sum) };
  }

  // ---------------------------------------------------------------- pipeline
  const STEPS = [[1, 0.5], [1, 0.9], [0.88, 0.9], [0.77, 0.9], [0.77, 1.5], [0.67, 1.5], [0.58, 1.5], [0.5, 1.5], [0.5, 2.4], [0.5, 3.6]];   // [size, smoothing mm]
  function solve(raw, opts) {
    opts = opts || {};
    const cfg = opts.cfg || C.CFG, D = C.derive(cfg), alphaMax = opts.alphaMax || 50, hold = (opts.liftDeg || 5) * RAD, DS = 0.35;
    const nm = raw && raw.length ? normalize(raw) : null; if (!nm) return { ok: false, reason: 'empty' };
    const S = nm.strokes.length, budget = TAU - 2 * S * hold;
    if (budget < TAU * 0.35) return { ok: false, reason: 'strokes', strokes: S };
    // everything the pen visits, on paper or in the air, has to be within reach
    const visit = []; nm.strokes.forEach((st, i) => { const nx = nm.strokes[(i + 1) % S][0], e = st[st.length - 1]; for (const p of st) visit.push(p); for (let j = 1; j < 6; j++) visit.push([e[0] + (nx[0] - e[0]) * j / 6, e[1] + (nx[1] - e[1]) * j / 6]); });
    const fit = C.fitShape(cfg, D, visit, opts.maxSize || cfg.maxDraw); if (!(fit.k > 8)) return { ok: false, reason: 'fit' };
    let cur = null;
    for (const [scale, sigma] of STEPS) {
      let k = fit.k * 0.97 * scale, Q, seg, holdAt, strokesW, lenDown, lenUp;
      for (let tries = 0; tries < 30; tries++) {
        Q = []; seg = []; holdAt = []; strokesW = []; lenDown = 0; lenUp = 0;
        const starts = [];
        nm.strokes.forEach((st) => { const r = resampleOpen(st.map((p) => [fit.tx + k * p[0], fit.ty + k * p[1]]), DS), sm = smoothOpen(r.pts, sigma / DS); strokesW.push(sm); lenDown += r.len; });
        strokesW.forEach((sm, i) => {
          starts.push(Q.length); holdAt[Q.length] = -1;                                         // lower the pen here
          for (let j = 0; j < sm.length; j++) { Q.push(sm[j]); if (j < sm.length - 1) seg.push(1); }
          holdAt[Q.length - 1] = holdAt[Q.length - 1] === -1 ? 2 : 1;                            // lift it here (2 = lower then lift at once: a dot)
          const e = sm[sm.length - 1], nx = strokesW[(i + 1) % S][0], d = Math.hypot(nx[0] - e[0], nx[1] - e[1]), nt = Math.max(1, Math.ceil(d / 0.7)); lenUp += d;
          seg.push(0); for (let j = 1; j < nt; j++) { Q.push([e[0] + (nx[0] - e[0]) * j / nt, e[1] + (nx[1] - e[1]) * j / nt]); seg.push(0); }
        });
        if (Q.every((p) => C.inside(cfg, D, p[0], p[1]))) break; k *= 0.98;
      }
      const m = Q.length, thA = new Float64Array(m), thB = new Float64Array(m);
      for (let i = 0; i < m; i++) { const q = C.ik(cfg, Q[i][0], Q[i][1]); thA[i] = q.thA; thB[i] = q.thB; }
      cur = { scale, sigma, k, Q, seg, holdAt, strokesW, lenDown, lenUp, thA, thB, tm: timing(cfg, D, thA, thB, budget, 30) };
      if (cur.tm.alphaStar <= alphaMax) break;
    }
    // cam angle on arrival at / departure from every point; pauses sit at the stroke ends
    const { Q, seg, holdAt, tm } = cur, m = Q.length, arrive = new Float64Array(m + 1), depart = new Float64Array(m);
    for (let j = 0; j < m; j++) { depart[j] = arrive[j] + (holdAt[j] ? (holdAt[j] === 2 ? 2 : 1) * hold : 0); arrive[j + 1] = depart[j] + tm.w[j]; }
    const total = arrive[m], path = [], lift = new Float32Array(NOUT), thA = new Float64Array(NOUT), thB = new Float64Array(NOUT), camA = [], camB = [], camC = [];
    let j = 0;
    for (let q = 0; q < NOUT; q++) {
      const phi = q / NOUT * total; while (j < m - 1 && arrive[j + 1] <= phi) j++;
      let pt, up;
      if (phi < depart[j]) {                                                                     // standing still, pen moving
        const s = (phi - arrive[j]) / hold; pt = Q[j];
        up = holdAt[j] === -1 ? 1 - ramp(Math.min(1, s)) : holdAt[j] === 1 ? ramp(Math.min(1, s)) : (s < 1 ? 1 - ramp(s) : ramp(Math.min(1, s - 1)));
      } else { const f = (phi - depart[j]) / ((arrive[j + 1] - depart[j]) || 1), a = Q[j], b = Q[(j + 1) % m]; pt = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; up = seg[j] ? 0 : 1; }
      const a = C.ik(cfg, pt[0], pt[1]), ps = C.pose(cfg, D, a.thA, a.thB), ang = -q * TAU / NOUT, cs = Math.cos(ang), sn = Math.sin(ang), rc = LIFT_R + LIFT_H * up;
      path.push(pt); lift[q] = up; thA[q] = a.thA; thB[q] = a.thB;
      camA.push([ps.QA[0] * cs - ps.QA[1] * sn, ps.QA[0] * sn + ps.QA[1] * cs]); camB.push([ps.QB[0] * cs - ps.QB[1] * sn, ps.QB[0] * sn + ps.QB[1] * cs]); camC.push([rc * cs, rc * sn]);
    }
    const aA = C.pressure(cfg, thA, D.kapA), aB = C.pressure(cfg, thB, D.kapB); let aMax = 0, aC = 0;
    for (let q = 0; q < NOUT; q++) { aMax = Math.max(aMax, aA[q], aB[q]); const dr = (lift[(q + 1) % NOUT] - lift[(q + NOUT - 1) % NOUT]) * LIFT_H / (2 * TAU / NOUT); aC = Math.max(aC, Math.atan(Math.abs(dr) / LIFT_R) / RAD); }
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const st of cur.strokesW) for (const p of st) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    return { ok: true, cfg, D, N: NOUT, strokes: cur.strokesW, nStrokes: S, path, lift, thA, thB, camA, camB, camC, alphaStar: tm.alphaStar, alphaMax: aMax, alphaLift: aC,
      tooComplex: tm.alphaStar > alphaMax, scale: cur.scale, sigma: cur.sigma, shrunk: cur.scale < 1, smoothed: cur.sigma > 1,
      lenDown: cur.lenDown, lenUp: cur.lenUp, liftShare: 2 * S * hold / TAU, liftDeg: hold / RAD,
      size: { w: x1 - x0, h: y1 - y0, x0, x1, y0, y1 }, fit: { k: cur.k, tx: fit.tx, ty: fit.ty }, norm: { cx: nm.cx, cy: nm.cy, s: nm.s } };
  }
  function stateAt(sol, phi) {
    const f = ((phi % TAU) + TAU) % TAU / TAU * sol.N, i = Math.floor(f) % sol.N, g = f - Math.floor(f), j = (i + 1) % sol.N;
    const ps = C.pose(sol.cfg, sol.D, sol.thA[i] * (1 - g) + sol.thA[j] * g, sol.thB[i] * (1 - g) + sol.thB[j] * g);
    ps.phi = phi; ps.index = f; ps.lift = sol.lift[i] * (1 - g) + sol.lift[j] * g; return ps;
  }

  // ---------------------------------------------------------------- sample writing (canvas-style, y down)
  const arc = (cx, cy, r, a0, a1, n = 28) => { const p = []; for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; p.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); } return p; };
  function demo(name) {
    if (name === 'wang') return [[[0, 0], [10, 0]], [[1.5, 5], [8.5, 5]], [[5, 0], [5, 10]], [[-0.6, 10], [10.6, 10]]];                       // 王: 横 横 竖 横
    if (name === 'hi') return [[[0, 0], [0, 10]], [[5.5, 0], [5.5, 10]], [[0, 5], [5.5, 5]], [[9, 4], [9, 10]], [[9, 1.4], [9.05, 1.4]]];       // Hi with the dot
    if (name === 'yao') return [[[0, 0], [3.2, 4.8]], [[6.4, 0], [3.2, 4.8], [3.2, 10]],                                                    // Y a o
      arc(10.2, 7.4, 2.4, -0.5, -0.5 - TAU).concat([[12.6, 4.9], [12.6, 9.2], [13.3, 10]]), arc(18.2, 7.4, 2.5, -1.2, -1.2 - TAU)];
    if (name === 'sign') {              // a made-up flourish: looping line, underline, dot
      const a = [], b = []; for (let i = 0; i <= 260; i++) { const t = i / 260; a.push([1 + 21 * t + 1.5 * Math.sin(TAU * 5.5 * t), 4.2 - 2.9 * Math.cos(TAU * 5.5 * t) * (1 - 0.35 * t) - 3.2 * Math.exp(-Math.pow((t - 0.08) / 0.07, 2))]); }
      for (let i = 0; i <= 40; i++) { const t = i / 40; b.push([0.5 + 24 * t, 9.2 - 1.3 * Math.sin(Math.PI * t)]); }
      return [a, b, [[25.6, 6.5], [25.65, 6.5]]];
    }
    if (name === 'hello') return [[[0, 0], [0, 10]], [[5, 0], [5, 10]], [[0, 5], [5, 5]],                                                 // H e l l o, printed
      [[7.7, 7.3], [12, 7.3]].concat(arc(9.85, 7.3, 2.15, 0, -5.2, 34)), [[14.3, 0], [14.3, 10]], [[16.8, 0], [16.8, 10]], arc(21.2, 7.4, 2.5, -1.2, -1.2 - TAU)];
    if (name === 'flower') {            // a doodle: five uneven petals and the stem in one line, then a small ring in the middle
      const R = Math.PI / 180, pet = [[126, 9.4], [200, 8.3], [268, 9.8], [343, 8.5], [52, 9.1]], P = [[-0.9, 4.6]], sp = (Q, n) => { const o = [], at = (i) => Q[Math.max(0, Math.min(Q.length - 1, i))];
        for (let i = 0; i + 1 < Q.length; i++) { const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2); for (let k = (i ? 1 : 0); k <= n; k++) { const t = k / n, f = (j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t); o.push([f(0), f(1)]); } } return o; };
      for (const [c, L] of pet) for (const [da, k] of [[-22, 0.72], [-9, 0.97], [3, 1], [15, 0.94], [26, 0.66], [34, 0.47]]) P.push([k * L * Math.cos((c + da) * R), k * L * Math.sin((c + da) * R)]);
      P.push([0.5, 4.4], [0.8, 8], [0.2, 13], [0.9, 18], [0.5, 22]);
      const ring = []; for (let i = 0; i <= 24; i++) { const a = (-60 + 385 * i / 24) * R, r = 1.7 + 0.2 * Math.sin(2.3 * a) + 0.012 * i; ring.push([0.3 + r * Math.cos(a), -0.2 + r * Math.sin(a)]); }
      return [sp(P, 6), ring];
    }
    if (name === 'star') { const p = []; for (let i = 0; i <= 5; i++) { const a = -Math.PI / 2 + i * 2 * TAU / 5; p.push([5 + 5 * Math.cos(a), 5 + 5 * Math.sin(a)]); } return [p]; }   // five points, one stroke
    if (name === 'smile') return [arc(5, 5, 5, -1.3, -1.3 + TAU, 48), [[3.2, 3.6], [3.25, 3.6]], [[6.8, 3.6], [6.85, 3.6]], arc(5, 4.8, 3, 0.5, Math.PI - 0.5, 20)];   // face, two eyes, mouth
    if (name === 'heart') { const p = []; for (let i = 0; i <= 80; i++) { const t = Math.PI + i * TAU / 80, s = Math.sin(t); p.push([16 * s * s * s, -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))]); } return [p]; }
    return [C.demo('heart')];
  }

  return { NOUT, LIFT_H, LIFT_R, solve, stateAt, demo, normalize };
});
