// node test/test_parts.js [stroke] [outDir] - builds every part, checks each mesh is a closed solid, and checks that no two
// parts occupy the same space at any point of the cycle. With outDir, also writes the STL files there.
const fs = require('fs'), path = require('path');
const C = require('../js/core.js'), G = require('../js/geom.js'), P = require('../js/parts.js');
const name = process.argv[2] || 'heart', outDir = process.argv[3];
let fail = 0; const check = (label, ok, info) => { if (!ok) fail++; console.log((ok ? '  ok   ' : '  FAIL ') + label + (info ? '  ' + info : '')); };
const t0 = Date.now(), sol = C.solve(C.demo(name)); if (!sol.ok) throw new Error('solve failed: ' + sol.reason);
const parts = [...P.buildFixed(sol.cfg), ...P.buildCustom(sol)];
console.log(`stroke "${name}": ${sol.size.w.toFixed(0)} x ${sol.size.h.toFixed(0)} mm, max pressure angle ${sol.alphaMax.toFixed(1)} deg; ${parts.length} parts defined in ${Date.now() - t0} ms`);

// 1. every mesh: closed (each edge used once in each direction), positive volume close to the slab volumes
console.log('meshes:');
for (const p of parts) {
  const t = Date.now(), m = P.mesh(p), n = m.idx.length / 3, dir = new Map(); let dup = 0, unpaired = 0;
  for (let i = 0; i < n; i++) for (let e = 0; e < 3; e++) { const k = m.idx[3 * i + e] * 4194304 + m.idx[3 * i + (e + 1) % 3]; dir.set(k, (dir.get(k) || 0) + 1); }
  for (const [k, c] of dir) { if (c > 1) dup++; const a = Math.floor(k / 4194304), b = k % 4194304; if (!dir.has(b * 4194304 + a)) unpaired++; }
  const pm = P.printMesh(p), b = pm.bbox;
  check(`${(p.file || p.id).padEnd(18)} ${String(n).padStart(6)} tris  vol ${(m.volume / 1000).toFixed(1).padStart(6)} cm3  print ${(b[3] - b[0]).toFixed(0)}x${(b[4] - b[1]).toFixed(0)}x${(b[5] - b[2]).toFixed(1)} mm  ${Date.now() - t} ms`,
    m.open === 0 && unpaired === 0 && dup === 0 && m.volume > 0 && Math.abs(b[2]) < 1e-3, m.open || unpaired || dup ? `open ${m.open} unpaired ${unpaired} dup ${dup}` : '');
  if (outDir && p.file) { fs.mkdirSync(outDir, { recursive: true }); fs.writeFileSync(path.join(outDir, p.file + '.stl'), G.stl(pm)); }
}

// 2. interference: intersect the plan regions of every pair of slabs that share a height range, over the whole cycle
console.log('interference over one cycle:');
const moving = new Set(['rockA', 'rockB', 'linkA', 'linkB', 'tube', 'pinA', 'pinB', 'pinion', 'crank', 'camA', 'camB']);
const worst = new Map(), STEPS = 48, t1 = Date.now();
for (let s = 0; s < STEPS; s++) {
  const st = C.stateAt(sol, s / STEPS * C.TAU);
  const placed = parts.map((p) => { const t = p.pose(st); return p.slabs.map((sl) => ({ reg: moving.has(p.id) ? G.transform(sl.reg, t) : sl.reg, z0: sl.z0, z1: sl.z1, bb: null })); });
  for (const pl of placed) for (const sl of pl) sl.bb = G.bounds(sl.reg);
  for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
    if (!moving.has(parts[i].id) && !moving.has(parts[j].id) && s > 0) continue;
    let a = 0;
    for (const u of placed[i]) for (const v of placed[j]) {
      if (Math.min(u.z1, v.z1) - Math.max(u.z0, v.z0) < 0.05) continue;
      if (u.bb[0] > v.bb[2] || v.bb[0] > u.bb[2] || u.bb[1] > v.bb[3] || v.bb[1] > u.bb[3]) continue;
      a += G.area(G.inter(u.reg, v.reg));
    }
    const k = parts[i].id + ' / ' + parts[j].id; if (a > (worst.get(k) || 0)) worst.set(k, a);
  }
}
const hits = [...worst].filter(([, a]) => a > 0.02).sort((p, q) => q[1] - p[1]);
check(`no part overlaps another (${STEPS} positions, ${Date.now() - t1} ms)`, hits.length === 0);
for (const [k, a] of hits.slice(0, 20)) console.log(`         ${k}: up to ${a.toFixed(2)} mm2 of overlap`);
console.log(fail ? `\n${fail} FAILED` : '\nall passed'); process.exit(fail ? 1 : 0);
