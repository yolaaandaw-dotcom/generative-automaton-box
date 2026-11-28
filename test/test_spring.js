// node test/test_spring.js [outDir] [dump.json] - builds the follower spring (both hands), checks the shape and the mesh,
// prints what the spring does. With outDir, writes spring_A.stl / spring_B.stl there. With dump.json, writes the strip
// centre line for the large-rotation (elastica) check.
const fs = require('fs'), path = require('path');
const G = require('../js/geom.js'), S = require('../js/spring.js');
const outDir = process.argv[2], dump = process.argv[3];
let fail = 0; const check = (label, ok, info) => { if (!ok) fail++; console.log((ok ? '  ok   ' : '  FAIL ') + label + (info ? '  ' + info : '')); };
const P = S.DEF, N = S.numbers(), D = N.D, f1 = (v) => v.toFixed(1), f2 = (v) => v.toFixed(2);

console.log('spring: strip ' + P.t + ' x ' + P.b + ' mm, ' + P.turns + ' turns, free length ' + f1(N.Ls) + ' mm, slot ' + P.gap + ' mm, outer diameter ' + f1(N.outerD) + ' mm, height ' + P.b + ' (+' + P.bossH + ' boss) mm');
console.log('  rate ' + f2(N.k) + ' N.mm/rad = ' + f2(N.kDeg) + ' N.mm/deg (E = ' + P.E + ' MPa); one tooth = ' + N.tooth + ' deg = ' + f2(N.perTooth) + ' N.mm');
const row = (name, a) => console.log('  ' + name + ': wind ' + f1(a.preload) + ' deg -> torque ' + f1(a.Mmin) + ' .. ' + f1(a.Mmax) + ' N.mm over the ' + P.swing + ' deg swing, peak strain ' + (a.strain * 100).toFixed(2) + '% (' + f1(a.stress) + ' MPa)');
row('in use, ' + P.useTeeth + ' teeth', N.use); row('most,   ' + N.maxTeeth + ' teeth', N.max);

console.log('shape:');
const pts = S.strip(P).pts, Ls = N.Ls;
// slots: strip to the next turn, to the hub, to the ring (analytic, from the centre line)
let gTurn = Infinity, gHub = Infinity, gRing = Infinity; const TAU = Math.PI * 2;
const at = (a) => { const i = Math.min(pts.length - 1, Math.max(0, Math.round(a / D.A * (pts.length - 1)))); return pts[i]; };
for (const q of pts) {
  if (q.a + TAU <= D.A) { const o = at(q.a + TAU); gTurn = Math.min(gTurn, (o.r - o.hin) - (q.r + q.hout)); }
  if (q.a <= TAU) gHub = Math.min(gHub, q.r - q.hin - P.hubR);
  if (q.a >= D.A - TAU) gRing = Math.min(gRing, D.Ri - (q.r + q.hout));
}
check('slot between turns        >= ' + P.gap + ' mm', gTurn >= P.gap - 0.02, f2(gTurn));
check('slot hub to first turn    >= ' + P.gap + ' mm', gHub >= P.gap - 0.02, f2(gHub));
check('room last turn to ring    >= ' + P.ringGap + ' mm', gRing >= P.ringGap - 0.02, f2(gRing));
check('fillet closing cannot bridge a slot', 2 * P.fillet < P.gap - 0.05, 'closing fills anything narrower than ' + f2(2 * P.fillet) + ' mm');
check('hex boss sits on the hub', P.hexAF / Math.sqrt(3) <= P.hubR, 'corner radius ' + f2(P.hexAF / Math.sqrt(3)) + ' <= hub ' + P.hubR);
check('strip is a whole number of print lines', Math.abs(P.t / 0.45 - Math.round(P.t / 0.45)) < 0.05, P.t + ' mm = ' + f1(P.t / 0.45) + ' x 0.45');
check('at least two teeth of wind are left beyond normal use', N.maxTeeth >= P.useTeeth + 2, 'in use ' + P.useTeeth + ' teeth, most ' + N.maxTeeth + ' teeth (strain limit at ' + f1(N.preloadMax) + ' deg)');
check('torque in use covers the need with margin', N.use.Mmin >= 1.35 * P.need, f1(N.use.Mmin) + ' vs need ' + P.need + ' N.mm (x' + f2(N.use.Mmin / P.need) + '); most ' + f1(N.max.Mmin) + ' (x' + f2(N.max.Mmin / P.need) + ')');
check('strain in use stays under 0.7 %', N.use.strain < 0.007, (N.use.strain * 100).toFixed(2) + ' %');

