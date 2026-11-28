// node test/test_sign.js - the three-cam signing machine on sample writing: do the cams reproduce the pen path,
// do the followers stay on the cams, how steep do the cams get, and how much writing fits in one turn.
const C = require('../js/core.js'), S = require('../js/sign.js');
const { CFG, TAU, RAD } = C, D = C.derive(CFG);
let fail = 0; const check = (name, ok, info) => { if (!ok) fail++; console.log((ok ? '  ok   ' : '  FAIL ') + name + (info ? '  ' + info : '')); };
const shift = (strokes, dx) => strokes.map((st) => st.map((p) => [p[0] + dx, p[1]]));
const cases = {
  '王 (4 strokes)': S.demo('wang'), 'Hi (5 strokes, one is a dot)': S.demo('hi'), 'Yao (4 strokes)': S.demo('yao'), 'flourish signature (3 strokes)': S.demo('sign'),
  'Yao 王 (8 strokes)': [...S.demo('yao'), ...shift(S.demo('wang'), 25)],
  'Hi Yao 王 (13 strokes)': [...S.demo('hi'), ...shift(S.demo('yao'), 14), ...shift(S.demo('wang'), 39)],
  '王王王王 (16 strokes)': [0, 1, 2, 3].flatMap((i) => shift(S.demo('wang'), i * 14)),
  '王 x 8 (32 strokes)': [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => shift(S.demo('wang'), i * 14)),
};
for (const [name, raw] of Object.entries(cases)) {
  const t0 = Date.now(), s = S.solve(raw), ms = Date.now() - t0;
  if (!s.ok) { console.log(`${name}: not solvable (${s.reason})`); if (s.reason !== 'strokes') fail++; continue; }
  let err = 0, rlo = 1e9, rhi = 0, inkLen = 0;
  for (let q = 0; q < s.N; q++) {
    const phi = q * TAU / s.N, cs = Math.cos(phi), sn = Math.sin(phi), th = [];
    for (const [cam, kap] of [[s.camA, D.kapA], [s.camB, D.kapB]]) { const p = cam[q], Q = [p[0] * cs - p[1] * sn, p[0] * sn + p[1] * cs]; rlo = Math.min(rlo, Math.hypot(p[0], p[1])); rhi = Math.max(rhi, Math.hypot(p[0], p[1])); th.push(Math.atan2(Q[1] - CFG.O[1], Q[0] - CFG.O[0]) - kap); }
    const P = C.pose(CFG, D, th[0], th[1]).P; err = Math.max(err, Math.hypot(P[0] - s.path[q][0], P[1] - s.path[q][1]));
    const nx = s.path[(q + 1) % s.N]; if (s.lift[q] < 0.1 && s.lift[(q + 1) % s.N] < 0.1) inkLen += Math.hypot(nx[0] - s.path[q][0], nx[1] - s.path[q][1]);
  }
  // the pen must not move sideways while it is half way up or down
  let drag = 0; for (let q = 0; q < s.N; q++) { const l = s.lift[q]; if (l > 0.02 && l < 0.98) { const nx = s.path[(q + 1) % s.N]; drag = Math.max(drag, Math.hypot(nx[0] - s.path[q][0], nx[1] - s.path[q][1])); } }
  console.log(`${name}: ${s.size.w.toFixed(0)} x ${s.size.h.toFixed(0)} mm, ${s.lenDown.toFixed(0)} mm written + ${s.lenUp.toFixed(0)} mm in the air, lifts take ${(s.liftShare * 100).toFixed(0)}% of the turn; size ${Math.round(s.scale * 100)}% smoothing ${s.sigma} mm; pressure angle ${s.alphaMax.toFixed(0)} deg (lift cam ${s.alphaLift.toFixed(0)})${s.tooComplex ? ' TOO COMPLEX' : ''}; ${ms} ms`);
  check('  cams reproduce the path', err < 1e-6, err.toExponential(1) + ' mm');
  check('  followers stay on the cams; ink length matches', rlo >= CFG.rhoMin && rhi <= CFG.rhoMax && Math.abs(inkLen - s.lenDown) < 0.06 * s.lenDown + 3, `rho ${rlo.toFixed(1)}..${rhi.toFixed(1)}, ink ${inkLen.toFixed(0)} mm`);
  check('  no sideways drag while lifting; within limits', drag < 1e-6 && (s.alphaMax <= 53 || s.tooComplex), '');
}
console.log(fail ? `\n${fail} FAILED` : '\nall passed'); process.exit(fail ? 1 : 0);
