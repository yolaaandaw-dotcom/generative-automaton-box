// gears_app.js - the gear-only preview page: draw a stroke, see the handful of gears that redraw it.
(function () {
  'use strict';
  const C = DBCore, F = DBFourier, TAU = Math.PI * 2, $ = (id) => document.getElementById(id);
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  // raw / drawing are in sketch units: origin at the middle of the left canvas, 1 = its shorter side, y down
  const st = { raw: null, drawing: null, close: 'auto', n: 8, auto: true, kmax: 12, optimize: true, sol: null, phi: 0, playing: true, period: 10, demo: null };
  const inCv = $('inCv'), gCv = $('gearCv'), ictx = inCv.getContext('2d'), gctx = gCv.getContext('2d'), lay = { w: 0, h: 0, gw: 0 };

  const densify = (v, closed) => { const p = [], m = closed ? v.length : v.length - 1; for (let i = 0; i < m; i++) { const a = v[i], b = v[(i + 1) % v.length]; for (let j = 0; j < 20; j++) p.push([a[0] + (b[0] - a[0]) * j / 20, a[1] + (b[1] - a[1]) * j / 20]); } if (!closed) p.push(v[v.length - 1]); return p; };
  const DEMOS = {
    heart: () => C.demo('heart'), star: () => C.demo('star'), spiral: () => C.demo('spiral'), wave: () => C.demo('wave'),
    cat: () => densify([[0, 0], [0.3, -1], [1, -0.6], [2, -0.6], [2.7, -1], [3, 0], [3, 1.2], [1.5, 2], [0, 1.2]], true),
    house: () => densify([[0, 0], [1, 0], [1, -0.8], [0.5, -1.3], [0, -0.8]], true),
  };

  // ---------------------------------------------------------------- compute
  function recompute() {
    if (!st.raw) { st.sol = null; refresh(); return; }
    const o = { kmax: st.kmax, close: st.close, optimize: st.optimize, size: 50 };
    let s; try { s = st.auto ? F.solveAuto(st.raw, Object.assign({ tol: 0.5 }, o)) : F.solve(st.raw, Object.assign({ n: st.n }, o)); } catch (e) { console.error(e); s = { ok: false, reason: e.message }; }
    st.sol = s && s.ok ? s : null; st.err = s && !s.ok ? '这一笔太短了，画长一点。' : null;
    if (st.sol && st.auto) { st.n = st.sol.gears.length; $('num').value = st.n; }
    $('numL').textContent = st.n; save(); refresh();
  }
  function refresh() {
    const s = st.sol, cell = (k, v, note) => `<div><small>${k}</small><b>${v}</b>${note ? ` <small style="display:inline">${note}</small>` : ''}</div>`;
    if (!s) {
      $('status').innerHTML = cell('齿轮数', '—') + cell('平均偏差', '—') + cell('最大偏差', '—') + cell('只用圆齿轮时', '—') + cell('其中异形齿轮', '—') + cell('画法', '—');
      $('msg').textContent = st.err || '在左边画一笔，或者点一个示例。'; $('msg').className = 'msg' + (st.err ? ' warn' : ''); $('gearTable').innerHTML = '';
    } else {
      const e = s.err, p = s.plain.err;
      $('status').innerHTML = cell('齿轮数', s.gears.length + ' 个', st.auto ? '自动选的' : '') + cell('平均偏差', e.mean.toFixed(2) + ' mm') + cell('最大偏差', e.max.toFixed(1) + ' mm')
        + cell('只用圆齿轮时', `${s.round.err.mean.toFixed(2)} / ${s.round.err.max.toFixed(1)} mm`, '平均 / 最大') + cell('其中异形齿轮', s.gears.filter((g) => g.odd).length + ' 个', s.family === 'linkage' ? '两根长臂' : '') + cell('画法', s.retrace ? '原路返回' : '闭合图形', s.retrace ? '齿轮成对' : '');
      const q = e.mean <= 0.3 ? ['和你画的几乎重合。', 'ok'] : e.mean <= 0.8 ? ['轮廓对得上，尖角略圆。', ''] : e.mean <= 1.5 ? ['看得出是这个形状，细节被简化了，加几个齿轮会更像。', ''] : ['这一笔对这几个齿轮来说太复杂，只剩大致轮廓。可以加齿轮，或者画简单一点。', 'warn'];
      $('msg').textContent = q[0] + (s.retrace ? '这一笔没有画回起点，要原路返回，齿轮一正一反成对使用，所以同样的齿轮数能表达的细节只有一半。' : ''); $('msg').className = 'msg ' + q[1];
      $('gearTable').innerHTML = '<tr><th>第几节</th><th>转速</th><th>臂长 mm</th><th>起始角度</th><th>齿轮形状</th></tr>' + s.gears.map((g, i) =>
        `<tr><td class="num">${i + 1}</td><td>${g.k > 0 ? '正转' : '反转'} <span class="num">${Math.abs(g.k)}×</span></td><td class="num">${g.r.toFixed(2)}</td><td class="num">${(((g.phase * 180 / Math.PI) % 360 + 360) % 360).toFixed(0)}°</td><td>${g.odd ? `异形，快慢 <span class="num">${g.speed[0].toFixed(2)}–${g.speed[1].toFixed(2)}×</span>，倾角 <span class="num">${g.tilt.toFixed(0)}°</span>` : '圆'}</td></tr>`).join('');
    }
    drawIn(); drawGears();
  }

  // ---------------------------------------------------------------- left: the stroke, the redraw and the chain of arms
  const toPx = (p) => { const M = Math.min(lay.w, lay.h); return [lay.w / 2 + p[0] * M, lay.h / 2 + p[1] * M]; };
  const toSketch = (x, y) => { const M = Math.min(lay.w, lay.h); return [(x - lay.w / 2) / M, (y - lay.h / 2) / M]; };
  const mmToPx = (s, p) => toPx([s.norm.cx + p[0] / s.norm.k, s.norm.cy - p[1] / s.norm.k]);
  function drawIn() {
    const dpr = window.devicePixelRatio || 1, W = lay.w, H = lay.h, c = ictx; if (!W) return;
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    const M = Math.min(W, H), col = { grid: css('--grid'), g1: css('--g1'), g2: css('--g2'), drawn: css('--drawn'), trace: css('--trace'), muted: css('--muted'), line: css('--line') };
    c.strokeStyle = col.grid; c.lineWidth = 1; c.beginPath();
    for (let g = -1.2; g <= 1.2001; g += 0.1) { c.moveTo(W / 2 + g * M, 0); c.lineTo(W / 2 + g * M, H); c.moveTo(0, H / 2 + g * M); c.lineTo(W, H / 2 + g * M); }
    c.stroke(); c.lineJoin = c.lineCap = 'round';
    const line = (pts, closed) => { c.beginPath(); pts.forEach((q, i) => (i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]))); if (closed) c.closePath(); c.stroke(); };
    if (st.drawing) { c.strokeStyle = col.g1; c.lineWidth = 3; line(st.drawing.map(toPx)); return; }
    if (!st.raw) { c.fillStyle = col.muted; c.font = '15px ' + css('--font'); c.textAlign = 'center'; c.fillText('在这里画一笔', W / 2, H / 2); return; }
    c.strokeStyle = col.drawn; c.lineWidth = 2; c.setLineDash([5, 5]); line(st.raw.map(toPx)); c.setLineDash([]);
    const s = st.sol; if (!s) return;
    c.strokeStyle = col.trace; c.lineWidth = 2.5; line(s.path.map((p) => mmToPx(s, p)), true);
    const chain = [], tip = F.penAt(s, st.phi, chain), sc = M / s.norm.k; chain.push([tip[0], tip[1], 0]);
    for (let i = 0; i < chain.length - 1; i++) {
      const a = mmToPx(s, chain[i]), b = mmToPx(s, chain[i + 1]);
      c.strokeStyle = col.line; c.lineWidth = 1; c.beginPath(); c.arc(a[0], a[1], chain[i][2] * sc, 0, TAU); c.stroke();
      c.strokeStyle = s.gears[i].k > 0 ? col.g2 : col.g1; c.lineWidth = 2.5; c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke();
    }
    const pen = mmToPx(s, tip); c.beginPath(); c.arc(pen[0], pen[1], 5, 0, TAU); c.fillStyle = col.trace; c.fill();
  }

  // ---------------------------------------------------------------- right: the gears themselves
  function drawGears() {
    const dpr = window.devicePixelRatio || 1, W = lay.gw, H = lay.h, c = gctx; if (!W) return;
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    const s = st.sol; if (!s) return;
    const col = { g1: css('--g1'), g1f: css('--g1-fill'), g2: css('--g2'), g2f: css('--g2-fill'), trace: css('--trace'), muted: css('--muted'), fg: css('--fg') };
    const n = s.gears.length, top = 34, bot = 30, cols = Math.max(1, Math.min(n, Math.ceil(Math.sqrt(n * W / (H - top - bot))))), rows = Math.ceil(n / cols);
    const cw = W / cols, ch = (H - top - bot) / rows, R = Math.max(14, Math.min(cw, ch - 34) * 0.42), rmax = s.gears[0].r || 1;
    c.textAlign = 'center';
    s.gears.forEach((g, i) => {
      const cx = cw * (i % cols + 0.5), cy = top + ch * (Math.floor(i / cols) + 0.5) - 14, ak = Math.abs(g.k), Rg = R * Math.max(0.5, 1 / Math.sqrt(ak)), T = Math.max(8, Math.round(36 / ak));
      const th = g.k * (st.phi + F.warpAt(g, st.phi)), stroke = g.k > 0 ? col.g2 : col.g1;
      c.beginPath();                   // toothed outline, turning at this gear's own speed
      for (let t = 0; t < T; t++) for (const [f, rr] of [[0, 0.9], [0.2, 1], [0.5, 1], [0.7, 0.9]]) { const a = th + (t + f) / T * TAU, x = cx + Rg * rr * Math.cos(a), y = cy - Rg * rr * Math.sin(a); if (t === 0 && f === 0) c.moveTo(x, y); else c.lineTo(x, y); }
      c.closePath(); c.fillStyle = g.k > 0 ? col.g2f : col.g1f; c.fill(); c.strokeStyle = stroke; c.lineWidth = 1.2; c.stroke();
      const arm = Math.max(4, g.r / rmax * R * 0.86), a = th + g.phase, px = cx + arm * Math.cos(a), py = cy - arm * Math.sin(a);
      c.strokeStyle = stroke; c.lineWidth = 2.5; c.lineCap = 'round'; c.beginPath(); c.moveTo(cx, cy); c.lineTo(px, py); c.stroke();
      c.beginPath(); c.arc(cx, cy, 2.2, 0, TAU); c.fillStyle = stroke; c.fill();
      c.beginPath(); c.arc(px, py, 3.6, 0, TAU); c.fillStyle = col.trace; c.fill();
      c.fillStyle = col.fg; c.font = '12px ' + css('--font'); c.fillText((g.k > 0 ? '正转 ' : '反转 ') + ak + '×', cx, cy + R + 16);
      c.fillStyle = col.muted; c.font = '11px ' + css('--mono'); c.fillText('臂 ' + g.r.toFixed(1) + ' mm' + (g.odd ? ' · 异形' : ''), cx, cy + R + 31);
    });
  }

  // ---------------------------------------------------------------- layout, animation, input
  function size() {
    const dpr = window.devicePixelRatio || 1, w = Math.round(inCv.parentElement.clientWidth), gw = Math.round(gCv.parentElement.clientWidth);
    const h = Math.max(340, Math.min(600, Math.round(Math.min(w * 0.95, window.innerHeight - 270))));
    if (w > 40 && (w !== lay.w || gw !== lay.gw || h !== lay.h)) { lay.w = w; lay.gw = gw; lay.h = h; inCv.style.height = gCv.style.height = h + 'px'; inCv.width = w * dpr; gCv.width = gw * dpr; inCv.height = gCv.height = h * dpr; drawIn(); drawGears(); }
  }
  let lastT = performance.now();
  function tick(t) { const dt = Math.min(0.05, (t - lastT) / 1000); lastT = t; size(); if (st.playing && st.sol && !st.drawing) { st.phi += TAU * dt / st.period; drawIn(); drawGears(); } requestAnimationFrame(tick); }
  const posIn = (e) => { const r = inCv.getBoundingClientRect(); return toSketch(e.clientX - r.left, e.clientY - r.top); };
  inCv.addEventListener('pointerdown', (e) => { try { inCv.setPointerCapture(e.pointerId); } catch (_) { } st.drawing = [posIn(e)]; drawIn(); });
  inCv.addEventListener('pointermove', (e) => { if (!st.drawing) return; const p = posIn(e), l = st.drawing[st.drawing.length - 1]; if (Math.hypot(p[0] - l[0], p[1] - l[1]) > 0.004) { st.drawing.push(p); drawIn(); } });
  function endStroke() {
    const d = st.drawing; if (!d) return; st.drawing = null;
    let x0 = 9, x1 = -9, y0 = 9, y1 = -9; for (const p of d) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    if (d.length < 8 || Math.max(x1 - x0, y1 - y0) < 0.08) { drawIn(); return; }
    st.raw = d; setDemo(null); st.phi = 0; recompute();
  }
  inCv.addEventListener('pointerup', endStroke); inCv.addEventListener('pointercancel', endStroke);
  function seg(id, attr, cb) { $(id).addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; for (const x of $(id).children) x.setAttribute('aria-pressed', String(x === b)); cb(b.dataset[attr]); }); }
  const press = (id, attr, v) => { for (const x of $(id).children) x.setAttribute('aria-pressed', String(x.dataset[attr] === String(v))); };
  function setDemo(name) { st.demo = name; press('demoSeg', 'd', name); }
  function loadDemo(name) {
    const pts = DEMOS[name](); let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of pts) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    const k = 0.6 / Math.max(x1 - x0, y1 - y0); st.raw = pts.map((p) => [(p[0] - (x0 + x1) / 2) * k, (p[1] - (y0 + y1) / 2) * k]); setDemo(name); st.phi = 0; recompute();
  }
  seg('demoSeg', 'd', loadDemo);
  seg('closeSeg', 'c', (v) => { st.close = v; recompute(); });
  seg('kSeg', 'k', (v) => { st.kmax = +v; recompute(); });
  seg('optSeg', 'o', (v) => { st.optimize = v === '1'; recompute(); });
  seg('autoSeg', 'a', (v) => { st.auto = v === '1'; recompute(); });
  $('num').addEventListener('input', (e) => { st.n = +e.target.value; st.auto = false; press('autoSeg', 'a', 0); recompute(); });
  window.addEventListener('keydown', (e) => { if (e.code === 'Space' && e.target === document.body) { e.preventDefault(); st.playing = !st.playing; } });

  // ---------------------------------------------------------------- start
  function save() { try { localStorage.setItem('drawbox-gears-v1', JSON.stringify({ raw: st.raw, close: st.close, n: st.n, auto: st.auto, kmax: st.kmax })); } catch (e) { } }
  size(); requestAnimationFrame(tick); window.addEventListener('resize', size);
  let saved = null; try { saved = JSON.parse(localStorage.getItem('drawbox-gears-v1') || localStorage.getItem('drawbox-v1') || 'null'); } catch (e) { }
  if (saved && Array.isArray(saved.raw) && saved.raw.length >= 8) {
    st.raw = saved.raw; st.close = saved.close === 'line' ? 'loop' : saved.close || 'auto'; if (saved.n) st.n = saved.n; if (saved.auto === false) st.auto = false; if (saved.kmax) st.kmax = saved.kmax;
    press('closeSeg', 'c', st.close); press('autoSeg', 'a', st.auto ? 1 : 0); press('kSeg', 'k', st.kmax); $('num').value = st.n; recompute();
  } else loadDemo('heart');
  window.DBGears = { st, recompute };
})();
