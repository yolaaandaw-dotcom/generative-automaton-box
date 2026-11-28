// node test/test_reach.js - the kit on its own: put the arms in every pose the cams can ask for (a grid over both rocker
// angles, including the limits) and check that no two fixed parts overlap. Independent of any drawing.
const C = require('../js/core.js'), G = require('../js/geom.js'), P = require('../js/parts.js');
const cfg = C.CFG, D = C.derive(cfg), parts = P.buildFixed(cfg), RAD = C.RAD, M = 12;
const moving = new Set(['rockA', 'rockB', 'linkA', 'linkB', 'tube', 'pinA', 'pinB']);
const use = parts.filter((p) => p.id !== 'pinion' && p.id !== 'crank');
const worst = new Map(); let poses = 0, minFront = 1e9;
for (let i = 0; i <= M; i++) for (let j = 0; j <= M; j++) {
  const m = cfg.margin * RAD, a = D.thA[0] + m + (D.thA[1] - D.thA[0] - 2 * m) * i / M, b = D.thB[0] + m + (D.thB[1] - D.thB[0] - 2 * m) * j / M;
  if ((b - a) / 2 < cfg.deltaMin * RAD) continue;
  const st = C.pose(cfg, D, a, b); st.phi = 0; poses++;
  minFront = Math.min(minFront, (cfg.inYf - cfg.wall) - st.P[1]);          // pen centre to the front face of the box
  const placed = use.map((p) => { const t = p.pose(st); return p.slabs.map((s) => { const reg = moving.has(p.id) ? G.transform(s.reg, t) : s.reg; return { reg, z0: s.z0, z1: s.z1, bb: G.bounds(reg) }; }); });
  for (let u = 0; u < use.length; u++) for (let v = u + 1; v < use.length; v++) {
    if (!moving.has(use[u].id) && !moving.has(use[v].id)) continue;
    let area = 0;
    for (const s of placed[u]) for (const t of placed[v]) {
      if (Math.min(s.z1, t.z1) - Math.max(s.z0, t.z0) < 0.05) continue;
      if (s.bb[0] > t.bb[2] || t.bb[0] > s.bb[2] || s.bb[1] > t.bb[3] || t.bb[1] > s.bb[3]) continue;
      area += G.area(G.inter(s.reg, t.reg));
    }
    const k = use[u].id + ' / ' + use[v].id; if (area > (worst.get(k) || 0)) worst.set(k, area);
  }
}
const hits = [...worst].filter(([, a]) => a > 0.02).sort((p, q) => q[1] - p[1]);
console.log(`${poses} poses over the full reach; pen centre never closer than ${minFront.toFixed(1)} mm to the box front (pen ring radius ${P.dims(cfg, D).ringOut.toFixed(1)} mm)`);
for (const [k, a] of hits) console.log(`  OVERLAP ${k}: up to ${a.toFixed(2)} mm2`);
console.log(hits.length ? `${hits.length} pairs overlap - FAILED` : 'no fixed parts overlap anywhere in the reach - passed');
process.exit(hits.length ? 1 : 0);
