// node test/test_core.js - checks the stroke -> cam pipeline: the cams, read back through the linkage, must redraw the path.
const C = require('../js/core.js');
const { CFG, N, TAU, RAD } = C, D = C.derive(CFG);
let fail = 0; const check = (name, ok, info) => { if (!ok) fail++; console.log((ok ? '  ok   ' : '  FAIL ') + name + (info ? '  ' + info : '')); };
console.log('derived: centre distance', D.a.toFixed(2), 'pinion', D.pinion.map(v => v.toFixed(1)).join(','), 'kapA', (D.kapA / RAD).toFixed(1), 'kapB', (D.kapB / RAD).toFixed(1),
  'levels', [D.zRockA, D.zCamA, D.zCamA1, D.zMid, D.zRockB, D.zCamB, D.zCamB1, D.zLid, D.zTop].map(v => +v.toFixed(1)).join(' '));
// follower stays on the cam over the whole mechanical swing
let rmin = 1e9, rmax = 0, xmin = 1;
for (let k = 0; k <= 200; k++) for (const [r, kap] of [[D.thA, D.kapA], [D.thB, D.kapB]]) { const f = C.followerGeo(CFG, r[0] + (r[1] - r[0]) * k / 200 + kap); rmin = Math.min(rmin, f.rho); rmax = Math.max(rmax, f.rho); xmin = Math.min(xmin, f.x); }
check('follower pin radius inside the groove band', rmin >= CFG.rhoMin && rmax <= CFG.rhoMax, `rho ${rmin.toFixed(1)}..${rmax.toFixed(1)}  worst transmission ${xmin.toFixed(2)}`);
const cases = [['heart', 'auto'], ['star', 'auto'], ['spiral', 'retrace'], ['spiral', 'line'], ['wave', 'auto']];
for (const [name, close] of cases) {
  const t0 = Date.now(), s = C.solve(C.demo(name), { close }), ms = Date.now() - t0;
  if (!s.ok) { check(name + ' solve', false, s.reason); continue; }
  // read the cams back: pin = cam point turned by +phi -> rocker angle -> pen
  let err = 0, rlo = 1e9, rhi = 0;
  for (let j = 0; j < N; j++) {
    const phi = j * TAU / N, cs = Math.cos(phi), sn = Math.sin(phi), th = [];
    for (const [cam, kap] of [[s.camA, D.kapA], [s.camB, D.kapB]]) {
      const q = cam[j], Q = [q[0] * cs - q[1] * sn, q[0] * sn + q[1] * cs];
      rlo = Math.min(rlo, Math.hypot(q[0], q[1])); rhi = Math.max(rhi, Math.hypot(q[0], q[1]));
      th.push(Math.atan2(Q[1] - CFG.O[1], Q[0] - CFG.O[0]) - kap);
    }
    const P = C.pose(CFG, D, th[0], th[1]).P; err = Math.max(err, Math.hypot(P[0] - s.path[j][0], P[1] - s.path[j][1]));
  }
  const allIn = s.path.every(p => C.inside(CFG, D, p[0], p[1]));
  console.log(`${name}/${close}: mode ${s.mode}  size ${s.size.w.toFixed(0)}x${s.size.h.toFixed(0)} mm  centre y ${((s.size.y0 + s.size.y1) / 2).toFixed(0)}  scale ${s.scale} smoothing ${s.sigma} mm  a* ${s.alphaStar.toFixed(1)}  max pressure angle ${s.alphaMax.toFixed(1)}  deviation mean ${s.dev.mean.toFixed(2)} max ${s.dev.max.toFixed(2)}  ${ms} ms`);
  check('  cams redraw the path', err < 1e-6, 'max error ' + err.toExponential(1) + ' mm');
  check('  path inside reach, pins inside band', allIn && rlo >= CFG.rhoMin && rhi <= CFG.rhoMax, `rho ${rlo.toFixed(1)}..${rhi.toFixed(1)}`);
  check('  pressure angle within limit', s.alphaMax <= 53 || s.tooComplex, s.tooComplex ? 'flagged too complex' : '');
}
check('rejects a dot', !C.solve([[0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0]]).ok);
console.log(fail ? `\n${fail} FAILED` : '\nall passed'); process.exit(fail ? 1 : 0);
