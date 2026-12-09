// make_app.js - the generator page, laid out as the pipeline itself: signature -> three cams -> machine.
// The paper is both the input and the machine's output (pale = what you wrote, blue = what the machine has written so far);
// the cams in the middle change shape while you write and turn with the crank; the machine is a line drawing.
// The page holds both versions of the machine. Each has its own machine.js and plate.js, which make.html keeps in DBVersions;
// everything else is shared. setVersion() swaps them and builds the page again from the drawing that is on the paper.
(function () {
  'use strict';
  const G = DBGeom, S = DBSign, TAU = Math.PI * 2, $ = (id) => document.getElementById(id);
  // what the page and the README in the download say about each version; tag goes into the names of the downloaded files
  const VERSIONS = {
    1: { tag: '', title: 'Signature machine, 35 mm movement - trial parts', about: '',
      supports: 'Two parts need supports: the lift rocker and rocker B. Cut the pencil to 42 mm.',
      trial: 'Trial version. This model has not been printed since its fixings were reworked; the pen lift, the clips and the press fits are untested, so the parts may need tuning.',
      readme: ['Note: the parts have not been printed since the fixings were reworked. The pen lift, the clips and the press fits are untested and may need tuning.', 'Parts are saved in the position they should print in. Two need support: rockC (under both arms) and rockB (under the upper eye of its fork).',
        'The springs are wound when the machine is put together. Each barrel is fixed: push its three ears down over the three pegs. Push the rocker onto', 'the hex boss with its arm 30 degrees forward of straight sideways (rocker A to the right, rocker B to the left), swing the arm round the front to the other', 'side against the spring (A ends up front left, B front right) and hold it there while the cam goes down the shaft. The cam then keeps the spring wound.',
        'The pencil must end no more than 42 mm above the paper, or it runs into the lift rocker.'] },
    2: { tag: '_v2', title: 'Signature machine, 35 mm movement, version 2 - trial parts', about: 'Smaller box, flat springs. Still in testing.',
      supports: 'Two parts need supports: the lift rocker and rocker B. Cut the pencil to 38 mm.',
      trial: 'Trial version. Nothing has been test printed; the pen lift, the clips and the press fits are untested, so the parts may need tuning before they make a working machine.',
      readme: ['Note: none of these parts has been test printed. The pen lift, the clips and the press fits are untested and may need tuning.', 'Parts are saved in the position they should print in. Two need support: rockC (under its upper arm) and rockB (under the upper eye of its fork).', 'The pencil must end no more than 38 mm above the paper, or it runs into the lift track.'] },
  };
  let ver = 0, MC = null, M = null, PL = null, sz = null;     // the version on show: its machine, its configuration, its plate packer, its outside size
  const TURNS = 9, AUTO = TURNS / 13;                 // crank turns per signature; auto speed in turns per second
  const pad = $('pad'), pc = pad.getContext('2d'), cv = $('gl'), gl = DBViewLine.create(cv), pcv = $('plate'), gp = DBViewLine.create(pcv);
  const st = { raw: [], isDemo: false, demoI: 0, sol: null, parts: [], built: null, turn: 0, vel: AUTO, auto: true, grab: null, ex: 0, exGoal: 0, box: false, boxK: 0, drop: 0, sound: false, dirty: true, live: null, lastSolve: 0 };
  const DEMOS = ['flower'];
  const BLUE = { deep: '#0b2a5b', main: '#1857d6', mid: '#5b8def', pale: '#bcd0f5', line: '#dbe6f8', white: '#ffffff' }, MUTED = '#4a6594';   // MUTED = --muted in make.html
  // line drawing: everything is white except the case (faint tint) and the four parts made from the signature (pale blue)
  const FILL = { frame: '#f1f6fe', walls: '#f1f6fe', lid: '#f1f6fe', camA: '#dce8fc', camB: '#dce8fc', camC: '#dce8fc', lidInk: '#153e9f' };
  const shade = (p) => FILL[p.id] || BLUE.white, SOFT = new Set(['lid']);   // drawn as outline only (rounded edges are built from fine steps)

  // ---------------------------------------------------------------- solving
  // The pen tube has to stay inside the writing window in the floor; a drawing that does not fit at 35 mm is written a little smaller.
  function fits(sol) { const r = M.tubeR + 1; for (const q of sol.path) if (q[0] - r < M.win[0] || q[0] + r > M.win[2] || q[1] - r < M.win[1] || q[1] + r > M.win[3]) return false; return true; }
  function solve(raw) {
    let last = null;
    for (const write of [35, 32, 29, 26, 23, 20]) {
      const sol = MC.solve(raw, Object.assign({}, M, { write })); if (!sol.ok) return last || sol;
      last = sol; if (fits(sol)) { sol.write = write; return sol; }
    }
    return { ok: false, reason: 'window' };
  }
  const WHY = { empty: '', strokes: 'Too many strokes for one turn of the cams. Try fewer.', fit: 'Too small. Write it larger.', window: 'The machine cannot reach this shape. Try writing it differently.' };
  // the note in the corner of the paper: the size the machine writes this at, or why it cannot
  function say(text, warn) { const m = $('msg'); m.textContent = text || ''; m.className = 'size' + (warn ? ' warn' : ''); }

  function update(final) {               // solve now (fast); rebuild the 3D parts only when the pen is up
    const raw = st.live ? st.raw.concat([st.live]) : st.raw;
    $('undo').disabled = $('clear').disabled = st.isDemo || !st.raw.length;      // nothing of yours on the paper yet
    // the page builds up in steps: empty paper -> cams (as soon as there is a line) -> machine and print plate (once it is built)
    if (!raw.length) { say(''); st.dirty = true; document.body.classList.add('empty'); document.body.classList.remove('built'); return; }
    const sol = solve(raw);
    if (!sol.ok) { say(WHY[sol.reason] || 'The machine cannot write this.', true); st.dirty = true; return; }
    st.sol = sol; camShapes(sol);
    document.body.classList.remove('empty');
    say(sol.tooComplex ? 'This one is complex. The machine will round it off.' : sol.size.w.toFixed(0) + ' × ' + sol.size.h.toFixed(0) + ' mm, ' + sol.nStrokes + (sol.nStrokes === 1 ? ' stroke' : ' strokes'), sol.tooComplex);
    st.dirty = true;
    if (final) { clearTimeout(update.t); update.t = setTimeout(rebuild, 260); }
  }
  function rebuild() {
    const sol = st.sol; if (!sol || st.built === sol) return;
    const parts = MC.build(sol), first = !st.parts.length;
    // when the machine comes into view it is put together from the floor up, one part after another
    if (!document.body.classList.contains('built')) { st.growT = performance.now() + 900; st.order = new Map(parts.slice().sort((p, q) => Math.min(...p.slabs.map((s) => s.z0)) - Math.min(...q.slabs.map((s) => s.z0))).map((p, i) => [p.id, i])); }
    document.body.classList.add('built');
    for (const p of parts) if (first || p.custom) {       // slabs marked soft (rounded shapes built from fine steps) are drawn as a second, outline-only piece
      const soft = p.slabs.filter((q) => q.soft);
      if (soft.length && soft.length < p.slabs.length) { gl.setPart(p.id, G.solid(p.slabs.filter((q) => !q.soft)), shade(p)); gl.setPart(p.id + '~', G.solid(soft), shade(p), true); }
      else gl.setPart(p.id, p.id === 'frame' ? G.solid(p.slabs.filter((q) => !q.shell)) : MC.mesh(p), shade(p), SOFT.has(p.id));
    }
    if (first) gl.setPart('walls', G.solid(parts[0].slabs.filter((q) => q.shell)), FILL.walls, true);
    if (first) gl.setPaper(-M.inX + 3, M.inYf + 3, M.inX - 3, M.floorFront - 2);
    gl.setTrace(sol.path, sol.lift);
    if (!first) { st.drop = 1; const c = $('cams'); c.classList.remove('fresh'); void c.offsetWidth; c.classList.add('fresh'); }   // the new cams drop into the machine
    st.parts = parts; st.built = sol; st.dirty = true; $('dlCams').disabled = $('dlAll').disabled = false;
    clearTimeout(rebuild.t); rebuild.t = setTimeout(layPlate, first ? 60 : 350);
  }
  // ---------------------------------------------------------------- the print plate
  // Every part laid out the way it prints, on one bed. Parts that do not depend on the signature are kept from the first time.
  const plateCache = new Map(); let plateDirty = false, bedsShown = 0, bedsSet = false;
  function layPlate() {
    if (!gp || !st.built) return; const res = PL.plates(st.parts, { cache: plateCache }), b = res.bed; st.plate = res;
    // more than one plate: the beds are drawn side by side, each further plate on a bed of its own to the right
    const step = b[0] + 16, nPl = res.plates.length;
    for (const q of res.placed) {
      let mesh = q.plate ? G.place(q.mesh, { x: q.plate * step }) : q.mesh;
      if (q.id === 'frame') {            // for the drawing only: the case with a plain top edge, so that its walls can be outlined
        const fr = st.parts[0], wall = fr.slabs.filter((s) => s.shell && s.z0 === 0).sort((a, b) => b.z1 - a.z1)[0], zl = MC.M.z.lid;
        mesh = G.place(G.forPrint(G.solid(fr.slabs.filter((s) => !s.shell || s.z1 <= wall.z1 + 1e-6 || s.z0 >= zl - 1e-6).concat([{ reg: wall.reg, z0: wall.z1, z1: zl }]))), { rot: q.quarter * Math.PI / 2, x: q.cx + q.plate * step, y: q.cy });
      }
      gp.setPart(q.id, mesh, q.custom ? '#dce8fc' : BLUE.white, q.id === 'lid' || q.id === 'gearCrank');
    }
    gp.setPaper(-b[0] / 2, -b[1] / 2, b[0] / 2, b[1] / 2); st.platePoses = new Map(res.placed.map((q) => [q.id, { x: 0, y: 0, rot: 0, lift: 0 }]));
    for (let k = 1; k < 4; k++) { const id = 'bed' + k; if (k < nPl) { gp.setPart(id, G.solid([{ reg: G.rect(k * step - b[0] / 2, -b[1] / 2, k * step + b[0] / 2, b[1] / 2), z0: -0.6, z1: -0.15 }]), '#ffffff', false); st.platePoses.set(id, { x: 0, y: 0, rot: 0, lift: 0 }); } else if (bedsShown > k - 1) { gp.setPart(id, G.solid([{ reg: G.rect(0, 0, 0.1, 0.1), z0: -0.6, z1: -0.5 }]), '#ffffff', false); st.platePoses.set(id, { x: 0, y: 0, rot: 0, lift: 0, hidden: true }); } }
    if (nPl !== bedsShown + 1 || !bedsSet) { gp.cam.at = [(nPl - 1) * step / 2, -4, 8]; gp.cam.dist = nPl > 1 ? 500 + 330 * (nPl - 1) : 500; bedsSet = true; } bedsShown = nPl - 1;
    $('plateInfo').textContent = res.report.length + ' parts, ' + res.plates.length + (res.plates.length === 1 ? ' plate, ' : ' plates, ') + b[0] + ' × ' + b[1] + ' mm bed'; $('dlPlate').disabled = false; plateDirty = true;
  }
  function drawPlate() {
    if (!gp || !st.platePoses) return; const dpr = window.devicePixelRatio || 1, w = pcv.clientWidth, h = Math.round(Math.max(260, Math.min(420, w * 0.5))); pcv.style.height = h + 'px';
    if (pcv.width !== Math.round(w * dpr) || pcv.height !== Math.round(h * dpr)) { pcv.width = Math.round(w * dpr); pcv.height = Math.round(h * dpr); }
    gp.draw(st.platePoses, 0);
  }
  if (gp) { gp.setLook('#ffffff', BLUE.main, '#153e9f'); gp.cam.at = [0, -4, 8]; gp.cam.dist = 500; gp.cam.az = -0.42; gp.cam.el = 0.86; gp.cam.zoom = 1; gp.onChange = () => { plateDirty = true; }; }

  // The middle panel. Each cam is drawn as it will be printed (the path of the follower's tip moved in by the tip radius), with
  // the nose of its follower; camTurn() rotates them with the crank so you can watch the bumps push the followers.
  let camK = 1, camKC = 1;
  function camShapes(sol) {
    const path = (pts, k) => { let d = ''; pts.forEach((q, i) => { d += (i ? 'L' : 'M') + (q[0] * k).toFixed(1) + ' ' + (-q[1] * k).toFixed(1); }); return d + 'Z'; };
    const edge = (pts) => { const r = G.rings(G.offset(G.region(pts), -M.nose.r)); return r.length ? r[0] : pts; };
    let rMax = 1; for (const q of sol.camA.concat(sol.camB)) rMax = Math.max(rMax, Math.hypot(q[0], q[1]));
    camK = 52 / (rMax + 2.5); camKC = 0.72 * camK * rMax / M.liftCamR[1];
    const axes = '<path d="M-62 0H62M0 -62V62" fill="none" stroke="' + BLUE.pale + '" stroke-width="1" stroke-dasharray="7 3 1.5 3"/>';
    const body = (d, k) => axes + '<g class="rot"><path class="shape" d="' + d + '" fill="#dce8fc" stroke="#153e9f" stroke-width="1.5" stroke-linejoin="round"/><circle r="' + (M.shaftR * k).toFixed(1) + '" fill="#fff" stroke="#153e9f" stroke-width="1.2"/><path d="M0 0V' + (-M.shaftR * k).toFixed(1) + '" stroke="#153e9f" stroke-width="1.2"/></g>' +
      '<path class="roll" d="' + path(MC.nosePts(), k) + '" fill="#fff" stroke="#153e9f" stroke-width="1.5" stroke-linejoin="round"/>';
    $('cA').innerHTML = body(path(edge(sol.camA), camK), camK); $('cB').innerHTML = body(path(edge(sol.camB), camK), camK);
    sol.liftU = MC.liftCurve(sol); $('cC').innerHTML = body(path(edge(MC.liftPitch(sol, M, sol.liftU)), camKC), camKC);
    // the lid seen from above: window, the two shaft holes, and the signature cut into it
    const X = M.inX + M.wall, y0 = M.inYf - M.wall, y1 = M.inYb + M.wall, kl = 112 / (y1 - y0), my = (y0 + y1) / 2, px = (x) => (x * kl).toFixed(1), py = (y) => (-(y - my) * kl).toFixed(1);
    const pb = MC.portBox(), sp = MC.signPlace(sol); let d = '';
    for (const sk of sol.strokes) sk.forEach((q, i) => { d += (i ? 'L' : 'M') + px(sp.ox + q[0] * sp.k) + ' ' + py(sp.oy + q[1] * sp.k); });
    $('cD').innerHTML = '<rect class="shape" x="' + px(-X) + '" y="' + py(y1) + '" width="' + (2 * X * kl).toFixed(1) + '" height="' + ((y1 - y0) * kl).toFixed(1) + '" rx="' + ((M.cornerR + M.wall) * kl).toFixed(1) + '" fill="#dce8fc" stroke="#153e9f" stroke-width="1.5"/>' +
      '<rect x="' + px(pb[0]) + '" y="' + py(pb[3]) + '" width="' + ((pb[2] - pb[0]) * kl).toFixed(1) + '" height="' + ((pb[3] - pb[1]) * kl).toFixed(1) + '" rx="' + (M.port.r * kl).toFixed(1) + '" fill="#fff" stroke="#153e9f" stroke-width="1.2"/><circle cx="0" cy="' + py(0) + '" r="2.4" fill="#fff" stroke="#153e9f"/><circle cx="' + px(M.crank[0]) + '" cy="' + py(M.crank[1]) + '" r="2.4" fill="#fff" stroke="#153e9f"/>' +
      '<path d="' + d + '" fill="none" stroke="#153e9f" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"/>';
  }
  function camTurn(sol, s) {
    // each nose sits where its tip is in the machine and points the way it points there (the drawing's y runs down, hence the minus signs)
    const deg = (-s.phi * 180 / Math.PI).toFixed(2), set = (id, q, k, a) => { const g = $(id).querySelector('.rot'), r = $(id).querySelector('.roll'); if (!g) return; g.setAttribute('transform', 'rotate(' + deg + ')'); r.setAttribute('transform', 'translate(' + (q[0] * k).toFixed(1) + ' ' + (-q[1] * k).toFixed(1) + ') rotate(' + (-a * 180 / Math.PI).toFixed(1) + ')'); };
    const D = sol.D, lg = MC.liftGeo(), u = MC.liftAt(sol, sol.liftU || (sol.liftU = MC.liftCurve(sol)), s);
    set('cA', s.QA, camK, s.thA + D.kapA + Math.PI / 2); set('cB', s.QB, camK, s.thB + D.kapB - Math.PI / 2);
    set('cC', lg.tip(u), camKC, lg.ang(u) + (lg.dAng < 0 ? 1 : -1) * M.liftNose * Math.PI / 180);
  }

  // ---------------------------------------------------------------- the paper
  let pw = 0, ph = 0;
  function sizePad() { const dpr = window.devicePixelRatio || 1, w = pad.clientWidth, h = Math.round(Math.max(340, Math.min(w * 1.1, window.innerHeight - 196))); pad.style.height = h + 'px'; pad.width = Math.round(w * dpr); pad.height = Math.round(h * dpr); pw = w; ph = h; pc.setTransform(dpr, 0, 0, dpr, 0, 0); }
  function demoRaw(name) {               // sample strokes scaled to sit in the middle of the paper
    const raw = S.demo(name); let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const s of raw) for (const p of s) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    const k = Math.min(pw * 0.56 / (x1 - x0), ph * 0.42 / (y1 - y0));
    return raw.map((s) => s.map((p) => [pw / 2 + (p[0] - (x0 + x1) / 2) * k, ph / 2 + (p[1] - (y0 + y1) / 2) * k]));
  }
  function drawPad() {
    pc.clearRect(0, 0, pw, ph);
    pc.lineCap = 'round'; pc.lineJoin = 'round';
    const strokes = st.live ? st.raw.concat([st.live]) : st.raw;
    pc.strokeStyle = BLUE.pale; pc.lineWidth = 5;
    for (const s of strokes) { pc.beginPath(); pc.moveTo(s[0][0], s[0][1]); for (const p of s) pc.lineTo(p[0], p[1]); if (s.length === 1) pc.lineTo(s[0][0] + 0.1, s[0][1]); pc.stroke(); }
    const sol = st.sol; if (!sol || !strokes.length || st.live) return;
    // the machine's ink so far, mapped back from machine millimetres to the paper
    const f = sol.norm.s / sol.fit.k, X = (p) => sol.norm.cx + (p[0] - sol.fit.tx) * f, Y = (p) => sol.norm.cy - (p[1] - sol.fit.ty) * f;
    const idx = ((st.turn / TURNS) % 1 + 1) % 1 * sol.N, n = Math.floor(idx);
    pc.strokeStyle = BLUE.main; pc.lineWidth = 2.6; pc.beginPath(); let down = false;
    for (let i = 0; i <= n && i < sol.N; i++) { const p = sol.path[i]; if (sol.lift[i] > 0.5) { down = false; continue; } if (down) pc.lineTo(X(p), Y(p)); else { pc.moveTo(X(p), Y(p)); pc.lineTo(X(p) + 0.1, Y(p)); down = true; } }
    pc.stroke();
    const s = S.stateAt(sol, st.turn / TURNS * TAU), up = s.lift > 0.5, x = X(s.P), y = Y(s.P);
    pc.beginPath(); pc.arc(x, y, up ? 9 : 6, 0, TAU);
    if (up) { pc.strokeStyle = BLUE.mid; pc.lineWidth = 2; pc.stroke(); } else { pc.fillStyle = BLUE.main; pc.fill(); }
  }
  const pos = (e) => { const r = pad.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  pad.addEventListener('pointerdown', (e) => {
    try { pad.setPointerCapture(e.pointerId); } catch (_) { }
    if (st.isDemo) { st.raw = []; st.isDemo = false; }
    st.live = [pos(e)]; st.dirty = true; e.preventDefault();
  });
  pad.addEventListener('pointermove', (e) => {
    if (!st.live) return; const p = pos(e), l = st.live[st.live.length - 1]; if (Math.hypot(p[0] - l[0], p[1] - l[1]) < 2) return;
    st.live.push(p); st.dirty = true;
    const now = performance.now(); if (now - st.lastSolve > 90) { st.lastSolve = now; update(false); }   // the cams change shape while you write
  });
  const penUp = () => { if (!st.live) return; st.raw.push(st.live); st.live = null; st.turn = 0; update(true); };
  pad.addEventListener('pointerup', penUp); pad.addEventListener('pointercancel', penUp);
  $('undo').onclick = () => { if (st.isDemo) return; st.raw.pop(); st.turn = 0; update(true); };
  $('clear').onclick = () => { st.raw = []; st.isDemo = false; st.turn = 0; update(true); };
  $('demo').onclick = () => { st.demoI = (st.demoI + 1) % DEMOS.length; st.raw = demoRaw(DEMOS[st.demoI]); st.isDemo = true; st.turn = 0; update(true); };

  // ---------------------------------------------------------------- the machine
  function draw3d() {
    const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = ph || 400; cv.style.height = h + 'px';
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const sol = st.built; if (!sol) return;
    const phi = st.turn / TURNS * TAU, s = S.stateAt(sol, phi), poses = new Map(), ex = st.ex * st.ex * (3 - 2 * st.ex), dropUp = st.drop * st.drop * 46;
    const grown = st.growT ? (performance.now() - st.growT) / 170 : 1e9; if (grown < st.parts.length + 1) st.dirty = true;      // parts so far, one every 170 ms
    for (const p of st.parts) { const t = p.pose(s), g = grown - ((st.order && st.order.get(p.id)) || 0), fall = g < 1 ? (1 - Math.max(0, g)) * (1 - Math.max(0, g)) * 30 : 0; poses.set(p.id, { x: t.x, y: t.y, rot: t.rot, tilt: t.tilt, lift: (t.lift || 0) + ex * p.explode * 9 + (p.custom ? dropUp : 0) + fall, hidden: (p.lid && !st.box) || (st.bare && p.id === 'frame') || g <= 0 }); poses.set(p.id + '~', poses.get(p.id)); }
    poses.set('walls', { x: 0, y: 0, rot: 0, lift: 0, hidden: !st.box });
    gl.cam.at = [16, -38, 26 + ex * 34]; st.boxK += ((st.box ? 1 : 0) - st.boxK) * 0.2; if (Math.abs((st.box ? 1 : 0) - st.boxK) > 0.004) st.dirty = true;
    gl.cam.zoom = (w / h < 1.2 ? 1.25 : 1) * (1.12 + ex * 0.5 + st.boxK * 0.4); gl.cam.at[1] -= st.boxK * 14;
    gl.draw(poses, s.index / sol.N * sol.path.length);
  }
  // "Drag to rotate" stays on the drawing until it has been turned (or zoomed) once
  if (gl) { gl.setLook('#ffffff', BLUE.main, '#153e9f'); gl.cam.dist = 300; gl.cam.az = -0.6; gl.cam.el = 0.7; gl.onChange = () => { st.dirty = true; $('spin').classList.add('gone'); }; } else $('spin').remove();

  // ---------------------------------------------------------------- the two versions
  // Nothing built for one version is kept for the other: the parts in both drawings, the plate, the solution. The paper keeps its drawing.
  function setVersion(v) {
    v = VERSIONS[v] && DBVersions[v] ? +v : 1; if (v === ver) return;
    ver = v; MC = DBVersions[v].MC; M = MC.M; PL = DBVersions[v].PL; sz = MC.size();
    $('dims').textContent = sz.x.toFixed(0) + ' × ' + sz.y.toFixed(0) + ' × ' + sz.z.toFixed(0) + ' mm';
    for (const b of $('ver').children) b.setAttribute('aria-pressed', +b.dataset.v === v);
    $('about').textContent = VERSIONS[v].about; $('supports').textContent = VERSIONS[v].supports; $('trial').textContent = VERSIONS[v].trial;
    clearTimeout(update.t); clearTimeout(rebuild.t);
    st.sol = null; st.parts = []; st.built = null; st.plate = null; st.platePoses = null; st.order = null; st.growT = 0; st.drop = 0; st.turn = 0; plateCache.clear();
    if (gl) gl.clear(); if (gp) gp.clear();
    for (const id of ['cA', 'cB', 'cC', 'cD']) $(id).innerHTML = '';
    $('plateInfo').textContent = ''; $('dlMsg').textContent = ''; $('dlCams').disabled = $('dlAll').disabled = $('dlPlate').disabled = true;
    document.body.classList.remove('built');
    update(true);
  }
  for (const b of $('ver').children) b.onclick = () => { const v = +b.dataset.v; history.replaceState(null, '', v === 1 ? location.pathname + location.search : '#v' + v); setVersion(v); };
  const wanted = () => { const m = /^#v(\d)$/.exec(location.hash); return m ? +m[1] : 1; };
  window.addEventListener('hashchange', () => setVersion(wanted()));

  // ---------------------------------------------------------------- the crank
  const knob = $('knob'), hand = $('hand'); $('turns').textContent = TURNS + ' turns per signature';
  { let t = ''; for (let i = 0; i < 12; i++) { const a = i * TAU / 12, c = Math.cos(a), s = Math.sin(a); t += '<line x1="' + (46 * c).toFixed(1) + '" y1="' + (46 * s).toFixed(1) + '" x2="' + (52 * c).toFixed(1) + '" y2="' + (52 * s).toFixed(1) + '"/>'; } $('ticks').innerHTML = t; }
  const ang = (e) => { const r = knob.getBoundingClientRect(); return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)); };
  const setAuto = (on) => { st.auto = on; $('auto').setAttribute('aria-pressed', on); };
  knob.addEventListener('pointerdown', (e) => { try { knob.setPointerCapture(e.pointerId); } catch (_) { } st.grab = { a: ang(e), t: performance.now() }; st.vel = 0; setAuto(false); audio(); e.preventDefault(); });
  knob.addEventListener('pointermove', (e) => {
    if (!st.grab) return; const a = ang(e), now = performance.now(); let d = a - st.grab.a; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU;
    const dt = Math.max(1, now - st.grab.t) / 1000; st.turn += d / TAU; st.vel = Math.max(-2.5, Math.min(2.5, st.vel * 0.6 + 0.4 * (d / TAU / dt))); st.grab = { a, t: now }; st.dirty = true;
  });
  const drop = () => { if (st.grab && performance.now() - st.grab.t > 120) st.vel = 0; st.grab = null; };
  knob.addEventListener('pointerup', drop); knob.addEventListener('pointercancel', drop);
  knob.addEventListener('keydown', (e) => { const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0; if (!d) return; setAuto(false); st.vel = 0; st.turn += d / 12; st.dirty = true; e.preventDefault(); });
  $('auto').onclick = () => { setAuto(!st.auto); audio(); };
  // three ways to look at it: the closed box, the movement without its case, everything lifted apart
  for (const b of $('mode').children) b.onclick = () => { const m = b.dataset.m; st.bare = m === 'bare'; st.box = m === 'box' || m === 'apart'; st.exGoal = m === 'apart' || m === 'bare' ? 1 : 0; for (const o of $('mode').children) o.setAttribute('aria-pressed', o === b); st.dirty = true; };
  $('snd').onclick = () => { st.sound = !st.sound; $('snd').setAttribute('aria-pressed', st.sound); audio(); };

  // one soft click per tooth of the crank pinion
  let ac = null, lastTooth = 0;
  function audio() { if (ac || !st.sound) return; try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (_) { } }
  function click() {
    if (!ac || !st.sound || ac.state !== 'running') return;
    const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain(); o.type = 'triangle'; o.frequency.setValueAtTime(1500 + Math.random() * 250, t); o.frequency.exponentialRampToValueAtTime(500, t + 0.03);
    g.gain.setValueAtTime(0.07, t); g.gain.exponentialRampToValueAtTime(0.0008, t + 0.045); o.connect(g).connect(ac.destination); o.start(t); o.stop(t + 0.05);
  }

  // ---------------------------------------------------------------- loop
  let prev = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - prev) / 1000); prev = now;
    if (!st.grab) {
      if (st.auto && st.built && !st.live) st.vel += (AUTO - st.vel) * Math.min(1, dt * 4); else st.vel *= Math.exp(-dt * 2.2);   // let go and it coasts like a flywheel
      if (Math.abs(st.vel) > 0.003) { st.turn += st.vel * dt; st.dirty = true; }
    }
    if (st.drop > 0) { st.drop = Math.max(0, st.drop - dt * 1.5); st.dirty = true; }
    if (st.ex !== st.exGoal) { st.ex += Math.sign(st.exGoal - st.ex) * Math.min(Math.abs(st.exGoal - st.ex), dt * 1.6); st.dirty = true; }
    const tooth = Math.floor(st.turn * 12); if (tooth !== lastTooth) { lastTooth = tooth; click(); }
    if (plateDirty) { plateDirty = false; drawPlate(); }
    if (st.dirty) {
      st.dirty = false; drawPad(); if (gl) draw3d(); if (st.sol) camTurn(st.sol, S.stateAt(st.sol, st.turn / TURNS * TAU));
      hand.setAttribute('transform', 'rotate(' + (st.turn * 360).toFixed(1) + ')');
      const lap = ((st.turn / TURNS) % 1 + 1) % 1 * TURNS; $('prog').setAttribute('stroke-dasharray', (lap / TURNS * 364.4).toFixed(1) + ' 400');   // the ring fills once per signature
    }
    requestAnimationFrame(frame);
  }

  // ---------------------------------------------------------------- download
  // Print orientation: as modelled, except parts whose wide face is on top. The tube's first two slabs are a stand-in for the pencil.
  const printMesh = (p) => PL.orient(p);
  const save = (data, name, type) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: type || 'application/octet-stream' })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };
  function downloadPlate() { const res = st.plate, tag = VERSIONS[ver].tag; if (!res) return; res.plates.forEach((m, i) => save(G.stl(m), 'signature_machine_plate' + tag + (res.plates.length === 1 ? '' : '_' + (i + 1)) + '.stl', 'model/stl')); }
  async function download(only) {
    if (!st.built) return; const btn = $(only ? 'dlCams' : 'dlAll'), label = btn.textContent; btn.disabled = true; btn.textContent = 'Generating…'; $('dlMsg').textContent = '';
    await new Promise((r) => setTimeout(r, 30));
    try {
      // only = just the parts made from the signature (the three cams and the lid): all that is reprinted to make the machine write something else
      const zip = new JSZip(), V = VERSIONS[ver], list = (MC.printParts ? MC.printParts(st.parts) : st.parts).filter((p) => !p.ghost && (!only || p.custom)), sol = st.built, names = [];   // printParts: version 2 prints each spring in one piece with its rocker
      for (const p of list) { zip.file(p.id + '.stl', G.stl(printMesh(p))); names.push(p.id + '.stl' + (p.custom ? '  (this signature)' : '')); await new Promise((r) => setTimeout(r, 0)); }
      zip.file('README.txt', [V.title, '', 'Written size: ' + sol.size.w.toFixed(1) + ' x ' + sol.size.h.toFixed(1) + ' mm, ' + sol.nStrokes + ' stroke(s); ' + TURNS + ' turns of the crank per signature.',
        'Outside: ' + sz.x.toFixed(0) + ' x ' + sz.y.toFixed(0) + ' x ' + sz.z.toFixed(0) + ' mm.', '',
        ...V.readme, '',
        'camA, camB, camC and lid (the signature is cut 0.6 mm into its top) belong to this signature; every other part stays the same for a new one.', '', ...names].join('\n'));
      zip.file('signature.json', JSON.stringify({ version: 1, machine: ver, strokes: st.raw.map((s) => s.map((p) => [+p[0].toFixed(1), +p[1].toFixed(1)])) }));
      const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' }), a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = (only ? 'signature_cams_and_lid' : 'signing_machine_parts') + V.tag + '.zip'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch (e) { console.error(e); $('dlMsg').textContent = 'Could not generate the files: ' + e.message; }
    btn.disabled = false; btn.textContent = label;
  }
  $('dlCams').onclick = () => download(true); $('dlAll').onclick = () => download(false); $('dlPlate').onclick = downloadPlate;
  $('dlCams').disabled = $('dlAll').disabled = $('dlPlate').disabled = true;

  // ---------------------------------------------------------------- start
  function resize() { const old = [pw, ph]; sizePad(); if (st.isDemo) { st.raw = demoRaw(DEMOS[st.demoI]); update(true); } else if (old[0] && st.raw.length) { const k = Math.min(pw / old[0], ph / old[1]); st.raw = st.raw.map((s) => s.map((p) => [pw / 2 + (p[0] - old[0] / 2) * k, ph / 2 + (p[1] - old[1] / 2) * k])); update(true); } st.dirty = true; plateDirty = true; }
  window.addEventListener('resize', resize); setVersion(wanted()); resize(); requestAnimationFrame(frame);
  window.DBMake = { st, solve, printMesh, layPlate, setVersion, get version() { return ver; } };
})();
