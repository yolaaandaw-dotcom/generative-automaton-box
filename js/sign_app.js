// sign_app.js - trial page for the three-cam signing machine: write several strokes, watch the cams write them back.
(function () {
  'use strict';
  const C = DBCore, S = DBSign, TAU = Math.PI * 2, RAD = Math.PI / 180, $ = (id) => document.getElementById(id);
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  // strokes are in sketch units: origin at the middle of the pad, 1 = its shorter side, y down
  const st = { strokes: [], drawing: null, sol: null, err: null, phi: 0, playing: true, period: 16, maxSize: 95, ink: [], air: [] };
  const inCv = $('inCv'), outCv = $('outCv'), ictx = inCv.getContext('2d'), octx = outCv.getContext('2d'), lay = { w: 0, h: 0, ow: 0 };
  let scrub = null;

  // ---------------------------------------------------------------- compute
  function recompute() {
    st.err = null; st.sol = null; st.ink = []; st.air = [];
    if (st.strokes.length) {
      let s; try { s = S.solve(st.strokes, { maxSize: st.maxSize }); } catch (e) { console.error(e); s = { ok: false, reason: 'error' }; }
      if (s.ok) {
        st.sol = s; st.phi = 0;
        // split the turn into stretches of ink and stretches in the air: [first index, last index]
        let from = 0, down = s.lift[0] < 0.1;
        for (let q = 1; q <= s.N; q++) { const d = q < s.N && s.lift[q] < 0.1; if (q === s.N || d !== down) { (down ? st.ink : st.air).push([from, q - 1]); from = q - 1; down = d; } }
      } else st.err = s.reason === 'strokes' ? `笔画太多了（${s.strokes} 笔）：光是抬笔落笔就要占掉大半圈凸轮，写少几笔试试。` : s.reason === 'fit' ? '放不进机器够得着的范围，换个写法试试。' : '还算不出来，再写一笔试试。';
    }
    save(); refresh();
  }
  function refresh() {
    const s = st.sol, cell = (k, v, note) => `<div><small>${k}</small><b>${v}</b>${note ? ` <small style="display:inline">${note}</small>` : ''}</div>`;
    if (!s) {
      $('status').innerHTML = cell('笔画', st.strokes.length ? st.strokes.length + ' 笔' : '—') + cell('写出来的大小', '—') + cell('落笔 / 空中', '—') + cell('凸轮压力角', '—') + cell('抬笔占一圈', '—');
      $('msg').textContent = st.err || '在左边写几笔，或者点一个示例。'; $('msg').className = 'msg' + (st.err ? ' warn' : '');
      $('mLift').style.width = $('mMove').style.width = '0'; $('capNote').textContent = '';
    } else {
      const a = s.alphaMax, feel = a <= 38 ? '顺畅' : a <= 46 ? '可以' : a <= 51 ? '偏紧' : '太陡';
      $('status').innerHTML = cell('笔画', s.nStrokes + ' 笔') + cell('写出来的大小', `${s.size.w.toFixed(0)} × ${s.size.h.toFixed(0)} mm`) + cell('落笔 / 空中', `${s.lenDown.toFixed(0)} / ${s.lenUp.toFixed(0)} mm`)
        + cell('凸轮压力角', a.toFixed(0) + '°', feel) + cell('抬笔占一圈', Math.round(s.liftShare * 100) + '%', `每次 ${s.liftDeg.toFixed(0)}°`);
      const notes = [];
      if (s.tooComplex) notes.push('这几笔超出了三片凸轮一圈的能力：已经缩小并磨圆到极限，摇起来仍可能卡。写少一点或写大的字会更好');
      else { if (s.shrunk) notes.push(`内容比较多，字缩小到了 ${Math.round(s.scale * 100)}%`); if (s.smoothed) notes.push(`转折处被磨圆了一点（${s.sigma} mm）`); }
      $('msg').textContent = notes.length ? notes.join('；') + '。' : '三片凸轮转一圈可以原样写出来。'; $('msg').className = 'msg ' + (s.tooComplex ? 'warn' : notes.length ? '' : 'ok');
      const move = Math.min(1, Math.tan(Math.min(s.alphaStar, 50) * RAD) / Math.tan(50 * RAD)) * (1 - s.liftShare);
      $('mLift').style.width = (s.liftShare * 100).toFixed(1) + '%'; $('mMove').style.width = (move * 100).toFixed(1) + '%';
      $('capNote').textContent = `抬笔落笔用掉 ${Math.round(s.liftShare * 100)}%，走笔用掉 ${Math.round(move * 100)}%，还剩 ${Math.max(0, Math.round((1 - s.liftShare - move) * 100))}%。`;
    }
    drawIn(); drawOut();
  }

  // ---------------------------------------------------------------- left: the writing pad
  const toPx = (p) => { const M = Math.min(lay.w, lay.h); return [lay.w / 2 + p[0] * M, lay.h / 2 + p[1] * M]; };
  const toSketch = (x, y) => { const M = Math.min(lay.w, lay.h); return [(x - lay.w / 2) / M, (y - lay.h / 2) / M]; };
  const worldToPx = (s, w) => toPx([s.norm.cx + (w[0] - s.fit.tx) / s.fit.k * s.norm.s, s.norm.cy - (w[1] - s.fit.ty) / s.fit.k * s.norm.s]);
  function drawIn() {
    const dpr = window.devicePixelRatio || 1, W = lay.w, H = lay.h, c = ictx; if (!W) return;
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    const M = Math.min(W, H), col = { grid: css('--grid'), g1: css('--g1'), drawn: css('--drawn'), trace: css('--trace'), muted: css('--muted'), line: css('--line') };
    c.strokeStyle = col.grid; c.lineWidth = 1; c.beginPath();
    for (let g = -1.2; g <= 1.2001; g += 0.1) { c.moveTo(W / 2 + g * M, 0); c.lineTo(W / 2 + g * M, H); c.moveTo(0, H / 2 + g * M); c.lineTo(W, H / 2 + g * M); }
    c.stroke(); c.lineJoin = c.lineCap = 'round';
    const line = (pts) => { c.beginPath(); pts.forEach((q, i) => (i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]))); c.stroke(); };
    if (!st.strokes.length && !st.drawing) { c.fillStyle = col.muted; c.font = '15px ' + css('--font'); c.textAlign = 'center'; c.fillText('在这里写几笔', W / 2, H / 2); return; }
    c.strokeStyle = col.drawn; c.lineWidth = 2; c.setLineDash([5, 5]); for (const s of st.strokes) line(s.map(toPx)); c.setLineDash([]);
    if (st.drawing) { c.strokeStyle = col.g1; c.lineWidth = 3; line(st.drawing.map(toPx)); return; }
    const s = st.sol; if (!s) return;
    c.strokeStyle = col.line; c.lineWidth = 1.2; c.setLineDash([2, 5]); for (const [a, b] of st.air) line(s.path.slice(a, b + 1).map((w) => worldToPx(s, w))); c.setLineDash([]);
    c.strokeStyle = col.trace; c.lineWidth = 2.6; for (const [a, b] of st.ink) line(s.path.slice(a, b + 1).map((w) => worldToPx(s, w)));
    const now = S.stateAt(s, st.phi), pen = worldToPx(s, now.P); c.beginPath(); c.arc(pen[0], pen[1], now.lift > 0.5 ? 7 : 5, 0, TAU);
    if (now.lift > 0.5) { c.strokeStyle = col.trace; c.lineWidth = 2; c.stroke(); } else { c.fillStyle = col.trace; c.fill(); }
  }

  // ---------------------------------------------------------------- right: the machine, seen from above with the lid off
  const VIEW = { x0: -100, x1: 100, y0: -206, y1: 90 };
  function drawOut() {
    const dpr = window.devicePixelRatio || 1, W = lay.ow, H = lay.h, c = octx; if (!W) return;
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, outCv.width, outCv.height);
    const cfg = C.CFG, D = C.derive(cfg), s = st.sol, col = { g1: css('--g1'), g1f: css('--g1-fill'), g2: css('--g2'), g2f: css('--g2-fill'), trace: css('--trace'), line: css('--line'), muted: css('--muted'), panel2: css('--panel2'), fg: css('--fg') };
    const sc = Math.min(W / (VIEW.x1 - VIEW.x0), H / (VIEW.y1 - VIEW.y0)) * 0.97, px = 1 / sc;
    c.setTransform(dpr * sc, 0, 0, -dpr * sc, dpr * (W / 2 - sc * (VIEW.x0 + VIEW.x1) / 2), dpr * (H / 2 + sc * (VIEW.y0 + VIEW.y1) / 2));
    c.lineJoin = c.lineCap = 'round';
    const poly = (pts, closed) => { c.beginPath(); pts.forEach((q, i) => (i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]))); if (closed) c.closePath(); };
    c.fillStyle = col.panel2; c.strokeStyle = col.line; c.lineWidth = px; c.beginPath(); c.rect(-78, -204, 156, 144); c.fill(); c.stroke();          // paper
    c.setLineDash([3 * px, 4 * px]); c.strokeStyle = col.muted; c.globalAlpha = 0.5; poly(C.workspaceOutline(cfg, D), true); c.stroke(); c.setLineDash([]); c.globalAlpha = 1;
    const now = s ? S.stateAt(s, st.phi) : Object.assign(C.pose(cfg, D, cfg.thA0 * RAD, cfg.thB0 * RAD), { phi: 0, lift: 1, index: 0 });
    if (s) {                                                                                                                                       // ink laid down so far
      const upto = st.phi >= TAU ? s.N : Math.floor(now.index); c.strokeStyle = col.trace; c.lineWidth = 1.1;
      for (const [a, b] of st.ink) { if (a > upto) break; poly(s.path.slice(a, Math.min(b, upto) + 1)); c.stroke(); }
    }
    c.strokeStyle = col.muted; c.lineWidth = 1.4 * px; c.strokeRect(-cfg.inX - cfg.wall, cfg.inYf - cfg.wall, 2 * (cfg.inX + cfg.wall), cfg.inYb - cfg.inYf + 2 * cfg.wall);
    c.save(); c.rotate(now.phi);                                                                                                                  // the cam stack turns together
    c.beginPath(); c.arc(0, 0, cfg.camR, 0, TAU); c.fillStyle = col.g1f; c.fill(); c.strokeStyle = col.muted; c.lineWidth = px; c.stroke();
    if (s) {
      c.lineWidth = 2 * D.grooveHalf; c.globalAlpha = 0.34; c.strokeStyle = col.g1; poly(s.camA, true); c.stroke(); c.strokeStyle = col.g2; poly(s.camB, true); c.stroke(); c.globalAlpha = 1;
      c.strokeStyle = col.trace; c.lineWidth = 1.3; c.beginPath();                                                                                // lift cam drawn as the rim: bumps = pen in the air
      for (let q = 0; q <= s.N; q += 2) { const a = -q / s.N * TAU, r = cfg.camR + 2 + 3 * s.lift[q % s.N], x = r * Math.cos(a), y = r * Math.sin(a); if (q) c.lineTo(x, y); else c.moveTo(x, y); }
      c.stroke();
    }
    c.beginPath(); c.arc(0, 0, 3, 0, TAU); c.fillStyle = col.muted; c.fill();
    c.restore();
    const fr = cfg.camR + 2 + 3 * now.lift + 2.2; c.beginPath(); c.arc(fr, 0, 2.2, 0, TAU); c.fillStyle = col.trace; c.fill();                        // lift follower sits at the right of the stack
    const O = cfg.O, arm = (th, sign, k) => {                                                                                                     // rocker: follower arm + dog-leg out through the front wall
      const b = [O[0] + cfg.bendR * Math.cos(th + sign * 45 * RAD), O[1] + cfg.bendR * Math.sin(th + sign * 45 * RAD)], e = [O[0] + cfg.L * Math.cos(th), O[1] + cfg.L * Math.sin(th)];
      c.strokeStyle = k; c.globalAlpha = 0.75; c.lineWidth = 6; poly([sign > 0 ? now.QA : now.QB, O, b, e]); c.stroke(); c.globalAlpha = 1; return e;
    };
    const EA = arm(now.thA, 1, col.g1), EB = arm(now.thB, -1, col.g2);
    c.lineWidth = 5; c.globalAlpha = 0.5; c.strokeStyle = col.g1; poly([EA, now.P]); c.stroke(); c.strokeStyle = col.g2; poly([EB, now.P]); c.stroke(); c.globalAlpha = 1;
    for (const [q, k] of [[now.QA, col.g1], [now.QB, col.g2], [EA, col.g1], [EB, col.g2], [O, col.muted]]) { c.beginPath(); c.arc(q[0], q[1], 2.6, 0, TAU); c.fillStyle = k; c.fill(); }
    c.beginPath(); c.arc(now.P[0], now.P[1], now.lift > 0.5 ? 6 : 4, 0, TAU);
    if (now.lift > 0.5) { c.strokeStyle = col.trace; c.lineWidth = 1.6; c.stroke(); } else { c.fillStyle = col.trace; c.fill(); }
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.fillStyle = col.muted; c.font = '12px ' + css('--mono'); c.textAlign = 'right';
    if (s) c.fillText((now.lift > 0.5 ? '抬笔' : '落笔') + '   凸轮转到 ' + Math.round(((st.phi % TAU) + TAU) % TAU / RAD) + '°', W - 12, 46);
  }

  // ---------------------------------------------------------------- layout, animation, input
  function size() {
    const dpr = window.devicePixelRatio || 1, w = Math.round(inCv.parentElement.clientWidth), ow = Math.round(outCv.parentElement.clientWidth);
    const h = Math.max(340, Math.min(600, Math.round(Math.min(w * 0.95, window.innerHeight - 290))));
    if (w > 40 && (w !== lay.w || ow !== lay.ow || h !== lay.h)) { lay.w = w; lay.ow = ow; lay.h = h; inCv.style.height = outCv.style.height = h + 'px'; inCv.width = w * dpr; outCv.width = ow * dpr; inCv.height = outCv.height = h * dpr; drawIn(); drawOut(); }
  }
  let lastT = performance.now();
  function tick(t) { const dt = Math.min(0.05, (t - lastT) / 1000); lastT = t; size(); if (st.playing && st.sol && !st.drawing) { st.phi += TAU * dt / st.period; if (st.phi > 2 * TAU) st.phi -= TAU; drawIn(); drawOut(); } requestAnimationFrame(tick); }
  const posIn = (e) => { const r = inCv.getBoundingClientRect(); return toSketch(e.clientX - r.left, e.clientY - r.top); };
  inCv.addEventListener('pointerdown', (e) => { try { inCv.setPointerCapture(e.pointerId); } catch (_) { } st.drawing = [posIn(e)]; drawIn(); });
  inCv.addEventListener('pointermove', (e) => { if (!st.drawing) return; const p = posIn(e), l = st.drawing[st.drawing.length - 1]; if (Math.hypot(p[0] - l[0], p[1] - l[1]) > 0.004) { st.drawing.push(p); drawIn(); } });
  function endStroke() { const d = st.drawing; if (!d) return; st.drawing = null; st.strokes.push(d); setDemo(null); recompute(); }
  inCv.addEventListener('pointerup', endStroke); inCv.addEventListener('pointercancel', endStroke);
  outCv.addEventListener('pointerdown', (e) => { try { outCv.setPointerCapture(e.pointerId); } catch (_) { } scrub = e.clientX; st.playing = false; outCv.style.cursor = 'grabbing'; });
  outCv.addEventListener('pointermove', (e) => { if (scrub == null) return; st.phi = Math.max(0, st.phi + (e.clientX - scrub) * 0.01); scrub = e.clientX; drawIn(); drawOut(); });
  const endScrub = () => { if (scrub != null) { scrub = null; st.playing = true; outCv.style.cursor = 'grab'; } };
  outCv.addEventListener('pointerup', endScrub); outCv.addEventListener('pointercancel', endScrub);
  function setDemo(name) { for (const x of $('demoSeg').children) x.setAttribute('aria-pressed', String(x.dataset.d === name)); }
  function loadDemo(name) {
    const raw = S.demo(name); let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const s of raw) for (const p of s) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    const k = 0.7 / Math.max(x1 - x0, y1 - y0); st.strokes = raw.map((s) => s.map((p) => [(p[0] - (x0 + x1) / 2) * k, (p[1] - (y0 + y1) / 2) * k])); setDemo(name); recompute();
  }
  $('demoSeg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) loadDemo(b.dataset.d); });
  $('undo').onclick = () => { st.strokes.pop(); setDemo(null); recompute(); };
  $('clear').onclick = () => { st.strokes = []; setDemo(null); recompute(); };
  $('size').addEventListener('input', (e) => { st.maxSize = +e.target.value; $('sizeL').textContent = st.maxSize; recompute(); });
  $('period').addEventListener('input', (e) => { st.period = +e.target.value; $('periodL').textContent = st.period; });
  window.addEventListener('keydown', (e) => { if (e.code === 'Space' && e.target === document.body) { e.preventDefault(); st.playing = !st.playing; } });

  // ---------------------------------------------------------------- start
  function save() { try { localStorage.setItem('drawbox-sign-v1', JSON.stringify({ strokes: st.strokes, maxSize: st.maxSize })); } catch (e) { } }
  size(); requestAnimationFrame(tick); window.addEventListener('resize', size);
  let saved = null; try { saved = JSON.parse(localStorage.getItem('drawbox-sign-v1') || 'null'); } catch (e) { }
  if (saved && Array.isArray(saved.strokes) && saved.strokes.length) { st.strokes = saved.strokes; if (saved.maxSize) { st.maxSize = saved.maxSize; $('size').value = st.maxSize; $('sizeL').textContent = st.maxSize; } recompute(); } else loadDemo('wang');
  window.DBSignApp = { st, recompute, loadDemo };
})();
