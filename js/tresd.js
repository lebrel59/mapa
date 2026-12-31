// Mapa — la isla en 3D y el dron. El terreno se parte en baldosas: finas cerca y bastas lejos, y solo las que se ven.
import {OX, OY, X0, Y1, mppDe, clave, acota} from "./geo.js";
import {programa, color, ponerme, ponerMarca, ponerCima} from "./gl.js";
import {Dron} from "./recorrido.js";
import * as E from "./estilo.js";

const HOLGURA = 3, CAMPO = 50 * Math.PI / 180, LEJOS = 250000;      // metros sobre el suelo; ángulo que se ve de arriba abajo
const CIELO = "vec3(.77, .86, .92)";

function malla(gl, n) {
  const v = [], ix = [], m = n + 1;
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) v.push(i / n, j / n, 0);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * m + i; ix.push(a, a + m, a + 1, a + 1, a + m, a + m + 1); }
  const lado = f => {                                               // faldón: tapa las rendijas entre baldosas de distinto detalle
    for (let k = 0; k <= n; k++) {
      const a = f(k), b = v.length / 3;
      v.push(v[3 * a], v[3 * a + 1], 1);
      if (k < n) { const s = f(k + 1); ix.push(a, b, s, s, b, b + 1); }
    }
  };
  lado(k => k); lado(k => n * m + k); lado(k => k * m); lado(k => k * m + n);
  const o = gl.createVertexArray();
  gl.bindVertexArray(o);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(ix), gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return [o, ix.length];
}

export class TresD {
  constructor(app) {
    Object.assign(this, {app, dron: false, tx: 0, ty: 0, tz: 0, dist: 20000, rumbo: 0, incl: -0.7, ojo: [0, 0, 3000], asentar: true});
    this.vuelo = new Dron(this, () => app.alVolar());
    const gl = this.gl = app.gl;
    this.mallas = [malla(gl, 64), malla(gl, 32), malla(gl, 16)];
    this.vacio = gl.createVertexArray();
    this.pT = programa(gl, `layout(location=0) in vec3 aP; uniform mat4 uVP; uniform vec4 uNodo; uniform vec3 uAlt, uTro; uniform float uFalda; uniform vec2 uZ;
uniform sampler2D uH; out vec2 vT, vZ; out float vD;
void main() {
  vec2 g = (uAlt.xy + aP.xy * uAlt.z) * 64.0; ivec2 i = ivec2(clamp(floor(g), 0.0, 63.0)); vec2 f = g - vec2(i);
  float z = mix(mix(texelFetch(uH, i, 0).r, texelFetch(uH, i + ivec2(1, 0), 0).r, f.x), mix(texelFetch(uH, i + ivec2(0, 1), 0).r, texelFetch(uH, i + ivec2(1, 1), 0).r, f.x), f.y);
  vec3 p = vec3(uNodo.x + aP.x * uNodo.w, uNodo.y - aP.y * uNodo.w, z - uNodo.z - aP.z * uFalda);
  vT = uTro.xy + aP.xy * uTro.z; vZ = uZ + aP.xy * uNodo.w; vD = length(p); gl_Position = uVP * vec4(p, 1.0);
}`, `in vec2 vT, vZ; in float vD; uniform sampler2D uT, uM; uniform vec2 uMt; uniform float uFoto, uRaya; out vec4 sale;
void main() {
  vec3 c = texture(uT, vT).rgb; if (uFoto > 0.5) c = pow(c, vec3(0.78));
  vec2 q = vZ / uMt; float s = vZ.x - vZ.y, w = max(fwidth(s), 1e-4), k = texture(uM, clamp(q, 0.0, 1.0)).r;   // rayada en rojo
  if (q.x > 0.0 && q.y > 0.0 && q.x < 1.0 && q.y < 1.0 && k > 0.02) {
    float t = exp2(ceil(log2(max(vD, 40.0) * uRaya))), d = abs(mod(s, t) - 0.5 * t), a = clamp((0.09 * t - d) / w + 0.5, 0.0, 1.0);
    c = mix(c, vec3(.89, 0., .06), smoothstep(0.35, 0.65, k) * mix(0.14, 0.75, a));
  }
  sale = vec4(mix(c, ${CIELO}, 0.75 * (1.0 - exp(-vD / 70000.0))), 1.0);
}`);
    this.pM = programa(gl, `uniform mat4 uVP; uniform float uZ; out float vD;
void main() { vec3 p = vec3((vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) - 0.5) * 240000.0, uZ); vD = 0.0; gl_Position = uVP * vec4(p, 1.0); }`,
    `uniform vec2 uPant; uniform vec3 uA, uB, uC; uniform float uZ; out vec4 sale;
void main() { vec2 q = gl_FragCoord.xy / uPant * 2.0 - 1.0; vec3 d = normalize(uA + uB * q.x + uC * q.y); float l = uZ / min(d.z, -1e-5);
  sale = vec4(mix(vec3(.20, .43, .55), ${CIELO}, 1.0 - exp(-l / 70000.0)), 1.0); }`);
    this.pC = programa(gl, `out vec2 vQ; void main() { vQ = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0; gl_Position = vec4(vQ, 0.0, 1.0); }`,
    `in vec2 vQ; uniform vec3 uA, uB, uC; out vec4 sale; void main() { vec3 d = normalize(uA + uB * vQ.x + uC * vQ.y); sale = vec4(mix(${CIELO}, vec3(.36, .60, .84), smoothstep(0.0, 0.5, d.z)), 1.0); }`);
  }

