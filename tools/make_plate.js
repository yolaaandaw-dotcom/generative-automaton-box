// node tools/make_plate.js [example] [bedW bedH] - writes out/plate_<example>_<n>.stl with every part laid out for printing,
// and prints what was checked. example: hello (default), star, smile, heart, wang, hi, yao, sign.
const fs = require('fs'), path = require('path'), G = require('../js/geom.js'), S = require('../js/sign.js'), MC = require('../js/machine.js'), PL = require('../js/plate.js');
const name = process.argv[2] || 'hello', bed = process.argv[4] ? [+process.argv[3], +process.argv[4]] : [256, 256];
const sol = MC.solve(S.demo(name)); if (!sol.ok) { console.error('cannot solve: ' + sol.reason); process.exit(1); }
const res = PL.plates(MC.build(sol), { bed }), dir = path.join(__dirname, '..', 'out'); fs.mkdirSync(dir, { recursive: true });
console.log(name + ': ' + res.report.length + ' parts on ' + res.plates.length + ' plate(s) of ' + bed[0] + ' x ' + bed[1] + ' mm');
for (const r of res.report.sort((a, b) => a.plate - b.plate || b.size[0] * b.size[1] - a.size[0] * a.size[1]))
  console.log('  plate ' + r.plate + '  ' + r.id.padEnd(10) + (r.size[0].toFixed(0) + ' x ' + r.size[1].toFixed(0) + ' x ' + r.size[2].toFixed(1)).padEnd(18) + (r.open ? 'OPEN MESH ' : '') + ('hangs ' + r.hang.toFixed(0) + ' mm2').padEnd(16) + r.how);
res.plates.forEach((m, i) => { const f = path.join(dir, 'plate_' + name + '_' + (i + 1) + '.stl'); fs.writeFileSync(f, G.stl(m)); const b = m.bbox;
  console.log('wrote ' + f + '  ' + (m.idx.length / 3) + ' triangles, ' + (b[3] - b[0]).toFixed(0) + ' x ' + (b[4] - b[1]).toFixed(0) + ' x ' + b[5].toFixed(0) + ' mm, lowest z ' + b[2].toFixed(2)); });
