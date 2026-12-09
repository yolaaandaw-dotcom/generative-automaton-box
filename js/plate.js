// plate.js - lay every part of the machine on a print bed and join them into one STL per plate.
// orient(): each part the way it should print, sitting on z = 0. check(): what would hang in the air in that position.
// pack(): skyline packing of the footprints; small parts also go into the two windows (bare bed inside the case and the lid).
// plates(): the finished plate meshes plus a report.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./geom.js'), require('./machine.js'));
  else root.DBPlate = factory(root.DBGeom, root.DBMachine);
})(typeof self !== 'undefined' ? self : this, function (G, MC) {
  'use strict';
  // Printed upside down: parts whose wide face is on top as modelled. Laid on its side: the cam shaft, on its flat.
  const FLIP = new Set(['gearMid', 'tube', 'pinB', 'camA', 'camB', 'gearCam']), LAY = new Set(['shaft']);
  const WHY = { gearMid: 'upside down, large wheel on the bed', tube: 'upside down, collar on the bed', pinB: 'upside down, head on the bed', shaft: 'lying on its flat', rockC: 'as it sits in the machine, standing on its hub, SUPPORT under both arms', rockB: 'as it sits in the machine, SUPPORT under the upper eye of the fork', gearCrank: 'pinion on the bed', handle: 'arm on the bed', postMid: 'arm on the bed',
    camA: 'upside down, cam on the bed', camB: 'upside down, cam on the bed', gearCam: 'upside down, wheel on the bed' };

  function orient(p) {
    let m = p.id === 'tube' ? G.solid(p.slabs.slice(2)) : MC.mesh(p);          // the tube's first two slabs are a stand-in for the pencil
    if (LAY.has(p.id)) { const s = m.pos, o = new Float32Array(s.length); for (let i = 0; i < s.length; i += 3) { o[i] = s[i + 2]; o[i + 1] = s[i + 1]; o[i + 2] = -s[i]; } m = G.place({ pos: o, idx: m.idx, open: m.open }, {}); }
    return G.forPrint(m, FLIP.has(p.id));
  }
  // area (mm2) of faces that look downward and are not on the bed: what a slicer would have to bridge or support
  function check(mesh) {
    const p = mesh.pos, f = mesh.idx; let hang = 0;
    for (let t = 0; t < f.length; t += 3) {
      const a = 3 * f[t], b = 3 * f[t + 1], c = 3 * f[t + 2];
      const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz); if (!l) continue;
      if (nz / l < -0.76 && Math.min(p[a + 2], p[b + 2], p[c + 2]) > 0.05) hang += l / 2;       // steeper than about 50 deg from vertical
    }
    return hang;
  }
  // ---- packing. A "line" is a skyline: [{x, y, w}] left to right. Footprints are boxes; x, y = lower left corner.
  const tryPlace = (line, w, h, W, H) => { let best = null;
    for (let i = 0; i < line.length; i++) { const x = line[i].x; if (x + w > W + 1e-6) break; let y = 0, rest = w; for (let j = i; j < line.length && rest > 1e-6; j++) { y = Math.max(y, line[j].y); rest -= line[j].w; } if (y + h > H + 1e-6) continue; if (!best || y < best.y - 1e-6) best = { x, y }; }
    return best; };
  const commit = (line, x, y, w, h) => { const res = []; for (const n of line) { const a = n.x, b = n.x + n.w; if (b <= x + 1e-6 || a >= x + w - 1e-6) { res.push(n); continue; } if (a < x - 1e-6) res.push({ x: a, y: n.y, w: x - a }); if (b > x + w + 1e-6) res.push({ x: x + w, y: n.y, w: b - x - w }); }
    res.push({ x, y: y + h, w }); res.sort((p, q) => p.x - q.x); return res; };
  // put item i (either way round) on a line; returns the new line and where it went, or null
  const put = (line, it, W, H, gap) => { const w = it.w + gap, h = it.h + gap, a = tryPlace(line, w, h, W, H), b = tryPlace(line, h, w, W, H), useB = b && (!a || b.y + w < a.y + h - 1e-6), pick = useB ? b : a; if (!pick) return null;
    return { line: commit(line, pick.x, pick.y, useB ? h : w, useB ? w : h), x: pick.x + gap / 2, y: pick.y + gap / 2, turned: !!useB }; };
  function pack(items, idxs, W, H, gap, order) {      // -> Map index -> {plate, x, y, turned}
    const out = new Map(), sky = [];
    for (const i of order.filter((q) => idxs.has(q))) for (let k = 0; ; k++) { if (!sky[k]) sky[k] = [{ x: 0, y: 0, w: W }]; const r = put(sky[k], items[i], W, H, gap); if (r) { sky[k] = r.line; out.set(i, { plate: k, x: r.x, y: r.y, turned: r.turned }); break; } if (k > 40) throw new Error('part larger than the bed'); }
    return out;
  }
  // Openings that go right through a part leave bare bed inside it: the window in the floor of the case and the window in the lid.
  // Small parts are printed in there. Boxes are in the host's own print coordinates (centred on its footprint), 3.5 mm in from the edge.
  function pockets() { const M = MC.M, cy = (M.inYf + M.inYb) / 2, f = M.floorWin, pb = MC.portBox(), e = 3.5;
    return [{ host: 'frame', box: [f[0] + e, f[1] + e - cy, f[2] - e, f[3] - e - cy] }, { host: 'lid', box: [pb[0] + e, pb[1] + e - cy, pb[2] - e, pb[3] - e - cy] }]; }

  // parts: the list from DBMachine.build(). opts: {bed: [w, h] in mm (default 256 x 256), border, gap, cache}
  // cache: a Map kept by the caller; parts that do not depend on the signature are laid out from it instead of being meshed again.
  function plates(parts, opts) {
    opts = opts || {}; const bed = opts.bed || [256, 256], border = opts.border === undefined ? 4 : opts.border, gap = opts.gap === undefined ? 2.5 : opts.gap, W = bed[0] - 2 * border, H = bed[1] - 2 * border;
    const list = MC.printParts(parts).filter((p) => !p.ghost), cache = opts.cache, meshes = list.map((p) => { if (!cache || p.custom) return orient(p); if (!cache.has(p.id)) cache.set(p.id, orient(p)); return cache.get(p.id); }), items = meshes.map((m) => ({ w: m.bbox[3] - m.bbox[0], h: m.bbox[4] - m.bbox[1] }));
    const pk = pockets().map((q) => ({ host: list.findIndex((p) => p.id === q.host), box: q.box })).filter((q) => q.host >= 0);
    let best = null;
    const keys = [(q) => Math.max(q.w, q.h), (q) => q.w * q.h, (q) => Math.min(q.w, q.h), (q) => q.w + q.h], pocketKeys = keys.concat([null]);
    const attempt = (key, pocketKey, blur) => {          // blur: per-item factors on the size the main order sorts by
      const usePockets = !!pocketKey, bySize = usePockets ? items.map((it, i) => i).sort((a, b) => pocketKey(items[b]) - pocketKey(items[a])) : [];
      const inPocket = new Map(), hosts = new Set(pk.map((q) => q.host)), size = items.map((it, i) => key(it) * (blur ? blur[i] : 1));
      if (usePockets) for (const q of pk) { let line = [{ x: 0, y: 0, w: q.box[2] - q.box[0] }]; for (const i of bySize) { if (hosts.has(i) || inPocket.has(i)) continue; const r = put(line, items[i], q.box[2] - q.box[0], q.box[3] - q.box[1], 2); if (r) { line = r.line; inPocket.set(i, { host: q.host, box: q.box, x: r.x, y: r.y, turned: r.turned }); } } }
      const rest = new Set(items.map((it, i) => i).filter((i) => !inPocket.has(i))), order = items.map((it, i) => i).sort((a, b) => size[b] - size[a] || b - a), main = pack(items, rest, W, H, gap, order);
      const n = Math.max(...[...main.values()].map((q) => q.plate)) + 1, score = n * 1000 + [...main.values()].filter((q) => q.plate === n - 1).length;
      if (!best || score < best.score) best = { score, main, inPocket, n };
    };
    for (const key of keys) for (const pocketKey of pocketKeys) attempt(key, pocketKey);
    // The parts fill nearly the whole bed, and where a skyline packer puts things depends on the order they come in. If the plain
    // orders need a second plate, try the same orders with the sizes blurred. The random sequence is fixed, so the same parts
    // always end up in the same places.
    let seed = 20261201; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, tries = opts.tries === undefined ? 600 : opts.tries;
    for (let t = 0; t < tries && best.n > 1; t++) attempt(keys[t % 4], pocketKeys[(t >> 2) % 5], items.map(() => 0.6 + 0.8 * rnd()));
    const groups = [...Array(best.n)].map(() => []), report = [], centre = new Map(), placed = [];
    const add = (i, plate, cx, cy, quarter, how) => { const pm = G.place(meshes[i], { rot: quarter * Math.PI / 2, x: cx, y: cy }); groups[plate].push(pm); placed.push({ id: list[i].id, custom: !!list[i].custom, plate, mesh: pm, cx, cy, quarter });
      report.push({ id: list[i].id, plate: plate + 1, size: [items[i].w, items[i].h, meshes[i].bbox[5]], hang: check(meshes[i]), open: meshes[i].open || 0, how: (WHY[list[i].id] || 'as it sits in the machine') + (how || '') }); };
    for (const [i, q] of best.main) { const w = q.turned ? items[i].h : items[i].w, h = q.turned ? items[i].w : items[i].h, cx = border + q.x + w / 2 - bed[0] / 2, cy = border + q.y + h / 2 - bed[1] / 2; centre.set(i, { cx, cy, quarter: q.turned ? 1 : 0, plate: q.plate }); add(i, q.plate, cx, cy, q.turned ? 1 : 0); }
    for (const [i, q] of best.inPocket) { const hc = centre.get(q.host), w = q.turned ? items[i].h : items[i].w, h = q.turned ? items[i].w : items[i].h, lx = q.box[0] + q.x + w / 2, ly = q.box[1] + q.y + h / 2;
      const rx = hc.quarter ? -ly : lx, ry = hc.quarter ? lx : ly; add(i, hc.plate, hc.cx + rx, hc.cy + ry, (q.turned ? 1 : 0) + hc.quarter, ', inside the window of ' + list[q.host].id); }
    return { bed, plates: groups.map((g) => MC.join(g)), report, placed };
  }
  return { orient, check, pack, plates, FLIP, LAY };
});
