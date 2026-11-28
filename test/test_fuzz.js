// node test/test_fuzz.js [count] - random scribbles through the whole pipeline: solve, build the three custom parts,
// check their meshes are closed and that each follower pin stays inside its own groove all the way round.
const C = require('../js/core.js'), G = require('../js/geom.js'), P = require('../js/parts.js');
let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
function scribble(kind) {
  const pts = [], n = 60 + Math.floor(rnd() * 200);
  if (kind === 0) { let x = 0, y = 0, a = rnd() * 6.28, w = (rnd() - 0.5) * 0.5; for (let i = 0; i < n; i++) { w += (rnd() - 0.5) * 0.25; w *= 0.93; a += w; x += Math.cos(a) * 4; y += Math.sin(a) * 4; pts.push([x, y]); } }      // wandering line
  else if (kind === 1) { const k = 2 + Math.floor(rnd() * 7), amp = 0.2 + rnd() * 0.6; for (let i = 0; i < n; i++) { const t = i / n * 6.283, r = 100 * (1 + amp * Math.sin(k * t)); pts.push([r * Math.cos(t), r * Math.sin(t)]); } }   // flower (closed-ish)
  else if (kind === 2) { const z = 3 + Math.floor(rnd() * 12); for (let i = 0; i <= z; i++) pts.push([i * 30, (i % 2) * (60 + rnd() * 200)]); for (let r = 0; r < 3; r++) for (let i = pts.length - 1; i > 0; i--) pts.splice(i, 0, [(pts[i][0] + pts[i - 1][0]) / 2, (pts[i][1] + pts[i - 1][1]) / 2]); }   // zig-zag with sharp corners
  else { for (let i = 0; i < n; i++) pts.push([i * 3, rnd() * 2]); }                                                                                   // almost a straight line
  return pts;
}
const count = +process.argv[2] || 24; let fail = 0; const stats = { full: 0, shrunk: 0, smoothed: 0, tooComplex: 0 }, t0 = Date.now();
for (let c = 0; c < count; c++) {
  const kind = c % 4, close = ['auto', 'line', 'retrace'][c % 3], raw = scribble(kind); let line = `#${c} kind ${kind} ${close}: `;
  try {
    const s = C.solve(raw, { close }); if (!s.ok) { console.log(line + 'rejected (' + s.reason + ')'); continue; }
    const finite = s.path.every((p) => isFinite(p[0]) && isFinite(p[1])) && s.camA.every((p) => isFinite(p[0])) && isFinite(s.alphaMax);
    const parts = P.buildCustom(s), open = parts.map((p) => P.mesh(p).open), vols = parts.map((p) => P.mesh(p).volume > 0);
    // pin vs cam body around the cycle (cam A / rocker A and cam B / rocker B)
    let pinHit = 0; const fixed = fuzzFixed || (fuzzFixed = P.buildFixed(s.cfg)), by = new Map([...fixed, ...parts].map((p) => [p.id, p]));
    for (let k = 0; k < 36; k++) { const st = C.stateAt(s, k / 36 * C.TAU); for (const [cam, rock] of [['camA', 'rockA'], ['camB', 'rockB']]) {
      const pin = G.transform(by.get(rock).slabs[1].reg, by.get(rock).pose(st)), body = G.transform(by.get(cam).slabs.find((sl) => sl.reg.length > 1 && Math.abs(sl.z1 - sl.z0 - s.cfg.grooveDepth) < 1e-6).reg, by.get(cam).pose(st));
      pinHit = Math.max(pinHit, G.area(G.inter(pin, body))); } }
    const ok = finite && open.every((o) => o === 0) && vols.every(Boolean) && pinHit < 0.02 && (s.alphaMax <= 53 || s.tooComplex);
    if (!ok) fail++;
    stats[s.tooComplex ? 'tooComplex' : s.smoothed ? 'smoothed' : s.shrunk ? 'shrunk' : 'full']++;
    console.log(line + `${ok ? 'ok  ' : 'FAIL'} ${s.mode} ${s.size.w.toFixed(0)}x${s.size.h.toFixed(0)} mm scale ${s.scale} smooth ${s.sigma} a ${s.alphaMax.toFixed(0)}${s.tooComplex ? ' TOO-COMPLEX' : ''} open ${open.join('/')} pin-overlap ${pinHit.toFixed(3)}`);
  } catch (e) { fail++; console.log(line + 'EXCEPTION ' + e.message); }
}
var fuzzFixed;
console.log(`\n${count} strokes in ${Date.now() - t0} ms: ${JSON.stringify(stats)}; ${fail ? fail + ' FAILED' : 'all passed'}`); process.exit(fail ? 1 : 0);
