// spring.js - the printed PLA follower spring: hub + flat spiral strip + toothed outer ring in one piece (a "barrel").
// It presses one cam follower onto its edge cam. The hub turns with the rocker (hex boss), the ring sits in a round
// pocket of the frame and is held by a pawl in its saw teeth: turn the ring to wind the spring, lift the pawl to let go.
// The spring is loaded in the direction that OPENS the spiral. Wound the usual way (closing) the turns of a strip that
// is clamped at both ends bunch up on one side and touch after about 60 degrees; opened, the slots between turns stay
// open and only the last turn moves outwards, so the ring leaves room for that (ringGap).
//
// Shape: a constant-pitch strip that grows out of a wedge on the hub and ends in a wedge on the ring, so every slot in
// the part is `gap` wide or wider; both roots are thicker than the strip; inside corners are rounded (closing).
// Numbers: beam theory, rate = 1 / integral(ds / EI); kPeak = largest bending moment / torque, from the elastica check.
// Sources for the rules used here are listed in README.md ("弹簧").
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./geom.js'));
  else root.DBSpring = factory(root.DBGeom);
})(typeof self !== 'undefined' ? self : this, function (G) {
  'use strict';
  const TAU = Math.PI * 2, RAD = Math.PI / 180;

  const DEF = {
    // printed PLA, bent along the print lines
    E: 3000, kPeak: 1.18, strainMax: 0.0075,
    // strip: thickness (3 print lines), height, slot between turns, turns; roots are (1 + rootGain) x thicker
    t: 1.35, b: 8, gap: 0.8, turns: 3.53, rootGain: 0.5, rootLen: 5,
    // room between the last turn and the ring: the last turn moves out by about 3 mm at full wind (elastica check)
    ringGap: 3.4,
    // hub: turns on the rocker post, drives the rocker through the hex boss on top
    hubR: 6, boreR: 3.2, hexAF: 10, bossH: 5, lugIn: 0.6, lugOut: 0.35, lugRamp: 0.45,
    // ring: wall, saw teeth (a pawl stops the ring from following the hub; winding = turning the ring the other way)
    ringW: 2.2, teeth: 36, toothH: 0.9,
    // printing: inside-corner radius, first-layer relief against elephant foot, point spacing along the strip
    fillet: 0.35, foot: 0.15, footH: 0.4, ds: 0.3,
    // the job on the v1 geometry: follower swing (deg), torque the follower needs = pen drag x arm (0.15 N x 80 mm),
    // and how many teeth to wind from slack for normal use
    swing: 64, need: 12, useTeeth: 5,
  };

  const polar = (r, a) => [r * Math.cos(a), r * Math.sin(a)];
  function derive(P) {
    const x = P.rootGain * P.t, p = P.t + P.gap, r1 = P.hubR + P.gap + P.t / 2 + x, A = P.turns * TAU;
    const rEnd = r1 + p * P.turns, Ri = rEnd + P.t / 2 + P.ringGap + x, Ro = Ri + P.ringW, Rt = Ro + P.toothH;
    return { x, p, r1, A, rEnd, Ri, Ro, Rt, rOf: (a) => r1 + p * a / TAU };
  }

  // centre line of the free strip from the hub wedge (a = 0) to the ring wedge (a = A):
  // [{a, r, x, y, s, hin, hout, nx, ny}], hin / hout = half thickness towards the hub / towards the ring
  function strip(P) {
    const D = derive(P), n = Math.ceil(TAU * P.turns * (D.r1 + D.rEnd) / 2 / P.ds), pts = [];
    let s = 0, prev = null;
    for (let i = 0; i <= n; i++) {
      const a = D.A * i / n, r = D.rOf(a), dr = D.p / TAU, c = Math.cos(a), sn = Math.sin(a);
      const tx = dr * c - r * sn, ty = dr * sn + r * c, tl = Math.hypot(tx, ty), x = r * c, y = r * sn;
      if (prev) s += Math.hypot(x - prev[0], y - prev[1]);
      prev = [x, y];
      pts.push({ a, r, x, y, s, nx: ty / tl, ny: -tx / tl });
    }
    const Ls = s;
    for (const q of pts) { q.hin = P.t / 2 + D.x * Math.exp(-q.s / P.rootLen); q.hout = P.t / 2 + D.x * Math.exp(-(Ls - q.s) / P.rootLen); }
    return { pts, Ls, D };
  }

  // plan regions (mm): the spring layer, its first-layer version, and the hex boss on the hub
  function regions(P, mirror) {
    const S = strip(P), D = S.D, band = [], over = 0.06;
    // the strip, running a little way into both wedges so the union has no seams
    const ext = (a, hin, hout) => { const r = D.rOf(a), c = Math.cos(a), sn = Math.sin(a), dr = D.p / TAU, tx = dr * c - r * sn, ty = dr * sn + r * c, tl = Math.hypot(tx, ty); return { x: r * c, y: r * sn, nx: ty / tl, ny: -tx / tl, hin, hout }; };
    const line = [ext(-over, S.pts[0].hin, S.pts[0].hout), ...S.pts, ext(D.A + over, S.pts[S.pts.length - 1].hin, S.pts[S.pts.length - 1].hout)];
    for (const q of line) band.push([q.x + q.hout * q.nx, q.y + q.hout * q.ny]);
    for (let i = line.length - 1; i >= 0; i--) { const q = line[i]; band.push([q.x - q.hin * q.nx, q.y - q.hin * q.ny]); }
    // hub wedge: from the hub surface up to the outer edge of the strip, behind the root, with a ramp at its back
    const wIn = [polar(P.hubR - 1, -(P.lugIn + P.lugRamp))], m = 14;
    for (let i = 0; i <= m; i++) { const a = -(P.lugIn + P.lugRamp) + P.lugRamp * i / m, f = i / m; wIn.push(polar((P.hubR - 0.3) * (1 - f) + (D.rOf(-P.lugIn) + P.t / 2) * f, a)); }
    for (let i = 1; i <= m; i++) { const a = -P.lugIn + P.lugIn * i / m; wIn.push(polar(D.rOf(a) + P.t / 2, a)); }
    wIn.push(polar(P.hubR - 1, 0));
    // ring wedge: from the inner edge of the strip out to the ring, beyond the outer root
    const wOut = [polar(D.Ri + 1, D.A)];
    for (let i = 0; i <= m; i++) { const a = D.A + P.lugOut * i / m; wOut.push(polar(D.rOf(a) - P.t / 2, a)); }
    for (let i = 1; i <= m; i++) { const a = D.A + P.lugOut + P.lugRamp * i / m, f = i / m; wOut.push(polar((D.rOf(D.A + P.lugOut) - P.t / 2) * (1 - f) + (D.Ri + 0.3) * f, a)); }
    wOut.push(polar(D.Ri + 1, D.A + P.lugOut + P.lugRamp));
    // ring with saw teeth: the radius rises along each tooth, then drops (as drawn: blocks anticlockwise, clicks clockwise)
    const saw = [], dT = TAU / P.teeth, k = 5;
    for (let i = 0; i < P.teeth; i++) for (let j = 0; j <= k; j++) saw.push(polar(D.Ro + P.toothH * j / k, (i + j / k) * dT));
    const ring = G.diff(G.region(saw), G.circle(0, 0, D.Ri));
    const raw = G.unionAll([G.circle(0, 0, P.hubR), G.region(wIn), G.region(band), G.region(wOut), ring]);
    const bore = G.circle(0, 0, P.boreR);
    let reg = G.diff(G.offset(G.offset(raw, P.fillet), -P.fillet), bore);
    const hex = []; for (let i = 0; i < 6; i++) hex.push(polar(P.hexAF / Math.sqrt(3), (30 + 60 * i) * RAD));
    let boss = G.diff(G.region(hex), bore), foot = G.offset(reg, -P.foot);
    if (mirror) { reg = G.transform(reg, { mirror: true }); boss = G.transform(boss, { mirror: true }); foot = G.transform(foot, { mirror: true }); }
    return { reg, foot, boss, strip: S, D, wedgeIn: wIn, wedgeOut: wOut, saw, hex };
  }

  // one printable part. As drawn the strip runs outwards anticlockwise, so the spring opens when the hub turns anticlockwise
  // (seen from the boss side). Follower B is pushed that way by its cam, so hand 'B' is as drawn and hand 'A' is the mirror image.
  function part(P, hand) {
    P = Object.assign({}, DEF, P || {});
    const R = regions(P, hand !== 'B');
    const slabs = [{ reg: R.foot, z0: 0, z1: P.footH }, { reg: R.reg, z0: P.footH, z1: P.b }, { reg: R.boss, z0: P.b, z1: P.b + P.bossH }];
    return { id: 'spring' + (hand || 'A'), file: 'spring_' + (hand || 'A'), zh: '蜗卷弹簧 ' + (hand || 'A'), P, hand: hand || 'A', slabs, regions: R, D: R.D };
  }
  function mesh(p) { if (!p.mesh) p.mesh = G.solid(p.slabs); return p.mesh; }
  const printMesh = (p) => G.forPrint(mesh(p), false);

  // what the spring does. Angles in degrees, torque in N.mm, strain as a fraction.
  function numbers(P) {
    P = Object.assign({}, DEF, P || {});
    const S = strip(P), D = S.D; let C = 0;
    for (let i = 1; i < S.pts.length; i++) { const a = S.pts[i - 1], q = S.pts[i], tm = (a.hin + a.hout + q.hin + q.hout) / 2; C += (q.s - a.s) * 12 / (P.E * P.b * tm * tm * tm); }
    const k = 1 / C, kDeg = k * RAD;                                   // N.mm per rad / per degree
    const strainPer = P.kPeak * 6 / (P.E * P.b * P.t * P.t);            // peak strain per N.mm of torque
    const windMax = P.strainMax / (strainPer * kDeg);                   // total wind (deg) at the strain limit
    const at = (pre) => ({ preload: pre, Mmin: kDeg * pre, Mmax: kDeg * (pre + P.swing), strain: strainPer * kDeg * (pre + P.swing), stress: P.E * strainPer * kDeg * (pre + P.swing) });
    const tooth = 360 / P.teeth, maxTeeth = Math.floor((windMax - P.swing) / tooth + 1e-9);
    return { Ls: S.Ls, k, kDeg, strainPer, windMax, preloadMax: windMax - P.swing, tooth, perTooth: kDeg * tooth, maxTeeth,
      use: at(P.useTeeth * tooth), max: at(maxTeeth * tooth), outerD: 2 * D.Rt, height: P.b, heightBoss: P.b + P.bossH, D, at };
  }

  // ---------------------------------------------------------------- large-rotation model (planar elastica)
  // The hub is turned by `deg` in the opening direction, the ring is fixed, both ends of the strip are clamped.
  // Shooting on q = (M0, Fx, Fy):  moment in the strip M = M0 - Fy (x - xin) + Fx (y - yin),  dpsi/ds = kappa0 + M / EI,
  // torque on the hub T = M0 + xin Fy - yin Fx. The geometry is always the as-drawn hand.
  function model(P) {
    P = Object.assign({}, DEF, P || {});
    const S = strip(P), D = S.D, pts = S.pts, n = pts.length, c = D.p / TAU;
    const kap = (a) => { const r = D.rOf(a); return (r * r + 2 * c * c) / Math.pow(r * r + c * c, 1.5); };
    const s = pts.map((q) => q.s), EI = pts.map((q) => P.E * P.b * Math.pow(q.hin + q.hout, 3) / 12), k0 = pts.map((q) => kap(q.a)), km = [], em = [];
    for (let i = 0; i + 1 < n; i++) { km.push(kap((pts[i].a + pts[i + 1].a) / 2)); em.push((EI[i] + EI[i + 1]) / 2); }
    const psi0 = Math.atan2(pts[0].r, c);
    function shoot(q, phi, keep) {
      const M0 = q[0], Fx = q[1], Fy = q[2], cs = Math.cos(phi), sn = Math.sin(phi), xin = cs * pts[0].x - sn * pts[0].y, yin = sn * pts[0].x + cs * pts[0].y;
      let x = xin, y = yin, ps = psi0 + phi;
      const X = keep ? new Float64Array(n) : null, Y = keep ? new Float64Array(n) : null, PS = keep ? new Float64Array(n) : null;
      if (keep) { X[0] = x; Y[0] = y; PS[0] = ps; }
      for (let i = 0; i + 1 < n; i++) {                                 // RK4
        const h = s[i + 1] - s[i], c1 = Math.cos(ps), s1 = Math.sin(ps), d1 = k0[i] + (M0 - Fy * (x - xin) + Fx * (y - yin)) / EI[i];
        const x2 = x + h / 2 * c1, y2 = y + h / 2 * s1, p2 = ps + h / 2 * d1, c2 = Math.cos(p2), s2 = Math.sin(p2), d2 = km[i] + (M0 - Fy * (x2 - xin) + Fx * (y2 - yin)) / em[i];
        const x3 = x + h / 2 * c2, y3 = y + h / 2 * s2, p3 = ps + h / 2 * d2, c3 = Math.cos(p3), s3 = Math.sin(p3), d3 = km[i] + (M0 - Fy * (x3 - xin) + Fx * (y3 - yin)) / em[i];
        const x4 = x + h * c3, y4 = y + h * s3, p4 = ps + h * d3, c4 = Math.cos(p4), s4 = Math.sin(p4), d4 = k0[i + 1] + (M0 - Fy * (x4 - xin) + Fx * (y4 - yin)) / EI[i + 1];
        x += h / 6 * (c1 + 2 * c2 + 2 * c3 + c4); y += h / 6 * (s1 + 2 * s2 + 2 * s3 + s4); ps += h / 6 * (d1 + 2 * d2 + 2 * d3 + d4);
        if (keep) { X[i + 1] = x; Y[i + 1] = y; PS[i + 1] = ps; }
      }
      return keep ? { X, Y, PS, xin, yin } : [x, y, ps];
    }
    const target = shoot([0, 0, 0], 0);
    function lin3(J, r) {                                                // 3 x 3 solve (Cramer)
      const det = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
      const d = det(J), out = [];
      for (let k = 0; k < 3; k++) { const m = J.map((row, i) => row.map((v, j) => (j === k ? r[i] : v))); out.push(det(m) / d); }
      return out;
    }
    function solve(q, phi) {
      for (let it = 0; it < 30; it++) {
        const e = shoot(q, phi), r = [target[0] - e[0], target[1] - e[1], target[2] - e[2]];
        if (Math.max(Math.abs(r[0]), Math.abs(r[1]), Math.abs(r[2])) < 1e-9) return q;
        const dq = [1e-4, 1e-5, 1e-5], J = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
        for (let k = 0; k < 3; k++) { const qq = q.slice(); qq[k] += dq[k]; const e2 = shoot(qq, phi); for (let m = 0; m < 3; m++) J[m][k] = (e2[m] - e[m]) / dq[k]; }
        const st = lin3(J, r); if (!st.every(Number.isFinite)) return null;
        q = [q[0] + st[0], q[1] + st[1], q[2] + st[2]];
      }
      return null;
    }
    const grid = [[0, 0, 0]], STEP = 4;                                  // solutions every 4 degrees, filled on demand
    // state at a wind of `deg`: torque (N.mm), rate / beam theory, peak moment / torque, peak strain, narrowest slot
    // between turns, least room between the last turn and the ring, and the two edges of the bent strip
    function at(deg) {
      deg = Math.max(0, Math.min(170, deg));
      const kq = Math.floor(deg / STEP + 1e-9);
      for (let i = grid.length; i <= kq; i++) { const g = solve(grid[i - 1].slice(), i * STEP * RAD); if (!g) return null; grid.push(g); }
      const phi = deg * RAD, q = Math.abs(deg - kq * STEP) < 1e-9 ? grid[kq] : solve(grid[kq].slice(), phi); if (!q) return null;
      const o = shoot(q, phi, true), T = Math.abs(q[0] + o.xin * q[2] - o.yin * q[1]), outer = [], inner = [];
      let peakM = 0, strain = 0, slot = Infinity, ring = Infinity;
      for (let i = 0; i < n; i++) {
        const M = Math.abs(q[0] - q[2] * (o.X[i] - o.xin) + q[1] * (o.Y[i] - o.yin)), nx = Math.sin(o.PS[i]), ny = -Math.cos(o.PS[i]);
        peakM = Math.max(peakM, M); strain = Math.max(strain, (pts[i].hin + pts[i].hout) / 2 * M / EI[i]);
        outer.push([o.X[i] + pts[i].hout * nx, o.Y[i] + pts[i].hout * ny]); inner.push([o.X[i] - pts[i].hin * nx, o.Y[i] - pts[i].hin * ny]);
      }
      for (let i = 0; i < n; i += 2) {
        const lo = s[i] + 0.75 * TAU * pts[i].r, hi = s[i] + 1.3 * TAU * (pts[i].r + D.p);
        for (let j = i + 1; j < n; j++) { if (s[j] < lo) continue; if (s[j] > hi) break; const d = Math.hypot(outer[i][0] - inner[j][0], outer[i][1] - inner[j][1]); if (d < slot) slot = d; }
        if (s[i] < S.Ls - 6 && s[i] > S.Ls - 0.95 * TAU * D.rEnd) ring = Math.min(ring, D.Ri - Math.hypot(outer[i][0], outer[i][1]));
      }
      return { deg, phi, T, rate: deg > 0 ? T / phi : 0, peak: T > 1e-9 ? peakM / T : 0, strain, slot, ring, outer, inner, side: Math.hypot(q[1], q[2]) };
    }
    return { at, P, D, Ls: S.Ls };
  }

  return { DEF, derive, strip, regions, part, mesh, printMesh, numbers, model };
});
