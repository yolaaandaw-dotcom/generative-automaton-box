// node test/test_machine.js [demo ...] - builds the 35 mm movement for each demo signature, checks every mesh is a closed
// solid, that no two parts occupy the same space at any point of the cycle, that the three followers stay clear of their cams
// all the way round, and that the pen is on the paper for every step that writes and off it whenever the arm travels.
const G = require('../js/geom.js'), S = require('../js/sign.js'), MC = require('../js/machine.js');
const names = process.argv.length > 2 ? process.argv.slice(2) : ['wang', 'hi', 'yao', 'sign'], TAU = Math.PI * 2;
let fail = 0; const check = (label, ok, info) => { if (!ok) fail++; console.log((ok ? '  ok   ' : '  FAIL ') + label + (info ? '  ' + info : '')); };
// pairs that touch by design and are not modelled finely enough to compare: the spring's hex boss turns with the rocker
// (the barrel is drawn still), gear teeth are not phased.
const skip = new Set(['lid / lidInk', 'sprA / rockA', 'sprB / rockB', 'gearCam / gearMid', 'gearMid / gearCrank', 'gearMid / postMid']);
for (const [a, b, , kind] of MC.touch || []) if (kind !== 'press') { skip.add(a + ' / ' + b); skip.add(b + ' / ' + a); }   // a model may list more pairs that touch on purpose (clamped pins)
const up = (t, bb) => (t.lift || 0) + (t.tilt ? t.tilt[0] * (bb[0] + bb[2]) / 2 + t.tilt[1] * (bb[1] + bb[3]) / 2 + t.tilt[2] : 0);   // a tilted part: each slab raised by what its middle gets
const sz = MC.size(); console.log('box ' + sz.x.toFixed(0) + ' x ' + sz.y.toFixed(0) + ' x ' + sz.z.toFixed(0) + ' mm');
for (const name of names) {
  const sol = MC.solve(S.demo(name)); if (!sol.ok) { check(name + ': solves', false, sol.reason); continue; }
  const parts = MC.build(sol), t0 = Date.now(); let bad = 0, tris = 0;
  console.log(name + ': ' + sol.size.w.toFixed(0) + ' x ' + sol.size.h.toFixed(0) + ' mm, pressure angle ' + sol.alphaMax.toFixed(0) + ' deg, ' + parts.length + ' parts');
  for (const p of parts) { const m = MC.mesh(p); tris += m.idx.length / 3; if (m.open !== 0 || !(m.volume > 0)) { bad++; console.log('         ' + p.id + ': open edges ' + m.open + ', volume ' + m.volume.toFixed(1)); } }
  check('every mesh is a closed solid (' + tris + ' triangles)', bad === 0);
  { const M = MC.M, r = M.tubeR + 1; let out = 0; for (const q of sol.path) if (q[0] - r < M.win[0] || q[0] + r > M.win[2] || q[1] - r < M.win[1] || q[1] + r > M.win[3]) out++;
    check('pen tube stays inside the writing window', out === 0, 'outside ' + out); }
  const worst = new Map(), STEPS = 36;
  for (let s = 0; s < STEPS; s++) {
    const st = S.stateAt(sol, s / STEPS * TAU);
    const placed = parts.map((p) => { const t = p.pose(st); return p.slabs.concat(p.checkSlabs || []).map((sl) => { const reg = p.moving ? G.transform(sl.reg, t) : sl.reg, bb = G.bounds(reg), lift = sl.still ? 0 : up(t, bb); return { reg, z0: sl.z0 + lift, z1: sl.z1 + lift, bb }; }); });
    for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
      if (!parts[i].moving && !parts[j].moving && s > 0) continue;
      const k = parts[i].id + ' / ' + parts[j].id; if (skip.has(k)) continue;
      let a = 0;
      for (const u of placed[i]) for (const v of placed[j]) {
        if (Math.min(u.z1, v.z1) - Math.max(u.z0, v.z0) < 0.05) continue;
        if (u.bb[0] > v.bb[2] || v.bb[0] > u.bb[2] || u.bb[1] > v.bb[3] || v.bb[1] > u.bb[3]) continue;
        a += G.area(G.inter(u.reg, v.reg));
      }
      if (a > (worst.get(k) || 0)) worst.set(k, a);
    }
  }
  const hits = [...worst].filter(([, a]) => a > 0.02).sort((p, q) => q[1] - p[1]);
  check('no part overlaps another (' + STEPS + ' positions, ' + (Date.now() - t0) + ' ms)', hits.length === 0);
  for (const [k, a] of hits.slice(0, 14)) console.log('         ' + k + ': up to ' + a.toFixed(2) + ' mm2');
  // The cams are cut for the tip of each follower nose; the rest of the nose and the arm behind it must never reach the cam.
  // 36 positions are too coarse for that (cam C has steps a few degrees wide), so these three pairs are also checked every degree.
  { const by = {}; for (const p of parts) by[p.id] = p; let worstF = 0, at = '';
    for (let d = 0; d < 360; d++) { const st = S.stateAt(sol, d / 360 * TAU);
      for (const [c, r] of [['camA', 'rockA'], ['camB', 'rockB'], ['camC', 'rockC']]) { const cam = G.transform(by[c].slabs[0].reg, by[c].pose(st)); let a = 0;
        for (const sl of by[r].slabs) if (Math.min(sl.z1, by[c].slabs[0].z1) - Math.max(sl.z0, by[c].slabs[0].z0) > 0.05) a += G.area(G.inter(cam, G.transform(sl.reg, by[r].pose(st))));
        if (a > worstF) { worstF = a; at = r + ' at ' + d + ' deg'; } } }
    check('followers clear their cams all the way round (360 positions)', worstF <= 0.02, worstF > 0.02 ? at + ': ' + worstF.toFixed(2) + ' mm2' : ''); }
  // Pen lift: the pen leaves the paper once the track has risen through its two gaps. It must not while a stroke is written,
  // and it must be clear of the paper whenever the arm moves between strokes.
  { const U = MC.liftCurve(sol), T = MC.M.track, pen = MC.penLift ? (q) => MC.penLift(sol, U, q) : (q) => T.lift * U[q] - 2 * T.gap; let early = 0, low = Infinity;
    for (let q = 0; q < sol.N; q++) { if (sol.lift[q] < 0.002 && pen(q) > -0.25) early++; if (sol.lift[q] > 0.98) low = Math.min(low, pen(q)); }
    check('pen stays down while writing and is up when the arm travels', early === 0 && low >= 0.5, 'lowest ' + low.toFixed(2) + ' mm above the paper' + (early ? ', lifting early at ' + early + ' steps' : '')); }
}
console.log(fail ? fail + ' check(s) FAILED' : 'all checks passed'); process.exit(fail ? 1 : 0);
