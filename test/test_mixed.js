// node test/test_mixed.js - what non-circular gears buy: same number of arms, round only vs allowed to go out of round.
// Mean error in mm on a 50 mm drawing. Also: how many gears each needs to get under a tolerance.
const F = require('../js/fourier.js'), C = require('../js/core.js');
const poly = (v, per = 24) => { const p = []; for (let i = 0; i < v.length; i++) { const a = v[i], b = v[(i + 1) % v.length]; for (let j = 0; j < per; j++) p.push([a[0] + (b[0] - a[0]) * j / per, a[1] + (b[1] - a[1]) * j / per]); } return p; };
const shapes = {
  heart: C.demo('heart'), star: C.demo('star'), cat: poly([[0, 0], [0.3, -1], [1, -0.6], [2, -0.6], [2.7, -1], [3, 0], [3, 1.2], [1.5, 2], [0, 1.2]]),
  house: poly([[0, 0], [1, 0], [1, -0.8], [0.5, -1.3], [0, -0.8]]), square: poly([[0, 0], [1, 0], [1, 1], [0, 1]]),
  egg: Array.from({ length: 200 }, (_, i) => { const t = i / 200 * 6.2832; return [Math.cos(t) * (1 + 0.25 * Math.cos(t)), 1.25 * Math.sin(t)]; }),
  bean: Array.from({ length: 200 }, (_, i) => { const t = i / 200 * 6.2832; return [Math.cos(t) * (1 + 0.35 * Math.sin(t)) + 0.3 * Math.cos(2 * t), 0.8 * Math.sin(t) + 0.25 * Math.sin(3 * t)]; }),
  'wave (open)': C.demo('wave'), 'spiral (open)': C.demo('spiral'),
};
const Ns = [2, 3, 4, 6, 8]; let fail = 0, t0 = Date.now(), fits = 0;
console.log('(n) = how many of the gears are non-circular; L = the two-long-arms family won\n' + 'stroke'.padEnd(15) + Ns.map((n) => `N=${n} round -> mixed (odd)`.padEnd(27)).join('') + 'gears for 0.5 mm: round / mixed');
for (const [name, raw] of Object.entries(shapes)) {
  let line = name.padEnd(15), needR = '>8', needM = '>8';
  for (const n of Ns) {
    const s = F.solve(raw, { n }); fits++;
    const bad = s.gears.some((g) => g.odd && (g.tilt > 30.5 || g.speed[0] < 0.449 || g.speed[1] > 2.201)) || s.err.mean > s.round.err.mean * 1.02 + 0.02;
    if (bad) fail++;
    if (needR === '>8' && s.round.err.mean <= 0.5) needR = String(s.round.gears.length); if (needM === '>8' && s.err.mean <= 0.5) needM = String(s.gears.length);
    line += (`${s.round.err.mean.toFixed(2)} -> ${s.err.mean.toFixed(2)} (${s.gears.filter((g) => g.odd).length}${s.family === 'linkage' ? 'L' : ''})` + (bad ? ' BAD' : '')).padEnd(27);
  }
  console.log(line + needR + ' / ' + needM);
}
console.log(`\n${fits} fits in ${Date.now() - t0} ms (${Math.round((Date.now() - t0) / fits)} ms each); ` + (fail ? fail + ' FAILED' : 'all within gear limits and never worse than round'));
process.exit(fail ? 1 : 0);
