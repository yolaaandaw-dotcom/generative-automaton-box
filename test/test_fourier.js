// node test/test_fourier.js - odd strokes through the gear decomposition: plain truncation (constant pen speed)
// against the optimised fit, error in mm on a 50 mm drawing (mean / worst distance between drawn line and stroke).
const F = require('../js/fourier.js'), C = require('../js/core.js');
let seed = 7; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const poly = (v, per = 24) => { const p = []; for (let i = 0; i < v.length; i++) { const a = v[i], b = v[(i + 1) % v.length]; for (let j = 0; j < per; j++) p.push([a[0] + (b[0] - a[0]) * j / per, a[1] + (b[1] - a[1]) * j / per]); } return p; };
const open = (v, per = 24) => { const p = poly(v, per); return p.slice(0, (v.length - 1) * per + 1); };
const shapes = {
  heart: C.demo('heart'), star: C.demo('star'), 'spiral (open)': C.demo('spiral'), 'wave (open)': C.demo('wave'),
  square: poly([[0, 0], [1, 0], [1, 1], [0, 1]]),
  house: poly([[0, 0], [1, 0], [1, -0.8], [0.5, -1.3], [0, -0.8]]),
  'figure 8': Array.from({ length: 200 }, (_, i) => { const t = i / 200 * 6.2832; return [Math.sin(t), Math.sin(2 * t) * 0.6]; }),
  'letter e (open)': Array.from({ length: 200 }, (_, i) => { const t = i / 199; return t < 0.25 ? [-0.5 + 2 * t * 2, 0] : [Math.cos((t - 0.25) / 0.75 * 5.2) * 1, -Math.sin((t - 0.25) / 0.75 * 5.2) * 1]; }),
  'zig-zag (open)': open([[0, 0], [1, 2], [2, 0], [3, 2], [4, 0], [5, 2]]),
  'cat face': poly([[0, 0], [0.3, -1], [1, -0.6], [2, -0.6], [2.7, -1], [3, 0], [3, 1.2], [1.5, 2], [0, 1.2]]),
  scribble: (() => { const p = []; let x = 0, y = 0, a = 1, w = 0; for (let i = 0; i < 260; i++) { w += (rnd() - 0.5) * 0.3; w *= 0.92; a += w; x += Math.cos(a) * 4; y += Math.sin(a) * 4; p.push([x, y]); } return p; })(),
};
let fail = 0, tPlain = 0, tOpt = 0, cnt = 0; const t0 = Date.now();
console.log('stroke'.padEnd(18) + 'mode     ' + [4, 6, 8, 12].map((n) => `N=${n}: plain -> optimised`.padEnd(30)).join(''));
for (const [name, raw] of Object.entries(shapes)) {
  let line = name.padEnd(18), mode = '';
  for (const n of [4, 6, 8, 12]) {
    const s = F.solve(raw, { n });
    if (!s.ok || !s.gears.every((g) => isFinite(g.r) && isFinite(g.phase)) || s.gears.length > n) { fail++; line += ' FAILED'.padEnd(30); continue; }
    mode = s.retrace ? 'retrace' : 'loop   ';
    // the optimiser must never make the picture worse than the plain answer
    if (s.err.mean > s.plain.err.mean * 1.02 + 0.02) fail++;
    tPlain += s.plain.err.mean; tOpt += s.err.mean; cnt++;
    line += (`${s.plain.err.mean.toFixed(2)}/${s.plain.err.max.toFixed(1)} -> ${s.err.mean.toFixed(2)}/${s.err.max.toFixed(1)}` + (s.err.mean > s.plain.err.mean * 1.02 + 0.02 ? ' WORSE' : '')).padEnd(30);
  }
  console.log(line.slice(0, 18) + mode + '  ' + line.slice(18));
}
console.log(`\naverage mean error: plain ${(tPlain / cnt).toFixed(2)} mm -> optimised ${(tOpt / cnt).toFixed(2)} mm (${Math.round((1 - tOpt / tPlain) * 100)}% less); ${cnt} fits in ${Date.now() - t0} ms`);
const a = F.solveAuto(shapes.heart, { tol: 0.6 }); console.log('auto on the heart: picks', a.gears.length, 'gears, speeds', a.gears.map((g) => g.k).join(' '), 'mean', a.err.mean.toFixed(2), 'mm');
console.log(fail ? `${fail} FAILED` : 'all passed'); process.exit(fail ? 1 : 0);
