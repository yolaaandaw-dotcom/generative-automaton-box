// viewline.js - the same viewer as view3d.js, drawn as a line drawing: flat fills, an outline wherever one part ends and
// another begins, and a line along every sharp edge. Hidden lines are not shown.
// How: the scene is first rendered into a texture holding the face normal (rgb) and a part number (alpha); a second pass
// looks at each pixel's neighbours and draws a line where the part number changes or the normal turns by more than ~29 deg.
(function (root) {
  'use strict';
  const VS = 'attribute vec3 p; attribute vec3 n; uniform mat4 vp; uniform vec4 pose; uniform vec3 tilt; varying vec3 vn;' +
    'void main(){ float c = cos(pose.z), s = sin(pose.z);' +
    ' vn = vec3(n.x*c - n.y*s, n.x*s + n.y*c, n.z);' +
    ' float X = p.x*c - p.y*s + pose.x, Y = p.x*s + p.y*c + pose.y;' +
    ' gl_Position = vp * vec4(X, Y, p.z + pose.w + max(0.0, tilt.x*X + tilt.y*Y + tilt.z), 1.0); }';   // tilt: a small lean, drawn as a shear. Only upward: what is behind the hinge line (the track's two eyes) stays where it is
  const FS = 'precision mediump float; varying vec3 vn; uniform float id;' +
    'void main(){ gl_FragColor = vec4(normalize(vn) * 0.5 + 0.5, id); }';
  const VS2 = 'attribute vec2 q; varying vec2 uv; void main(){ uv = q * 0.5 + 0.5; gl_Position = vec4(q, 0.0, 1.0); }';
  const FS2 = 'precision mediump float; varying vec2 uv; uniform sampler2D tex, pal; uniform vec2 px; uniform vec3 line; uniform float wide;' +
    'float diff(vec4 c, vec2 o, float thr){ vec4 t = texture2D(tex, uv + o); return max(step(0.0019, abs(t.a - c.a)), step(thr, distance(t.rgb, c.rgb))); }' +
    'void main(){ vec4 c = texture2D(tex, uv);' +
    ' vec4 f = texture2D(pal, vec2((c.a * 255.0 + 0.5) / 256.0, 0.5));' +
    ' float soft = f.a < 0.999 && f.a > 0.5 ? 1.0 : 0.0, thr = mix(0.25, 9.0, soft);' +   // soft parts (the case, with its stepped round edge) get outlines only
    ' float e = diff(c, vec2(px.x, 0.0), thr) + diff(c, vec2(0.0, px.y), thr) + wide * (diff(c, vec2(-px.x, 0.0), thr) + diff(c, vec2(0.0, -px.y), thr));' +
    ' e = clamp(e, 0.0, 1.0);' +
    ' float tone = mix(0.93 + 0.07 * (c.b * 2.0 - 1.0), 1.0, soft);' +                       // faces that look up are a touch lighter
    ' float a = max(step(0.5, f.a), e); gl_FragColor = vec4(mix(f.rgb * tone, line, e) * a, a); }';

  function mul(a, b) { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; }
  function perspective(fovy, aspect, near, far) { const f = 1 / Math.tan(fovy / 2), o = new Float32Array(16); o[0] = f / aspect; o[5] = f; o[10] = (far + near) / (near - far); o[11] = -1; o[14] = 2 * far * near / (near - far); return o; }
  function lookAt(eye, at) {
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const f = norm(sub(at, eye)), s = norm(cross(f, [0, 0, 1])), u = cross(s, f);
    return new Float32Array([s[0], u[0], -f[0], 0, s[1], u[1], -f[1], 0, s[2], u[2], -f[2], 0, -dot(s, eye), -dot(u, eye), dot(f, eye), 1]);
  }
  const rgb = (hex) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

  function create(canvas) {
    const gl = canvas.getContext('webgl', { antialias: false, alpha: true, premultipliedAlpha: true });
    if (!gl) return null;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const program = (vs, fs) => { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p); return p; };
    const p1 = program(VS, FS), p2 = program(VS2, FS2);
    const l1 = { p: gl.getAttribLocation(p1, 'p'), n: gl.getAttribLocation(p1, 'n'), vp: gl.getUniformLocation(p1, 'vp'), pose: gl.getUniformLocation(p1, 'pose'), tilt: gl.getUniformLocation(p1, 'tilt'), id: gl.getUniformLocation(p1, 'id') };
    const l2 = { q: gl.getAttribLocation(p2, 'q'), tex: gl.getUniformLocation(p2, 'tex'), pal: gl.getUniformLocation(p2, 'pal'), px: gl.getUniformLocation(p2, 'px'), line: gl.getUniformLocation(p2, 'line'), wide: gl.getUniformLocation(p2, 'wide') };
    const quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    const tex = gl.createTexture(), palTex = gl.createTexture(), fbo = gl.createFramebuffer(), depth = gl.createRenderbuffer(); let fw = 0, fh = 0;
    const nearest = (t) => { gl.bindTexture(gl.TEXTURE_2D, t); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE); };
    nearest(tex); nearest(palTex);
    function target(w, h) {
      if (w === fw && h === fh) return; fw = w; fh = h;
      gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindRenderbuffer(gl.RENDERBUFFER, depth); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    }
    // palette: entry 0 = nothing, 1 = paper, 2 = ink, 3.. = parts in the order they were added
    const pal = new Uint8Array(256 * 4), parts = new Map(), cam = { az: -0.5, el: 0.66, dist: 470, zoom: 1, at: [0, -72, 12] };
    const look = { line: [21, 62, 159] }; let nextId = 3, palDirty = true, paper = null, trace = null, traceN = 0, onChange = null;
    const setPal = (i, c, a) => { pal[4 * i] = c[0]; pal[4 * i + 1] = c[1]; pal[4 * i + 2] = c[2]; pal[4 * i + 3] = a; palDirty = true; };
    setPal(1, [255, 255, 255], 255); setPal(2, [24, 87, 214], 255);

    function buffer(data) { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; }
    function setPart(id, mesh, fill, soft) {     // soft: outline only, no lines along its own edges
      const old = parts.get(id); if (old) gl.deleteBuffer(old.buf);
      const p = mesh.pos, f = mesh.idx, n = f.length, data = new Float32Array(n * 6);
      for (let t = 0; t < n; t += 3) {
        const a = 3 * f[t], b = 3 * f[t + 1], c = 3 * f[t + 2];
        const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
        [a, b, c].forEach((q, j) => { const o = (t + j) * 6; data[o] = p[q]; data[o + 1] = p[q + 1]; data[o + 2] = p[q + 2]; data[o + 3] = nx; data[o + 4] = ny; data[o + 5] = nz; });
      }
      const num = old ? old.num : nextId++; parts.set(id, { buf: buffer(data), count: n, num }); setPal(num, rgb(fill), soft ? 254 : 255);
    }
    function clear() { for (const pt of parts.values()) gl.deleteBuffer(pt.buf); parts.clear(); nextId = 3; }   // forget every part (the page changes to the other version of the machine)
    function setPaper(x0, y0, x1, y1) { const q = [x0, y0, x1, y0, x1, y1, x0, y0, x1, y1, x0, y1], d = []; for (let i = 0; i < 12; i += 2) d.push(q[i], q[i + 1], -0.15, 0, 0, 1); if (paper) gl.deleteBuffer(paper); paper = buffer(new Float32Array(d)); }
    function setTrace(pts, up) {
      const d = [], w = 0.6, n = pts.length;
      for (let i = 0; i < n; i++) {
        const a = pts[i], dry = up && (up[i] > 0.5 || up[(i + 1) % n] > 0.5), b = dry ? a : pts[(i + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, ox = dry ? 0 : -dy / l * w, oy = dry ? 0 : dx / l * w;
        for (const [x, y] of [[a[0] + ox, a[1] + oy], [a[0] - ox, a[1] - oy], [b[0] - ox, b[1] - oy], [a[0] + ox, a[1] + oy], [b[0] - ox, b[1] - oy], [b[0] + ox, b[1] + oy]]) d.push(x, y, 0.05, 0, 0, 1);
      }
      if (trace) gl.deleteBuffer(trace); trace = buffer(new Float32Array(d)); traceN = n;
    }
    function bind(buf) { gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.vertexAttribPointer(l1.p, 3, gl.FLOAT, false, 24, 0); gl.vertexAttribPointer(l1.n, 3, gl.FLOAT, false, 24, 12); }
    function draw(poses, inkUpTo) {
      const w = canvas.width, h = canvas.height; if (!w || !h) return;
      target(w, h);
      // pass 1: normals and part numbers
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, w, h); gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST);
      gl.clearColor(0.5, 0.5, 0.5, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.useProgram(p1); gl.enableVertexAttribArray(l1.p); gl.enableVertexAttribArray(l1.n);
      const ce = Math.cos(cam.el), dd = cam.dist * cam.zoom, eye = [cam.at[0] + dd * ce * Math.sin(cam.az), cam.at[1] - dd * ce * Math.cos(cam.az), cam.at[2] + dd * Math.sin(cam.el)];
      gl.uniformMatrix4fv(l1.vp, false, mul(perspective(0.5, w / h, 20, 3000), lookAt(eye, cam.at)));
      gl.uniform4f(l1.pose, 0, 0, 0, 0); gl.uniform3f(l1.tilt, 0, 0, 0);
      if (paper) { bind(paper); gl.uniform1f(l1.id, 1 / 255); gl.drawArrays(gl.TRIANGLES, 0, 6); }
      if (trace) { bind(trace); gl.uniform1f(l1.id, 2 / 255); gl.drawArrays(gl.TRIANGLES, 0, 6 * Math.max(0, Math.min(traceN, Math.round(inkUpTo)))); }
      for (const [id, pt] of parts) {
        const ps = poses.get(id); if (!ps || ps.hidden) continue;
        bind(pt.buf); gl.uniform4f(l1.pose, ps.x, ps.y, ps.rot, ps.lift || 0); { const tl = ps.tilt; gl.uniform3f(l1.tilt, tl ? tl[0] : 0, tl ? tl[1] : 0, tl ? tl[2] : 0); } gl.uniform1f(l1.id, pt.num / 255); gl.drawArrays(gl.TRIANGLES, 0, pt.count);
      }
      gl.disableVertexAttribArray(l1.n);
      // pass 2: fills and lines
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, w, h); gl.disable(gl.DEPTH_TEST); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(p2); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.enableVertexAttribArray(l2.q); gl.vertexAttribPointer(l2.q, 2, gl.FLOAT, false, 0, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, palTex); if (palDirty) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, pal); palDirty = false; }
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(l2.tex, 0); gl.uniform1i(l2.pal, 1); gl.uniform2f(l2.px, 1 / w, 1 / h); gl.uniform3f(l2.line, look.line[0] / 255, look.line[1] / 255, look.line[2] / 255);
      gl.uniform1f(l2.wide, (window.devicePixelRatio || 1) >= 1.5 ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    let drag = null;
    canvas.addEventListener('pointerdown', (e) => { try { canvas.setPointerCapture(e.pointerId); } catch (_) { } drag = [e.clientX, e.clientY]; });
    canvas.addEventListener('pointermove', (e) => { if (!drag) return; cam.az -= (e.clientX - drag[0]) * 0.008; cam.el = Math.max(0.08, Math.min(1.5, cam.el + (e.clientY - drag[1]) * 0.006)); drag = [e.clientX, e.clientY]; if (onChange) onChange(); });
    const end = () => { drag = null; }; canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); cam.dist = Math.max(150, Math.min(900, cam.dist * Math.exp(e.deltaY * 0.0012))); if (onChange) onChange(); }, { passive: false });
    return { setPart, clear, setPaper, setTrace, draw, cam, setLook(paperHex, inkHex, lineHex) { setPal(1, rgb(paperHex), 255); setPal(2, rgb(inkHex), 255); if (lineHex) look.line = rgb(lineHex); }, set onChange(f) { onChange = f; } };
  }
  root.DBViewLine = { create };
})(typeof self !== 'undefined' ? self : this);
