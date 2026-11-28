// view3d.js - a small WebGL viewer for the assembled machine. Flat-shaded parts, each moved by its plan pose
// (x, y, rotation about z) plus a lift for the exploded view; drag to orbit, wheel to zoom. z is up.
(function (root) {
  'use strict';
  const VS = 'attribute vec3 p; attribute vec3 n; uniform mat4 vp; uniform vec4 pose; varying vec3 vn;' +
    'void main(){ float c = cos(pose.z), s = sin(pose.z);' +
    ' vn = vec3(n.x*c - n.y*s, n.x*s + n.y*c, n.z);' +
    ' gl_Position = vp * vec4(p.x*c - p.y*s + pose.x, p.x*s + p.y*c + pose.y, p.z + pose.w, 1.0); }';
  const FS = 'precision mediump float; varying vec3 vn; uniform vec3 col; uniform float unlit;' +
    'void main(){ vec3 nn = normalize(vn);' +
    ' float d = max(dot(nn, normalize(vec3(0.35, -0.55, 0.76))), 0.0), f = max(dot(nn, normalize(vec3(-0.6, 0.5, 0.3))), 0.0);' +
    ' gl_FragColor = vec4(col * mix(0.40 + 0.52*d + 0.16*f, 1.0, unlit), 1.0); }';

  function mul(a, b) { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; }
  function perspective(fovy, aspect, near, far) { const f = 1 / Math.tan(fovy / 2), o = new Float32Array(16); o[0] = f / aspect; o[5] = f; o[10] = (far + near) / (near - far); o[11] = -1; o[14] = 2 * far * near / (near - far); return o; }
  function lookAt(eye, at) {           // up = +z
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const f = norm(sub(at, eye)), s = norm(cross(f, [0, 0, 1])), u = cross(s, f);
    return new Float32Array([s[0], u[0], -f[0], 0, s[1], u[1], -f[1], 0, s[2], u[2], -f[2], 0, -dot(s, eye), -dot(u, eye), dot(f, eye), 1]);
  }
  const rgb = (hex) => [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255];

  function create(canvas) {
    const gl = canvas.getContext('webgl', { antialias: true, alpha: true });
    if (!gl) return null;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog); gl.useProgram(prog);
    const loc = { p: gl.getAttribLocation(prog, 'p'), n: gl.getAttribLocation(prog, 'n'), vp: gl.getUniformLocation(prog, 'vp'), pose: gl.getUniformLocation(prog, 'pose'), col: gl.getUniformLocation(prog, 'col'), unlit: gl.getUniformLocation(prog, 'unlit') };
    gl.enable(gl.DEPTH_TEST); gl.enableVertexAttribArray(loc.p); gl.enableVertexAttribArray(loc.n);
    const parts = new Map(), cam = { az: -0.5, el: 0.66, dist: 470, zoom: 1, at: [0, -72, 12] };
    let paper = null, trace = null, traceN = 0, onChange = null; const look = { paper: [0.985, 0.98, 0.965], ink: [0.36, 0.25, 0.72] };

    function buffer(data) { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; }
    function setPart(id, mesh, color) {  // un-indexed triangles with one normal per face -> crisp flat shading
      const old = parts.get(id); if (old) gl.deleteBuffer(old.buf);
      const p = mesh.pos, f = mesh.idx, n = f.length, data = new Float32Array(n * 6);
      for (let t = 0; t < n; t += 3) {
        const a = 3 * f[t], b = 3 * f[t + 1], c = 3 * f[t + 2];
        const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
        [a, b, c].forEach((q, j) => { const o = (t + j) * 6; data[o] = p[q]; data[o + 1] = p[q + 1]; data[o + 2] = p[q + 2]; data[o + 3] = nx; data[o + 4] = ny; data[o + 5] = nz; });
      }
      parts.set(id, { buf: buffer(data), count: n, col: rgb(color) });
    }
    function setPaper(x0, y0, x1, y1) { const q = [x0, y0, x1, y0, x1, y1, x0, y0, x1, y1, x0, y1], d = []; for (let i = 0; i < 12; i += 2) d.push(q[i], q[i + 1], -0.15, 0, 0, 1); if (paper) gl.deleteBuffer(paper); paper = buffer(new Float32Array(d)); }
    function setTrace(pts, up) {         // the ink: a closed ribbon lying on the paper; up[i] > 0.5 = pen lifted there, no ink
      const d = [], w = 0.55, n = pts.length;
      for (let i = 0; i < n; i++) {
        const a = pts[i], dry = up && (up[i] > 0.5 || up[(i + 1) % n] > 0.5), b = dry ? a : pts[(i + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, ox = dry ? 0 : -dy / l * w, oy = dry ? 0 : dx / l * w;
        for (const [x, y] of [[a[0] + ox, a[1] + oy], [a[0] - ox, a[1] - oy], [b[0] - ox, b[1] - oy], [a[0] + ox, a[1] + oy], [b[0] - ox, b[1] - oy], [b[0] + ox, b[1] + oy]]) d.push(x, y, 0.05, 0, 0, 1);
      }
      if (trace) gl.deleteBuffer(trace); trace = buffer(new Float32Array(d)); traceN = n;
    }
    function bind(buf) { gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.vertexAttribPointer(loc.p, 3, gl.FLOAT, false, 24, 0); gl.vertexAttribPointer(loc.n, 3, gl.FLOAT, false, 24, 12); }
    // poses: id -> {x, y, rot, lift, hidden}; inkUpTo: how many path segments are already drawn (0..n)
    function draw(poses, inkUpTo) {
      const w = canvas.width, h = canvas.height; if (!w || !h) return;
      gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const ce = Math.cos(cam.el), dd = cam.dist * cam.zoom, eye = [cam.at[0] + dd * ce * Math.sin(cam.az), cam.at[1] - dd * ce * Math.cos(cam.az), cam.at[2] + dd * Math.sin(cam.el)];
      gl.uniformMatrix4fv(loc.vp, false, mul(perspective(0.5, w / h, 20, 3000), lookAt(eye, cam.at)));
      gl.uniform4f(loc.pose, 0, 0, 0, 0); gl.uniform1f(loc.unlit, 1);
      if (paper) { bind(paper); gl.uniform3f(loc.col, look.paper[0], look.paper[1], look.paper[2]); gl.drawArrays(gl.TRIANGLES, 0, 6); }
      if (trace) { bind(trace); gl.uniform3f(loc.col, look.ink[0], look.ink[1], look.ink[2]); gl.drawArrays(gl.TRIANGLES, 0, 6 * Math.max(0, Math.min(traceN, Math.round(inkUpTo)))); }
      gl.uniform1f(loc.unlit, 0);
      for (const [id, pt] of parts) {
        const ps = poses.get(id); if (!ps || ps.hidden) continue;
        bind(pt.buf); gl.uniform4f(loc.pose, ps.x, ps.y, ps.rot, ps.lift || 0); gl.uniform3f(loc.col, pt.col[0], pt.col[1], pt.col[2]); gl.drawArrays(gl.TRIANGLES, 0, pt.count);
      }
    }
    let drag = null;
    canvas.addEventListener('pointerdown', (e) => { try { canvas.setPointerCapture(e.pointerId); } catch (_) { } drag = [e.clientX, e.clientY]; });
    canvas.addEventListener('pointermove', (e) => { if (!drag) return; cam.az -= (e.clientX - drag[0]) * 0.008; cam.el = Math.max(0.08, Math.min(1.5, cam.el + (e.clientY - drag[1]) * 0.006)); drag = [e.clientX, e.clientY]; if (onChange) onChange(); });
    const end = () => { drag = null; }; canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); cam.dist = Math.max(150, Math.min(900, cam.dist * Math.exp(e.deltaY * 0.0012))); if (onChange) onChange(); }, { passive: false });
    return { setPart, setPaper, setTrace, draw, cam, setLook(paperHex, inkHex) { look.paper = rgb(paperHex); look.ink = rgb(inkHex); }, set onChange(f) { onChange = f; } };
  }
  root.DBView3D = { create };
})(typeof self !== 'undefined' ? self : this);