  mascara(imagen, [x, y, m, w, h]) {
    const gl = this.gl, t = this.tM = gl.createTexture();
    this.zona = {x: x - OX, y: y - OY, w: w * m, h: h * m};
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, imagen);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    imagen.close?.();
  }

  // ------------------------------------------------------------------------------------------ suelo
  /** Altura del suelo (0 = mar) con lo más fino que haya cargado, o null si no hay nada. x, y relativos al origen. */
  suelo(x, y) {
    const m = this.app.baldosas.mapas.relieve, gx = x + OX - X0, gy = Y1 - OY - y;
    if (gx < 0 || gy < 0) return 0;
    for (let z = 6; z >= 0; z--) {
      const t = 512 * mppDe(z), c = Math.floor(gx / t), f = Math.floor(gy / t);
      if (c > 511 || f > 511) return 0;
      const e = m.get(clave(z, c, f));
      if (!e) { if (z === 0 && !this.app.almacen.hay("relieve", 0, c, f)) return 0; continue; }
      const u = (gx / t - c) * 64, v = (gy / t - f) * 64, i = Math.min(63, u | 0), j = Math.min(63, v | 0), a = u - i, b = v - j, h = e.h, o = j * 65 + i;
      return Math.max(0, (h[o] * (1 - a) + h[o + 1] * a) * (1 - b) + (h[o + 65] * (1 - a) + h[o + 66] * a) * b);
    }
    return null;
  }
  tope(x, y) {
    let s = 0;
    for (const [a, b] of [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]]) s = Math.max(s, this.suelo(x + a, y + b) ?? 2430);
    return s + HOLGURA;
  }

  // ------------------------------------------------------------------------------------------ cámara
  get adelante() { const c = Math.cos(this.incl); return [Math.sin(this.rumbo) * c, Math.cos(this.rumbo) * c, Math.sin(this.incl)]; }

  /** De la vista plana a la isla en 3D, mirando al mismo sitio. */
  desdePlano(p) {
    Object.assign(this, {dron: false, tx: p.cx, ty: p.cy, tz: this.suelo(p.cx, p.cy) ?? 0, rumbo: 0, incl: -0.75, asentar: true});
    this.dist = acota(p.mpp * this.app.h / 2 / Math.tan(CAMPO / 2) * 1.1, 400, 70000);
  }
  aPlano(p) {
    const [x, y] = this.dron ? this.ojo : [this.tx, this.ty];
    const d = this.dron ? Math.max(300, 1.5 * (this.ojo[2] - (this.suelo(x, y) ?? 0))) : this.dist;
    p.mpp = d * 2 * Math.tan(CAMPO / 2) / this.app.h; p.cx = x; p.cy = y; p.limitar();
  }
  girar(dx, dy) {
    this.asentar = false;
    if (this.dron) { this.rumbo += dx * 0.0042; this.incl = acota(this.incl - dy * 0.0042, -1.45, 0.9); } else {
      this.rumbo += dx * 0.006; this.incl = acota(this.incl - dy * 0.005, -1.54, -0.06);
    }
  }
  pinza(s, x, y, dx, dy, giro) {
    if (this.dron) return;
    this.asentar = false;
    this.dist = acota(this.dist / s, 60, 90000);
    this.rumbo -= giro;
    const k = this.dist * 2 * Math.tan(CAMPO / 2) / this.app.h, c = Math.cos(this.rumbo), n = Math.sin(this.rumbo), v = dy * k / Math.max(0.35, -Math.sin(this.incl));
    this.tx = acota(this.tx - dx * k * c + v * n, -20000, 20000); this.ty = acota(this.ty + dx * k * n + v * c, -28000, 28000);
    this.tz += ((this.suelo(this.tx, this.ty) ?? this.tz) - this.tz) * 0.3;
  }
  encuadrar([x0, y0, x1, y1]) {
    this.tx = (x0 + x1) / 2; this.ty = (y0 + y1) / 2; this.asentar = true;
    this.dist = acota(Math.max(x1 - x0, y1 - y0, 400) / 2 / Math.tan(CAMPO / 2) * 1.5 * Math.max(1, this.app.h / this.app.w), 600, 70000);
  }

  _camara() {
    const {app} = this;
    if (!this.dron) {
      if (this.asentar) this.tz = this.suelo(this.tx, this.ty) ?? this.tz;
      const a = this.adelante;
      this.ojo = [this.tx - a[0] * this.dist, this.ty - a[1] * this.dist, this.tz - a[2] * this.dist];
      const min = this.tope(this.ojo[0], this.ojo[1]) + 4;
      this.mira = this.incl;
      if (this.ojo[2] < min) { this.ojo[2] = min; this.mira = -Math.atan2(min - this.tz, this.dist * Math.cos(this.incl)); }
    } else {
      this.mira = this.incl;
      this.ojo[2] = Math.max(this.ojo[2], this.vuelo.tope(this.ojo[0], this.ojo[1]));
    }
    const s = Math.sin(this.rumbo), c = Math.cos(this.rumbo), si = Math.sin(this.mira), ci = Math.cos(this.mira);
    const F = this.F = [s * ci, c * ci, si], D = this.D = [c, -s, 0], U = this.U = [-s * si, -c * si, ci];
    const fy = 1 / Math.tan(CAMPO / 2), fx = fy * app.H / app.W, alto = this.ojo[2] - (this.suelo(this.ojo[0], this.ojo[1]) ?? 0);
    const n = this.n = acota(alto * 0.2, 0.5, 60), A = (LEJOS + n) / (LEJOS - n), B = -2 * LEJOS * n / (LEJOS - n);
    this.foco = fy * app.H / 2; this.fx = fx; this.fy = fy;
    this.vp = new Float32Array([D[0] * fx, U[0] * fy, F[0] * A, F[0], D[1] * fx, U[1] * fy, F[1] * A, F[1], D[2] * fx, U[2] * fy, F[2] * A, F[2], 0, 0, B, 0]);
    const mas = (a, b, k) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
    this.planos = [mas(F, D, fx), mas(F, D, -fx), mas(F, U, fy), mas(F, U, -fy)];
  }
  _seVe(x0, y0, z0, x1, y1, z1) {                                   // relativo al ojo
    for (const [a, b, c] of this.planos) if (a * (a > 0 ? x1 : x0) + b * (b > 0 ? y1 : y0) + c * (c > 0 ? z1 : z0) < 0) return false;
    return true;
  }
  _direccion(x, y) {
    const a = (x / this.app.w * 2 - 1) / this.fx, b = (1 - y / this.app.h * 2) / this.fy, {F, D, U} = this, v = [0, 1, 2].map(i => F[i] + D[i] * a + U[i] * b), l = Math.hypot(...v);
    return v.map(q => q / l);
  }
  /** [x, y, distancia] del suelo que hay en ese punto de la pantalla, o null si es cielo. */
  rayo(x, y) {
    const d = this._direccion(x, y), o = this.ojo, bajo = t => o[2] + d[2] * t < (this.suelo(o[0] + d[0] * t, o[1] + d[1] * t) ?? 0);
    for (let t = 1, antes = 0; t < 80000; antes = t, t += Math.max(3, t * 0.008)) if (bajo(t)) {
      for (let i = 0; i < 12; i++) { const m = (antes + t) / 2; if (bajo(m)) t = m; else antes = m; }
      return [o[0] + d[0] * t, o[1] + d[1] * t, t];
    }
    return null;
  }
  enPantalla(x, y, z) {
    const p = [x - this.ojo[0], y - this.ojo[1], z - this.ojo[2]], e = a => a[0] * p[0] + a[1] * p[1] + a[2] * p[2], w = e(this.F);
    return w < this.n ? null : [(e(this.D) * this.fx / w + 1) / 2 * this.app.w, (1 - e(this.U) * this.fy / w) / 2 * this.app.h, w];
  }

  // ------------------------------------------------------------------------------------------ dibujar
  dibujar() {
    const {app, gl} = this, {W, H, dpr} = app, o = (this._camara(), this.ojo), ba = app.baldosas, tipo = app.foto3d ? "foto" : "sombra";
    gl.clearColor(0.77, 0.86, 0.92, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    const rayos = u => { gl.uniform3fv(u.uA, this.F); gl.uniform3fv(u.uB, this.D.map(v => v / this.fx)); gl.uniform3fv(u.uC, this.U.map(v => v / this.fy)); };
    gl.bindVertexArray(this.vacio);
    gl.useProgram(this.pC.p); rayos(this.pC.u); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    gl.useProgram(this.pM.p); rayos(this.pM.u);
    gl.uniformMatrix4fv(this.pM.u.uVP, false, this.vp); gl.uniform1f(this.pM.u.uZ, -o[2]); gl.uniform2f(this.pM.u.uPant, W, H);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    const nodos = this._nodos(tipo), {p, u} = this.pT;
    gl.useProgram(p);
    gl.uniformMatrix4fv(u.uVP, false, this.vp); gl.uniform1i(u.uT, 0); gl.uniform1i(u.uH, 1); gl.uniform1i(u.uM, 2);
    gl.uniform1f(u.uFoto, app.foto3d ? 1 : 0); gl.uniform1f(u.uRaya, 13 * Math.SQRT2 * dpr / this.foco);
    if (this.zona) { gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.tM); gl.uniform2f(u.uMt, this.zona.w, this.zona.h); }
    let malla = null;
    for (const q of nodos) {
      const r = ba.mejor("relieve", q.z, q.c, q.f, q.prio - 0.5), t = ba.mejor(tipo, q.z, q.c, q.f, q.prio);
      if (!r || !t) continue;
      const m = this.mallas[Math.max(0, q.z - 6)];
      if (m !== malla) { gl.bindVertexArray(m[0]); malla = m; }
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, r.e.t);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t.e.t);
      gl.uniform4f(u.uNodo, q.x - o[0], q.y - o[1], o[2], q.t);
      gl.uniform3f(u.uAlt, r.x, r.y, r.s); gl.uniform3f(u.uTro, t.x, t.y, t.s);
      gl.uniform1f(u.uFalda, Math.max(6, q.t * 0.06));
      if (this.zona) gl.uniform2f(u.uZ, q.x - this.zona.x, this.zona.y - q.y); else gl.uniform2f(u.uZ, -1e7, -1e7);
      gl.drawElements(gl.TRIANGLES, m[1], gl.UNSIGNED_SHORT, 0);
    }
    this.cuantas = nodos.length;
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    if (app.lineas.capas) this._lineas();
    gl.depthMask(true); gl.disable(gl.DEPTH_TEST);
    if (app.capas.cimas) this._cimas();
    if (app.yo) {
      const x = app.yo.x - OX, y = app.yo.y - OY, q = this.enPantalla(x, y, (this.suelo(x, y) ?? 0) + 2);
      if (q) { app.sellos.empezar(W, H); ponerme(app.sellos, dpr, q[0] * dpr, q[1] * dpr, null); }
    }
    if (this.dron) {
      const {x, y} = this.vuelo.r.en(this.vuelo.d, this.vuelo.s), z = this.vuelo.r.suelo(x, y), q = this.enPantalla(x, y, z);
      if (q) { app.sellos.empezar(W, H); ponerMarca(app.sellos, dpr, q[0] * dpr, q[1] * dpr, this._tapado(x, y, z)); }
    }
    gl.bindVertexArray(null);
  }
  /** Si el monte tapa ese punto desde la cámara. */
  _tapado(x, y, z) {
    const o = this.ojo;
    for (let f = 0.04; f < 0.96; f += 0.04) if (this.vuelo.r.suelo(o[0] + (x - o[0]) * f, o[1] + (y - o[1]) * f) > o[2] + (z - o[2]) * f + 1) return true;
    return false;
  }

  /** Las cimas que se ven, sin pisarse. Se vuelven a escoger unas veces por segundo; entre medias van pegadas a su sitio. */
  _cimas() {
    const {app} = this, {dpr, w, h} = app, o = this.ojo, ya = performance.now(), foto = [...o, this.rumbo, this.mira, w, h].join();
    if (!this.cimas || foto !== this.cimas.foto && ya - this.cimas.t > 200) {
      const antes = new Set(this.cimas?.v), v = [], cajas = [];
      for (const c of app.cimas) {
        const q = this.enPantalla(c.x, c.y, c.z);
        if (!q || q[2] > (c.nombre ? 30000 : 6000) || q[0] < 0 || q[0] > w || q[1] < 0 || q[1] > h) continue;
        v.push([(antes.has(c) ? -1e6 : 0) + (c.nombre ? 0 : 1e5) + q[2], c, q]);
      }
      v.sort((a, b) => a[0] - b[0]);
      this.cimas = {foto, t: ya, v: []};
      for (const [, c, [x, y]] of v) {
        const r = [x - c.w / 2 - 3, y - 15, x + c.w / 2 + 3, y + 31];
        if (cajas.some(q => q[0] < r[2] && q[2] > r[0] && q[1] < r[3] && q[3] > r[1]) || this._tapada(c)) continue;
        cajas.push(r); this.cimas.v.push(c);
        if (cajas.length >= 60) break;
      }
    } else if (foto !== this.cimas.foto) { clearTimeout(this.luego); this.luego = setTimeout(app.pedir, 220); }
    app.sellos.empezar(app.W, app.H);
    for (const c of [...this.cimas.v].reverse()) { const q = this.enPantalla(c.x, c.y, c.z); if (q) ponerCima(app.sellos, dpr, app.iconoCima, c, q[0] * dpr, q[1] * dpr); }
  }
  _tapada(c) {
    const o = this.ojo;
    for (let i = 1; i < 48; i++) { const f = i / 49; if ((this.suelo(o[0] + (c.x - o[0]) * f, o[1] + (c.y - o[1]) * f) ?? 0) > o[2] + (c.z + 12 - o[2]) * f) return true; }
    return false;
  }

  /** Las baldosas que tocan: una se parte en cuatro mientras sus píxeles se vean más grandes que los de la pantalla. */
  _nodos(tipo) {
    const {app} = this, al = app.almacen, o = this.ojo, sal = [], fondo = Math.max(6, al.tope(tipo)), R = al.tablas.relieve;
    const ir = (z, c, f, za, zb) => {
      const t = 512 * mppDe(z), x = c * t + X0 - OX, y = Y1 - OY - f * t;
      if (z < 7) { const e = R.get(clave(z, c, f)); if (!e) return; za = e.a; zb = e.b; }
      if (!this._seVe(x - o[0], y - t - o[1], za - o[2], x + t - o[0], y - o[1], zb - o[2])) return;
      const d = Math.hypot(Math.max(x - o[0], 0, o[0] - x - t), Math.max(y - t - o[1], 0, o[1] - y), Math.max(za - o[2], 0, o[2] - zb));
      if (z < fondo && mppDe(z) * this.foco > 1.35 * Math.max(d, 1)) {
        for (let i = 0; i < 4; i++) ir(z + 1, 2 * c + (i & 1), 2 * f + (i >> 1), za, zb);
      } else sal.push({z, c, f, x, y, t, prio: z * 100 + d / t});
    };
    for (const k of R.keys()) if (k >>> 18 === 0) ir(0, k >>> 9 & 511, k & 511, 0, 0);
    return sal;
  }

  _lineas() {
    const {app, gl} = this, o = this.ojo, L = app.lineas, {p, u} = L.tres, d = app.dpr;
    gl.useProgram(p);
    gl.uniform3fv(u.uOjo, o); gl.uniformMatrix4fv(u.uVP, false, this.vp); gl.uniform2f(u.uPant, app.W, app.H);
    gl.uniform1f(u.uTira, 0.995); gl.uniform1f(u.uCerca, this.n * 1.02); gl.uniform2f(u.uMengua, 0.15, 0.7);
    const ve = hasta => c => this._seVe(c[0] - o[0], c[1] - o[1], -o[2], c[2] - o[0], c[3] - o[1], 2450 - o[2])
      && Math.hypot(Math.max(c[0] - o[0], 0, o[0] - c[2]), Math.max(c[1] - o[1], 0, o[1] - c[3])) < hasta;
    L.pintar(L.tres, [[L.nivel("3:zona", 0), color(E.ZONA.color), 1.5 * d, null]], ve(1e9));
    if (app.vias) this._vias(ve, d);
    if (this.dron && !this.vuelo.linea) return;
    L.pintar(L.tres, E.pasesSendero("OTRO", L.nivel("3:OTRO", 0), 3, d, 1, true), ve(5000));
    const v = [];
    for (const t of ["SL", "PR", "GR"]) if (app.capas[t]) v.push(...E.pasesSendero(t, L.nivel("3:" + t, 0), 3, d, 1, true));
    for (const g of app.gpx) v.push(...E.pasesSendero("GPX", g.h, 3, d, 1, true));
    if (app.elegido) v.push(...E.pasesElegido(app.elegido.tipo, app.elegido.h, 3, d, true));
    L.pintar(L.tres, v, ve(1e9));
  }

  /** Carreteras y pistas: de cerca con todo su detalle y de lejos más finas y con menos puntos. */
  _vias(ve, d) {
    const {app, gl} = this, L = app.lineas, V = app.vias, u = L.tres.u, o = this.ojo, f = E.GROSOR_VIAS * 1.35;
    const lejos = c => Math.hypot(Math.max(c[0] - o[0], 0, o[0] - c[2]), Math.max(c[1] - o[1], 0, o[1] - c[3])), CERCA = 4096;
    gl.uniform2f(u.uMengua, 0.18, 0.35);
    for (const [k, tol, si] of [["lejos", 99, (c, h) => { const q = lejos(c); return q >= CERCA && q < h; }], ["cerca", 0, (c, h) => { const q = lejos(c); return q < CERCA && q < h; }]]) {
      const v = [["pista", "calle", "local", "tunel", "secundaria", "principal"].filter(c => app.capas[E.CAPA_VIA[c]])].flat();
      for (const borde of [true, false]) for (const c of v) {
        const [col, filo, hasta] = E.VIA3D[c] || [E.VIA[c][0], E.VIA[c][1], 1e9], a = E.VIA[c][2] * f, flojo = app.foto3d && c === "calle" ? 0.5 : app.foto3d && c === "pista" ? 0.75 : 1;
        L.pintar(L.tres, [[V.nivel("3:" + c, tol), color(borde ? filo : col, flojo), (borde ? a + 1.5 * E.GROSOR_VIAS : a) * d / 2, null]], q => si(q, hasta) && ve(1e9)(q));
      }
    }
    gl.uniform2f(u.uMengua, 0.15, 0.7);
  }
}