console.log('bent shape (large-rotation model, hub turned in the opening direction):');
const Mdl = S.model(), windUse = N.use.preload + P.swing, windMax = N.max.preload + P.swing;
console.log('   wind  torque  rate/theory  peak M/T  strain   slot between turns   room at the ring');
for (const w of [N.use.preload, windUse, N.max.preload, windMax]) { const r = Mdl.at(w); console.log('  ' + f1(w).padStart(5) + '  ' + f1(r.T).padStart(6) + '   ' + (r.rate / N.k).toFixed(3) + '        ' + r.peak.toFixed(3) + '    ' + (r.strain * 100).toFixed(2) + '%        ' + f2(r.slot) + ' mm              ' + f2(r.ring) + ' mm'); }
const rU = Mdl.at(windUse), rM = Mdl.at(windMax), r30 = Mdl.at(30);
check('rate agrees with beam theory within 3 %', Math.abs(r30.rate / N.k - 1) < 0.03 && Math.abs(rM.rate / N.k - 1) < 0.03, (r30.rate / N.k).toFixed(3) + ' at 30 deg, ' + (rM.rate / N.k).toFixed(3) + ' at ' + f1(windMax) + ' deg');
check('peak moment factor used (' + P.kPeak + ') is not below the model', Math.max(r30.peak, rU.peak, rM.peak) <= P.kPeak + 0.005, 'model ' + Math.max(r30.peak, rU.peak, rM.peak).toFixed(3));
check('turns never touch: slot >= 0.5 mm up to the most wind', Math.min(r30.slot, rU.slot, rM.slot) >= 0.5, f2(Math.min(r30.slot, rU.slot, rM.slot)) + ' mm');
check('last turn keeps clear of the ring at the most wind', rM.ring >= 0.6, f2(rM.ring) + ' mm left at ' + f1(windMax) + ' deg');
check('strain from the model matches the design numbers', Math.abs(rM.strain - N.max.strain) < 0.0006, (rM.strain * 100).toFixed(2) + ' % vs ' + (N.max.strain * 100).toFixed(2) + ' %');

console.log('meshes:');
for (const hand of ['A', 'B']) {
  const p = S.part(null, hand), ex = G.expolys(p.regions.reg);
  check('spring ' + hand + ': one body with two openings (bore + one continuous slot)', ex.length === 1 && ex[0].holes.length === 2, 'bodies ' + ex.length + ', openings ' + (ex[0] ? ex[0].holes.length : 0));
  const m = S.mesh(p), n = m.idx.length / 3, dir = new Map(); let dup = 0, unpaired = 0;
  for (let i = 0; i < n; i++) for (let e = 0; e < 3; e++) { const k = m.idx[3 * i + e] * 4194304 + m.idx[3 * i + (e + 1) % 3]; dir.set(k, (dir.get(k) || 0) + 1); }
  for (const [k, c] of dir) { if (c > 1) dup++; const a = Math.floor(k / 4194304), b = k % 4194304; if (!dir.has(b * 4194304 + a)) unpaired++; }
  const pm = S.printMesh(p), b = pm.bbox;
  check('spring ' + hand + ': closed solid, ' + n + ' triangles, ' + (m.volume / 1000).toFixed(2) + ' cm3 (' + (m.volume / 1000 * 1.24).toFixed(1) + ' g PLA), print box ' + f1(b[3] - b[0]) + ' x ' + f1(b[4] - b[1]) + ' x ' + f1(b[5] - b[2]) + ' mm',
    m.open === 0 && unpaired === 0 && dup === 0 && m.volume > 0 && Math.abs(b[2]) < 1e-3, m.open || unpaired || dup ? 'open ' + m.open + ' unpaired ' + unpaired + ' dup ' + dup : '');
  if (outDir) { fs.mkdirSync(outDir, { recursive: true }); fs.writeFileSync(path.join(outDir, p.file + '.stl'), G.stl(pm)); }
}
if (outDir) console.log('wrote spring_A.stl, spring_B.stl to ' + outDir);
if (dump) {
  const R = S.part(null, 'A').regions;
  fs.writeFileSync(dump, JSON.stringify({ P, Ri: D.Ri, hubR: P.hubR, pts: pts.map((q) => [q.x, q.y, q.s, q.hin, q.hout]), wedgeIn: R.wedgeIn, wedgeOut: R.wedgeOut, outline: G.rings(R.reg) }));
  console.log('wrote ' + dump);
}
console.log(fail ? fail + ' check(s) FAILED' : 'all checks passed');
process.exit(fail ? 1 : 0);
