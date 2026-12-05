// node tools/fit_check.js <dir with js/> [demo] [cam steps]
// A shake test for the model. For every part, at several points of the cycle:
//   1. does it run into another part (fine steps, so the crank and the idler gear are seen at many angles);
//   2. how far it can be pushed in each of the six directions before something stops it;
//   3. what it rests on, and whether its weight sits over that support;
//   4. whether it can be put in at all, in the order given in ORDER (straight down, onto what is already there).
// Slabs only: tilting is not modelled, nor is a spring's own movement. Drop and lift are found by letting every loose part sink (or, the box
// turned over, rise) until it lies on something that has itself come to rest.
const path = require('path'), fs = require('fs');
const dir = path.resolve(process.argv[2] || '.'), demo = process.argv[3] || 'flower', STEPS = +process.argv[4] || 360;
let linked = false; if (!fs.existsSync(dir + '/vendor')) { fs.symlinkSync(path.resolve(__dirname, '../vendor'), dir + '/vendor'); linked = true; }
process.on('exit', () => { if (linked) fs.unlinkSync(dir + '/vendor'); });
const G = require(dir + '/js/geom.js'), S = require(dir + '/js/sign.js'), MC = require(dir + '/js/machine.js'), TAU = Math.PI * 2;
const sol = MC.solve(S.demo(demo)), parts = MC.build(sol).filter((p) => !p.ghost), ids = parts.map((p) => p.id);
const pad = (s, n) => (s + ' '.repeat(n)).slice(0, n), f1 = (v) => (isFinite(v) ? v.toFixed(v < 10 ? 2 : 1) : 'free').padStart(5);
const statics = new Map();
function placeAll(st) {
  return parts.map((p) => {
    if (!p.moving && statics.has(p.id)) return statics.get(p.id);
    const t = p.pose(st), o = { id: p.id, p, slabs: p.slabs.concat(p.checkSlabs || []).map((s) => { const reg = p.moving ? G.transform(s.reg, t) : s.reg, bb = G.bounds(reg), up = s.still ? 0 : (t.lift || 0) + (t.tilt ? t.tilt[0] * (bb[0] + bb[2]) / 2 + t.tilt[1] * (bb[1] + bb[3]) / 2 + t.tilt[2] : 0); return { reg, z0: s.z0 + up, z1: s.z1 + up, bb, pid: p.id }; }) };
    if (!p.moving) statics.set(p.id, o); return o;
  });
}
const bbHit = (a, b, m) => !(a[0] - m > b[2] || b[0] - m > a[2] || a[1] - m > b[3] || b[1] - m > a[3]);
const zLap = (u, v) => Math.min(u.z1, v.z1) - Math.max(u.z0, v.z0);
const shift = (reg, dx, dy) => G.transform(reg, { x: dx, y: dy });
// pairs that touch on purpose and cannot be compared as slabs
const MESH = new Set(['gearCam / gearMid', 'gearMid / gearCrank']);                       // gear teeth, not phased
const FUSED = new Set(parts.filter((p) => p.fused).map((p) => [p.id, p.fused].sort((a, b) => ids.indexOf(a) - ids.indexOf(b)).join(' / ')));
const key = (a, b) => (ids.indexOf(a) < ids.indexOf(b) ? a + ' / ' + b : b + ' / ' + a);
const TOUCH = new Map((MC.touch || []).filter((q) => q[3] !== 'press').map(([a, b, why]) => [key(a, b), why]));   // clamped pins and the like, listed by the model
const skipPair = (a, b) => MESH.has(key(a, b)) || FUSED.has(key(a, b)) || TOUCH.has(key(a, b));
// parts that are one body once assembled: a spring printed with its rocker, a pin clamped in a forearm, the handle on the crank shaft
const groupOf = new Map(ids.map((id) => [id, id])), find = (a) => (groupOf.get(a) === a ? a : find(groupOf.get(a)));
for (const p of parts) if (p.fused) groupOf.set(find(p.id), find(p.fused));
for (const [a, b, , kind] of MC.touch || []) if ((kind === 'clamp' || kind === 'press') && ids.includes(a) && ids.includes(b)) groupOf.set(find(b), find(a));
const bodies = (P) => { const m = new Map(); for (const q of P) { const g = find(q.id); if (!m.has(g)) m.set(g, { id: g, ids: [], slabs: [] }); const b = m.get(g); b.ids.push(q.id); b.slabs.push(...q.slabs); } for (const b of m.values()) b.id = b.ids.join('+'); return [...m.values()]; };

