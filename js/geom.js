// geom.js - 2-D regions (Clipper, 1 unit = 1 um) and 2.5-D solids built from stacked slabs, plus STL output.
// The meshing approach (exact-coordinate vertices, earcut faces, walls from ring edges) follows mechsense_core.js,
// generalised to any stack of slabs with a mesh-wide T-junction repair and a watertightness check.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../vendor/clipper.js'), require('../vendor/earcut.min.js'));
  else root.DBGeom = factory(root.ClipperLib, root.earcut);
})(typeof self !== 'undefined' ? self : this, function (CL, earcutLib) {
  'use strict';
  const SC = 1000, TAU = Math.PI * 2;
  const earcut = typeof earcutLib === 'function' ? earcutLib : earcutLib.default;

  // ---------------------------------------------------------------- regions
  // A region is an array of Clipper paths. Everything below takes and returns millimetres except the paths themselves.
  const toPath = (pts) => pts.map(([x, y]) => ({ X: Math.round(x * SC), Y: Math.round(y * SC) }));
  const fromPath = (path) => path.map((p) => [p.X / SC, p.Y / SC]);
  function clean(paths) { return CL.Clipper.CleanPolygons(CL.Clipper.SimplifyPolygons(paths, CL.PolyFillType.pftNonZero), 2).filter((p) => p.length >= 3); }
  const region = (...polys) => clean(polys.map(toPath));
  function boolop(a, b, type) {
    const c = new CL.Clipper(), sol = new CL.Paths();
    c.AddPaths(a, CL.PolyType.ptSubject, true); c.AddPaths(b, CL.PolyType.ptClip, true);
    c.Execute(type, sol, CL.PolyFillType.pftNonZero, CL.PolyFillType.pftNonZero);
    return sol;
  }
  const union = (a, b) => boolop(a, b, CL.ClipType.ctUnion);
  const diff = (a, b) => (a.length && b.length ? boolop(a, b, CL.ClipType.ctDifference) : a);
  const inter = (a, b) => (a.length && b.length ? boolop(a, b, CL.ClipType.ctIntersection) : []);
  function unionAll(list) {
    const c = new CL.Clipper(), sol = new CL.Paths();
    for (const r of list) if (r.length) c.AddPaths(r, CL.PolyType.ptSubject, true);
    c.Execute(CL.ClipType.ctUnion, sol, CL.PolyFillType.pftNonZero, CL.PolyFillType.pftNonZero);
    return sol;
  }
  function offset(a, d) {              // grow (d > 0) or shrink a region, round corners
    const co = new CL.ClipperOffset(2, 15), sol = new CL.Paths();
    co.AddPaths(a, CL.JoinType.jtRound, CL.EndType.etClosedPolygon); co.Execute(sol, d * SC);
    return clean(sol);
  }
  function stroke(pts, half, closed) { // the band swept by a disc of radius `half` along a polyline
    const co = new CL.ClipperOffset(2, 15), sol = new CL.Paths();
    co.AddPath(toPath(pts), CL.JoinType.jtRound, closed ? CL.EndType.etClosedLine : CL.EndType.etOpenRound); co.Execute(sol, half * SC);
    return clean(sol);
  }
  function circle(cx, cy, r, n) {
    n = n || Math.max(20, Math.min(160, Math.round(TAU * r / 0.5)));
    const pts = []; for (let i = 0; i < n; i++) pts.push([cx + r * Math.cos(i * TAU / n), cy + r * Math.sin(i * TAU / n)]);
    return region(pts);
  }
  const rect = (x0, y0, x1, y1) => region([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
  const rrect = (x0, y0, x1, y1, r) => offset(rect(x0 + r, y0 + r, x1 - r, y1 - r), r);
  function dshape(cx, cy, r, flat) {   // circle with a flat on its +x side, `flat` mm deep (keyed shaft / bore)
    return inter(circle(cx, cy, r), rect(cx - r - 1, cy - r - 1, cx + r - flat, cy + r + 1));
  }
  function transform(reg, t) {         // t = {mirror (y -> -y), rot (rad), x, y}, applied in that order
    const cs = Math.cos(t.rot || 0), sn = Math.sin(t.rot || 0), m = t.mirror ? -1 : 1, tx = (t.x || 0) * SC, ty = (t.y || 0) * SC;
    return reg.map((ring) => { const out = ring.map((p) => ({ X: Math.round(p.X * cs - m * p.Y * sn + tx), Y: Math.round(p.X * sn + m * p.Y * cs + ty) })); return t.mirror ? out.reverse() : out; });
  }
  const area = (reg) => reg.reduce((s, p) => s + CL.Clipper.Area(p), 0) / (SC * SC);
  function bounds(reg) { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const r of reg) for (const p of r) { x0 = Math.min(x0, p.X); x1 = Math.max(x1, p.X); y0 = Math.min(y0, p.Y); y1 = Math.max(y1, p.Y); } return [x0 / SC, y0 / SC, x1 / SC, y1 / SC]; }
  function expolys(reg) {              // [{outer (ccw), holes (cw)}]
    const c = new CL.Clipper(), tree = new CL.PolyTree();
    c.AddPaths(reg, CL.PolyType.ptSubject, true);
    c.Execute(CL.ClipType.ctUnion, tree, CL.PolyFillType.pftNonZero, CL.PolyFillType.pftNonZero);
    const fix = (ring, pos) => ((CL.Clipper.Area(ring) > 0) === pos ? ring : ring.slice().reverse());
    return CL.JS.PolyTreeToExPolygons(tree).map((ep) => ({ outer: fix(ep.outer, true), holes: ep.holes.map((h) => fix(h, false)) }));
  }
  const rings = (reg) => reg.map(fromPath);   // for drawing

  // ---------------------------------------------------------------- solids
  function Mesh() { this.v = []; this.f = []; this.idx = new Map(); }          // v: integer um, f: vertex indices
  Mesh.prototype.vert = function (X, Y, Z) { const k = X + ',' + Y + ',' + Z; let i = this.idx.get(k); if (i === undefined) { i = this.v.length / 3; this.v.push(X, Y, Z); this.idx.set(k, i); } return i; };
  Mesh.prototype.tri = function (a, b, c) { if (a !== b && b !== c && a !== c) this.f.push(a, b, c); };

  function face(mesh, ep, Z, up) {     // horizontal face with holes
    const flat = [], holeIdx = [];
    for (const q of ep.outer) flat.push(q.X, q.Y);
    for (const h of ep.holes) { holeIdx.push(flat.length / 2); for (const q of h) flat.push(q.X, q.Y); }
    const tris = earcut(flat, holeIdx.length ? holeIdx : null, 2);
    for (let i = 0; i < tris.length; i += 3) {
      const [a, b, c] = [tris[i], tris[i + 1], tris[i + 2]];
      const ccw = (flat[2 * b] - flat[2 * a]) * (flat[2 * c + 1] - flat[2 * a + 1]) - (flat[2 * b + 1] - flat[2 * a + 1]) * (flat[2 * c] - flat[2 * a]) > 0;
      const ia = mesh.vert(flat[2 * a], flat[2 * a + 1], Z), ib = mesh.vert(flat[2 * b], flat[2 * b + 1], Z), ic = mesh.vert(flat[2 * c], flat[2 * c + 1], Z);
      if (ccw === up) mesh.tri(ia, ib, ic); else mesh.tri(ia, ic, ib);
    }
  }
  function wall(mesh, ring, Z0, Z1) {  // material on the left of the ring direction -> outward normal on the right
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i], q = ring[(i + 1) % ring.length];
      const a = mesh.vert(p.X, p.Y, Z0), b = mesh.vert(q.X, q.Y, Z0), c = mesh.vert(q.X, q.Y, Z1), d = mesh.vert(p.X, p.Y, Z1);
      mesh.tri(a, b, c); mesh.tri(a, c, d);
    }
  }
  // Open edges come from a vertex of one face lying in the middle of a neighbour's edge (earcut drops collinear points,
  // and slabs above/below cut a wall's top edge). Split the triangle that owns the long edge until every edge pairs up.
  function repair(mesh) {
    const byZ = new Map(), v = mesh.v;
    for (let i = 0; i < v.length / 3; i++) { const z = v[3 * i + 2]; if (!byZ.has(z)) byZ.set(z, []); byZ.get(z).push(i); }
    let open = 0;
    for (let pass = 0; pass < 40; pass++) {
      const f = mesh.f, nt = f.length / 3, have = new Set();
      for (let t = 0; t < nt; t++) for (let e = 0; e < 3; e++) have.add(f[3 * t + e] * 4194304 + f[3 * t + (e + 1) % 3]);
      const out = []; let changed = false; open = 0;
      for (let t = 0; t < nt; t++) {
        const tri = [f[3 * t], f[3 * t + 1], f[3 * t + 2]]; let split = false;
        for (let e = 0; e < 3 && !split; e++) {
          const a = tri[e], b = tri[(e + 1) % 3], c = tri[(e + 2) % 3];
          if (have.has(b * 4194304 + a)) continue;
          open++;
          if (v[3 * a + 2] !== v[3 * b + 2]) continue;                     // only horizontal edges can hide vertices
          const ax = v[3 * a], ay = v[3 * a + 1], dx = v[3 * b] - ax, dy = v[3 * b + 1] - ay, L2 = dx * dx + dy * dy, L = Math.sqrt(L2), mid = [];
          for (const k of byZ.get(v[3 * a + 2])) {
            if (k === a || k === b) continue;
            const px = v[3 * k] - ax, py = v[3 * k + 1] - ay, tt = (px * dx + py * dy) / L2;
            if (tt > 1e-9 && tt < 1 - 1e-9 && Math.abs(dx * py - dy * px) <= 2.5 * L) mid.push([tt, k]);
          }
          if (!mid.length) continue;
          mid.sort((p, q) => p[0] - q[0]);
          let prev = a; for (const [, k] of mid) { out.push(prev, k, c); prev = k; } out.push(prev, b, c);
          split = changed = true;
        }
        if (!split) out.push(tri[0], tri[1], tri[2]);
      }
      mesh.f = out.filter((_, i) => { const t = i - i % 3; return out[t] !== out[t + 1] && out[t + 1] !== out[t + 2] && out[t] !== out[t + 2]; });
      if (!changed) break;
    }
    return open;
  }
  // slabs = [{reg, z0, z1}] in mm; overlapping slabs are merged. Returns {pos (mm, Float32), idx, open, volume, bbox}.
  function solid(slabs) {
    const Zs = [...new Set(slabs.flatMap((s) => [Math.round(s.z0 * SC), Math.round(s.z1 * SC)]))].sort((a, b) => a - b);
    const sec = [];
    for (let k = 0; k + 1 < Zs.length; k++) sec.push(clean(unionAll(slabs.filter((s) => Math.round(s.z0 * SC) <= Zs[k] && Math.round(s.z1 * SC) >= Zs[k + 1]).map((s) => s.reg))));
    const m = new Mesh();
    for (let k = 0; k <= sec.length; k++) {
      const below = k > 0 ? sec[k - 1] : [], above = k < sec.length ? sec[k] : [];
      for (const ep of expolys(diff(below, above))) face(m, ep, Zs[k], true);
      for (const ep of expolys(diff(above, below))) face(m, ep, Zs[k], false);
      if (k < sec.length) for (const ep of expolys(above)) { wall(m, ep.outer, Zs[k], Zs[k + 1]); for (const h of ep.holes) wall(m, h, Zs[k], Zs[k + 1]); }
    }
    const open = repair(m), pos = new Float32Array(m.v.length), idx = new Uint32Array(m.f);
    for (let i = 0; i < m.v.length; i++) pos[i] = m.v[i] / SC;
    return finish({ pos, idx, open });
  }
  function finish(mesh) {              // volume + bounding box
    const p = mesh.pos, f = mesh.idx; let vol = 0; const bb = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let i = 0; i < f.length; i += 3) { const a = 3 * f[i], b = 3 * f[i + 1], c = 3 * f[i + 2]; vol += (p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c])) / 6; }
    for (let i = 0; i < p.length; i += 3) for (let d = 0; d < 3; d++) { bb[d] = Math.min(bb[d], p[i + d]); bb[3 + d] = Math.max(bb[3 + d], p[i + d]); }
    mesh.volume = vol; mesh.bbox = bb; return mesh;
  }
  // rigid placement: optional flip (turn upside down about the x axis), rotation about z, then translation
  function place(mesh, t) {
    const cs = Math.cos(t.rot || 0), sn = Math.sin(t.rot || 0), s = t.flip ? -1 : 1, p = mesh.pos, out = new Float32Array(p.length);
    for (let i = 0; i < p.length; i += 3) { const x = p[i], y = s * p[i + 1], z = s * p[i + 2]; out[i] = x * cs - y * sn + (t.x || 0); out[i + 1] = x * sn + y * cs + (t.y || 0); out[i + 2] = z + (t.z || 0); }
    return finish({ pos: out, idx: mesh.idx, open: mesh.open });
  }
  function forPrint(mesh, flip) {      // lay the part on the bed: optional flip, lowest point at z = 0, centred in x/y
    const m = place(mesh, { flip }), b = m.bbox;
    return place(m, { x: -(b[0] + b[3]) / 2, y: -(b[1] + b[4]) / 2, z: -b[2] });
  }
  function stl(mesh) {                 // binary STL
    const p = mesh.pos, f = mesh.idx, n = f.length / 3, buf = new ArrayBuffer(84 + 50 * n), dv = new DataView(buf);
    dv.setUint32(80, n, true);
    for (let t = 0; t < n; t++) {
      const a = 3 * f[3 * t], b = 3 * f[3 * t + 1], c = 3 * f[3 * t + 2], o = 84 + 50 * t;
      const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1;
      dv.setFloat32(o, nx / l, true); dv.setFloat32(o + 4, ny / l, true); dv.setFloat32(o + 8, nz / l, true);
      [a, b, c].forEach((q, j) => { for (let d = 0; d < 3; d++) dv.setFloat32(o + 12 + 12 * j + 4 * d, p[q + d], true); });
    }
    return new Uint8Array(buf);
  }

  return { SC, region, clean, union, diff, inter, unionAll, offset, stroke, circle, rect, rrect, dshape, transform, area, bounds, expolys, rings, solid, place, forPrint, stl };
});
