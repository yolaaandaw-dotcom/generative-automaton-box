// parts.js - every printed part as a stack of slabs {reg, z0, z1}.
// Plan coordinates are local to the part's own pivot, z is the height in the assembled machine (desk = 0), so
// pose(state) only has to say where the pivot is and how far the part has turned.
// Ten parts never change (the "kit"); cam A, cam B and the lid are generated from the drawing.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'), require('./geom.js'));
  else root.DBParts = factory(root.DBCore, root.DBGeom);
})(typeof self !== 'undefined' ? self : this, function (C, G) {
  'use strict';
  const TAU = Math.PI * 2, RAD = Math.PI / 180;

  // Gear outline by generation: roll a rack tooth through the blank and remove everything it touches.
  // Gives the true root fillet and undercut, so small pinions mesh without interference. Tooth spaces sit at i*TAU/z.
  const gearCache = new Map();
  function gear(z, m, thin) {
    const key = z + '/' + m + '/' + thin; if (gearCache.has(key)) return gearCache.get(key);
    const r = z * m / 2, p = Math.PI * m, ta = Math.tan(20 * RAD), ha = 1.0 * m, hf = 1.25 * m, W = ha + 0.6 * m;
    const cutter = [[-(p / 4 - hf * ta), -hf], [p / 4 - hf * ta, -hf], [p / 4 + W * ta, W], [-(p / 4 + W * ta), W]];   // (along pitch line, outward)
    const cuts = [], steps = 72;
    for (let i = 0; i <= steps; i++) {
      const s = (i / steps - 0.5) * 3 * p, phi = s / r, cs = Math.cos(phi), sn = Math.sin(phi);
      cuts.push(G.region(cutter.map(([u, w]) => { const x = r + w, y = u - s; return [x * cs - y * sn, x * sn + y * cs]; })));
    }
    const space = G.unionAll(cuts), all = [];
    for (let i = 0; i < z; i++) all.push(G.transform(space, { rot: i * TAU / z }));
    const out = G.offset(G.diff(G.circle(0, 0, r + ha, z * 16), G.unionAll(all)), -thin);
    gearCache.set(key, out); return out;
  }

  const part = (id, file, zh, color, slabs, pose, extra) => Object.assign({ id, file, zh, color, slabs, pose, flip: false, custom: false, explode: 0 }, extra || {});
  const still = () => ({ x: 0, y: 0, rot: 0 });

  function dims(cfg, D) {
    const bore = cfg.penD / 2 + 0.3, tubeR = bore + cfg.tubeWall, ringHole = tubeR + 0.35;
    const dw = Math.abs(cfg.inYf - cfg.wall - cfg.O[1]);               // pivot -> outer face of the front wall
    return { bore, tubeR, ringHole, ringOut: ringHole + 3.5, footR: tubeR + 2.2,
      slotHalf: dw * Math.tan(cfg.swing * RAD) + cfg.armW / 2 / Math.cos(cfg.swing * RAD) + cfg.slotClear,
      slotTop: cfg.z.rockT + cfg.slotClear, hole: cfg.shaftR + cfg.fit + 0.1,
      zLinkA: D.zRockA + cfg.z.rockT, zLinkB: D.zRockB + cfg.z.rockT, zCrank: D.zTop + cfg.emboss + 0.8,
      beta0: ((cfg.pinionDeg + 180) + D.ratio * cfg.pinionDeg - 180 / cfg.zPin) * RAD };
  }

  function rockerRegs(cfg, D, mirror) {  // local frame: pivot at the origin, the rhombus side (pivot -> elbow) along +x
    const bend = [cfg.bendR * Math.cos(45 * RAD), cfg.bendR * Math.sin(45 * RAD)], E = [cfg.L, 0];
    const q = [cfg.rf * Math.cos(D.kapA), cfg.rf * Math.sin(D.kapA)];
    let body = G.unionAll([G.stroke([E, bend, [0, 0]], cfg.armW / 2), G.circle(0, 0, cfg.eyeR), G.circle(E[0], E[1], cfg.eyeR), G.stroke([[0, 0], q], 3.5), G.circle(q[0], q[1], 4.5)]);
    body = G.diff(body, G.union(G.circle(0, 0, cfg.postR + cfg.fit + 0.05), G.circle(E[0], E[1], cfg.jointR + cfg.fit)));
    let pin = G.circle(q[0], q[1], cfg.pinR);
    if (mirror) { body = G.transform(body, { mirror: true }); pin = G.transform(pin, { mirror: true }); }
    return { body, pin };
  }

  // ---------------------------------------------------------------- the kit (same for every drawing)
  function buildFixed(cfg) {
    const D = C.derive(cfg), d = dims(cfg, D), z = cfg.z, X = cfg.inX, Yf = cfg.inYf, Yb = cfg.inYb, w = cfg.wall, O = cfg.O, Pn = D.pinion, out = [];
    const outer = G.rrect(-X - w, Yf - w, X + w, Yb + w, 3), ring = G.diff(outer, G.rect(-X, Yf, X, Yb));
    const slot = G.rect(O[0] - d.slotHalf, Yf - w - 1, O[0] + d.slotHalf, Yf + 1), slotted = G.diff(ring, slot);
    const corners = [[-1, Yf, 1], [1, Yf, 1], [-1, Yb, -1], [1, Yb, -1]], sq = (c, a) => G.rect(Math.min(c[0] * X, c[0] * (X - a)), Math.min(c[1], c[1] + c[2] * a), Math.max(c[0] * X, c[0] * (X - a)), Math.max(c[1], c[1] + c[2] * a));
    const pegs = corners.map((c) => [c[0] * (X - cfg.pillar / 2), c[1] + c[2] * cfg.pillar / 2]);

    // 1 box: floor, walls with one slot per rocker, corner pillars (ledge for the mid plate, pegs for the lid), two posts
    const box = [
      { reg: outer, z0: 0, z1: z.floor / 2 }, { reg: G.diff(outer, G.circle(0, 0, d.hole)), z0: z.floor / 2, z1: z.floor },
      { reg: slotted, z0: D.zRockA, z1: D.zRockA + d.slotTop }, { reg: ring, z0: D.zRockA + d.slotTop, z1: D.zRockB },
      { reg: slotted, z0: D.zRockB, z1: D.zRockB + d.slotTop }, { reg: ring, z0: D.zRockB + d.slotTop, z1: D.zLid },
      { reg: G.circle(O[0], O[1], cfg.postR), z0: z.floor, z1: D.zCamA - 0.4 }, { reg: G.circle(Pn[0], Pn[1], 2.5), z0: z.floor, z1: z.floor + 5 },
    ];
    corners.forEach((c, i) => {
      box.push({ reg: sq(c, cfg.pillar + cfg.ledge), z0: z.floor, z1: D.zMid }, { reg: sq(c, cfg.pillar), z0: D.zMid, z1: D.zLid });
      box.push({ reg: G.circle(pegs[i][0], pegs[i][1], cfg.pegR), z0: D.zLid, z1: D.zTop - 0.4 });
    });
    out.push(part('box', '01_box', '盒体', '#b9bec6', box, still));

    // 2 mid plate: carries the upper rocker's post, steadies both shafts
    let mid = G.rect(-X + 0.4, Yf + 0.4, X - 0.4, Yb - 0.4);
    for (const c of corners) mid = G.diff(mid, sq(c, cfg.pillar + 0.5));
    mid = G.diff(mid, G.unionAll([G.circle(0, 0, d.hole), G.circle(Pn[0], Pn[1], d.hole), G.circle(-X + 16, Yb - 14, 7)]));
    out.push(part('mid', '02_mid_plate', '中隔板', '#cfd3d9', [{ reg: mid, z0: D.zMid, z1: D.zRockB }, { reg: G.circle(O[0], O[1], cfg.postR), z0: D.zRockB, z1: D.zCamB - 0.4 }], still, { explode: 3 }));

    // 3-4 rockers: follower pin up into the cam groove, dog-leg arm out through the slot
    const rA = rockerRegs(cfg, D, false), rB = rockerRegs(cfg, D, true);
    out.push(part('rockA', '03_rocker_A', '摆杆 A（下层）', '#d2691e', [{ reg: rA.body, z0: D.zRockA, z1: d.zLinkA }, { reg: rA.pin, z0: d.zLinkA, z1: d.zLinkA + D.pinLen }], (s) => ({ x: O[0], y: O[1], rot: s.thA }), { explode: 1 }));
    out.push(part('rockB', '04_rocker_B', '摆杆 B（上层）', '#1e8787', [{ reg: rB.body, z0: D.zRockB, z1: d.zLinkB }, { reg: rB.pin, z0: d.zLinkB, z1: d.zLinkB + D.pinLen }], (s) => ({ x: O[0], y: O[1], rot: s.thB }), { explode: 4 }));

    // 5-6 forearms: elbow at the local origin, pen ring at (L, 0)
    const ringEnd = G.diff(G.circle(cfg.L, 0, d.ringOut), G.circle(cfg.L, 0, d.ringHole));
    const link = G.diff(G.unionAll([G.stroke([[0, 0], [cfg.L, 0]], cfg.armW / 2), G.circle(0, 0, cfg.eyeR), G.circle(cfg.L, 0, d.ringOut)]), G.union(G.circle(0, 0, cfg.jointR + cfg.fit), G.circle(cfg.L, 0, d.ringHole)));
    out.push(part('linkA', '05_forearm_A', '前臂 A', '#e39a5f', [{ reg: link, z0: d.zLinkA, z1: d.zLinkA + cfg.linkT }], (s) => ({ x: s.EA[0], y: s.EA[1], rot: s.thB }), { explode: 1 }));
    out.push(part('linkB', '06_forearm_B', '前臂 B（带垫高环）', '#5fb0b0', [{ reg: link, z0: d.zLinkB, z1: d.zLinkB + cfg.linkT }, { reg: ringEnd, z0: d.zLinkA + cfg.linkT + 0.3, z1: d.zLinkB }], (s) => ({ x: s.EB[0], y: s.EB[1], rot: s.thA }), { flip: true, explode: 4 }));

    // 7 pen tube: stands on the paper and carries both forearm rings; the pen slides in it under its own weight
    const boreR = G.circle(0, 0, d.bore);
    out.push(part('tube', '07_pen_tube', '笔筒', '#6a4bbf', [
      { reg: G.diff(G.circle(0, 0, d.footR - 0.6), boreR), z0: 0, z1: 0.6 }, { reg: G.diff(G.circle(0, 0, d.footR), boreR), z0: 0.6, z1: d.zLinkA - 0.3 },
      { reg: G.diff(G.circle(0, 0, d.tubeR), boreR), z0: d.zLinkA - 0.3, z1: D.zTop }], (s) => ({ x: s.P[0], y: s.P[1], rot: 0 })));

    // 8 elbow pins (two of them), dropped in from above
    const pinSlabs = (top) => [{ reg: G.circle(0, 0, cfg.jointR), z0: top - cfg.linkT - cfg.z.rockT + 0.4, z1: top }, { reg: G.circle(0, 0, 4.5), z0: top, z1: top + 2 }];
    out.push(part('pinA', '08_elbow_pin_x2', '肘部销钉（打印 2 个）', '#8a929c', pinSlabs(d.zLinkA + cfg.linkT), (s) => ({ x: s.EA[0], y: s.EA[1], rot: 0 }), { flip: true, explode: 1 }));
    out.push(part('pinB', null, '肘部销钉', '#8a929c', pinSlabs(d.zLinkB + cfg.linkT), (s) => ({ x: s.EB[0], y: s.EB[1], rot: 0 }), { flip: true, explode: 4 }));

    // 9 pinion with the crank shaft, 10 crank
    const gp = gear(cfg.zPin, cfg.gearM, cfg.toothThin), spin = (s) => ({ x: Pn[0], y: Pn[1], rot: d.beta0 - D.ratio * s.phi });
    out.push(part('pinion', '09_pinion_shaft', '小齿轮 + 摇柄轴', '#8a929c', [
      { reg: G.diff(gp, G.circle(0, 0, 2.8)), z0: z.floor + 0.3, z1: D.zCamA }, { reg: gp, z0: D.zCamA, z1: D.zCamA1 },
      { reg: G.circle(0, 0, cfg.shaftR), z0: D.zCamA1, z1: d.zCrank - 0.5 }, { reg: G.dshape(0, 0, cfg.shaftR, cfg.dFlat), z0: d.zCrank - 0.5, z1: d.zCrank + 7.5 }], spin, { explode: 1.5 }));
    const crankR = 24, arm = G.diff(G.union(G.stroke([[0, 0], [crankR, 0]], 5), G.circle(0, 0, 7.5)), G.dshape(0, 0, cfg.shaftR + 0.15, cfg.dFlat));
    out.push(part('crank', '10_crank', '摇柄', '#3d4652', [{ reg: arm, z0: d.zCrank, z1: d.zCrank + 6 }, { reg: G.circle(crankR, 0, 4.5), z0: d.zCrank + 6, z1: d.zCrank + 24 }], spin, { explode: 7 }));
    return out;
  }

  // ---------------------------------------------------------------- the three parts made from the drawing
  function embossPath(cfg, sol) {      // the drawing on the lid: true size when it fits, otherwise scaled to the free area
    const [x0, y0, x1, y1] = cfg.embossBox, s = sol.size, k = Math.min(1, 0.96 * Math.min((x1 - x0) / s.w, (y1 - y0) / s.h));
    return { k, pts: sol.path.map((p) => [(x0 + x1) / 2 + k * (p[0] - (s.x0 + s.x1) / 2), (y0 + y1) / 2 + k * (p[1] - (s.y0 + s.y1) / 2)]) };
  }
  function buildCustom(sol) {
    const cfg = sol.cfg, D = sol.D, d = dims(cfg, D), X = cfg.inX, w = cfg.wall, Pn = D.pinion, out = [];
    const turn = (s) => ({ x: 0, y: 0, rot: s.phi }), bore = G.dshape(0, 0, cfg.shaftR + cfg.fit, cfg.dFlat);
    const grooveA = G.stroke(sol.camA, D.grooveHalf, true), grooveB = G.stroke(sol.camB, D.grooveHalf, true);
    // cam A: gear on the rim, groove on the underside, a foot that rides on the box floor, keyed bore
    const ga = gear(cfg.zCam, cfg.gearM, cfg.toothThin);
    out.push(part('camA', '11_cam_A', '凸轮 A（带齿）', '#f0b27a', [
      { reg: G.diff(G.circle(0, 0, cfg.hubR), bore), z0: D.zRockA, z1: D.zCamA }, { reg: G.diff(G.diff(ga, grooveA), bore), z0: D.zCamA, z1: D.zCamA + cfg.grooveDepth },
      { reg: G.diff(ga, bore), z0: D.zCamA + cfg.grooveDepth, z1: D.zCamA1 }], turn, { flip: true, custom: true, explode: 2, groove: grooveA }));
    // cam B: plain disc, groove on the underside, foot on the mid plate, and the keyed shaft that reaches down through cam A
    const disc = G.circle(0, 0, cfg.camR, 200);
    out.push(part('camB', '12_cam_B', '凸轮 B（带轴）', '#7cc7c7', [
      { reg: G.dshape(0, 0, cfg.shaftR, cfg.dFlat), z0: cfg.z.floor / 2 + 0.3, z1: D.zCamA1 + 0.4 }, { reg: G.circle(0, 0, cfg.shaftR), z0: D.zCamA1 + 0.4, z1: D.zRockB },
      { reg: G.circle(0, 0, cfg.hubR), z0: D.zRockB, z1: D.zCamB }, { reg: G.diff(disc, grooveB), z0: D.zCamB, z1: D.zCamB + cfg.grooveDepth },
      { reg: disc, z0: D.zCamB + cfg.grooveDepth, z1: D.zCamB1 }], turn, { flip: true, custom: true, explode: 5, groove: grooveB }));
    // lid: the drawing stands proud on top
    const outer = G.rrect(-X - w, cfg.inYf - w, X + w, cfg.inYb + w, 3), holes = [G.circle(Pn[0], Pn[1], d.hole)];
    for (const [sx, y, sy] of [[-1, cfg.inYf, 1], [1, cfg.inYf, 1], [-1, cfg.inYb, -1], [1, cfg.inYb, -1]]) holes.push(G.circle(sx * (X - cfg.pillar / 2), y + sy * cfg.pillar / 2, cfg.pegR + 0.25));
    const emb = embossPath(cfg, sol), plate = G.diff(outer, G.unionAll(holes));
    out.push(part('lid', '13_lid', '盒盖（带图案）', '#e4e6ea', [{ reg: plate, z0: D.zLid, z1: D.zTop }, { reg: G.inter(G.stroke(emb.pts, cfg.embossW / 2, true), G.offset(plate, -1.5)), z0: D.zTop, z1: D.zTop + cfg.emboss }],
      still, { custom: true, explode: 6, embossScale: emb.k }));
    return out;
  }

  // meshes are built on demand and cached on the part
  function mesh(p) { if (!p.mesh) p.mesh = G.solid(p.slabs); return p.mesh; }
  function outline(p) { if (!p.outline) p.outline = G.rings(G.unionAll(p.slabs.map((s) => s.reg))); return p.outline; }
  const printMesh = (p) => G.forPrint(mesh(p), p.flip);

  return { gear, dims, buildFixed, buildCustom, embossPath, mesh, outline, printMesh };
});
