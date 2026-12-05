// machine.js (version 2) - the signing movement: three edge cams on one shaft, two rockers each printed in one piece with its
// flat spring, a middle plate between them; rhombus arm and pen inside the box, writing through the open floor at the front.
// Same kinematics as core.js / sign.js (only the configuration differs). World frame: cam shaft at the origin,
// pivot in front of it (y < 0), z up from the paper.
// Pen lift: at the elbow. Pin B is clamped in forearm B and slides up and down in the two eyes of rocker B's fork; its head lies
// on the lips of an arc track above the arms. The track is a lever on two bending necks (its eyes are pressed onto two stubs of
// the plate), and a ramp on rocker C, moved by cam C, raises its tab.
// A part that lies on another part is drawn lying on it, with all its play above it. tools/fit_check.js shakes the model:
// collisions, what each part rests on, how far it can move each way, and whether it can be put in (order in assembly.js).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'), require('./geom.js'), require('./sign.js'), require('./spring.js'), require('./parts.js'));
  else root.DBMachine = factory(root.DBCore, root.DBGeom, root.DBSign, root.DBSpring, root.DBParts);
})(typeof self !== 'undefined' ? self : this, function (C, G, S, SP, PT) {
  'use strict';
  const TAU = Math.PI * 2, RAD = Math.PI / 180;

  const M = {
    write: 35, L: 32, swing: 48, d: 18, rfRatio: 0.6467, beta: 68,
    // the three followers: a teardrop standing on each rocker. Only its tip (radius r) touches the cam, and a cam cannot hold
    // a bump sharper than the thing that rides on it, so the tip is thin; the round back (radius `back`, `len` behind the tip) is
    // there for strength. With the 5 mm round pin this replaced, the looping demo was drawn up to 1 mm off.
    nose: { r: 0.8, back: 2.5, len: 4.5 },
    shaftR: 3, dFlat: 1.0, fit: 0.25, postR: 2.3, jointR: 1.5, armW: 6, eyeR: 6.5, elbowR: 4.5,
    tubeR: 5, tubeBore: 3.95, ringOut: 7.8,
    // inYb: the cams reach 28.7 mm from the shaft now that the follower tip is thin (27.2 with the 5 mm pin), so the back wall stands 1 mm further out
    wall: 2.4, inX: 39, inYf: -88.9, inYb: 24, floorFront: -44,
    // the case: a plain soft-cornered box with its top edge rounded over; a rounded-rectangle window over the writing area and the signature cut straight into the lid
    cornerR: 14, accent: '#c8894a', body: '#27324a',
    topR: 4, sign: { w: 30, h: 10, above: 4.5, inset: 2, cut: 0.6, line: 0.45 }, port: { edge: 11, y1: -40, r: 12 },
    // (signature: small, just above the window, flush with its right edge; window: same margin from both sides and the front)
    // tray window = where the pen tube may go (the four demos use x -17..23, y -89..-57); the cap must reach past its edge
    win: [-23.5, -86.1, 29.5, -45], capR: 25,
    floorWin: [-34, -86.6, 31, -47.5, 10],   // opening in the floor over the paper: as large as the front of the box allows (the guide post stands to its right)
    // lid snaps: spring arms stand up just inside the walls and click into blind pockets under the lid. [wall, position along it]
    snap: { w: 6, t: 1.4, g: 1.4, barb: 0.6, len: 14, at: [['L', 1], ['R', 1], ['L', -56], ['B', -20]] },   // the two side ones stand clear of the spring eyes, which go down past them
    // cam C (pen lift): its two radii. A smaller step makes the ramp on rocker C steeper (now 34 deg) and the pen quicker off the paper;
    // larger radii put the nose further round the cam from the line pivot - shaft, where the cam can push it properly.
    liftPivot: [-32.5, -24], liftArm: 30.6, liftCamR: [17.5, 20],
    // how rocker C moves (see liftCurve): pressure angle allowed while cam C pushes it up; how close the nose may come to keeping pace
    // with the cam's edge (at 1 the flank of the cam would be a radial wall, beyond it a hook); share of the first gap (track.gap)
    // taken up over the last preDeg of a stroke; degrees of cam turn for coming down; smoothing (deg)
    liftLaw: { alpha: 40, pace: 0.9, pre: 0.7, preDeg: 3, fallDeg: 4.5, smooth: 0.4 },
    // which way rocker C's nose points, in degrees from its arm towards the cam. Cam C has steps, so it touches the tip anywhere from
    // 10 deg (coming down a step) to 129 (being pushed up one); the nose points at the middle of that and its back stays clear of both.
    liftNose: 70,
    // pen lift at the elbow: pin B has a head that runs in an arc track centred on the pivot. The track is a lever (see `lever`): an eye at each
    // end is pressed onto a post (the lift pillar, and post1 at the back, polar from the pivot) and stays there; next to each eye the strip is
    // thinned to a neck (`neck`: length, thickness) that bends. The ramp on rocker C raises the tab (`tab` mm from the pivot) by `lift`; pin B,
    // further from the line through the two necks, rises 1.2 - 1.9 times as much. The necks also push the track back down.
    track: { a0: -100, a1: 10, slot: 1.8, lip: 3.2, z: 39.2, t: 1.8, lift: 2.0, gap: 0.3, tab: 26.9, tabA: -114.2, post1: [44, 54], eye: [3.8, 3.6], neck: [6, 0.6], stub: 1.6 },   // tab, tabA: where the tab is (polar from the pivot): outside the arc, clear of rocker B's fork at the end of its swing and of the idler's large wheel
    // hooks that hold the middle plate down: spring arms standing on the floor just inside the side walls, a barb over the plate's top. [wall, position along it]
    plateHook: { w: 5, t: 1.3, g: 1.3, barb: 0.9, at: [['L', -14.5], ['R', -30], ['R', -2]] },   // all three on the straight part of the walls (a cut where a wall starts to curve leaves the mesh open)
    crankBoss: 4,   // a pedestal on the lid round the crank shaft: the lid alone (2.4 mm) is too short a bearing, the handle would rock
    // flat springs, one beside each rocker in the rocker's own layer (under the cam): a serpentine strip pulled out by a peg on a lug of the
    // rocker. t strip, gap between legs, legs x len, the peg `arm` from the pivot at `at` degrees from the rocker's arm, `link` from peg to
    // first leg, legs from y0 back; drawn half way through the swing (pitch). Hand calculation at 1.2 % strain, not checked further.
    flat: { t: 1.5, gap: 0.8, legs: 9, len: 24, b: 8, arm: 4.5, at: 225, link: 9.05, y0: -10.5, pitch: 3.18, anchor: [-34.4, 9.5] },
    spring: { t: 0.9, b: 8, turns: 3.6, hubR: 4.6, boreR: 2.6, hexAF: 7.8, bossH: 4.4, swing: 80, need: 5.4, ringGap: 3.4, teeth: 48, ringW: 1.8, toothH: 0.8, useTeeth: 9 },
    gearM: 1, zBig: 36, zSmall: 12, compound: [0, -24], crank: [17, -7],
    // heights (mm above the paper)
    z: { floor: 2.4, sprA: 3.4, rockA: 3.4, camA: 12.2, plate: 16.0, sprB: 21.0, rockB: 21.0, camB: 29.8, camC: 33.6, press: 39.0, gear1: 39.2, gear2: 43.8, lid: 48.4, top: 50.8, rockT: 4, camT: 3, linkT: 4, plateT: 2 },
  };
  const cfgOf = (m) => Object.assign({}, C.CFG, { L: m.L, swing: m.swing, O: [0, -m.d], rf: m.rfRatio * m.d, eta: [m.beta - m.swing, m.beta + m.swing], maxDraw: m.write,
    box: [m.win[0] + m.tubeR + 1, m.win[1] + m.tubeR + 1, m.win[2] - m.tubeR - 1, m.win[3] - m.tubeR - 1] });   // the pen tube has to stay inside the window in the floor
  const solve = (raw, m) => S.solve(raw, { cfg: cfgOf(m || M), maxSize: (m || M).write });
  // outline of a follower nose: centre of the tip at the origin, pointing along +x (at the cam). The flanks are the common
  // tangents of tip and back, so the tip stays round for 90 deg - asin((back - r) / len) either side of the axis (68 deg here;
  // the solver keeps the pressure angle, which is where on the tip the cam touches, under 50).
  function nosePts(m) {
    const ns = (m || M).nose, a0 = Math.PI / 2 - Math.asin((ns.back - ns.r) / ns.len), pts = [], n = 14;
    for (let k = 0; k <= n; k++) { const a = -a0 + 2 * a0 * k / n; pts.push([ns.r * Math.cos(a), ns.r * Math.sin(a)]); }
    for (let k = 0; k <= 2 * n; k++) { const a = a0 + (TAU - 2 * a0) * k / (2 * n); pts.push([-ns.len + ns.back * Math.cos(a), ns.back * Math.sin(a)]); }
    return pts;
  }

  // ---------------------------------------------------------------- pen lift: rocker C on cam C
  // Rocker C turns on the pillar at liftPivot; the nose at the end of its lower arm rides on cam C. u says how far it has turned:
  // 0 = pen resting on the paper, 1 = fully up. liftCamR are the radii of the cam itself, so the centre of the nose tip is that
  // far plus the tip radius from the shaft.
  function liftGeo(m) {
    m = m || M; const Cp = m.liftPivot, arm = m.liftArm, r = m.nose.r, dC = Math.hypot(Cp[0], Cp[1]), a0 = Math.atan2(-Cp[1], -Cp[0]);
    const angAt = (rho) => a0 - Math.acos((dC * dC + arm * arm - rho * rho) / (2 * dC * arm)), g0 = angAt(m.liftCamR[0] + r), dAng = angAt(m.liftCamR[1] + r) - g0;
    const ang = (u) => g0 + u * dAng, tip = (u) => { const g = ang(u); return [Cp[0] + arm * Math.cos(g), Cp[1] + arm * Math.sin(g)]; };
    // The fastest the rocker may be pushed up, in u per degree of cam turn. Two limits on k = arm * d(rocker angle)/d(cam angle) / rho:
    // the pressure angle (the rule of core.timing, |k| <= x tan(limit) + sign(k) c), and the nose must not travel round the shaft as
    // fast as the cam's edge does (|k c| <= pace), or the cam would need a hook to push it.
    const rate = (u, deg, pace) => { const g = ang(u), ex = Math.cos(g), ey = Math.sin(g), q = tip(u), rho = Math.hypot(q[0], q[1]), c = (ex * q[0] + ey * q[1]) / rho, x = Math.abs(q[0] * ey - q[1] * ex) / rho;
      return Math.max(1e-3, Math.min(x * Math.tan(deg * RAD) + Math.sign(dAng) * c, pace / Math.max(1e-6, Math.abs(c)))) * rho / (arm * Math.abs(dAng)) * RAD; };
    return { Cp, arm, r, g0, dAng, ang, tip, rate };
  }
  // How far rocker C has to be turned at each of the sol.N cam steps. The solver's own curve (sol.lift) takes the pen from the
  // paper to fully up within the 5 degrees the arm stands still at the end of a stroke. No cam can do that - in 5 degrees its edge
  // moves 1.5 mm past the follower - and a cam cut to that curve lifted the pen 12 degrees early and put it down late, so
  // half of a many-stroke signature was never written. Instead:
  //  - while the last few degrees of a stroke are written, take up most of the first of the two gaps (track.gap); nothing moves yet;
  //  - from the end of the stroke climb as fast as the pressure angle allows: the pen leaves the paper well within the pause and
  //    goes on rising while the arm travels to the next stroke;
  //  - come down during the pause before the next stroke, landing before the arm starts to move.
  // The track as a lever. Its two eyes sit fast on the lift pillar (H0) and on the post at the back (H1); it turns about the line through the
  // middles of the two necks beside them. The ramp lifts its tab W. ratio(th): rise of pin B's head over rise of the tab when elbow B stands
  // at angle th. plane(rise) = [a, b, c]: a point (x, y) of the track is raised by a x + b y + c when the tab is raised by `rise`.
  // ends: for each eye, the post H, the unit vector u along the strip that leaves it, and the middle of its neck.
  function lever(m) {
    m = m || M; const T = m.track, O = [0, -m.d], pol = (r, deg) => [O[0] + r * Math.cos(deg * RAD), O[1] + r * Math.sin(deg * RAD)];
    const H0 = m.liftPivot, H1 = pol(T.post1[0], T.post1[1]), W = pol(T.tab, T.tabA), A1 = pol(m.L + T.slot + T.lip - 1, T.a1 - 2);
    const end = (H, to, eyeR) => { const dd = Math.hypot(to[0] - H[0], to[1] - H[1]), u = [(to[0] - H[0]) / dd, (to[1] - H[1]) / dd]; return { H, u, eyeR, to, c: [H[0] + (eyeR + T.neck[0] / 2) * u[0], H[1] + (eyeR + T.neck[0] / 2) * u[1]] }; };
    const ends = [end(H0, W, T.eye[0]), end(H1, A1, T.eye[1])], N0 = ends[0].c, N1 = ends[1].c;
    const len = Math.hypot(N1[0] - N0[0], N1[1] - N0[1]), n = [(N1[1] - N0[1]) / len, -(N1[0] - N0[0]) / len], c = n[0] * N0[0] + n[1] * N0[1];
    const dist = (p) => n[0] * p[0] + n[1] * p[1] - c, dW = dist(W);
    const ratio = (th) => dist([O[0] + m.L * Math.cos(th), O[1] + m.L * Math.sin(th)]) / dW, cfg = cfgOf(m); let rMin = Infinity, rMax = 0;
    for (let a = cfg.thB0 - m.swing; a <= cfg.thB0 + m.swing; a += 2) { const r = ratio(a * RAD); rMin = Math.min(rMin, r); rMax = Math.max(rMax, r); }
    return { H0, H1, W, A1, ends, dW, n, c, dist, ratio, rMin, rMax, plane: (rise) => [n[0] * rise / dW, n[1] * rise / dW, -c * rise / dW] };
  }
  function liftCurve(sol, m) {
    m = m || M; const N = sol.N, step = 360 / N, T = m.track, L = m.liftLaw, lg = liftGeo(m), down = Array.from(sol.lift, (v) => v < 0.002), U = new Float64Array(N);
    if (!down.includes(true) || !down.includes(false)) return U;
    const uPre = L.pre * T.gap / (T.lift * lever(m).rMax), until = new Float64Array(N), toEnd = new Float64Array(N), rise = new Float64Array(N);
    for (let k = 2 * N - 1, nd = -1, nu = -1; k >= 0; k--) { const i = k % N; if (down[i]) nd = k; else nu = k; if (nd >= 0) until[i] = (nd - k) * step; if (nu >= 0) toEnd[i] = (nu - k) * step; }
    for (let k = 0, u = uPre; k < 2 * N; k++) { const i = k % N; if (down[i]) u = uPre; else { u = Math.min(1, u + lg.rate(u, L.alpha, L.pace) * step); rise[i] = u; } }
    for (let i = 0; i < N; i++) {
      if (down[i]) { const t = 1 - toEnd[i] / L.preDeg; U[i] = t > 0 ? uPre * t * t * (3 - 2 * t) : 0; }
      else U[i] = Math.min(rise[i], until[i] / L.fallDeg);
    }
    return Float64Array.from(C.smooth1(Array.from(U), L.smooth / step));
  }
  // path of the centre of rocker C's nose tip as cam C sees it (what camA / camB are for the other two)
  function liftPitch(sol, m, U) {
    m = m || M; U = U || liftCurve(sol, m); const lg = liftGeo(m), N = sol.N, pts = [];
    for (let q = 0; q < N; q++) { const p = lg.tip(U[q]), a = -q * TAU / N, cs = Math.cos(a), sn = Math.sin(a); pts.push([p[0] * cs - p[1] * sn, p[0] * sn + p[1] * cs]); }
    return pts;
  }
  // u at a state from sign.stateAt; a bare pose with only .lift set (0..1) is taken as u itself
  // how far the pen is above the paper at cam step q (negative: still on it, the two gaps not yet taken up)
  const penLift = (sol, U, q, m) => { m = m || M; const T = m.track; return T.lift * U[q] * lever(m).ratio(S.stateAt(sol, q / sol.N * TAU).thB) - 2 * T.gap; };
  const liftAt = (sol, U, s) => { if (s.index == null) return s.lift || 0; const N = sol.N, f = ((s.index % N) + N) % N, i = Math.floor(f) % N, g = f - Math.floor(f); return U[i] * (1 - g) + U[(i + 1) % N] * g; };

  const part = (id, zh, color, slabs, pose, extra) => Object.assign({ id, file: id, zh, color, slabs, pose: pose || (() => ({ x: 0, y: 0, rot: 0 })), moving: !!pose, custom: false, explode: 0 }, extra || {});
  const at = (reg, x, y) => G.transform(reg, { x, y });
  // Rounded rectangle whose corners join the straight sides with G4 continuity: each corner is a degree-9 Bezier with five
  // control points on either side lying on the straight edge, so position, tangent, curvature and its next two derivatives
  // all match the line where they meet. r is the radius of the circular corner with the same apex; the blend starts 1.42 r out.
  const BIN9 = [1, 9, 36, 84, 126, 126, 84, 36, 9, 1], G4D = [1, 0.82, 0.64, 0.46, 0.28];
  function g4rect(x0, y0, x1, y1, r, n) {
    const e = Math.min(1.42 * r, (x1 - x0) / 2, (y1 - y0) / 2), pts = []; n = n || 28;
    // corners counter-clockwise: [corner point, direction back along the incoming edge, direction along the outgoing edge]
    for (const [cx, cy, ax, ay, bx, by] of [[x1, y0, -1, 0, 0, 1], [x1, y1, 0, -1, -1, 0], [x0, y1, 1, 0, 0, -1], [x0, y0, 0, 1, 1, 0]]) {
      const P = []; for (let i = 0; i < 5; i++) P.push([cx + ax * e * G4D[i], cy + ay * e * G4D[i]]); for (let i = 4; i >= 0; i--) P.push([cx + bx * e * G4D[i], cy + by * e * G4D[i]]);
      for (let k = 0; k <= n; k++) { const t = k / n; let x = 0, y = 0; for (let i = 0; i < 10; i++) { const b = BIN9[i] * Math.pow(t, i) * Math.pow(1 - t, 9 - i); x += b * P[i][0]; y += b * P[i][1]; } pts.push([x, y]); }
    }
    return G.region(pts);
  }

  function build(sol, m) {
    m = m || M; const cfg = sol.cfg, D = sol.D, z = m.z, O = cfg.O, out = [];
    const hole = (r) => r + m.fit, shaftHole = G.circle(0, 0, hole(m.shaftR)), dBore = G.dshape(0, 0, m.shaftR + 0.15, m.dFlat);
    const T = m.track, lv = lever(m), zPt = z.plate + z.plateT;   // zPt: top of the middle plate
    const band = (cx, cy, r0, r1, a0, a1) => { const pts = [], n = Math.max(2, Math.ceil(Math.abs(a1 - a0) / (2 * RAD))); for (let k = 0; k <= n; k++) { const a = a0 + (a1 - a0) * k / n; pts.push([cx + r1 * Math.cos(a), cy + r1 * Math.sin(a)]); } for (let k = n; k >= 0; k--) { const a = a0 + (a1 - a0) * k / n; pts.push([cx + r0 * Math.cos(a), cy + r0 * Math.sin(a)]); } return G.region(pts); };
    // Heights: a part that lies on another is drawn lying on it, with all its play above. (Drawn floating in the middle of its play, the
    // parts stacked on it end up lower than the drawing says, and the gaps the pen lift counts on are not the ones in the drawing.)
    // Rails. A rocker is a long arm on a short post, so its far end would hang: a low arc under each arm (19 mm from the pivot, where it is
    // always over the floor / the plate) carries it. Two straight rails under each flat spring do the same for the spring.
    const armRail = (th0) => band(O[0], O[1], 17.5, 20.5, (th0 - m.swing - 8) * RAD, (th0 + m.swing + 8) * RAD);
    const sprRails = G.union(G.rect(-33.5, -5.75, -9, -4.25), G.rect(-33.5, 5.2, -9, 6.6));
    // ---- frame: walls all round, floor only under the movement (the front is open to the paper), posts, barrel guides
    const X = m.inX, w = m.wall, outer = g4rect(-X - w, m.inYf - w, X + w, m.inYb + w, m.cornerR + w), inner = g4rect(-X, m.inYf, X, m.inYb, m.cornerR);
    // flat spring: world outline for rocker A's side (B is its mirror image, x -> -x). Drawn half way through the rocker's swing.
    // legs(pitch, anchor): the strip with its legs `pitch` apart and its eye at `anchor`. In the machine it is stretched (drawn half way through
    // the swing, eye on its post); it is printed slack, legs t + gap apart, and pulled onto the post when the machine is put together.
    const F = m.flat, flatLug = [O[0], O[1] + F.arm], legsReg = (pitch, anchor) => { const x1 = flatLug[0] - F.link, yb = F.y0, yt = yb + F.len, line = [[x1, yb]];
      for (let k = 0; k < F.legs; k++) { const x = x1 - k * pitch; line.push(k % 2 ? [x, yt] : [x, yb], k % 2 ? [x, yb] : [x, yt]); } line.push(anchor);
      return G.diff(G.union(G.stroke(line, F.t / 2), G.circle(anchor[0], anchor[1], 2.8)), G.circle(anchor[0], anchor[1], 1.95)); };
    const slackX = flatLug[0] - F.link - (F.legs - 1) * (F.t + F.gap), flatLegs = legsReg(F.pitch, F.anchor), flatSlack = legsReg(F.t + F.gap, [slackX + F.anchor[0] - (flatLug[0] - F.link - (F.legs - 1) * F.pitch), F.anchor[1]]);
    const flatLink = G.diff(G.union(G.stroke([flatLug, [flatLug[0] - F.link, F.y0]], F.t / 2), G.circle(flatLug[0], flatLug[1], 2.8)), G.circle(O[0], O[1], m.postR + m.fit + 0.3));   // solid: spring and rocker are printed as one piece (see printParts)
    const flipX = (reg) => G.transform(reg, { mirror: true, rot: Math.PI }), anchorA = G.circle(F.anchor[0], F.anchor[1], 1.5), collar = G.circle(O[0], O[1], 6);
    // The post a spring hooks over has a lip at the top, on the side the spring pulls the eye against, so the eye cannot ride up and off.
    // side: -1 for spring A (pulled towards +x, the lip is on the -x side), +1 for its mirror image B.
    const anchorPost = (side, z0, zr) => { const ay = F.anchor[1], cx = side < 0 ? F.anchor[0] : -F.anchor[0];
      return [{ reg: G.circle(cx, ay, 1.5), z0, z1: zr + F.b + 1.8 }, { reg: G.circle(cx + side * 0.35, ay, 1.5), z0: zr + F.b + 0.4, z1: zr + F.b + 1.0 }, { reg: G.circle(cx + side * 0.7, ay, 1.5), z0: zr + F.b + 1.0, z1: zr + F.b + 1.8 }]; };
    const fw = m.floorWin, penWin = g4rect(fw[0], fw[1], fw[2], fw[3], fw[4]);
    const shell = (reg, z0, z1) => ({ reg, z0, z1, shell: true });
    // corner blocks grow out of the walls and end in a pin each; the lid sits on them (plate and tray are notched round them)
    const gapC = m.cornerR * (Math.SQRT2 - 1), corners = [[-X, m.inYf, 1, 1], [X, m.inYf, -1, 1], [-X, m.inYb, 1, -1], [X, m.inYb, -1, -1]], blocks = G.unionAll(corners.map(([x, y]) => G.inter(G.offset(inner, 1), G.circle(x, y, gapC + 3.4)))), notch4 = G.unionAll(corners.map(([x, y]) => G.circle(x, y, gapC + 3.9)));
    const pinAt = (gapC + 1.9) / Math.SQRT2, pins = (r) => G.unionAll(corners.map(([x, y, sx, sy]) => G.circle(x + pinAt * sx, y + pinAt * sy, r)));
    // Rounded top edge, radius m.topR, as thin steps (a slicer cuts it into layers anyway). The curve runs through the lid and on
    // into the top of the walls. roundTop(z0, z1) lists the steps between two heights with the outline for each.
    const Rt4 = m.topR, insetAt = (dep) => dep >= Rt4 ? 0 : Rt4 - Math.sqrt(Rt4 * Rt4 - (Rt4 - dep) * (Rt4 - dep));
    const topCuts = [...Array(11)].map((_, k) => z.top - Rt4 * (1 - Math.sin(k * 9 * RAD)));                  // heights where the outline steps in
    const roundTop = (z0, z1, extra) => { const zs = [z0, z1, ...topCuts.filter((v) => v > z0 + 0.01 && v < z1 - 0.01), ...(extra || []).filter((v) => v > z0 + 0.01 && v < z1 - 0.01)].sort((a, b) => a - b), list = [];
      for (let k = 0; k + 1 < zs.length; k++) { const inset = insetAt(z.top - zs[k]); list.push({ z0: zs[k], z1: zs[k + 1], reg: inset > 0.02 ? G.offset(outer, -inset) : outer }); } return list; };
    // Lid snaps. u = distance in from the inner face of the wall. A stepped bracket (45 deg, prints without support) carries an arm
    // that stands free of the wall by sn.g and ends, inside the lid, in a barb facing the wall. The lid has a blind pocket for each:
    // narrow at the bottom, so its rim sits under the barb, wider above. The arm bends inward as the lid goes on; a firm pull opens it.
    const sn = m.snap, snAt = sn.at.map(([side, q]) => side === 'L' ? [-X, q, 1, 0] : side === 'R' ? [X, q, -1, 0] : side === 'F' ? [q, m.inYf, 0, 1] : [q, m.inYb, 0, -1]);
    const snBox = (u0, u1, hw) => G.unionAll(snAt.map(([x, y, nx, ny]) => G.region([[u0, -hw], [u1, -hw], [u1, hw], [u0, hw]].map(([u, v]) => [x + nx * u - ny * v, y + ny * u + nx * v]))));
    const snR = sn.g + sn.t, snZ = z.lid - sn.len, snSteps = 7, snap = [];
    for (let k = 0; k < snSteps; k++) snap.push(shell(snBox(-0.5, snR * (k + 1) / snSteps, sn.w / 2), snZ - snR + snR * k / snSteps, snZ - snR + snR * (k + 1) / snSteps));
    snap.push(shell(snBox(-0.5, snR, sn.w / 2), snZ, snZ + 1), shell(snBox(sn.g, snR, sn.w / 2), snZ + 1, z.lid + 0.75));
    for (const [f, a0, a1] of [[0.58, 0.75, 0.95], [1, 0.95, 1.15], [0.75, 1.15, 1.35], [0.5, 1.35, 1.5], [0.25, 1.5, 1.7]]) snap.push(shell(snBox(sn.g - sn.barb * f, snR, sn.w / 2), z.lid + a0, z.lid + a1));
    const zLip = z.lid + 0.65, zRoof = z.lid + 1.9, snCut = (z0) => z0 < zLip - 0.01 ? [snBox(sn.g - 0.15, snR + 0.8, sn.w / 2 + 0.3)] : z0 < zRoof - 0.01 ? [snBox(sn.g - sn.barb - 0.15, snR + 0.8, sn.w / 2 + 0.3)] : [];
    // the plate rests on a ledge along both side walls (not the back: cam A passes there), and two pegs on the ledge stop it sliding forward
    const ledgeBand = G.diff(inner, G.offset(inner, -1.6)), pegAt = [[-X + 1.6, m.floorFront + 6], [X - 1.6, m.floorFront + 6]], ledge0 = G.inter(inner, G.unionAll([G.inter(ledgeBand, G.rect(-X - 1, m.floorFront + 1, X + 1, m.inYb - 9))].concat(pegAt.map(([x, y]) => G.circle(x, y, 2.4)))));
    // The pegs are what places the plate (and on it rocker B's pivot), so their notches are a close fit, not the running fit of the joints:
    // 0.15 mm a side. The bottom 0.4 mm of each notch is wider, to find the peg and to leave room for a squashed first layer.
    const pegs = G.unionAll(pegAt.map(([x, y]) => G.circle(x, y, 1.2))), pegHole = (r) => G.unionAll(pegAt.map(([x, y]) => G.circle(x, y, r))), pegHoles = pegHole(1.2 + 0.15), pegLead = pegHole(1.2 + 0.45);
    // Plate hooks: an arm stands on the floor, free of the wall by hk.g so it can give; its barb sits over the top of the plate. The plate is
    // notched where an arm passes, and pushes the barbs aside (sloped on top) as it goes down. Under the barb a short 45 degree step, so it prints.
    const hk = m.plateHook, hkAt = hk.at.map(([side, q]) => side === 'L' ? [-X, q, 1, 0] : [X, q, -1, 0]), hkIn = hk.g + hk.t;
    const hkBox = (u0, u1, hw) => G.unionAll(hkAt.map(([x, y, nx, ny]) => G.region([[u0, -hw], [u1, -hw], [u1, hw], [u0, hw]].map(([u, v]) => [x + nx * u - ny * v, y + ny * u + nx * v]))));
    const hooks = [{ reg: hkBox(hk.g, hkIn, hk.w / 2), z0: z.floor, z1: zPt + 1.7 }];
    for (const [f, a0, a1] of [[0.5, 0.1, 0.35], [1, 0.35, 0.8], [0.67, 0.8, 1.1], [0.33, 1.1, 1.4]]) hooks.push({ reg: hkBox(hk.g, hkIn + hk.barb * f, hk.w / 2), z0: zPt + a0, z1: zPt + a1 });
    const hookGap = hkBox(-0.5, hkIn + 1.2, hk.w / 2 + 1), hookNotch = hkBox(-0.5, hkIn + 0.25, hk.w / 2 + 0.35);
    const ledge = G.diff(ledge0, hookGap);
    const frame = [shell(G.diff(outer, inner), 0, z.top - Rt4), ...roundTop(z.top - Rt4, z.lid).map((q) => shell(G.diff(q.reg, inner), q.z0, q.z1)),
      shell(blocks, z.floor, z.lid), shell(pins(1.3), z.lid, z.lid + 1.6), ...snap, shell(ledge, z.floor, z.plate), { reg: pegs, z0: z.plate, z1: z.plate + z.plateT },
      shell(G.diff(G.inter(inner, G.rect(-X - 1, m.inYf - 1, X + 1, m.floorFront)), penWin), 0, z.floor),
      { reg: G.inter(inner, G.rect(-X - 1, m.floorFront, X + 1, m.inYb + 1)), z0: 0, z1: 0.8 }, { reg: G.diff(G.inter(inner, G.rect(-X - 1, m.floorFront, X + 1, m.inYb + 1)), shaftHole), z0: 0.8, z1: z.floor },
      { reg: G.circle(O[0], O[1], m.postR), z0: z.floor, z1: z.camA - 0.4 }, { reg: collar, z0: z.floor, z1: z.rockA }, ...anchorPost(-1, z.floor, z.rockA), ...hooks,
      { reg: G.union(armRail(cfg.thA0), sprRails), z0: z.floor, z1: z.rockA }];
    out.push(part('frame', '外壳和底板', m.body, frame));
    // rocker C is long and turns on a short pin: a post under its ramp arm (two thirds of the way out, on the line pillar - tab) carries it, and with it the weight of the track
    const padD = 0.65 * Math.hypot(lv.W[0] - lv.H0[0], lv.W[1] - lv.H0[1]), padA = Math.atan2(lv.W[1] - lv.H0[1], lv.W[0] - lv.H0[0]), padC = [lv.H0[0] + padD * Math.cos(padA), lv.H0[1] + padD * Math.sin(padA)];
    const plate = G.diff(G.inter(G.rect(-X + 0.3, m.floorFront, X - 0.3, m.inYb - 0.3), G.offset(inner, -0.3)), G.unionAll([shaftHole, notch4, pegHoles, hookNotch, snBox(-0.5, snR + 0.35, sn.w / 2 + 0.35)]));   // notched for its own hooks and for the lid's snap arms, which it has to pass on the way down
    // on the plate: pivot post and collar for rocker B, the post spring B hooks over, the pillar rocker C turns on, and the post at the back.
    // Pillar and post each end in a shoulder with a short stub: an eye of the track is pressed onto the stub, down to the shoulder. On the
    // pillar the shoulder stands 0.2 mm above rocker C's hub, so the track cannot pinch the rocker.
    const zArm = z.camC + 1.6, pivR = 2.4;
    out.push(part('plate', '中隔板', '#cfd3d9', [{ reg: G.diff(plate, pegLead), z0: z.plate, z1: z.plate + 0.4 }, { reg: plate, z0: z.plate + 0.4, z1: zPt }, { reg: G.circle(O[0], O[1], m.postR), z0: zPt, z1: z.camB - 0.4 },
      { reg: collar, z0: zPt, z1: z.rockB }, ...anchorPost(1, zPt, z.rockB),
      { reg: G.circle(lv.H0[0], lv.H0[1], 3.4), z0: zPt, z1: z.camC }, { reg: G.circle(lv.H0[0], lv.H0[1], pivR), z0: z.camC, z1: T.z }, { reg: G.circle(lv.H0[0], lv.H0[1], T.stub), z0: T.z, z1: T.z + T.t - 0.3 },
      { reg: G.circle(lv.H1[0], lv.H1[1], 2.6), z0: zPt, z1: T.z }, { reg: G.circle(lv.H1[0], lv.H1[1], T.stub), z0: T.z, z1: T.z + T.t - 0.3 },
      { reg: G.circle(padC[0], padC[1], 2.5), z0: zPt, z1: zArm }, { reg: G.union(armRail(cfg.thB0), flipX(sprRails)), z0: zPt, z1: z.rockB }], null, { explode: 3 }));
    // lid, flat underneath so it prints as it sits. The signature is cut 0.6 mm into its top face, between the crank and the window,
    // so the lid is one of the parts made for a signature.
    const sg = m.sign, ck0 = m.crank, holes = G.union(G.circle(0, 0, hole(m.shaftR)), G.circle(ck0[0], ck0[1], hole(m.shaftR))), pt = m.port, portBox = [-X - w + pt.edge, m.inYf - w + pt.edge, X + w - pt.edge, pt.y1], peep = g4rect(portBox[0], portBox[1], portBox[2], portBox[3], pt.r);
    const spl = signPlace(sol, m), ink = G.unionAll(sol.strokes.map((st) => G.stroke(st.map((q) => [spl.ox + q[0] * spl.k, spl.oy + q[1] * spl.k]), sg.line)));
    const zPin = z.lid + 1.8, zCut = z.top - sg.cut;
    const crankHole = G.circle(ck0[0], ck0[1], m.shaftR + 0.2);
    out.push(part('lid', '盖板（刻着签名）', m.body, roundTop(z.lid, z.top, [zPin, zCut, zLip, zRoof]).map((q) => ({ reg: G.diff(q.reg, G.unionAll([crankHole, peep].concat(snCut(q.z0), q.z0 < zPin - 0.01 ? [pins(1.3 + m.fit), G.circle(0, 0, hole(m.shaftR)), G.circle(m.compound[0], m.compound[1], m.shaftR + 0.3)] : [], q.z0 > zCut - 0.01 ? [ink] : []))), z0: q.z0, z1: q.z1 }))
      .concat([{ reg: G.diff(G.circle(ck0[0], ck0[1], 6.5), crankHole), z0: z.top, z1: z.top + m.crankBoss }]), null, { explode: 8, lid: true, custom: true }));
    out.push(part('lidInk', '刻线的颜色（只用于显示）', '#161c2b', [{ reg: ink, z0: zCut, z1: zCut + 0.06 }], null, { explode: 8, lid: true, custom: true, ghost: true }));

    // ---- cam shaft (D section) and the three cams. A and B: the path of the follower tip's centre moved inward by the tip radius
    out.push(part('shaft', '凸轮轴', '#8a929c', [{ reg: G.dshape(0, 0, m.shaftR, m.dFlat), z0: 0.8, z1: z.lid + 1.3 }], (s) => ({ x: 0, y: 0, rot: s.phi }), { explode: 0 }));
    const edge = (pts) => G.diff(G.offset(G.region(pts), -(m.nose.r + 0.03)), dBore), spin = (s) => ({ x: 0, y: 0, rot: s.phi });
    const hub = G.diff(G.circle(0, 0, 4), dBore);   // a sleeve round the shaft: every part on the shaft carries one down to whatever is under it
    out.push(part('camA', '凸轮 A', '#d2691e', [{ reg: hub, z0: z.floor, z1: z.camA }, { reg: edge(sol.camA), z0: z.camA, z1: z.plate - 0.3 }], spin, { custom: true, explode: 2 }));   // thicker than the other cams: nothing but the plate, 0.3 mm above it, keeps cam A down
    out.push(part('camB', '凸轮 B', '#1e8787', [{ reg: hub, z0: zPt, z1: z.camB }, { reg: edge(sol.camB), z0: z.camB, z1: z.camB + z.camT }], spin, { custom: true, explode: 5 }));
    // pen lift. Rocker C turns on a pillar at the left; the nose of its lower arm rides on cam C, its upper arm raises the track.
    // Cam C is cut like the other two: the path the nose tip has to take (liftPitch), moved inward by the tip radius.
    const lg = liftGeo(m), liftU = liftCurve(sol, m), uAt = (s) => liftAt(sol, liftU, s), Cp = lg.Cp, g0 = lg.g0, dAng = lg.dAng;
    // under cam C a round flange, wider than the cam, lying on cam B: the nose of rocker C slides on it, so the long rocker cannot droop
    // off the cam, and it is the roof over rocker B's nose (which ends 0.3 mm below it)
    out.push(part('camC', '凸轮 C（抬笔）', '#6a4bbf', [{ reg: edge(liftPitch(sol, m, liftU)), z0: z.camC, z1: z.camC + z.camT }, { reg: G.diff(G.circle(0, 0, m.liftCamR[1] + 2, 72), dBore), z0: z.camB + z.camT, z1: z.camC }], spin, { custom: true, explode: 6 }));
    // Rocker C: lower arm with the nose on cam C; upper arm (above the pen and forearms) ends in a ramp under a tab of the track.
    // The ramp is drawn as steps; as the rocker turns, the tab rides up it and the whole track rises on its two guide posts.
    const qL = [m.liftArm, 0], camSide = dAng < 0 ? 1 : -1;   // which side of the arm the cam is on (+1: left of it, looking from the pivot)
    // tabUp: how far the ramp has raised the track's tab; the head of pin B, further along the lever, rises ratio(thB) times that
    const tabUp = (s) => T.lift * uAt(s), pinUp = (s) => tabUp(s) * (s.thB == null ? 1 : lv.ratio(s.thB)), armUp = (s) => Math.max(0, pinUp(s) - T.gap), penUp = (s) => Math.max(0, armUp(s) - T.gap);
    const pol = (r, deg) => [O[0] + r * Math.cos(deg * RAD), O[1] + r * Math.sin(deg * RAD)];
    const Wn = lv.W, aW = Math.atan2(Wn[1] - Cp[1], Wn[0] - Cp[0]), rW = Math.hypot(Wn[0] - Cp[0], Wn[1] - Cp[1]), locAt = (u) => aW - (g0 + u * dAng), NS = 8;
    // One flat piece: both arms start at the same height. The nose arm is as thick as cam C; the ramp arm stands 1.6 mm higher
    // up (clear of the pen tube's collar when the pen is lifted) and runs on to the underside of the track.
    const zLow = z.camC, pivotHole = G.circle(0, 0, pivR + m.fit);   // the rocker lies on the pillar's shoulder, on the pad post and, at the nose, on cam C's flange
    // the arm runs to the back of the nose, so the nose stands clear of it on the cam's side
    const noseAng = camSide * m.liftNose * RAD, noseBack = [qL[0] - m.nose.len * Math.cos(noseAng), -m.nose.len * Math.sin(noseAng)];
    const rockLow = G.diff(G.unionAll([G.circle(0, 0, 4.8), G.stroke([[0, 0], noseBack], m.nose.back), G.transform(G.region(nosePts(m)), { rot: noseAng, x: qL[0], y: 0 })]), pivotHole);
    // The ramp is a real slope. The tab on the track is 2.2 mm round and rides on its leading edge, so the slope starts that far
    // ahead of the tab's centre; before and after it the top is level.
    const NG = 24, nose = Math.ceil(2.5 / Math.abs(rW * dAng / NG)), gridA = (j) => locAt(0) + (locAt(1) - locAt(0)) * j / NG, j0 = -12, j1 = NG + nose + 8, aArm = gridA((j0 + j1) / 2), rIn2 = rW - 2.6, rOut2 = rW + 2.6;
    const arcBand = (a, b) => { const pts = []; for (let j = a; j <= b; j++) pts.push([rOut2 * Math.cos(gridA(j)), rOut2 * Math.sin(gridA(j))]); for (let j = b; j >= a; j--) pts.push([rIn2 * Math.cos(gridA(j)), rIn2 * Math.sin(gridA(j))]); return G.region(pts); };
    const rampArm = G.diff(G.union(G.circle(0, 0, 6), G.stroke([[0, 0], [(rW - 1.2) * Math.cos(aArm), (rW - 1.2) * Math.sin(aArm)]], 2.4)), pivotHole), rampTop = arcBand(j0, j1);   // the arm runs to the middle of the band and ends well inside it (an edge of the arm a hair outside the band leaves the mesh open)
    const slope = (() => {               // closed wedge: level bottom sunk 0.3 mm into the arm, top rising from the arm's surface to the full lift
      const pos = [], idx = [], n = j1 - nose + 1, hAt = (j) => T.lift * Math.min(1, Math.max(0, (j - nose) / NG));
      for (let i = 0; i < n; i++) { const j = nose + i, c = Math.cos(gridA(j)), sn = Math.sin(gridA(j)), zt = T.z + hAt(j) + (i === 0 ? 0.02 : 0); pos.push(rIn2 * c, rIn2 * sn, T.z - 0.3, rOut2 * c, rOut2 * sn, T.z - 0.3, rIn2 * c, rIn2 * sn, zt, rOut2 * c, rOut2 * sn, zt); }
      const quad = (a, b, c, d) => idx.push(a, b, c, a, c, d);
      for (let i = 0; i + 1 < n; i++) { const a = 4 * i, b = 4 * (i + 1); quad(a, b, b + 1, a + 1); quad(a + 2, a + 3, b + 3, b + 2); quad(a, a + 2, b + 2, b); quad(a + 1, b + 1, b + 3, a + 3); }
      quad(0, 1, 3, 2); const e = 4 * (n - 1); quad(e, e + 2, e + 3, e + 1);
      let mesh = G.place({ pos: new Float32Array(pos), idx: new Uint32Array(idx), open: 0 }, {});
      if (mesh.volume < 0) { for (let t = 0; t < idx.length; t += 3) { const q = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = q; } mesh = G.place({ pos: new Float32Array(pos), idx: new Uint32Array(idx), open: 0 }, {}); }
      return mesh; })();
    // the slope again as five steps, for the checks only (a slab test cannot see a mesh)
    const stepOf = (k) => { const pts = []; for (let j = nose + Math.round(NG * k / 5); j <= j1; j++) pts.push([rOut2 * Math.cos(gridA(j)), rOut2 * Math.sin(gridA(j))]); for (let j = j1; j >= nose + Math.round(NG * k / 5); j--) pts.push([rIn2 * Math.cos(gridA(j)), rIn2 * Math.sin(gridA(j))]); return G.region(pts); };
    const slopeSteps = [1, 2, 3, 4, 5].map((k) => ({ reg: stepOf(k), z0: T.z + T.lift * (k - 1) / 5, z1: T.z + T.lift * k / 5 }));
    // the nose arm ends 0.3 mm below cam C's top (the idler's bracket lies on the cam and must not touch it); hub and ramp arm end 0.3 mm
    // under the track, and only the band the tab rides on comes up to it
    out.push(part('rockC', '抬笔摇臂（带斜坡）', '#6a4bbf', [{ reg: rockLow, z0: zLow, z1: z.camC + z.camT - 0.3 }, { reg: G.diff(G.circle(0, 0, 6), pivotHole), z0: zLow, z1: T.z - 0.3 }, { reg: rampArm, z0: zArm, z1: T.z - 0.3 }, { reg: rampTop, z0: zArm, z1: T.z }],
      (s) => ({ x: Cp[0], y: Cp[1], rot: lg.ang(uAt(s)) }), { explode: 6, extra: [slope], checkSlabs: slopeSteps }));
    // The track: two arc lips either side of a slot for pin B (the pin goes in from above, last). It is a lever with no loose hinge: an eye
    // at each end is pressed onto a stub (on the lift pillar, and on the post at the back) and stays put; beside each eye the strip is only
    // 0.6 mm thick for 6 mm, and bends there. The tab between them rides on rocker C's ramp, so the arc - further out - rises more than the
    // tab; let go, the necks bring it back down onto the ramp. A column over each eye ends just under the lid: should an eye work loose,
    // it cannot climb off its stub. `still` marks what does not move when the track tilts.
    const r36 = m.L, rIn = r36 - T.slot - T.lip, rOut = r36 + T.slot + T.lip, aMid = (T.a0 + T.a1) / 2;
    const slot = band(O[0], O[1], r36 - T.slot, r36 + T.slot, (T.a0 + 4) * RAD, (T.a1 - 4) * RAD), cut = (reg) => G.diff(reg, slot);
    const bar = (e, a, b, hw) => G.region([[a, -hw], [b, -hw], [b, hw], [a, hw]].map(([q, v]) => [e.H[0] + e.u[0] * q - e.u[1] * v, e.H[1] + e.u[1] * q + e.u[0] * v]));
    const dTo = (e) => Math.hypot(e.to[0] - e.H[0], e.to[1] - e.H[1]), stripW = [2.2, 2.6];
    // in pieces (one solid when meshed), so that the checks can raise each piece by what the lever gives it
    const trackSlabs = [cut(band(O[0], O[1], rIn, rOut, T.a0 * RAD, (aMid - 18) * RAD)), cut(band(O[0], O[1], rIn, rOut, (aMid - 18) * RAD, (aMid + 18) * RAD)), cut(band(O[0], O[1], rIn, rOut, (aMid + 18) * RAD, T.a1 * RAD)),
      cut(G.stroke([pol(rIn + 1, T.a0 + 2), Wn], 2.2)),
      ...lv.ends.map((e, k) => cut(G.union(bar(e, e.eyeR + T.neck[0], dTo(e), stripW[k]), G.circle(e.to[0], e.to[1], stripW[k]))))]
      .map((reg) => ({ reg, z0: T.z, z1: T.z + T.t }));
    lv.ends.forEach((e, k) => trackSlabs.push({ reg: cut(bar(e, e.eyeR - 1.5, e.eyeR + T.neck[0] + 1, stripW[k])), z0: T.z, z1: T.z + T.neck[1] },   // as wide as the strip and well into the eye: a step or a corner a fraction of a millimetre from another edge leaves the mesh open
      { reg: G.diff(G.circle(e.H[0], e.H[1], e.eyeR), G.circle(e.H[0], e.H[1], T.stub)), z0: T.z, z1: T.z + T.t, still: true },
      { reg: G.circle(e.H[0], e.H[1], 3), z0: T.z + T.t, z1: z.lid - 0.3, still: true }));
    out.push(part('track', '抬笔轨道', '#cfd3d9', trackSlabs, (s) => ({ x: 0, y: 0, rot: 0, tilt: lv.plane(tabUp(s)) }), { explode: 6.5 }));

    // ---- flat springs: A on the floor under rocker A, B (mirror image) on the plate. Drawn still; the real one stretches as the rocker turns.
    out.push(part('sprA', '平面弹簧 A', '#e0b040', [{ reg: flatLegs, z0: z.rockA, z1: z.rockA + F.b }, { reg: flatLink, z0: z.rockA, z1: z.rockA + z.rockT }], null, { explode: 0.5, spring: true, fused: 'rockA', printSlabs: [{ reg: flatSlack, z0: z.rockA, z1: z.rockA + F.b }, { reg: flatLink, z0: z.rockA, z1: z.rockA + z.rockT }] }));
    out.push(part('sprB', '平面弹簧 B', '#e0b040', [{ reg: flipX(flatLegs), z0: z.rockB, z1: z.rockB + F.b }, { reg: flipX(flatLink), z0: z.rockB, z1: z.rockB + z.rockT }], null, { explode: 3.5, spring: true, fused: 'rockB', printSlabs: [{ reg: flipX(flatSlack), z0: z.rockB, z1: z.rockB + F.b }, { reg: flipX(flatLink), z0: z.rockB, z1: z.rockB + z.rockT }] }));

    // ---- rockers: arm to the elbow, follower arm with the nose that rides on the cam (it points along the arc it swings on,
    // towards the shaft), hex eye that sits on the spring boss
    const hexHole = G.circle(0, 0, hole(m.postR)), lugP = [m.flat.arm * Math.cos(m.flat.at * RAD), m.flat.arm * Math.sin(m.flat.at * RAD)];   // the rocker turns on the post; a pin under its lug takes the spring
    const rocker = (mirror) => {
      const q = [cfg.rf * Math.cos(D.kapA), cfg.rf * Math.sin(D.kapA)], tip = G.transform(G.region(nosePts(m)), { rot: D.kapA + Math.PI / 2, x: q[0], y: q[1] });
      let body = G.diff(G.unionAll([G.stroke([[0, 0], [m.L, 0]], m.armW / 2), G.circle(0, 0, m.eyeR), G.circle(m.L, 0, m.elbowR), G.stroke([[0, 0], q], 2.6), G.circle(q[0], q[1], 3.4), G.offset(tip, 0.9)]), G.union(hexHole, G.circle(m.L, 0, hole(m.jointR))));
      let pin = tip, peg = G.circle(lugP[0], lugP[1], 1.5), lug = G.diff(G.union(G.stroke([[0, 0], lugP], 2.4), G.circle(lugP[0], lugP[1], 2.8)), G.circle(0, 0, hole(m.postR)));
      if (mirror) { body = G.transform(body, { mirror: true }); pin = G.transform(pin, { mirror: true }); peg = G.transform(peg, { mirror: true }); lug = G.transform(lug, { mirror: true }); }
      return { body, pin, peg, lug };
    };
    // hub: the eye carried on up the pivot post to just under the cam, so the rocker has 8 mm of post to turn on, not 4, and tilts half as much.
    // foot (rocker B, which stands 3 mm above the plate to leave room for the sliding pin): slides on the plate, always behind its front edge.
    const rA = rocker(false), rB = rocker(true), rockHub = G.diff(G.circle(0, 0, 4), hexHole);
    // pin A's head is let into the underside of rocker A, so nothing hangs below the arm that could catch on the edge of the paper window
    const headPocket = G.circle(m.L, 0, 3.05);
    out.push(part('rockA', '摇臂 A', '#d2691e', [{ reg: G.diff(rA.body, headPocket), z0: z.rockA, z1: z.rockA + 1.05 }, { reg: rA.body, z0: z.rockA + 1.05, z1: z.rockA + z.rockT }, { reg: rA.pin, z0: z.rockA + z.rockT, z1: z.camA + z.camT + 0.4 }, { reg: rA.lug, z0: z.rockA, z1: z.rockA + z.rockT }, { reg: rA.peg, z0: z.rockA, z1: z.rockA + 2.2 },
      { reg: rockHub, z0: z.rockA + z.rockT, z1: z.camA - 0.6 }], (s) => ({ x: O[0], y: O[1], rot: s.thA }), { explode: 1 }));
    // Rocker B's elbow is a fork: pin B slides up and down in the eye of the arm and in a second eye 12 mm above it, with forearm B between
    // the two. One eye 4 mm long let the pin lean about 7 degrees, and at the pen, 32 mm away, that is more than the whole lift.
    const zFork = [T.z - 5.7, T.z - 1.7], forkWeb = G.rect(m.L - 7.4, -2, m.L - 5.4, 2), forkEye = G.diff(G.union(G.circle(m.L, 0, 3.6), G.rect(m.L - 7.4, -2, m.L, 2)), G.circle(m.L, 0, m.jointR + 0.2));
    out.push(part('rockB', '摇臂 B', '#1e8787', [{ reg: rB.body, z0: z.rockB, z1: z.rockB + z.rockT }, { reg: rB.pin, z0: z.rockB + z.rockT, z1: z.camB + z.camT - 0.3 }, { reg: rB.lug, z0: z.rockB, z1: z.rockB + z.rockT }, { reg: rB.peg, z0: z.rockB, z1: z.rockB + 2.2 },
      { reg: rockHub, z0: z.rockB + z.rockT, z1: z.camB - 0.6 }, { reg: forkWeb, z0: z.rockB + z.rockT, z1: zFork[1] }, { reg: forkEye, z0: zFork[0], z1: zFork[1] }], (s) => ({ x: O[0], y: O[1], rot: s.thB }), { explode: 4 }));

    // ---- forearms (elbow at the local origin, pen ring at (L, 0)), elbow pins, pen tube
    // Both forearms clamp their elbow pin: the bore is 0.1 mm smaller than the pin and a slit runs from it to the outside of the eye, so the
    // eye springs open as the pin is pushed in and then grips it. The rocker turns on the pin between the pin's head (or foot) and the forearm.
    const grip = G.union(G.circle(0, 0, m.jointR - 0.05), G.rect(-m.elbowR - 1, -0.3, 0, 0.3));
    const fore = G.diff(G.unionAll([G.stroke([[0, 0], [m.L, 0]], m.armW / 2), G.circle(0, 0, m.elbowR), G.circle(m.L, 0, m.ringOut)]), G.union(grip, G.circle(m.L, 0, hole(m.tubeR))));
    const zfA = z.rockA + z.rockT, zfB = z.rockB + z.rockT;   // each forearm lies on its rocker
    out.push(part('foreA', '前臂 A', '#e39a5f', [{ reg: fore, z0: zfA, z1: zfA + z.linkT }], (s) => ({ x: s.EA[0], y: s.EA[1], rot: s.thB }), { explode: 1.5 }));
    out.push(part('foreB', '前臂 B', '#5fb0b0', [{ reg: fore, z0: zfB, z1: zfB + z.linkT }], (s) => ({ x: s.EB[0], y: s.EB[1], rot: s.thA, lift: armUp(s) }), { explode: 4.5 }));
    // pin A goes in from below, before rocker A is put on its post; its head ends flush with the underside of the rocker, 0.25 mm under the roof of its pocket
    out.push(part('pinA', '肘销 A', '#8a929c', [{ reg: G.circle(0, 0, 2.8), z0: z.rockA, z1: z.rockA + 0.8 }, { reg: G.circle(0, 0, m.jointR), z0: z.rockA + 0.8, z1: zfA + z.linkT }], (s) => ({ x: s.EA[0], y: s.EA[1], rot: 0 }), { explode: 1 }));
    // pin B is fixed in forearm B and slides up and down in rocker B's eye; its head sits just above the track lips
    out.push(part('pinB', '肘销 B（带头）', '#8a929c', [{ reg: G.circle(0, 0, m.jointR), z0: z.rockB - 2.0, z1: T.z + T.t + T.gap }, { reg: G.circle(0, 0, 3.4), z0: T.z + T.t + T.gap, z1: T.z + T.t + T.gap + 1.3 }], (s) => ({ x: s.EB[0], y: s.EB[1], rot: 0, lift: armUp(s) }), { explode: 4.6 }));
    const bore = G.circle(0, 0, m.tubeBore), zCol = zfB + z.linkT + T.gap;
    out.push(part('tube', '笔筒', '#6a4bbf', [{ reg: G.circle(0, 0, 1.2), z0: 0, z1: 2.5 }, { reg: G.circle(0, 0, m.tubeBore - 0.3), z0: 2.5, z1: 4 }, { reg: G.diff(G.circle(0, 0, m.tubeR), bore), z0: 4, z1: zCol },
      { reg: G.diff(G.circle(0, 0, 7), bore), z0: zCol, z1: zCol + 1.5 }], (s) => ({ x: s.P[0], y: s.P[1], rot: 0, lift: penUp(s) }), { explode: 4.7 }));

    // ---- gear train on top: crank pinion -> compound wheel -> cam gear, 3 x 3 = 9 crank turns per signature
    const big = PT.gear(m.zBig, m.gearM, 0.1), small = PT.gear(m.zSmall, m.gearM, 0.1), cp = m.compound, ck = m.crank, round = G.circle(0, 0, hole(m.shaftR));
    out.push(part('gearCam', '凸轮轴齿轮', '#8a929c', [{ reg: hub, z0: z.camC + z.camT, z1: z.gear1 }, { reg: G.diff(big, dBore), z0: z.gear1, z1: z.gear1 + 4 }], spin, { explode: 7, gear: true }));
    out.push(part('spacer', '轴顶的垫圈', '#cfd3d9', [{ reg: hub, z0: z.gear1 + 4, z1: z.lid - 0.5 }], spin, { explode: 7.6 }));   // keeps everything on the shaft from lifting (cams, gear and this lie on each other; all their play, 0.5 mm, is here)
    out.push(part('gearMid', '过桥齿轮', '#a7adb6', [{ reg: G.diff(small, round), z0: z.gear1, z1: z.gear2 }, { reg: G.diff(big, round), z0: z.gear2, z1: z.lid - 0.3 }],   // the large wheel runs up to 0.3 mm under the lid, which is what keeps the idler on its stud
      (s) => ({ x: cp[0], y: cp[1], rot: -3 * s.phi + Math.PI / m.zSmall }), { explode: 7.3, gear: true }));
    // crank: pinion, shaft, arm and knob in one piece (printed pinion down, with support under the arm)
    const hz = z.top + m.crankBoss, hl = 18, kr = 7.5, dome = (cx, cy, r, z0, z1, R) => { const list = [{ reg: G.circle(cx, cy, r, 64), z0, z1: z1 - R, soft: true }]; for (let k = 0; k < 8; k++) { const a0 = k * 11.25 * RAD, a1 = (k + 1) * 11.25 * RAD; list.push({ reg: G.circle(cx, cy, r - R * (1 - Math.cos(a0)), 64), z0: z1 - R + R * Math.sin(a0), z1: z1 - R + R * Math.sin(a1), soft: true }); } return list; };
    const armReg = G.unionAll([G.circle(0, 0, 6.5, 48), G.stroke([[0, 0], [hl, 0]], 5), G.circle(hl, 0, kr, 64)]);
    // The crank is two pieces, or it could not be put through the lid: pinion and shaft (flat on one side above the lid) go in from below,
    // the handle is pushed onto the shaft from above. A collar on the shaft runs against the underside of the lid, the handle sits on the
    // pedestal, so the lid is between them. The handle's hub is slit and its bore 0.12 mm small: it springs open and clamps the shaft.
    const crankPose = (s) => ({ x: ck[0], y: ck[1], rot: 9 * s.phi });
    out.push(part('gearCrank', '摇柄的小齿轮和轴', m.accent, [{ reg: small, z0: z.gear2, z1: z.gear2 + 4 }, { reg: G.circle(0, 0, 4.2), z0: z.gear2 + 4, z1: z.lid - 0.3 }, { reg: G.dshape(0, 0, m.shaftR, m.dFlat), z0: z.lid - 0.3, z1: hz + 5.2 }], crankPose, { explode: 9, gear: true }));
    out.push(part('handle', '摇柄', m.accent, [{ reg: G.diff(armReg, G.union(G.dshape(0, 0, m.shaftR - 0.06, m.dFlat), G.rect(-8, -0.4, 0, 0.4))), z0: hz, z1: hz + 5.2, soft: true }, ...dome(hl, 0, kr - 0.15, hz + 5.2, hz + 19, 4)], crankPose, { explode: 10 }));
    // The idler gear turns on a stud that is held at both ends: its foot is an arm that reaches round the cam shaft (a ring, loose round the
    // hub of the cam gear, lying on cam C), its top stands in a blind socket in the lid. Nothing hangs from the lid and nothing comes through it.
    // The arm lies on cam C and ends 0.3 mm under the cam gear; only the pad the idler stands on comes up to the gears' level.
    out.push(part('postMid', '过桥齿轮的支架', '#cfd3d9', [{ reg: G.diff(G.unionAll([G.circle(0, 0, 7.5), G.stroke([[0, 0], cp], 4), G.circle(cp[0], cp[1], 4.2)]), G.circle(0, 0, 4.3)), z0: z.camC + z.camT, z1: z.gear1 - 0.3 },
      { reg: G.circle(cp[0], cp[1], 4.2), z0: z.gear1 - 0.3, z1: z.gear1 }, { reg: G.circle(cp[0], cp[1], m.shaftR), z0: z.gear1, z1: z.lid + 1.5 }], null, { explode: 6.8 }));
    return out;
  }
  // several closed shells in one mesh (a slicer unites them)
  function join(list) { let np = 0, ni = 0; for (const q of list) { np += q.pos.length; ni += q.idx.length; } const pos = new Float32Array(np), idx = new Uint32Array(ni); let op = 0, oi = 0, open = 0;
    for (const q of list) { pos.set(q.pos, op); for (let i = 0; i < q.idx.length; i++) idx[oi + i] = q.idx[i] + op / 3; op += q.pos.length; oi += q.idx.length; open += q.open || 0; } return G.place({ pos, idx, open }, {}); }
  function mesh(p) { if (!p.mesh) p.mesh = p.extra ? join([G.solid(p.slabs)].concat(p.extra)) : G.solid(p.slabs); return p.mesh; }
  // The parts as they are printed. A flat spring is shown as a part of its own (it stays put while its rocker turns), but it is printed in one
  // piece with that rocker, in the position it has half way through the swing; the other end hooks over a post.
  function printParts(parts, m) {
    const cfg = cfgOf(m || M), O = cfg.O, out = [];
    for (const p of parts) { if (p.fused) continue; const add = parts.filter((q) => q.fused === p.id); if (!add.length) { out.push(p); continue; }
      const th = (p.id === 'rockA' ? cfg.thA0 : cfg.thB0) * RAD, cs = Math.cos(-th), sn = Math.sin(-th);
      out.push(Object.assign({}, p, { mesh: join([mesh(p)].concat(add.map((q) => G.place(q.printSlabs ? G.solid(q.printSlabs) : mesh(q), { rot: -th, x: -(O[0] * cs - O[1] * sn), y: -(O[0] * sn + O[1] * cs) })))) })); }
    return out;
  }
  // pairs that touch on purpose, for the checks: [part, part, why]
  // kinds: 'clamp' - one grips the other, they are one body and are not compared; 'press' - one body too, but still compared (only an eye is fixed)
  const touch = [['foreA', 'pinA', 'the eye clamps the pin', 'clamp'], ['foreB', 'pinB', 'the eye clamps the pin', 'clamp'], ['gearCrank', 'handle', 'the hub clamps the shaft', 'clamp'],
    ['plate', 'track', 'the eyes are pressed onto the two stubs', 'press'], ['track', 'pinB', 'the head of the pin lies on the lips'], ['rockC', 'track', 'the tab rides on the ramp']];
  function size(m) { m = m || M; return { x: 2 * (m.inX + m.wall), y: m.inYb - m.inYf + 2 * m.wall, z: m.z.top }; }

  // where the signature goes on the lid: scaled to fit sign.w x sign.h, its right edge and its foot lined up with the window
  const signPlace = (sol, m) => { m = m || M; const b = sol.size, sg = m.sign, pb = portBox(m), k = Math.min(sg.w / Math.max(b.w, 1), sg.h / Math.max(b.h, 1)); return { k, ox: pb[2] - sg.inset - b.x1 * k, oy: pb[3] + sg.above - b.y0 * k }; };
  const portBox = (m) => { m = m || M; return [-m.inX - m.wall + m.port.edge, m.inYf - m.wall + m.port.edge, m.inX + m.wall - m.port.edge, m.port.y1]; };
  return { M, cfgOf, solve, build, mesh, join, size, portBox, signPlace, nosePts, liftGeo, liftCurve, liftPitch, liftAt, lever, penLift, touch, printParts };
});