// ------------------------------------------------------------------ 1. collisions
function collisions() {
  const worst = new Map();
  for (let s = 0; s < STEPS; s++) {
    const P = placeAll(S.stateAt(sol, s / STEPS * TAU));
    for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
      if (!P[i].p.moving && !P[j].p.moving && s > 0) continue;
      if (skipPair(P[i].id, P[j].id)) continue;
      let a = 0, zz = null;
      for (const u of P[i].slabs) for (const v of P[j].slabs) { if (zLap(u, v) < 0.05 || !bbHit(u.bb, v.bb, 0)) continue; const ar = G.area(G.inter(u.reg, v.reg)); if (ar > 0.01) { a += ar; zz = [Math.max(u.z0, v.z0), Math.min(u.z1, v.z1)]; } }
      const k = P[i].id + ' / ' + P[j].id, w = worst.get(k);
      if (a > 0.02 && (!w || a > w.a)) worst.set(k, { a, zz, deg: s / STEPS * 360 });
    }
  }
  console.log('\n1. Collisions (' + STEPS + ' cam positions = every ' + (360 / STEPS * 9).toFixed(1) + ' deg of the crank)');
  if (!worst.size) console.log('   none');
  for (const [k, w] of [...worst].sort((a, b) => b[1].a - a[1].a)) console.log('   HIT  ' + pad(k, 24) + ' ' + w.a.toFixed(2) + ' mm2 at z ' + w.zz[0].toFixed(1) + '..' + w.zz[1].toFixed(1) + ', cam at ' + w.deg.toFixed(1) + ' deg');
  return worst.size;
}

// ------------------------------------------------------------------ 2. play in six directions, 3. support
const hull = (pts) => { pts = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]); if (pts.length < 3) return pts; const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = [];
  for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  return lo.slice(0, -1).concat(up.slice(0, -1)); };
const outside = (h, c) => { if (h.length < 3) { if (!h.length) return Infinity; let d = Infinity; for (const p of h) d = Math.min(d, Math.hypot(p[0] - c[0], p[1] - c[1])); if (h.length === 2) { const [a, b] = h, t = Math.max(0, Math.min(1, ((c[0] - a[0]) * (b[0] - a[0]) + (c[1] - a[1]) * (b[1] - a[1])) / ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1))); d = Math.hypot(a[0] + t * (b[0] - a[0]) - c[0], a[1] + t * (b[1] - a[1]) - c[1]); } return d; }
  let worst = -Infinity; for (let i = 0; i < h.length; i++) { const a = h[i], b = h[(i + 1) % h.length], n = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; worst = Math.max(worst, ((b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1])) / n); } return worst; };   // > 0: that far outside
