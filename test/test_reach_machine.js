// node test/test_reach_machine.js - the demos only visit part of the writing window. This puts the pen on a grid over the whole
// window, pen down and pen up, and checks that the arm, pen, lift track and lift rocker never share space with each other or
// with the fixed parts. (Cams are left out: their angle is tied to a particular drawing.)
const C = require('../js/core.js'), G = require('../js/geom.js'), S = require('../js/sign.js'), MC = require('../js/machine.js'), M = MC.M;
const sol = MC.solve(S.demo('wang')), parts = MC.build(sol).filter((p) => !/^cam[ABC]$/.test(p.id) && !p.ghost), cfg = sol.cfg, D = sol.D, r = M.tubeR + 1;
const skip = new Set(['sprA / rockA', 'sprB / rockB', 'gearCam / gearMid', 'gearMid / gearCrank', 'gearMid / postMid', 'lid / lidInk']);
for (const [a, b, , kind] of MC.touch || []) if (kind !== 'press') { skip.add(a + ' / ' + b); skip.add(b + ' / ' + a); }   // pairs a model lists as touching on purpose (clamped pins)
const worst = new Map(); let n = 0;
for (let x = M.win[0] + r; x <= M.win[2] - r; x += 3) for (let y = M.win[1] + r; y <= M.win[3] - r; y += 3) {
  if (!C.inside(cfg, D, x, y)) continue; const q = C.ik(cfg, x, y);
  for (const lift of [0, 0.5, 1]) {
    const st = C.pose(cfg, D, q.thA, q.thB); st.phi = 0; st.lift = lift; n++;
    const placed = parts.map((p) => { const t = p.pose(st); return p.slabs.concat(p.checkSlabs || []).map((sl) => { const reg = p.moving ? G.transform(sl.reg, t) : sl.reg, bb = G.bounds(reg), up = sl.still ? 0 : (t.lift || 0) + (t.tilt ? t.tilt[0] * (bb[0] + bb[2]) / 2 + t.tilt[1] * (bb[1] + bb[3]) / 2 + t.tilt[2] : 0); return { reg, z0: sl.z0 + up, z1: sl.z1 + up, bb }; }); });   // a tilted part: each slab raised by what its middle gets
    for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
      if (!parts[i].moving && !parts[j].moving) continue; const k = parts[i].id + ' / ' + parts[j].id; if (skip.has(k)) continue; let a = 0;
      for (const u of placed[i]) for (const v of placed[j]) { if (Math.min(u.z1, v.z1) - Math.max(u.z0, v.z0) < 0.05) continue; if (u.bb[0] > v.bb[2] || v.bb[0] > u.bb[2] || u.bb[1] > v.bb[3] || v.bb[1] > u.bb[3]) continue; a += G.area(G.inter(u.reg, v.reg)); }
      if (a > (worst.get(k) || 0)) worst.set(k, a);
    }
  }
}
const hits = [...worst].filter(([, a]) => a > 0.02).sort((p, q) => q[1] - p[1]);
console.log(n + ' poses over the writing window'); for (const [k, a] of hits) console.log('  FAIL ' + k + ': up to ' + a.toFixed(2) + ' mm2');
console.log(hits.length ? hits.length + ' pair(s) collide' : 'no collisions'); process.exit(hits.length ? 1 : 0);
