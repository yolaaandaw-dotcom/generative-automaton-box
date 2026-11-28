// fourier.js - turn one stroke into a handful of gears. No DOM, no dependencies (browser and Node).
// The pen is the sum of N arms, each turning at a constant whole-number speed:
//     z(t) = c0 + sum_k  c_k * e^(i k t),   t = one turn of the crank
// One arm = one gear: its speed k is a tooth ratio, |c_k| is the arm length, arg(c_k) is where it starts.
//
// A plain Fourier truncation assumes the pen moves along the stroke at constant speed. Nothing requires that:
// only the trace on paper matters. So the fit alternates between
//   (1) choosing the N speeds and arms that best match the stroke for the current timing (weighted least squares,
//       speeds picked greedily), and
//   (2) re-timing the stroke: each instant is matched to the nearest stretch of stroke, kept moving forward.
// Strokes that do not close are drawn out and back along the same line; that forces c_-k = c_k, i.e. gears in
// counter-rotating pairs with equal arms (each pair is a straight-line oscillation).
//
// Three things are balanced: how many gears (arms), how long each arm is (its eccentricity), and how far each gear
// departs from round. A non-circular pair makes its arm run fast in places and slow in others:
//     angle of arm k = k * (phi + w(phi)),   w periodic
// Two hard limits come from the teeth: w may only contain harmonics that are multiples of |k| (otherwise the driven
// gear's outline does not close after one turn), and the pitch curve may not be steeper than `tilt` degrees
// (|w''| <= tan(tilt) * g * (1 + |k| g), g = 1 + w'), with the speed staying within 0.45x..2.2x of its average.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DBFourier = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const TAU = Math.PI * 2, M = 256, L = 1024;

  // ---------------------------------------------------------------- stroke preparation
  function normalize(raw, size) {      // canvas points (y down) -> mm, y up, centred, largest side = size
    const pts = [];
    for (const p of raw) { const l = pts[pts.length - 1]; if (!l || Math.hypot(p[0] - l[0], -p[1] - l[1]) > 1e-9) pts.push([p[0], -p[1]]); }
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const s = Math.max(x1 - x0, y1 - y0); if (!(s > 0) || pts.length < 4) return null;
    const k = size / s, out = pts.map((p) => [(p[0] - (x0 + x1) / 2) * k, (p[1] - (y0 + y1) / 2) * k]), a = out[0], b = out[out.length - 1];
    return { pts: out, gap: Math.hypot(a[0] - b[0], a[1] - b[1]) / size, cx: (x0 + x1) / 2, cy: -(y0 + y1) / 2, k };
  }
  function resample(pts, n, closed) {  // n points evenly spaced along the polyline (open: both ends included)
    const m = pts.length, segs = closed ? m : m - 1, cum = [0];
    for (let i = 0; i < segs; i++) { const p = pts[i], q = pts[(i + 1) % m]; cum.push(cum[i] + Math.hypot(q[0] - p[0], q[1] - p[1])); }
    const out = []; let j = 0;
    for (let i = 0; i < n; i++) {
      const s = (closed ? i / n : i / (n - 1)) * cum[segs]; while (j < segs - 1 && cum[j + 1] < s) j++;
      const f = (s - cum[j]) / ((cum[j + 1] - cum[j]) || 1), p = pts[j], q = pts[(j + 1) % m];
      out.push([p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f]);
    }
    return { pts: out, length: cum[segs] };
  }
  function solveLin(A, b) {            // small dense system, partial pivoting
    const n = b.length; A = A.map((r) => r.slice()); b = b.slice();
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
      const d = A[c][c] || 1e-12;
      for (let r = c + 1; r < n; r++) { const f = A[r][c] / d; if (!f) continue; for (let k = c; k < n; k++) A[r][k] -= f * A[c][k]; b[r] -= f * b[c]; }
    }
    const x = new Array(n).fill(0);
    for (let r = n - 1; r >= 0; r--) { let s = b[r]; for (let k = r + 1; k < n; k++) s -= A[r][k] * x[k]; x[r] = s / (A[r][r] || 1e-12); }
    return x;
  }

  // ---------------------------------------------------------------- the two kinds of model
  // loop:    z(t) = sum over chosen k (and 0) of c_k e^(ikt),      t_j = TAU j / n
  // retrace: z(t) = sum over chosen k>=0 of a_k cos(kt),            t_j = PI (j + 1/2) / n     (a_k is a plain 2-D vector)
  function makeModel(retrace, kmax) {
    const n = retrace ? M / 2 + 32 : M, t = new Float64Array(n), cand = [];
    for (let j = 0; j < n; j++) t[j] = retrace ? Math.PI * (j + 0.5) / n : TAU * j / n;
    for (let k = retrace ? 1 : -kmax; k <= kmax; k++) if (k) cand.push(k);
    const cs = new Map(), sn = new Map();
    for (let k = -2 * kmax; k <= 2 * kmax; k++) { const c = new Float64Array(n), s = new Float64Array(n); for (let j = 0; j < n; j++) { c[j] = Math.cos(k * t[j]); s[j] = Math.sin(k * t[j]); } cs.set(k, c); sn.set(k, s); }
    return { retrace, n, t, cand, cs, sn, kmax };
  }
  // weighted least squares on a given set of speeds (0 is always included); returns terms [{k, re, im}] and the fitted points
  function fitSet(md, P, w, set) {
    const ks = [0, ...set], q = ks.length, n = md.n;
    if (md.retrace) {
      const G = ks.map(() => new Array(q).fill(0)), bx = new Array(q).fill(0), by = new Array(q).fill(0);
      for (let a = 0; a < q; a++) { const ca = md.cs.get(ks[a]); for (let j = 0; j < n; j++) { bx[a] += w[j] * P[j][0] * ca[j]; by[a] += w[j] * P[j][1] * ca[j]; } for (let b = a; b < q; b++) { const cb = md.cs.get(ks[b]); let s = 0; for (let j = 0; j < n; j++) s += w[j] * ca[j] * cb[j]; G[a][b] = G[b][a] = s; } }
      const ax = solveLin(G, bx), ay = solveLin(G, by);
      return ks.map((k, i) => ({ k, re: ax[i], im: ay[i] }));
    }
    // complex Hermitian system written out in reals: G_mn = W(k_m - k_n), rhs_m = sum w P e^(-i k_m t)
    const G = [], b = new Array(2 * q).fill(0), Wc = new Map(), Ws = new Map();
    for (let i = 0; i < 2 * q; i++) G.push(new Array(2 * q).fill(0));
    const wsum = (d) => { if (!Wc.has(d)) { const c = md.cs.get(d), s = md.sn.get(d); let a = 0, e = 0; for (let j = 0; j < n; j++) { a += w[j] * c[j]; e += w[j] * s[j]; } Wc.set(d, a); Ws.set(d, e); } return [Wc.get(d), Ws.get(d)]; };
    for (let a = 0; a < q; a++) {
      const c = md.cs.get(ks[a]), s = md.sn.get(ks[a]);
      for (let j = 0; j < n; j++) { b[2 * a] += w[j] * (P[j][0] * c[j] + P[j][1] * s[j]); b[2 * a + 1] += w[j] * (-P[j][0] * s[j] + P[j][1] * c[j]); }
      for (let e = 0; e < q; e++) { const [C, S] = wsum(ks[a] - ks[e]); G[2 * a][2 * e] = C; G[2 * a][2 * e + 1] = S; G[2 * a + 1][2 * e] = -S; G[2 * a + 1][2 * e + 1] = C; }
    }
    const x = solveLin(G, b);
    return ks.map((k, i) => ({ k, re: x[2 * i], im: x[2 * i + 1] }));
  }
  function evalTerms(md, terms, out) { // model points at the model's own time samples
    const n = md.n; out = out || []; for (let j = 0; j < n; j++) out[j] = [0, 0];
    for (const c of terms) { const cs = md.cs.get(c.k), sn = md.sn.get(c.k); for (let j = 0; j < n; j++) { if (md.retrace) { out[j][0] += c.re * cs[j]; out[j][1] += c.im * cs[j]; } else { out[j][0] += c.re * cs[j] - c.im * sn[j]; out[j][1] += c.re * sn[j] + c.im * cs[j]; } } }
    return out;
  }
  // greedy choice of speeds: keep adding the speed that explains most of what is still missing, refitting each time
  function fitGreedy(md, P, w, count, fixed) {
    if (fixed) return fitSet(md, P, w, fixed);
    const set = []; let terms = fitSet(md, P, w, set), Z = evalTerms(md, terms);
    for (let r = 0; r < count; r++) {
      let best = null, bs = -1;
      for (const k of md.cand) {
        if (set.includes(k)) continue;
        const c = md.cs.get(k), s = md.sn.get(k); let a = 0, b = 0, nrm = 0;
        for (let j = 0; j < md.n; j++) { const rx = P[j][0] - Z[j][0], ry = P[j][1] - Z[j][1]; if (md.retrace) { a += w[j] * rx * c[j]; b += w[j] * ry * c[j]; nrm += w[j] * c[j] * c[j]; } else { a += w[j] * (rx * c[j] + ry * s[j]); b += w[j] * (-rx * s[j] + ry * c[j]); nrm += w[j]; } }
        const sc = (a * a + b * b) / (nrm || 1); if (sc > bs) { bs = sc; best = k; }
      }
      if (best == null) break;
      set.push(best); terms = fitSet(md, P, w, set); Z = evalTerms(md, terms);
    }
    return terms;
  }

  // ---------------------------------------------------------------- non-circular gears
  const SPEED_LO = 0.45, SPEED_HI = 2.2;
  const warpHarmonics = (k, cap) => { const a = Math.abs(k), out = []; for (let m = a; m <= cap; m += a) out.push(m); return out; };
  function warpAt(g, x) { let w = 0; if (g.wm) for (let q = 0; q < g.wm.length; q++) w += g.wa[q] * Math.cos(g.wm[q] * x) + g.wb[q] * Math.sin(g.wm[q] * x); return w; }
  function warpStats(g) {             // how uneven the gear pair runs and how steep its pitch curve gets
    let lo = 1, hi = 1, tilt = 0, amp = 0;
    if (g.wm && g.wm.length) for (let i = 0; i < 360; i++) {
      const x = i / 360 * TAU; let w = 0, w1 = 0, w2 = 0;
      for (let q = 0; q < g.wm.length; q++) { const m = g.wm[q], c = Math.cos(m * x), s = Math.sin(m * x); w += g.wa[q] * c + g.wb[q] * s; w1 += m * (-g.wa[q] * s + g.wb[q] * c); w2 -= m * m * (g.wa[q] * c + g.wb[q] * s); }
      const g1 = 1 + w1; lo = Math.min(lo, g1); hi = Math.max(hi, g1); amp = Math.max(amp, Math.abs(w));
      tilt = Math.max(tilt, Math.atan(Math.abs(w2) / Math.max(1e-6, g1 * (1 + Math.abs(g.k) * g1))) * 360 / TAU);
    }
    return { lo, hi, tilt, amp };
  }
  function shrinkToFit(g, tiltDeg) {  // scale a warp back until the gear pair is buildable
    const ok = () => { const s = warpStats(g); return s.lo >= SPEED_LO && s.hi <= SPEED_HI && s.tilt <= tiltDeg; };
    if (!g.wm.length || ok()) return;
    const a0 = g.wa.slice(), b0 = g.wb.slice(); let lo = 0, hi = 1;
    for (let it = 0; it < 14; it++) { const mid = (lo + hi) / 2; g.wa = a0.map((v) => v * mid); g.wb = b0.map((v) => v * mid); if (ok()) lo = mid; else hi = mid; }
    g.wa = a0.map((v) => v * lo); g.wb = b0.map((v) => v * lo);
  }
  // model with warps: z(t) = c0 + sum_j c_j B_j(t);  loop: B = e^(i th(t)),  retrace: B = e^(i th(t)) + e^(i th(-t)),  th(x) = k (x + w(x))
  function warpBasis(md, arms) {
    const n = md.n, B = [{ re: new Float64Array(n).fill(1), im: new Float64Array(n) }], parts = [];
    for (const g of arms) {
      const re = new Float64Array(n), im = new Float64Array(n), pr = new Float64Array(n), pi = new Float64Array(n), mr = new Float64Array(n), mi = new Float64Array(n);
      for (let j = 0; j < n; j++) {
        const x = md.t[j], a = g.k * (x + warpAt(g, x)); pr[j] = Math.cos(a); pi[j] = Math.sin(a); re[j] = pr[j]; im[j] = pi[j];
        if (md.retrace) { const b = g.k * (-x + warpAt(g, -x)); mr[j] = Math.cos(b); mi[j] = Math.sin(b); re[j] += mr[j]; im[j] += mi[j]; }
      }
      B.push({ re, im }); parts.push({ pr, pi, mr, mi });
    }
    return { B, parts };
  }
  function fitComplex(B, P, w) {      // weighted least squares for complex coefficients on arbitrary complex basis functions
    const q = B.length, n = P.length, G = [], b = new Array(2 * q).fill(0);
    for (let i = 0; i < 2 * q; i++) G.push(new Array(2 * q).fill(0));
    for (let a = 0; a < q; a++) {
      const ar = B[a].re, ai = B[a].im;
      for (let j = 0; j < n; j++) { b[a] += w[j] * (ar[j] * P[j][0] + ai[j] * P[j][1]); b[q + a] += w[j] * (ar[j] * P[j][1] - ai[j] * P[j][0]); }
      for (let e = a; e < q; e++) {
        const er = B[e].re, ei = B[e].im; let gr = 0, gi = 0;
        for (let j = 0; j < n; j++) { gr += w[j] * (ar[j] * er[j] + ai[j] * ei[j]); gi += w[j] * (ar[j] * ei[j] - ai[j] * er[j]); }
        G[a][e] = G[e][a] = G[q + a][q + e] = G[q + e][q + a] = gr; G[a][q + e] = -gi; G[e][q + a] = gi; G[q + a][e] = gi; G[q + e][a] = -gi;
      }
    }
    const x = solveLin(G, b), c = []; for (let a = 0; a < q; a++) c.push([x[a], x[q + a]]);
    return c;
  }
  function evalComplex(B, c, n) { const Z = []; for (let j = 0; j < n; j++) { let x = 0, y = 0; for (let a = 0; a < B.length; a++) { x += c[a][0] * B[a].re[j] - c[a][1] * B[a].im[j]; y += c[a][0] * B[a].im[j] + c[a][1] * B[a].re[j]; } Z.push([x, y]); } return Z; }

  // ---------------------------------------------------------------- distances
  function nearest(p, pts) { let b = Infinity; for (let i = 0; i < pts.length; i++) { const dx = pts[i][0] - p[0], dy = pts[i][1] - p[1], d = dx * dx + dy * dy; if (d < b) b = d; } return Math.sqrt(b); }
  function shapeError(path, target) {  // how far the drawn line is from the stroke and how much of the stroke is missed, in mm
    let a = 0, b = 0, mx = 0;
    for (const p of path) { const d = nearest(p, target); a += d / path.length; if (d > mx) mx = d; }
    for (const p of target) { const d = nearest(p, path); b += d / target.length; if (d > mx) mx = d; }
    return { mean: (a + b) / 2, max: mx };
  }

  // ---------------------------------------------------------------- pipeline
  function solve(raw, opts) {
    opts = opts || {};
    const size = opts.size || 50, kmax = opts.kmax || 12, want = Math.max(1, opts.n || 8);
    const nm = raw && raw.length >= 8 ? normalize(raw, size) : null; if (!nm) return { ok: false, reason: 'short' };
    const retrace = opts.close === 'retrace' || (opts.close !== 'loop' && nm.gap >= 0.15);
    const dense = resample(nm.pts, retrace ? L + 1 : L, !retrace), T = dense.pts; if (!(dense.length > size * 0.3)) return { ok: false, reason: 'short' };
    const md = makeModel(retrace, kmax), n = md.n, count = retrace ? Math.max(1, Math.floor(want / 2)) : want;
    const tgt = (u) => {               // point on the stroke at fraction u of its length
      if (retrace) { const f = Math.max(0, Math.min(1, u)) * L, i = Math.min(L - 1, Math.floor(f)), g = f - i; return [T[i][0] + (T[i + 1][0] - T[i][0]) * g, T[i][1] + (T[i + 1][1] - T[i][1]) * g]; }
      const f = (((u % 1) + 1) % 1) * L, i = Math.floor(f) % L, g = f - Math.floor(f), q = T[(i + 1) % L]; return [T[i][0] + (q[0] - T[i][0]) * g, T[i][1] + (q[1] - T[i][1]) * g];
    };
    const weights = (u) => { const w = new Float64Array(n); for (let j = 0; j < n; j++) { const a = j > 0 ? u[j - 1] : (retrace ? -u[0] : u[n - 1] - 1), b = j < n - 1 ? u[j + 1] : (retrace ? 2 - u[n - 1] : u[0] + 1); w[j] = Math.max(1e-6, (b - a) / 2); } return w; };
    const run = (u, uniform) => { const P = []; for (let j = 0; j < n; j++) P.push(tgt(u[j])); const w = uniform ? new Float64Array(n).fill(1 / n) : weights(u), terms = fitGreedy(md, P, w, count, opts.speeds), Z = evalTerms(md, terms); let E = 0; for (let j = 0; j < n; j++) E += w[j] * ((Z[j][0] - P[j][0]) ** 2 + (Z[j][1] - P[j][1]) ** 2); return { terms, Z, E, u }; };

    // quick look at the picture itself (not the timing): drawn line vs stroke, both ways, on thinned-out points
    const thin = []; for (let i = 0; i < T.length; i += 4) thin.push(T[i]);
    const look = (Z) => { const e = shapeError(Z, thin); return e.mean + 0.1 * e.max; };
    const even = () => { const u = new Float64Array(n); for (let j = 0; j < n; j++) u[j] = retrace ? (j + 0.5) / n : j / n; return u; };
    // second starting point: spend more time where the stroke turns sharply
    const cornered = () => {
      const m = retrace ? L + 1 : L, turn = new Float64Array(m), span = 6;
      for (let i = 0; i < m; i++) {
        const ia = retrace ? Math.max(0, i - span) : (i - span + m) % m, ib = retrace ? Math.min(m - 1, i + span) : (i + span) % m, a = T[ia], c = T[i], b = T[ib];
        const ux = c[0] - a[0], uy = c[1] - a[1], vx = b[0] - c[0], vy = b[1] - c[1], den = Math.hypot(ux, uy) * Math.hypot(vx, vy);
        turn[i] = den > 1e-9 ? Math.abs(Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)) : 0;
      }
      const cost = new Float64Array(m); let tot = 0; for (let i = 0; i < m; i++) { cost[i] = 1 + 6 * turn[i]; tot += cost[i]; }   // time spent per bit of stroke
      const u = new Float64Array(n); let i = 0, acc = 0;
      for (let j = 0; j < n; j++) { const want = (retrace ? (j + 0.5) / n : j / n) * tot; while (i < m - 1 && acc + cost[i] < want) acc += cost[i++]; u[j] = (i + (want - acc) / cost[i]) / (retrace ? L : m); }
      return u;
    };
    const plain = run(even(), true);   // constant pen speed: the textbook answer, kept for comparison
    let best = plain, bestLook = look(plain.Z), iters = 0;
    // (2) re-time: match every instant to the nearest stretch of stroke around where it currently is, then make that a
    // legal timing again: always forward, never much faster or slower than average, no sudden jumps
    const W = Math.round(L / 10), dlo = 0.25 / n, dhi = 3.5 / n;
    const retime = (u, Z) => {
      const us = new Float64Array(n);
      for (let j = 0; j < n; j++) {
        const c = Math.round(u[j] * L), z = Z[j]; let bi = c, bd = Infinity;
        for (let i = c - W; i <= c + W; i++) { if (retrace && (i < 0 || i > L)) continue; const p = T[retrace ? i : ((i % L) + L) % L], d = (p[0] - z[0]) ** 2 + (p[1] - z[1]) ** 2; if (d < bd) { bd = d; bi = i; } }
        us[j] = bi / L;
      }
      const m = retrace ? n + 1 : n, d = new Float64Array(m);
      for (let j = 0; j < m; j++) { const a = retrace ? (j === 0 ? 0 : us[j - 1]) : us[j], b = retrace ? (j === n ? 1 : us[j]) : (j === n - 1 ? us[0] + 1 : us[j + 1]); d[j] = b - a; }
      for (let j = 0; j < m; j++) { const half = retrace && (j === 0 || j === n) ? 0.5 : 1; d[j] = Math.max(dlo * half, Math.min(dhi * half, d[j])); }
      const sm = new Float64Array(m); for (let j = 0; j < m; j++) { const a = retrace ? Math.max(0, j - 1) : (j + m - 1) % m, b = retrace ? Math.min(m - 1, j + 1) : (j + 1) % m; sm[j] = 0.25 * d[a] + 0.5 * d[j] + 0.25 * d[b]; }
      let tot = 0; for (let j = 0; j < m; j++) tot += sm[j];
      const un = new Float64Array(n); let acc = 0, off = 0;
      for (let j = 0; j < n; j++) { if (retrace) { acc += sm[j] / tot; un[j] = acc; } else { un[j] = acc; acc += sm[j] / tot; } }
      if (!retrace) { for (let j = 0; j < n; j++) off += (us[j] - un[j]) / n; for (let j = 0; j < n; j++) un[j] += off; }
      return un;
    };
    const improve = (u) => {
      let cur = run(u, false), g = look(cur.Z); if (g < bestLook) { best = cur; bestLook = g; }
      let alpha = 0.6;
      for (let it = 0; it < 80 && alpha > 0.04; it++) {
        const un = retime(u, cur.Z);
        // (1) refit; a step counts only if the timing error drops, and a result is kept only if the picture is better
        let stepped = false;
        while (alpha > 0.04) {
          const ut = new Float64Array(n); for (let j = 0; j < n; j++) ut[j] = u[j] + alpha * (un[j] - u[j]);
          const tr = run(ut, false);
          if (tr.E < cur.E * 0.9995) { u = ut; cur = tr; stepped = true; g = look(cur.Z); if (g < bestLook) { best = cur; bestLook = g; } break; }
          alpha *= 0.5;
        }
        iters++; if (!stepped) break;
      }
    };
    if (opts.optimize !== false) { improve(even()); improve(cornered()); }
    const round = best;
    // (3) let the gears go out of round. Start from the round solution; move the warps by damped Gauss-Newton, refit the
    // arms each time, shrink any warp that the teeth could not follow, and keep re-timing in between.
    const warpCap = opts.warp == null ? 4 : opts.warp, tiltMax = opts.tilt || 30;
    if (warpCap > 0 && opts.optimize !== false) {
      const mk = () => round.terms.filter((c) => c.k).map((c) => { const wm = warpHarmonics(c.k, warpCap); return { k: c.k, wm, wa: wm.map(() => 0), wb: wm.map(() => 0) }; });
      const evalW = (u, arms) => { const P = []; for (let j = 0; j < n; j++) P.push(tgt(u[j])); const w = weights(u), wb = warpBasis(md, arms), c = fitComplex(wb.B, P, w), Z = evalComplex(wb.B, c, n); let E = 0; for (let j = 0; j < n; j++) E += w[j] * ((Z[j][0] - P[j][0]) ** 2 + (Z[j][1] - P[j][1]) ** 2); return { arms, c, Z, E, u, P, w, parts: wb.parts }; };
      let arms = mk(), u = round.u, cur = evalW(u, arms), lam = 0.05, stall = 0;
      const np = arms.reduce((a, g) => a + 2 * g.wm.length, 0);
      for (let it = 0; it < 90 && np > 0 && lam < 1e5 && stall < 6; it++) {
        // Jacobian of the pen position with respect to every warp coefficient
        const cols = [];
        arms.forEach((g, ai) => {
          const c = cur.c[ai + 1], pt = cur.parts[ai];
          g.wm.forEach((m) => { for (const sine of [0, 1]) {
            const jx = new Float64Array(n), jy = new Float64Array(n);
            for (let j = 0; j < n; j++) {
              const x = md.t[j], f = sine ? Math.sin(m * x) : Math.cos(m * x);
              let er = pt.pr[j], ei = pt.pi[j]; if (retrace) { if (sine) { er -= pt.mr[j]; ei -= pt.mi[j]; } else { er += pt.mr[j]; ei += pt.mi[j]; } }
              const dr = c[0] * er - c[1] * ei, di = c[0] * ei + c[1] * er;      // c * E ; d/dparam = i * k * f * (c E)
              jx[j] = -g.k * f * di; jy[j] = g.k * f * dr;
            }
            cols.push({ jx, jy });
          } });
        });
        const H = [], gr = new Array(np).fill(0);
        for (let a = 0; a < np; a++) { H.push(new Array(np).fill(0)); for (let j = 0; j < n; j++) gr[a] += cur.w[j] * (cols[a].jx[j] * (cur.P[j][0] - cur.Z[j][0]) + cols[a].jy[j] * (cur.P[j][1] - cur.Z[j][1])); }
        for (let a = 0; a < np; a++) for (let e = a; e < np; e++) { let v = 0; for (let j = 0; j < n; j++) v += cur.w[j] * (cols[a].jx[j] * cols[e].jx[j] + cols[a].jy[j] * cols[e].jy[j]); H[a][e] = H[e][a] = v; }
        for (let a = 0; a < np; a++) H[a][a] = H[a][a] * (1 + lam) + 1e-9;
        const dp = solveLin(H, gr), trial = arms.map((g) => ({ k: g.k, wm: g.wm, wa: g.wa.slice(), wb: g.wb.slice() })); let pi = 0;
        for (const g of trial) { for (let q = 0; q < g.wm.length; q++) { g.wa[q] += dp[pi++]; g.wb[q] += dp[pi++]; } shrinkToFit(g, tiltMax); }
        const tr = evalW(u, trial);
        if (tr.E < cur.E * 0.9998) { stall = tr.E > cur.E * 0.998 ? stall + 1 : 0; arms = trial; cur = tr; lam *= 0.5; const g = look(cur.Z); if (g < bestLook) { best = cur; bestLook = g; } } else { lam *= 4; continue; }
        if (it % 3 === 2) {            // re-time with the warped arms in place
          const un = retime(u, cur.Z); let al = 0.5;
          while (al > 0.06) { const ut = new Float64Array(n); for (let j = 0; j < n; j++) ut[j] = u[j] + al * (un[j] - u[j]); const t2 = evalW(ut, arms); if (t2.E < cur.E * 0.9995) { u = ut; cur = t2; const g = look(cur.Z); if (g < bestLook) { best = cur; bestLook = g; } break; } al *= 0.5; }
        }
        iters++;
      }
    }
    const cur = best;
    const finish = (res) => {
      const gears = []; let c0;
      if (res.arms) {                  // warped model
        c0 = res.c[0];
        res.arms.forEach((g, i) => { const c = res.c[i + 1]; gears.push({ k: g.k, re: c[0], im: c[1], wm: g.wm.slice(), wa: g.wa.slice(), wb: g.wb.slice() }); if (retrace) gears.push({ k: -g.k, re: c[0], im: c[1], wm: g.wm.slice(), wa: g.wa.map((v) => -v), wb: g.wb.slice() }); });
      } else {
        const t0 = res.terms.find((c) => c.k === 0); c0 = [t0.re, t0.im];
        for (const c of res.terms) { if (!c.k) continue; if (retrace) { for (const k of [c.k, -c.k]) gears.push({ k, re: c.re / 2, im: c.im / 2 }); } else gears.push({ k: c.k, re: c.re, im: c.im }); }
      }
      for (const g of gears) {
        g.r = Math.hypot(g.re, g.im); g.phase = Math.atan2(g.im, g.re); if (!g.wm) { g.wm = []; g.wa = []; g.wb = []; }
        const st = warpStats(g); g.speed = [st.lo, st.hi]; g.tilt = st.tilt; g.odd = st.amp * Math.abs(g.k) * g.r > 0.15;   // the warp moves the pen by more than 0.15 mm
        if (!g.odd) { g.wm = []; g.wa = []; g.wb = []; g.speed = [1, 1]; g.tilt = 0; }
      }
      gears.sort((a, b) => b.r - a.r || b.k - a.k);
      const path = []; for (let j = 0; j < 512; j++) path.push(penAt({ c0, gears }, j / 512 * TAU));
      return { c0, gears, path, err: shapeError(path, T) };
    };
    // (4) a different family, for closed strokes that go once round a centre: two long equal arms turning at the same
    // average speed, the pen where they add up (a rhombus linkage). Sweeping the pen's direction evenly, the arm angles
    // are direction -/+ acos(r / 2L): each arm is the crank angle plus a small wobble, i.e. one non-circular gear pair
    // each. Exact for a smooth outline; corners are rounded just enough for the teeth. Extra round gears take what is left.
    const linkage = () => {
      if (retrace || want < 2 || warpCap <= 0) return null;
      const NS = 360, thinT = []; for (let i = 0; i < L; i += 4) thinT.push(T[i]);
      const polar = (pts, O, ns) => {  // distance of the outline in every direction, or null if some ray meets it twice
        const r = new Float64Array(ns), m = pts.length;
        for (let i = 0; i < ns; i++) { const a = i / ns * TAU, dx = Math.cos(a), dy = Math.sin(a); let hits = 0, val = 0;
          for (let j = 0; j < m; j++) { const p = pts[j], q = pts[(j + 1) % m], ex = q[0] - p[0], ey = q[1] - p[1], D = dx * ey - dy * ex; if (Math.abs(D) < 1e-12) continue;
            const t = ((p[0] - O[0]) * ey - (p[1] - O[1]) * ex) / D, v = ((p[0] - O[0]) * dy - (p[1] - O[1]) * dx) / D; if (v >= 0 && v < 1 && t > 0) { hits++; val = t; } }
          if (hits !== 1) return null; r[i] = val; }
        return r; };
      const smoothP = (a, sig) => { const m = a.length, R = Math.ceil(sig * 3), out = new Float64Array(m), kk = []; let ks = 0; for (let i = -R; i <= R; i++) { const v = Math.exp(-i * i / (2 * sig * sig)); kk.push(v); ks += v; } for (let i = 0; i < m; i++) { let t = 0; for (let j = -R; j <= R; j++) t += a[((i + j) % m + m) % m] * kk[j + R]; out[i] = t / ks; } return out; };
      let O = null, bestNeed = Infinity;
      for (let ox = -size * 0.3; ox <= size * 0.3001; ox += size / 12) for (let oy = -size * 0.3; oy <= size * 0.3001; oy += size / 12) {
        const r0 = polar(thinT, [ox, oy], 120); if (!r0) continue; const r = smoothP(r0, 2); let need = 0;
        for (let i = 0; i < 120; i++) { const dr = (r[(i + 1) % 120] - r[(i + 119) % 120]) / (2 * TAU / 120); need = Math.max(need, Math.hypot(r[i], dr / 0.6)); }
        if (need < bestNeed) { bestNeed = need; O = [ox, oy]; }
      }
      if (!O) return null;
      const r0 = polar(T, O, NS); if (!r0) return null;
      let rmax = 0; for (const v of r0) rmax = Math.max(rmax, v);
      const twoL = Math.min(Math.max(1.3 * rmax, bestNeed), 1.7 * size), Lh = twoL / 2, hm = [1, 2, 3, 4, 5, 6];
      for (const sig of [1, 1.6, 2.5, 4, 6, 9, 13, 19, 27]) {      // round the corners until the gears are buildable
        const r = smoothP(r0, sig), dl = new Float64Array(NS); let dm = 0;
        for (let i = 0; i < NS; i++) { dl[i] = Math.acos(Math.min(1, r[i] / twoL)); dm += dl[i] / NS; }
        const wa = hm.map(() => 0), wb = hm.map(() => 0);
        for (let i = 0; i < NS; i++) { const x = i / NS * TAU; hm.forEach((m, q) => { wa[q] += (dl[i] - dm) * Math.cos(m * x) * 2 / NS; wb[q] += (dl[i] - dm) * Math.sin(m * x) * 2 / NS; }); }
        const gA = { k: 1, re: Lh * Math.cos(-dm), im: Lh * Math.sin(-dm), wm: hm, wa: wa.map((v) => -v), wb: wb.map((v) => -v) };
        const gB = { k: 1, re: Lh * Math.cos(dm), im: Lh * Math.sin(dm), wm: hm, wa: wa.slice(), wb: wb.slice() };
        const sA = warpStats(gA), sB = warpStats(gB);
        if (Math.max(sA.tilt, sB.tilt) > tiltMax || Math.min(sA.lo, sB.lo) < SPEED_LO || Math.max(sA.hi, sB.hi) > SPEED_HI) continue;
        // what the two arms miss, seen direction by direction, goes to extra round gears
        const gears = [gA, gB], res = [], c0 = [O[0], O[1]];
        for (let i = 0; i < NS; i++) { const x = i / NS * TAU, p = penAt({ c0, gears }, x); res.push([O[0] + r0[i] * Math.cos(x) - p[0], O[1] + r0[i] * Math.sin(x) - p[1]]); }
        const coef = [];
        for (let k = -kmax; k <= kmax; k++) { let re = 0, im = 0; for (let i = 0; i < NS; i++) { const a = -k * i / NS * TAU, c = Math.cos(a), sn = Math.sin(a); re += (res[i][0] * c - res[i][1] * sn) / NS; im += (res[i][0] * sn + res[i][1] * c) / NS; } coef.push({ k, re, im, amp: Math.hypot(re, im) }); }
        const z0 = coef.find((c) => c.k === 0); c0[0] += z0.re; c0[1] += z0.im;
        coef.filter((c) => c.k !== 0 && c.k !== 1).sort((a, b) => b.amp - a.amp).slice(0, want - 2).forEach((c) => gears.push({ k: c.k, re: c.re, im: c.im }));
        for (const g of gears) { g.r = Math.hypot(g.re, g.im); g.phase = Math.atan2(g.im, g.re); if (!g.wm) { g.wm = []; g.wa = []; g.wb = []; } const st = warpStats(g); g.speed = [st.lo, st.hi]; g.tilt = st.tilt; g.odd = g.wm.length > 0; }
        const path = []; for (let j = 0; j < 512; j++) path.push(penAt({ c0, gears }, j / 512 * TAU));
        return { c0, gears, path, err: shapeError(path, T), family: 'linkage', armLength: Lh };
      }
      return null;
    };
    const score = (e) => e.mean + 0.1 * e.max;
    let out = finish(cur); out.family = 'harmonic';
    const base = cur === plain ? out : finish(plain), rnd = cur === round ? out : round === plain ? base : finish(round);
    const lk = opts.optimize !== false ? linkage() : null;
    const alt = lk && score(lk.err) < score(out.err) ? out : lk;      // the family that was not chosen, for comparison
    if (lk && score(lk.err) < score(out.err)) out = lk;
    return Object.assign({ ok: true, retrace, size, kmax, target: T, norm: nm, iters, plain: base, round: rnd, alt: alt ? { family: alt.family, err: alt.err } : null, length: dense.length * (retrace ? 2 : 1) }, out);
  }
  // pen position and the tip of every arm, at crank angle phi
  function penAt(sol, phi, chain) {
    let x = sol.c0[0], y = sol.c0[1];
    for (const g of sol.gears) { const a = g.k * (phi + warpAt(g, phi)); if (chain) chain.push([x, y, g.r]); x += g.re * Math.cos(a) - g.im * Math.sin(a); y += g.re * Math.sin(a) + g.im * Math.cos(a); }
    return [x, y];
  }
  // smallest number of gears (in steps the layout allows) that gets the mean error under `tol` mm
  function solveAuto(raw, opts) {
    opts = opts || {}; let last = null;
    for (const n of opts.steps || [1, 2, 3, 4, 5, 6, 8, 10, 12, 16]) { last = solve(raw, Object.assign({}, opts, { n })); if (!last.ok || last.err.mean <= (opts.tol || 0.6)) break; }
    return last;
  }

  return { solve, solveAuto, penAt, shapeError, normalize, resample, warpAt, warpStats };
});