function centroid(A) { let sx = 0, sy = 0, sv = 0; for (const s of A.slabs) for (const ring of s.reg) { let a = 0, cx = 0, cy = 0; for (let i = 0; i < ring.length; i++) { const p = ring[i], q = ring[(i + 1) % ring.length], w = (p.X * q.Y - q.X * p.Y) / 1e6; a += w; cx += (p.X + q.X) / 1e3 * w; cy += (p.Y + q.Y) / 1e3 * w; } const v = (s.z1 - s.z0); sx += cx / 6 * v; sy += cy / 6 * v; sv += a / 2 * v; } return [sx / sv, sy / sv]; }
// Let everything loose sink until it lies on something that has itself come to rest (two parts that carry each other - a rocker and
// the pin that hangs in it - would otherwise each be reported as lying on the other). Returns, per body: how far it sank, what it
// lies on, whether its weight is over those contacts, and how far it can be lifted before the nearest thing above stops it.
function settle(P) {
  const pairs = P.map(() => []), fixed = P.findIndex((b) => b.id === 'frame'), d = new Float64Array(P.length), u = new Float64Array(P.length);
  for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) for (const s of P[i].slabs) for (const t of P[j].slabs) { if (!bbHit(s.bb, t.bb, 0)) continue; const reg = G.inter(s.reg, t.reg); if (G.area(reg) < 0.3) continue; pairs[i].push({ s, t, o: j, reg }); pairs[j].push({ s: t, t: s, o: i, reg }); }
  const zmin = P.map((b) => Math.min(...b.slabs.map((s) => s.z0)));
  for (let it = 0; it < 80; it++) { let moved = false;               // down: gravity
    for (let i = 0; i < P.length; i++) { if (i === fixed) continue; let g = zmin[i] - d[i];
      for (const q of pairs[i]) { const gap = (q.s.z0 - d[i]) - (q.t.z1 - d[q.o]); if (gap >= -0.05 && gap < g) g = gap; }
      if (g > 0.002) { d[i] += g; moved = true; } }
    if (!moved) break; }
  for (let it = 0; it < 80; it++) { let moved = false;               // up: the box turned over. 99 = nothing in the way
    for (let i = 0; i < P.length; i++) { if (i === fixed || u[i] >= 99) continue; let g = Infinity;
      for (const q of pairs[i]) { if (u[q.o] >= 99) continue; const gap = (q.t.z0 + u[q.o]) - (q.s.z1 + u[i]); if (gap >= -0.05 && gap < g) g = gap; }
      if (!isFinite(g)) { u[i] = 99; moved = true; } else if (g > 0.002) { u[i] += g; moved = true; } }
    if (!moved) break; }
  return P.map((A, i) => { const pts = [], ons = new Set(), unders = new Set();
    for (const q of pairs[i]) { const gap = (q.s.z0 - d[i]) - (q.t.z1 - d[q.o]); if (gap >= -0.05 && gap <= 0.03) { ons.add(P[q.o].id); for (const r of q.reg) for (const p of r) pts.push([p.X / 1e3, p.Y / 1e3]); }
      if (u[i] < 99 && u[q.o] < 99) { const above = (q.t.z0 + u[q.o]) - (q.s.z1 + u[i]); if (above >= -0.05 && above <= 0.03) unders.add(P[q.o].id); } }
    if (!ons.size && zmin[i] - d[i] < 0.01) ons.add('TABLE');
    return { drop: d[i], on: [...ons].join('+'), lift: u[i] >= 99 ? Infinity : u[i], under: [...unders].join('+'), tip: ons.has('TABLE') ? -1 : pts.length ? outside(hull(pts), centroid(A)) : Infinity }; });
}
function lateral(A, P, dx, dy, max) {
  const cand = []; for (const B of P) { if (B === A) continue; for (const s of A.slabs) for (const t of B.slabs) if (!skipPair(s.pid, t.pid) && zLap(s, t) >= 0.05 && bbHit(s.bb, t.bb, max)) cand.push([s, t, B.id]); }
  if (!cand.length) return { d: Infinity, by: '' };
  const lap = (d) => { let a = 0; for (const [s, t] of cand) a = Math.max(a, G.area(G.inter(shift(s.reg, dx * d, dy * d), t.reg))); return a; };
  const who = (d) => { let a = 0, by = ''; for (const [s, t, id] of cand) { const ar = G.area(G.inter(shift(s.reg, dx * d, dy * d), t.reg)); if (ar > a) { a = ar; by = id; } } return by; };
  const a0 = lap(0); for (let d = 0.05; d <= max + 1e-9; d += 0.05) if (lap(d) > a0 + 0.04) return { d: d - 0.05, by: who(d) };
  return { d: Infinity, by: '' };
}
function play(angles, HANG) {
  const rows = new Map(); HANG = HANG || new Map();
  for (const deg of angles) { const P = bodies(placeAll(S.stateAt(sol, deg / 360 * TAU)));
    const V = settle(P);
    for (let i = 0; i < P.length; i++) { const A = P[i]; if (A.id === 'frame') continue; const v = V[i], r = rows.get(A.id) || { drop: -1, lift: -1, x: 0, y: 0, tip: -Infinity, on: new Set(), under: new Set(), side: new Set(), at: {} };
      const lat = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => lateral(A, P, dx, dy, 3));
      const px = lat[0].d + lat[1].d, py = lat[2].d + lat[3].d;
      if (v.drop > r.drop) { r.drop = v.drop; r.at.drop = deg; r.dropOn = v.on; } if (v.lift > r.lift) { r.lift = v.lift; r.at.lift = deg; r.liftUnder = v.under; }
      if (px > r.x) { r.x = px; r.at.x = deg; } if (py > r.y) { r.y = py; r.at.y = deg; } if (v.tip > r.tip) { r.tip = v.tip; r.at.tip = deg; r.tipOn = v.on; }
      v.on.split('+').forEach((q) => r.on.add(q)); if (v.under) r.under.add(v.under); lat.forEach((q) => q.by && r.side.add(q.by)); rows.set(A.id, r); } }
  console.log('\n2. Play, worst of cam angles ' + angles.join(', ') + ' (mm; "free" = nothing within 3 mm sideways / nothing above)');
  console.log('   ' + pad('part', 17) + ' drops  onto' + ' '.repeat(24) + ' lifts  under' + ' '.repeat(12) + ' side x  side y   weight outside what it lies on');
  for (const [id, r] of rows) console.log('   ' + pad(id, 17) + f1(r.drop) + '  ' + pad(r.dropOn || '', 28) + f1(r.lift) + '  ' + pad(r.liftUnder || '-', 17) + f1(r.x) + '   ' + f1(r.y) + '   ' + (r.tip > 0.3 ? 'by ' + f1(r.tip).trim() + ' (on ' + r.tipOn + ')' + (id.split('+').some((q) => HANG.has(q)) ? ': ' + HANG.get(id.split('+').find((q) => HANG.has(q))) : '  NOTHING SAID TO HOLD IT LEVEL') : 'no') + '   | sideways: ' + [...r.side].join(','));
  return rows;
}

