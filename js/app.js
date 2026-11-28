// app.js - the page: sketch on the left, the machine (top view or 3-D) on the right, STL export.
(function () {
  'use strict';
  const C = DBCore, G = DBGeom, P = DBParts, TAU = C.TAU, RAD = C.RAD, $ = (id) => document.getElementById(id);
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  // raw / drawing are in "sketch units": origin at the middle of the left canvas, 1 = its shorter side, y down
  const st = { raw: null, drawing: null, close: 'auto', cfg: Object.assign({}, C.CFG), sol: null, fixed: null, custom: null, phi: 0, playing: true, view: 'top', explode: 0, lid: true, period: 10, glDirty: true, err: null };
  const inCv = $('inCv'), topCv = $('topCv'), glCv = $('glCv'), ictx = inCv.getContext('2d'), tctx = topCv.getContext('2d'), lay = { iw: 0, ih: 0, ow: 0, oh: 0 };
  let gl = null, scrub = null;

  const STEPS = [
    '摆杆 A：长臂从盒子正面下面那条槽由里向外穿出去，圆孔套在盒底靠前的小圆柱上，小销钉朝上。',
    '小齿轮（带长轴的那个）：底面的孔套在盒底靠后的小圆柱上。',
    '凸轮 A（带齿的大盘）：有凹槽的一面朝下放进去，让摆杆 A 的销钉落进凹槽，齿和小齿轮咬上。',
    '中隔板：小圆柱朝上，四个缺角对准四根立柱放下去，小齿轮的轴从孔里穿上来。',
    '摆杆 B：长臂从正面上面那条槽穿出去，圆孔套在中隔板的小圆柱上，销钉朝上。',
    '凸轮 B（带轴的大盘）：轴朝下，穿过中隔板和凸轮 A 中间的 D 形孔（转一下凸轮 A，对准平边），一直插到盒底的小坑里，同时让摆杆 B 的销钉落进凹槽。',
    '盖上盒盖（四个孔对准立柱顶上的小圆柱），把摇柄按到露出来的 D 形轴头上。',
    '把纸放在盒子正前方，用胶带贴住。笔筒立在纸上，前臂 A 的大环从上面套进笔筒，另一头搭在摆杆 A 的末端上，插一根销钉。',
    '前臂 B（带高环的，高环朝下）同样套进笔筒，另一头搭在摆杆 B 的末端上，插另一根销钉。',
    '把笔插进笔筒，笔尖靠自重落在纸上。朝一个方向摇 4 圈，画完一遍。',
  ];

  // ---------------------------------------------------------------- helpers
  const all = () => (st.fixed ? [...st.fixed, ...(st.custom || [])] : []);
  function setMsg(t, cls) { const e = $('msg'); e.textContent = t; e.className = 'msg ' + (cls || ''); }
  let toastT; function toast(t) { const e = $('toast'); e.textContent = t; e.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove('show'), 2200); }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const toPx = (p) => { const M = Math.min(lay.iw, lay.ih); return [lay.iw / 2 + p[0] * M, lay.ih / 2 + p[1] * M]; };
  const toSketch = (x, y) => { const M = Math.min(lay.iw, lay.ih); return [(x - lay.iw / 2) / M, (y - lay.ih / 2) / M]; };
  const worldToSketch = (s, w) => [s.norm.cx + (w[0] - s.fit.tx) / s.fit.k * s.norm.s, s.norm.cy - (w[1] - s.fit.ty) / s.fit.k * s.norm.s];
  function neutral() { const D = C.derive(st.cfg), ps = C.pose(st.cfg, D, st.cfg.thA0 * RAD, st.cfg.thB0 * RAD); ps.phi = 0; return ps; }
  const stateNow = () => (st.sol ? C.stateAt(st.sol, st.phi) : neutral());
  function printSize(p) { const b = G.bounds(G.unionAll(p.slabs.map((s) => s.reg))); return [b[2] - b[0], b[3] - b[1], Math.max(...p.slabs.map((s) => s.z1)) - Math.min(...p.slabs.map((s) => s.z0))]; }

  // ---------------------------------------------------------------- compute
  function rebuildFixed() { st.fixed = P.buildFixed(st.cfg); st.glDirty = true; }
  function recompute() {
    st.err = null;
    if (!st.fixed) return;
    if (!st.raw) { st.sol = null; st.custom = null; refresh(); return; }
    try {
      const sol = C.solve(st.raw, { close: st.close, cfg: st.cfg });
      if (!sol.ok) { st.sol = null; st.custom = null; st.err = sol.reason === 'fit' ? '这一笔放不进机器够得着的范围，换个形状试试。' : '这一笔太短了，画长一点。'; }
      else { st.sol = sol; st.custom = P.buildCustom(sol); st.phi = 0; }
    } catch (e) { st.sol = null; st.custom = null; st.err = '计算出错：' + e.message; console.error(e); }
    st.glDirty = true; save(); refresh();
  }
  function refresh() {
    const s = st.sol, cell = (k, v, note) => `<div><small>${k}</small><b>${v}</b>${note ? ` <small style="display:inline">${note}</small>` : ''}</div>`;
    $('dlAll').disabled = $('dlCustom').disabled = !s;
    if (!s) { $('status').innerHTML = cell('图案大小', '—') + cell('摇几圈画完一遍', st.fixed ? C.derive(st.cfg).ratio + ' 圈' : '—') + cell('凸轮压力角', '—') + cell('收尾方式', '—') + cell('盒盖上的图案', '—'); setMsg(st.err || (st.fixed ? '在左边画一笔，或者点一个示例。' : '正在准备零件…'), st.err ? 'warn' : ''); }
    else {
      const a = s.alphaMax, feel = a <= 38 ? '顺畅' : a <= 46 ? '可以' : a <= 51 ? '偏紧' : '太陡';
      const emb = st.custom.find((p) => p.id === 'lid').embossScale;
      $('status').innerHTML = cell('图案大小', `${s.size.w.toFixed(0)} × ${s.size.h.toFixed(0)} mm`) + cell('摇几圈画完一遍', s.D.ratio + ' 圈') + cell('凸轮压力角', a.toFixed(0) + '°', feel + '，越小越顺')
        + cell('收尾方式', s.gap < 0.03 ? '本来就闭合' : s.mode === 'line' ? '直线连回起点' : '原路返回') + cell('盒盖上的图案', emb > 0.995 ? '1:1 原大' : '缩到 ' + Math.round(emb * 100) + '%');
      const notes = [];
      if (s.tooComplex) notes.push('这一笔太复杂，这个尺寸的凸轮带不动：已经缩小并磨圆到极限，摇起来仍可能卡。画简单一点会更好');
      else {
        if (s.shrunk) notes.push(`这一笔比较复杂，为了让凸轮带得动，图案缩小到了 ${Math.round(s.scale * 100)}%`);
        if (s.smoothed) notes.push(`细节被磨圆了一些（平均偏 ${s.dev.mean.toFixed(1)} mm，最多 ${s.dev.max.toFixed(1)} mm），紫线是实际会画出来的样子`);
        if (s.mode === 'retrace' && s.gap >= 0.03) notes.push('这一笔没有画回起点，机器会沿原路走回去，所以每条线画两遍');
        if (s.mode === 'line' && s.gap >= 0.03) notes.push('这一笔没有画回起点，机器会多画一条直线连回去');
      }
      setMsg(notes.length ? notes.join('；') + '。' : '机器能照原样画出来，可以下载了。', s.tooComplex ? 'warn' : notes.length ? '' : 'ok');
    }
    const rows = all().filter((p) => p.file).map((p) => { const d = printSize(p); return `<tr><td class="num">${p.file}.stl</td><td>${p.zh}${p.custom ? '<span class="tag">每张图重新打印</span>' : ''}</td><td class="num">${d[0].toFixed(0)} × ${d[1].toFixed(0)} × ${d[2].toFixed(1)}</td></tr>`; });
    $('partsTable').innerHTML = '<tr><th>文件</th><th>零件</th><th>打印尺寸 mm</th></tr>' + rows.join('') + (s ? '' : '<tr><td colspan="3" style="color:var(--muted)">画一笔之后，这里会多出凸轮 A、凸轮 B 和盒盖。</td></tr>');
    drawIn(); drawOut();
  }

  // ---------------------------------------------------------------- left canvas: the sketch
  function drawIn() {
    const dpr = window.devicePixelRatio || 1, W = lay.iw, H = lay.ih, c = ictx; if (!W) return;
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    const M = Math.min(W, H), col = { grid: css('--grid'), g1: css('--g1'), drawn: css('--drawn'), trace: css('--trace'), muted: css('--muted') };
    c.strokeStyle = col.grid; c.lineWidth = 1; c.beginPath();
    for (let g = -1.2; g <= 1.2001; g += 0.1) { c.moveTo(W / 2 + g * M, 0); c.lineTo(W / 2 + g * M, H); c.moveTo(0, H / 2 + g * M); c.lineTo(W, H / 2 + g * M); }
    c.stroke(); c.lineJoin = c.lineCap = 'round';
    const line = (pts, closed) => { c.beginPath(); pts.forEach((p, i) => { const q = toPx(p); if (i) c.lineTo(q[0], q[1]); else c.moveTo(q[0], q[1]); }); if (closed) c.closePath(); c.stroke(); };
    if (st.drawing) { c.strokeStyle = col.g1; c.lineWidth = 3; line(st.drawing); return; }
    if (!st.raw) { c.fillStyle = col.muted; c.font = '15px ' + css('--font'); c.textAlign = 'center'; c.fillText('在这里画一笔', W / 2, H / 2); return; }
    c.strokeStyle = col.drawn; c.lineWidth = 2; c.setLineDash([5, 5]); line(st.raw); c.setLineDash([]);
    const s = st.sol; if (!s) return;
    c.strokeStyle = col.trace; c.lineWidth = 2.5; line(s.path.map((w) => worldToSketch(s, w)), true);
    const pen = toPx(worldToSketch(s, C.stateAt(s, st.phi).P)); c.beginPath(); c.arc(pen[0], pen[1], 5, 0, TAU); c.fillStyle = col.trace; c.fill();
  }

  // ---------------------------------------------------------------- right canvas: x-ray top view
  const VIEW = { x0: -100, x1: 100, y0: -206, y1: 88 };
  function p2d(p, key) {
    const k = '_p2d_' + (key || 'outline'); if (p[k]) return p[k];
    const path = new Path2D(), rs = key ? G.rings(p[key]) : P.outline(p);
    for (const r of rs) { r.forEach((q, i) => (i ? path.lineTo(q[0], q[1]) : path.moveTo(q[0], q[1]))); path.closePath(); }
    return (p[k] = path);
  }
  function drawTop() {
    const dpr = window.devicePixelRatio || 1, W = lay.ow, H = lay.oh, c = tctx; if (!W) return;
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, topCv.width, topCv.height);
    const col = { g1: css('--g1'), g1f: css('--g1-fill'), g2: css('--g2'), g2f: css('--g2-fill'), trace: css('--trace'), link: css('--link'), line: css('--line'), paper: css('--paper'), shell: css('--shell'), muted: css('--muted') };
    if (!st.fixed) return;
    const sc = Math.min(W / (VIEW.x1 - VIEW.x0), H / (VIEW.y1 - VIEW.y0)) * 0.97, px = 1 / sc, s = st.sol, state = stateNow(), cfg = st.cfg;
    c.setTransform(dpr * sc, 0, 0, -dpr * sc, dpr * (W / 2 - sc * (VIEW.x0 + VIEW.x1) / 2), dpr * (H / 2 + sc * (VIEW.y0 + VIEW.y1) / 2));
    c.lineJoin = c.lineCap = 'round';
    const poly = (pts, closed) => { c.beginPath(); pts.forEach((q, i) => (i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]))); if (closed) c.closePath(); };
    c.fillStyle = col.paper; c.strokeStyle = col.line; c.lineWidth = px; c.beginPath(); c.rect(-74, -204, 148, 144); c.fill(); c.stroke();
    c.setLineDash([3 * px, 4 * px]); c.strokeStyle = col.muted; c.globalAlpha = 0.5; poly(C.workspaceOutline(cfg, C.derive(cfg)), true); c.stroke(); c.setLineDash([]); c.globalAlpha = 1;
    if (s) {
      c.strokeStyle = col.trace; c.globalAlpha = 0.22; c.lineWidth = 1.1; poly(s.path, true); c.stroke(); c.globalAlpha = 1;
      const n = st.phi >= TAU ? C.N : Math.floor(state.index); c.lineWidth = 1.3;
      if (n >= C.N) { poly(s.path, true); c.stroke(); } else if (n > 0) { poly(s.path.slice(0, n + 1).concat([state.P])); c.stroke(); }
    }
    const byId = new Map(all().map((p) => [p.id, p]));
    const draw = (id, fill, stroke, alpha, key) => {
      const p = byId.get(id); if (!p) return; const t = p.pose(state);
      c.save(); c.translate(t.x, t.y); c.rotate(t.rot); c.globalAlpha = alpha == null ? 1 : alpha;
      if (fill) { c.fillStyle = fill; c.fill(p2d(p, key), 'evenodd'); }
      if (stroke) { c.globalAlpha = 1; c.strokeStyle = stroke; c.lineWidth = 1.1 * px; c.stroke(p2d(p, key)); }
      c.restore();
    };
    draw('box', col.shell, null, 0.16);
    draw('camA', col.g1f, col.g1); draw('camA', col.g1, null, 0.3, 'groove');
    draw('pinion', col.link, col.link, 0.3);
    draw('rockA', col.g1, col.g1, 0.55);
    draw('camB', col.g2f, col.g2); draw('camB', col.g2, null, 0.3, 'groove');
    draw('rockB', col.g2, col.g2, 0.55);
    c.strokeStyle = col.shell; c.lineWidth = 1.6 * px; c.strokeRect(-cfg.inX, cfg.inYf, 2 * cfg.inX, cfg.inYb - cfg.inYf);
    c.strokeRect(-cfg.inX - cfg.wall, cfg.inYf - cfg.wall, 2 * (cfg.inX + cfg.wall), cfg.inYb - cfg.inYf + 2 * cfg.wall);
    draw('linkA', col.g1, col.g1, 0.3); draw('linkB', col.g2, col.g2, 0.3);
    draw('pinA', col.link, null, 0.9); draw('pinB', col.link, null, 0.9);
    draw('tube', col.trace, col.trace, 0.3); draw('crank', col.link, col.link, 0.45);
    for (const [q, k] of [[state.QA, col.g1], [state.QB, col.g2]]) { c.beginPath(); c.arc(q[0], q[1], cfg.pinR, 0, TAU); c.fillStyle = k; c.fill(); }
    c.beginPath(); c.arc(state.P[0], state.P[1], 1.6, 0, TAU); c.fillStyle = col.trace; c.fill();
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.fillStyle = col.muted; c.font = '12px ' + css('--mono'); c.textAlign = 'right';
    if (s) c.fillText('摇柄 第 ' + (((st.phi % TAU) / TAU * s.D.ratio)).toFixed(1) + ' / ' + s.D.ratio + ' 圈', W - 12, 46);
  }

  // ---------------------------------------------------------------- right canvas: 3-D
  function draw3d() {
    if (gl === false) return;
    if (!gl) {
      if (typeof DBView3D === 'undefined') { gl = false; setMsg('立体视图的脚本没有加载上，刷新一下页面再试。', 'warn'); return; }
      try { gl = DBView3D.create(glCv) || false; } catch (e) { console.error(e); gl = false; }
      if (!gl) { setMsg('这个浏览器开不了 WebGL，立体视图用不了（俯视图和下载不受影响）。', 'warn'); return; }
      gl.onChange = () => { if (!st.playing || !st.sol) draw3d(); };
    }
    if (st.glDirty) {
      for (const p of all()) gl.setPart(p.id, P.mesh(p), p.color);
      gl.setPaper(-74, -204, 74, -60); if (st.sol) gl.setTrace(st.sol.path);
      st.glDirty = false;
    }
    const state = stateNow(), poses = new Map();
    for (const p of all()) { const t = p.pose(state); poses.set(p.id, { x: t.x, y: t.y, rot: t.rot, lift: st.explode * p.explode * 15, hidden: (p.id === 'lid' && !st.lid) || (!st.sol && p.custom) }); }
    gl.cam.at[2] = 12 + st.explode * 52; gl.cam.zoom = 1 + st.explode * 0.42;
    gl.draw(poses, st.sol ? (st.phi >= TAU ? C.N : state.index) : 0);
  }
  function drawOut() { if (st.view === '3d') draw3d(); else drawTop(); }

  // ---------------------------------------------------------------- layout + animation
  function size() {
    const dpr = window.devicePixelRatio || 1, iw = Math.round(inCv.parentElement.clientWidth), ow = Math.round(topCv.parentElement.clientWidth);
    const h = Math.max(340, Math.min(600, Math.round(Math.min(iw * 1.05, window.innerHeight - 250))));
    if (iw > 40 && (iw !== lay.iw || h !== lay.ih)) { lay.iw = iw; lay.ih = h; inCv.style.height = h + 'px'; inCv.width = iw * dpr; inCv.height = h * dpr; drawIn(); }
    if (ow > 40 && (ow !== lay.ow || h !== lay.oh)) { lay.ow = ow; lay.oh = h; for (const cv of [topCv, glCv]) { cv.style.height = h + 'px'; cv.width = ow * dpr; cv.height = h * dpr; } drawOut(); }
  }
  let lastT = performance.now();
  function tick(t) {
    const dt = Math.min(0.05, (t - lastT) / 1000); lastT = t; size();
    if (st.playing && st.sol && !st.drawing) { st.phi += TAU * dt / st.period; if (st.phi > 2 * TAU) st.phi -= TAU; drawOut(); drawIn(); }
    requestAnimationFrame(tick);
  }

  // ---------------------------------------------------------------- input
  const posIn = (e) => { const r = inCv.getBoundingClientRect(); return toSketch(e.clientX - r.left, e.clientY - r.top); };
  inCv.addEventListener('pointerdown', (e) => { try { inCv.setPointerCapture(e.pointerId); } catch (_) { } st.drawing = [posIn(e)]; drawIn(); });
  inCv.addEventListener('pointermove', (e) => { if (!st.drawing) return; const p = posIn(e), l = st.drawing[st.drawing.length - 1]; if (Math.hypot(p[0] - l[0], p[1] - l[1]) > 0.004) { st.drawing.push(p); drawIn(); } });
  function endStroke() {
    const d = st.drawing; if (!d) return; st.drawing = null;
    let x0 = 9, x1 = -9, y0 = 9, y1 = -9; for (const p of d) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    if (d.length < 8 || Math.max(x1 - x0, y1 - y0) < 0.08) { toast('画长一点'); drawIn(); return; }
    st.raw = d; setDemo(null); recompute();
  }
  inCv.addEventListener('pointerup', endStroke); inCv.addEventListener('pointercancel', endStroke);
  for (const cv of [topCv]) {
    cv.addEventListener('pointerdown', (e) => { try { cv.setPointerCapture(e.pointerId); } catch (_) { } scrub = e.clientX; st.playing = false; cv.style.cursor = 'grabbing'; });
    cv.addEventListener('pointermove', (e) => { if (scrub == null) return; st.phi = Math.max(0, st.phi + (e.clientX - scrub) * 0.012); scrub = e.clientX; drawOut(); drawIn(); });
    const end = () => { if (scrub != null) { scrub = null; st.playing = true; cv.style.cursor = 'grab'; } };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  }
  function seg(id, attr, cb) { $(id).addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; for (const x of $(id).children) x.setAttribute('aria-pressed', String(x === b)); cb(b.dataset[attr]); }); }
  function setDemo(name) { for (const x of $('demoSeg').children) x.setAttribute('aria-pressed', String(x.dataset.d === name)); }
  function loadDemo(name) {
    const pts = C.demo(name); let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of pts) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    const k = 0.62 / Math.max(x1 - x0, y1 - y0); st.raw = pts.map((p) => [(p[0] - (x0 + x1) / 2) * k, (p[1] - (y0 + y1) / 2) * k]); setDemo(name); recompute();
  }
  seg('demoSeg', 'd', loadDemo);
  seg('closeSeg', 'c', (v) => { st.close = v; recompute(); });
  seg('viewSeg', 'v', (v) => { st.view = v; topCv.hidden = v !== 'top'; glCv.hidden = v !== '3d'; $('glBar').hidden = v !== '3d'; $('topLegend').hidden = v !== 'top'; $('outHint').textContent = v === 'top' ? '左右拖动可以手动摇' : '拖动旋转，滚轮缩放'; lay.ow = 0; size(); drawOut(); });
  $('explode').addEventListener('input', (e) => { st.explode = +e.target.value; drawOut(); });
  $('lidOn').addEventListener('change', (e) => { st.lid = e.target.checked; drawOut(); });
  $('period').addEventListener('input', (e) => { st.period = Math.max(3, Math.min(60, +e.target.value || 10)); });
  for (const id of ['penD', 'clear']) $(id).addEventListener('change', () => {
    st.cfg = Object.assign({}, C.CFG, { penD: Math.max(6, Math.min(16, +$('penD').value || 11.5)), grooveClear: Math.max(0.2, Math.min(0.8, +$('clear').value || 0.4)) });
    rebuildFixed(); recompute();
  });
  window.addEventListener('keydown', (e) => { if (e.code === 'Space' && e.target === document.body) { e.preventDefault(); st.playing = !st.playing; } });

  // ---------------------------------------------------------------- export
  function readme(only) {
    const s = st.sol, list = (only ? st.custom : all()).filter((p) => p.file);
    return ['一笔画盒子 - 打印文件', '', `图案大小 ${s.size.w.toFixed(0)} x ${s.size.h.toFixed(0)} mm，摇 ${s.D.ratio} 圈画完一遍。凸轮最大压力角 ${s.alphaMax.toFixed(0)} 度。`,
      only ? '这个压缩包只有跟图案有关的 3 个零件（凸轮 A、凸轮 B、盒盖），其余零件和之前打印的通用。' : '凸轮 A、凸轮 B、盒盖是按这张图生成的；其余零件对任何图案都通用，换图时不用重打。', '',
      '零件（打印尺寸 mm）：', ...list.map((p) => { const d = printSize(p); return `  ${p.file}.stl  ${p.zh}  ${d[0].toFixed(0)} x ${d[1].toFixed(0)} x ${d[2].toFixed(1)}`; }), '',
      '打印：', '  每个 STL 已经按打印朝向摆好（平的一面贴床），都不需要支撑。', '  层高 0.2 mm，3 圈壁，填充 15-20%，PLA 即可。08_elbow_pin_x2 要打印 2 个。',
      '  盒体正面两条槽的上沿是桥接，凸轮的凹槽底是平底，都能直接打。', `  笔筒内孔按直径 ${st.cfg.penD} mm 的笔做的；凹槽比销钉每边宽 ${st.cfg.grooveClear} mm。`, '',
      '装配：', ...STEPS.map((t, i) => `  ${i + 1}. ${t}`), '',
      '说明：', '  没有抬笔机构，所以只能画一笔连到底的图案。', '  笔筒底部会在纸上滑动，建议用干得快的笔。', ''].join('\n');
  }
  function svg() {
    const s = st.sol, f = (v) => v.toFixed(2), z = s.size;
    return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${f(z.w + 4)}mm" height="${f(z.h + 4)}mm" viewBox="${f(z.x0 - 2)} ${f(-z.y1 - 2)} ${f(z.w + 4)} ${f(z.h + 4)}">\n  <desc>机器实际画出的笔迹，原大。</desc>\n  <polygon fill="none" stroke="#6a4bbf" stroke-width="0.5" points="${s.path.map((p) => f(p[0]) + ',' + f(-p[1])).join(' ')}"/>\n</svg>\n`;
  }
  async function download(only) {
    if (!st.sol) return;
    setMsg('正在生成 STL…'); await sleep(30);
    try {
      const zip = new JSZip(), bad = [];
      for (const p of (only ? st.custom : all()).filter((q) => q.file)) { if (P.mesh(p).open) bad.push(p.zh); zip.file(p.file + '.stl', G.stl(P.printMesh(p))); await sleep(0); }
      zip.file('README.txt', readme(only)); zip.file('drawing.svg', svg());
      zip.file('design.json', JSON.stringify({ version: 1, raw: st.raw.map((p) => [+p[0].toFixed(4), +p[1].toFixed(4)]), close: st.close, penD: st.cfg.penD, grooveClear: st.cfg.grooveClear }));
      const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' }), a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = only ? 'drawbox_this_drawing.zip' : 'drawbox_all_parts.zip'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      refresh(); if (bad.length) setMsg('已下载，但这些零件的网格没有完全封闭，切片前请检查：' + bad.join('、'), 'warn'); else toast('已下载 ' + a.download);
    } catch (e) { console.error(e); setMsg('生成失败：' + e.message, 'warn'); }
  }
  $('dlAll').onclick = () => download(false); $('dlCustom').onclick = () => download(true);

  // ---------------------------------------------------------------- start
  function save() { try { localStorage.setItem('drawbox-v1', JSON.stringify({ raw: st.raw, close: st.close })); } catch (e) { } }
  $('steps').innerHTML = STEPS.map((t) => `<li>${t}</li>`).join('');
  size(); refresh(); requestAnimationFrame(tick); window.addEventListener('resize', size);
  setTimeout(() => {
    rebuildFixed();
    let saved = null; try { saved = JSON.parse(localStorage.getItem('drawbox-v1') || 'null'); } catch (e) { }
    if (saved && Array.isArray(saved.raw) && saved.raw.length >= 8) { st.raw = saved.raw; st.close = saved.close || 'auto'; for (const x of $('closeSeg').children) x.setAttribute('aria-pressed', String(x.dataset.c === st.close)); recompute(); }
    else loadDemo('heart');
  }, 40);
  window.DBApp = { st, recompute, download };
})();
