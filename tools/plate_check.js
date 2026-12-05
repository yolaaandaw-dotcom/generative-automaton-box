// node tools/plate_check.js <dir with js/> [demo ...]      (the repo folder for version 1, its v2 folder for version 2)
// Checks the print plate the page offers for download: the STL itself (read back from its bytes), every part on the bed and inside it,
// every shell closed, no two parts over the same piece of bed, and the smallest gap between two parts.
const path = require('path'), fs = require('fs');
const dir = path.resolve(process.argv[2] || '.'), demos = process.argv.slice(3).length ? process.argv.slice(3) : ['flower'];
let linked = false; if (!fs.existsSync(dir + '/vendor')) { fs.symlinkSync(path.resolve(__dirname, '../vendor'), dir + '/vendor'); linked = true; }
process.on('exit', () => { if (linked) fs.unlinkSync(dir + '/vendor'); });
const G = require(dir + '/js/geom.js'), S = require(dir + '/js/sign.js'), MC = require(dir + '/js/machine.js'), PL = require(dir + '/js/plate.js');
const CELL = 0.25;
function readStl(buf) {                        // binary STL -> triangles [[x,y,z] x 3]
  const dv = new DataView(buf.buffer || buf, buf.byteOffset || 0, buf.byteLength), n = dv.getUint32(80, true), tris = [];
  if (84 + n * 50 !== dv.byteLength) throw new Error('STL length ' + dv.byteLength + ' does not match ' + n + ' triangles');
  for (let i = 0; i < n; i++) { const o = 84 + i * 50, t = []; for (let k = 0; k < 3; k++) t.push([dv.getFloat32(o + 12 + k * 12, true), dv.getFloat32(o + 16 + k * 12, true), dv.getFloat32(o + 20 + k * 12, true)]); tris.push(t); }
  return tris;
}
function openEdges(mesh) {                     // edges of a mesh that are not shared by exactly two triangles, by position
  const key = (i) => mesh.pos[3 * i].toFixed(3) + ',' + mesh.pos[3 * i + 1].toFixed(3) + ',' + mesh.pos[3 * i + 2].toFixed(3), cnt = new Map();
  for (let t = 0; t < mesh.idx.length; t += 3) for (let k = 0; k < 3; k++) { const a = key(mesh.idx[t + k]), b = key(mesh.idx[t + (k + 1) % 3]); if (a === b) continue; const e = a < b ? a + '|' + b : b + '|' + a; cnt.set(e, (cnt.get(e) || 0) + (a < b ? 1 : -1)); }
  let open = 0; for (const v of cnt.values()) if (v !== 0) open++; return open;
}
for (const demo of demos) {
  const sol = MC.solve(S.demo(demo)), parts = MC.build(sol), res = PL.plates(parts, {}), bed = res.bed;
  console.log(demo + ': ' + res.report.length + ' parts, ' + res.plates.length + ' plate(s), bed ' + bed[0] + ' x ' + bed[1]);
  res.plates.forEach((pm, pi) => {
    const bytes = Buffer.from(G.stl(pm)), tris = readStl(bytes);
    let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], bad = 0;
    for (const t of tris) for (const v of t) for (let k = 0; k < 3; k++) { if (!isFinite(v[k])) bad++; lo[k] = Math.min(lo[k], v[k]); hi[k] = Math.max(hi[k], v[k]); }
    console.log('  plate ' + (pi + 1) + ': STL ' + (bytes.length / 1e6).toFixed(2) + ' MB, ' + tris.length + ' triangles, x ' + lo[0].toFixed(1) + ' .. ' + hi[0].toFixed(1) + ', y ' + lo[1].toFixed(1) + ' .. ' + hi[1].toFixed(1) + ', z ' + lo[2].toFixed(2) + ' .. ' + hi[2].toFixed(1) + (bad ? ', ' + bad + ' BAD NUMBERS' : ''));
    const inBed = lo[0] >= -bed[0] / 2 - 1e-3 && hi[0] <= bed[0] / 2 + 1e-3 && lo[1] >= -bed[1] / 2 - 1e-3 && hi[1] <= bed[1] / 2 + 1e-3;
    console.log('    inside the bed: ' + (inBed ? 'yes' : 'NO') + ', lowest point at z = ' + lo[2].toFixed(3));
    // each part: on the bed, closed, and its footprint drawn into a grid
    const here = res.placed.filter((q) => q.plate === pi), N = Math.ceil(bed[0] / CELL), Ny = Math.ceil(bed[1] / CELL), grid = new Int16Array(N * Ny).fill(-1); let clash = 0, nTri = 0; const clashes = new Map();
    here.forEach((q, qi) => {
      const m = q.mesh; let z0 = 1e9, z1 = -1e9; for (let i = 2; i < m.pos.length; i += 3) { z0 = Math.min(z0, m.pos[i]); z1 = Math.max(z1, m.pos[i]); }
      const open = openEdges(m); nTri += m.idx.length / 3;
      if (Math.abs(z0) > 0.01 || open) console.log('    ' + q.id + ': lowest z ' + z0.toFixed(3) + (open ? ', ' + open + ' OPEN EDGES' : ''));
      for (let t = 0; t < m.idx.length; t += 3) {
        const P = [0, 1, 2].map((k) => [m.pos[3 * m.idx[t + k]] + bed[0] / 2, m.pos[3 * m.idx[t + k] + 1] + bed[1] / 2]);
        const x0 = Math.max(0, Math.floor(Math.min(P[0][0], P[1][0], P[2][0]) / CELL)), x1 = Math.min(N - 1, Math.floor(Math.max(P[0][0], P[1][0], P[2][0]) / CELL)), y0 = Math.max(0, Math.floor(Math.min(P[0][1], P[1][1], P[2][1]) / CELL)), y1 = Math.min(Ny - 1, Math.floor(Math.max(P[0][1], P[1][1], P[2][1]) / CELL));
        const d = (P[1][0] - P[0][0]) * (P[2][1] - P[0][1]) - (P[2][0] - P[0][0]) * (P[1][1] - P[0][1]); if (Math.abs(d) < 1e-9) continue;
        for (let iy = y0; iy <= y1; iy++) for (let ix = x0; ix <= x1; ix++) {
          const x = (ix + 0.5) * CELL, y = (iy + 0.5) * CELL, a = ((P[1][0] - x) * (P[2][1] - y) - (P[2][0] - x) * (P[1][1] - y)) / d, b = ((P[2][0] - x) * (P[0][1] - y) - (P[0][0] - x) * (P[2][1] - y)) / d, c = 1 - a - b;
          if (a < 0 || b < 0 || c < 0) continue; const g = iy * N + ix;
          if (grid[g] >= 0 && grid[g] !== qi) { clash++; const k = here[grid[g]].id + ' / ' + q.id; clashes.set(k, (clashes.get(k) || 0) + 1); } else grid[g] = qi;
        }
      }
    });
    console.log('    ' + here.length + ' parts, ' + nTri + ' triangles in them (STL has ' + tris.length + ')');
    console.log('    two parts over the same bed: ' + (clash ? [...clashes].map(([k, v]) => k + ' ' + (v * CELL * CELL).toFixed(1) + ' mm2').join('; ') : 'none'));
    // smallest gap: grow every footprint a cell at a time until two meet
    let cur = grid, gap = -1; const near = new Map();
    for (let step = 1; step <= 16 && gap < 0; step++) {
      const nxt = Int16Array.from(cur);
      for (let iy = 0; iy < Ny; iy++) for (let ix = 0; ix < N; ix++) { const g = iy * N + ix, v = cur[g]; if (v < 0) continue;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const jx = ix + dx, jy = iy + dy; if (jx < 0 || jy < 0 || jx >= N || jy >= Ny) continue; const h = jy * N + jx;
          if (cur[h] >= 0 && cur[h] !== v) { gap = (2 * step - 1) * CELL; const k = [here[v].id, here[cur[h]].id].sort().join(' / '); near.set(k, 1); } else if (cur[h] < 0 && nxt[h] < 0) nxt[h] = v; else if (cur[h] < 0 && nxt[h] !== v) { if (gap < 0) gap = 2 * step * CELL; const k = [here[v].id, here[nxt[h]].id].sort().join(' / '); near.set(k, 1); } } }
      cur = nxt;
    }
    console.log('    smallest gap between two parts: ' + (gap < 0 ? 'more than 8 mm' : 'about ' + gap.toFixed(2) + ' mm (' + [...near.keys()].slice(0, 4).join('; ') + ')'));
  });
  const sup = res.report.filter((r) => /SUPPORT/.test(r.how)).map((r) => r.id), open = res.report.filter((r) => r.open).map((r) => r.id + ' ' + r.open);
  console.log('  needs support: ' + (sup.join(', ') || 'none') + (open.length ? '   OPEN: ' + open.join(', ') : ''));
}