// ------------------------------------------------------------------ 4. can it be put together
// Each step lowers one group straight down onto what is already there. `first` lists parts joined to the group beforehand
// and how: 'up' = pushed in from below, 'down' = from above. A part is blocked by anything that would be in its way.
// A step marked `slide` is lowered beside its place and pushed in level (forearm B, between the two eyes of rocker B's fork).
function assembly(ORDER, FLEX) {
  const P = placeAll(S.stateAt(sol, 0)), by = new Map(P.map((q) => [q.id, q])), placed = [], seen = new Set(); let bad = 0;
  const blocked = (A, others, dirn) => { const out = new Map();     // dirn 'down': A comes from above; anything it overlaps in plan that is not wholly below it blocks
    for (const B of others) { if (skipPair(A.id, B.id)) continue; const hits = []; for (const s of A.slabs) for (const t of B.slabs) { if (!bbHit(s.bb, t.bb, 0)) continue; const inWay = dirn === 'down' ? t.z1 > s.z0 + 0.05 : t.z0 < s.z1 - 0.05; if (!inWay) continue; const r = G.inter(s.reg, t.reg); if (r.length) hits.push(r); } const a = hits.length ? G.area(G.unionAll(hits)) : 0; if (a > 0.05) out.set(B.id, a); }
    return out; };
  console.log('\n4. Putting it together');
  for (const step of ORDER) {
    const group = step.ids.map((id) => by.get(id)); step.ids.forEach((id) => seen.add(id));
    const notes = [];
    const flexOk = (k, a) => FLEX.has(k) && a <= FLEX.get(k)[1];
    for (const [id, into, dirn] of step.first || []) { const hit = blocked(by.get(id), into.map((q) => by.get(q)), dirn); for (const [b, a] of hit) { const ok = flexOk(key(id, b), a); if (!ok) bad++; notes.push((ok ? 'flex ' : 'BLOCKED ') + id + ' going ' + dirn + ' into ' + b + ' (' + a.toFixed(1) + ' mm2)' + (ok ? ': ' + FLEX.get(key(id, b))[0] : '')); } }
    if (step.slide) {          // lowered beside its place and pushed in level: look for a direction that is free all the way
      const A = group[0], moved = (dx, dy) => ({ id: A.id, slabs: A.slabs.map((q) => { const reg = shift(q.reg, dx, dy); return { reg, z0: q.z0, z1: q.z1, bb: G.bounds(reg) }; }) });
      const clash = (B) => { let a = 0; for (const o of placed) { if (skipPair(A.id, o.id)) continue; for (const u of B.slabs) for (const v of o.slabs) if (zLap(u, v) >= 0.05 && bbHit(u.bb, v.bb, 0)) a += G.area(G.inter(u.reg, v.reg)); } return a; };
      let found = null;
      for (const D of [10, 14, 18, 24]) { for (let deg = 0; deg < 360 && !found; deg += 15) { const ux = Math.cos(deg / 360 * TAU), uy = Math.sin(deg / 360 * TAU); if (blocked(moved(D * ux, D * uy), placed, 'down').size) continue;
        let free = true; for (let k = 0; k <= 20 && free; k++) if (clash(moved(D * ux * k / 20, D * uy * k / 20)) > 0.05) free = false; if (free) found = { D, deg }; } if (found) break; }
      if (found) { const a = (found.deg + 180) % 360, word = a < 23 || a > 337 ? 'towards the right (+x)' : a < 68 ? 'towards the back right' : a < 113 ? 'towards the back (+y)' : a < 158 ? 'towards the back left' : a < 203 ? 'towards the left (-x)' : a < 248 ? 'towards the front left' : a < 293 ? 'towards the front (-y)' : 'towards the front right';
        notes.push('slides in level: lowered ' + found.D + ' mm away, then pushed ' + word); }
      else { bad++; notes.push('BLOCKED ' + A.id + ': no direction to slide it in from'); }
    } else
    for (const A of group) { const hit = blocked(A, placed, 'down'); for (const [b, a] of hit) { const ok = flexOk(key(A.id, b), a); if (!ok) bad++; notes.push((ok ? 'flex ' : 'BLOCKED ') + A.id + ' by ' + b + ' (' + a.toFixed(1) + ' mm2)' + (ok ? ': ' + FLEX.get(key(A.id, b))[0] : '')); } }
    console.log('   ' + pad(step.ids.join(' + '), 44) + (notes.length ? notes.join('; ') : 'goes in') + (step.slide && !notes.some((q) => q.startsWith('BLOCKED')) ? '' : ''));
    placed.push(...group);
  }
  const missing = ids.filter((id) => !seen.has(id)); if (missing.length) { bad++; console.log('   NOT IN THE ORDER: ' + missing.join(', ')); }
  return bad;
}

module.exports = { parts, sol, placeAll, collisions, play, assembly, key, G, S, MC };
if (require.main === module) {
  console.log(dir + ', ' + demo + ', ' + parts.length + ' parts');
  const cfg = fs.existsSync(dir + '/js/assembly.js') ? require(dir + '/js/assembly.js') : null;
  collisions();
  // the table is taken with the pen on the paper (lifted, the pen parts hang on the track by design)
  const down = []; for (let d = 0; d < 360 && down.length < 9; d += 7) if (sol.lift[Math.round(d / 360 * sol.N) % sol.N] < 0.002 && (!down.length || d - down[down.length - 1] >= 28)) down.push(d);
  play(down, new Map((cfg && cfg.HANG) || []));
  if (cfg) assembly(cfg.ORDER, new Map(cfg.FLEX.map(([a, b, why, most]) => [key(a, b), [why, most]]))); else console.log('\n4. no js/assembly.js: order not checked');
}
