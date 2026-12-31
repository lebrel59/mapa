// Mapa — lo que comparten el plano y el 3D: programas, baldosas en la tarjeta gráfica, líneas y letreros.
import {OX, OY, clave} from "./geo.js";

const CAB = "#version 300 es\nprecision highp float; precision highp int; precision highp sampler2D;\n";

export function programa(gl, v, f) {
  const p = gl.createProgram();
  for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) {
    const o = gl.createShader(t);
    gl.shaderSource(o, CAB + s);
    gl.compileShader(o);
    if (!gl.getShaderParameter(o, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(o));
    gl.attachShader(p, o);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p));
  const u = {};
  for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0; i < n; i++) {
    const a = gl.getActiveUniform(p, i).name;
    u[a] = gl.getUniformLocation(p, a);
  }
  return {p, u};
}

/** "#rrggbb" y opacidad -> color ya multiplicado por ella. */
export function color(h, a = 1) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) / 255 * a, (n >> 8 & 255) / 255 * a, (n & 255) / 255 * a, a];
}

/** Las baldosas de fotos, sombreado y alturas: pide solo las que se ven, lo más importante primero, y suelta las que ya no. */
export class Baldosas {
  constructor(gl, almacen, avisar) {
    Object.assign(this, {gl, almacen, avisar});
    const chico = Math.min(screen.width, screen.height) < 700;
    this.topes = {foto: chico ? 150 : 260, sombra: 60, relieve: 700};
    this.mapas = {foto: new Map(), sombra: new Map(), relieve: new Map()};
    this.cuadro = 0;
    this.enCurso = new Set();
    this.fallidas = new Map();
    this.faltan = [];
    this.aniso = gl.getExtension("EXT_texture_filter_anisotropic");
  }
  empezar() { this.cuadro++; this.faltan = []; }

  /** La baldosa si ya está; si no, queda pedida (`prio`: menos es antes; null = no pedirla). */
  dame(tipo, z, c, f, prio) {
    const k = clave(z, c, f), e = this.mapas[tipo].get(k);
    if (e) { e.visto = this.cuadro; return e; }
    if (prio !== null) this.faltan.push([prio, tipo, k]);
    return null;
  }

  /** La baldosa o, mientras llega, la de un nivel más basto: {e, x, y, s} con el trozo que le toca. */
  mejor(tipo, z, c, f, prio) {
    const tope = this.almacen.tope(tipo);
    let pedida = false;
    for (let q = Math.min(z, tope); q >= 0; q--) {
      const d = z - q, cc = c >> d, ff = f >> d;
      if (!this.almacen.hay(tipo, q, cc, ff)) continue;
      const e = this.dame(tipo, q, cc, ff, pedida && q > 1 ? null : prio + (pedida ? -1e6 : 0));
      pedida = true;
      if (e) { const s = 1 / (1 << d); return {e, z: q, x: (c - (cc << d)) * s, y: (f - (ff << d)) * s, s}; }
    }
    return null;
  }

  acabar() {
    this.faltan.sort((a, b) => a[0] - b[0]);
    const ya = performance.now();
    for (const [, tipo, k] of this.faltan) {
      if (this.enCurso.size >= 10) break;
      const id = tipo + k;
      if (this.enCurso.has(id) || this.fallidas.get(id) > ya) continue;
      this.enCurso.add(id);
      this.almacen.baldosa(tipo, k).then(d => this._subir(tipo, k, d), () => this.fallidas.set(id, performance.now() + 5000))
        .finally(() => { this.enCurso.delete(id); this.avisar(); });
    }
    for (const t in this.mapas) {
      const m = this.mapas[t];
      if (m.size <= this.topes[t]) continue;
      const v = [...m].filter(([k, e]) => e.visto < this.cuadro && k >>> 18 > 1).sort((a, b) => a[1].visto - b[1].visto);
      for (const [k, e] of v.slice(0, m.size - this.topes[t])) { this.gl.deleteTexture(e.t); m.delete(k); }
    }
  }
  get quieto() { return !this.enCurso.size && !this.faltan.length; }

  _subir(tipo, k, d) {
    const gl = this.gl, m = this.mapas[tipo];
    if (m.has(k)) return;
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    if (tipo === "relieve") {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, 65, 65, 0, gl.RED, gl.FLOAT, d);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, d);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      if (this.aniso) gl.texParameterf(gl.TEXTURE_2D, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
      d.close();
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    m.set(k, {t, visto: this.cuadro, h: tipo === "relieve" ? d : null});
  }
}

// ------------------------------------------------------------------------------------------------ líneas
// Cada tramo es un rectángulo con las puntas redondas. aA y aB son dos vértices seguidos; el primero de cada línea lleva w = -1.
const PINTA = `
in vec2 vP; flat in float vL, vD, vR; uniform vec4 uColor; uniform vec2 uRaya; uniform bool uRoma; out vec4 sale;
void main() {
  float x = clamp(vP.x, 0.0, vL), d = uRoma ? abs(vP.y) : length(vec2(vP.x - x, vP.y));
  float a = clamp(vR + 0.5 - d, 0.0, 1.0);
  if (uRoma && (vP.x < 0.0 || vP.x > vL)) discard;
  if (uRaya.x > 0.0) { float s = mod(vD + x, uRaya.x + uRaya.y); a *= clamp(min(s, uRaya.x - s) + 0.5, 0.0, 1.0); }
  if (a <= 0.004) discard;
  sale = uColor * a;
}`;
const ESQUINA = `
  vec2 e = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1) * 2.0 - 1.0), t = b - a; float l = length(t);
  t = l > 1e-4 ? t / l : vec2(1.0, 0.0);
  float g = vR + 1.0; vec2 q = vec2(mix(-g, l + g, e.x), e.y * g);
  vP = q; vL = l; vec2 s = a + t * q.x + vec2(-t.y, t.x) * q.y;`;

export class Lineas {
  constructor(gl) {
    this.gl = gl;
    this.plano = programa(gl, `
layout(location=0) in vec4 aA; layout(location=1) in vec4 aB; uniform vec2 uC, uPant; uniform float uM, uR;
out vec2 vP; flat out float vL, vD, vR;
void main() {
  if (aB.w < 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vR = uR; vec2 a = (aA.xy - uC) / uM, b = (aB.xy - uC) / uM; ${ESQUINA}
  vD = max(aA.w, 0.0) / uM; gl_Position = vec4(s * 2.0 / uPant, 0.0, 1.0);
}`, PINTA);
    this.tres = programa(gl, `
layout(location=0) in vec4 aA; layout(location=1) in vec4 aB; uniform vec3 uOjo; uniform mat4 uVP; uniform vec2 uPant, uMengua; uniform float uR, uTira, uCerca;
out vec2 vP; flat out float vL, vD, vR;
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  if (aB.w < 0.0) return;
  vec4 A = uVP * vec4((aA.xyz + vec3(0, 0, 0.8) - uOjo) * uTira, 1.0), B = uVP * vec4((aB.xyz + vec3(0, 0, 0.8) - uOjo) * uTira, 1.0);
  if (A.w < uCerca && B.w < uCerca) return;
  if (A.w < uCerca) A = mix(A, B, (uCerca - A.w) / (B.w - A.w)); else if (B.w < uCerca) B = mix(B, A, (uCerca - B.w) / (A.w - B.w));
  vec3 p = A.xyz / A.w, r = B.xyz / B.w; vec2 a = p.xy * uPant * 0.5, b = r.xy * uPant * 0.5;
  float lejos = mix(A.w, B.w, 0.5); vR = uR * clamp(1.9 - uMengua.x * log2(1.0 + lejos / 40.0), uMengua.y, 1.5); ${ESQUINA}
  vD = 0.0; gl_Position = vec4(s * 2.0 / uPant, mix(p.z, r.z, clamp(q.x / max(l, 1e-3), 0.0, 1.0)), 1.0);
}`, PINTA);
    this.vao = gl.createVertexArray();
    this.hechos = new Map();
  }

  /** El paquete «lineas» ya inflado. */
  leer(b) {
    const v = new DataView(b), n = v.getUint32(0, true), cab = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n)));
    this.capas = cab.capas;
    this.cab = cab;
    this.largos = new Uint32Array(b, 4 + n, cab.lineas);
    this.xyz = Lineas.enteros(new Uint8Array(b, 4 + n + 4 * cab.lineas), cab.n);
  }

  /** Otro archivo de líneas que se pinta con los mismos programas. */
  otras(b) { const o = Object.create(this); o.hechos = new Map(); o.leer(b); return o; }

  /** Enteros guardados por diferencias, eje tras eje y byte tras byte -> Int32Array de 3 en 3. */
  static enteros(u, n) {
    const m = 3 * n, s = new Int32Array(m);
    for (let e = 0; e < 3; e++) {
      let a = 0;
      for (let i = e * n, k = e, f = i + n; i < f; i++, k += 3) {
        a = a + (u[i] | u[i + m] << 8 | u[i + 2 * m] << 16 | u[i + 3 * m] << 24) | 0;
        s[k] = a;
      }
    }
    return s;
  }

  /** El nivel de detalle que toca a `m` metros por píxel, ya en la tarjeta. */
  nivel(capa, m) {
    const v = this.capas[capa];
    let i = v.length - 1;
    while (i > 0 && v[i].tol > 0.75 * m) i--;
    const k = capa + i;
    let h = this.hechos.get(k);
    if (!h) {
      const c = v[i].celdas, ini = c.length ? c[0][4] : 0, fin = c.length ? c.at(-1)[4] + c.at(-1)[5] : 0;
      const a = new Float32Array(4 * (fin - ini)), s = this.xyz;
      let j = ini;
      for (const q of c) for (let l = q[6]; l < q[6] + q[7]; l++) {
        let d = 0;
        for (let r = 0; r < this.largos[l]; r++, j++) {
          const o = 4 * (j - ini);
          a[o] = s[3 * j] / 10; a[o + 1] = s[3 * j + 1] / 10; a[o + 2] = s[3 * j + 2] / 10;
          if (r) d += Math.hypot(a[o] - a[o - 4], a[o + 1] - a[o - 3]);
          a[o + 3] = r ? d : -1;
        }
      }
      h = {b: this.bufer(a), celdas: c.map(q => [q[0], q[1], q[2], q[3], q[4] - ini, q[5]])};
      this.hechos.set(k, h);
    }
    return h;
  }

  bufer(a) {
    const gl = this.gl, b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, a, gl.STATIC_DRAW);
    return b;
  }

  /** Un recorrido suelto (el elegido, un GPX). */
  suelto(lineas) {
    const n = lineas.reduce((s, a) => s + a.length / 3, 0), v = new Float32Array(4 * n);
    let o = 0, x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const a of lineas) for (let i = 0, d = 0; i < a.length; i += 3, o += 4) {
      if (i) d += Math.hypot(a[i] - a[i - 3], a[i + 1] - a[i - 2]);
      v[o] = a[i]; v[o + 1] = a[i + 1]; v[o + 2] = Number.isFinite(a[i + 2]) ? a[i + 2] : 0; v[o + 3] = i ? d : -1;
      x0 = Math.min(x0, a[i]); x1 = Math.max(x1, a[i]); y0 = Math.min(y0, a[i + 1]); y1 = Math.max(y1, a[i + 1]);
    }
    return {b: this.bufer(v), celdas: [[x0, y0, x1, y1, 0, n]], caja: [x0, y0, x1, y1]};
  }

  soltar(h) { if (h) this.gl.deleteBuffer(h.b); }

  /** `pases`: [nivel, color, radio en píxeles, [raya, hueco] o null, puntas romas]. `ve(caja)`: si esa celda se ve. */
  pintar(pr, pases, ve) {
    const gl = this.gl, u = pr.u;
    gl.bindVertexArray(this.vao);
    gl.enableVertexAttribArray(0); gl.enableVertexAttribArray(1);
    gl.vertexAttribDivisor(0, 1); gl.vertexAttribDivisor(1, 1);
    for (const [h, col, r, raya, roma] of pases) {
      gl.uniform4fv(u.uColor, col);
      gl.uniform1f(u.uR, r);
      gl.uniform2f(u.uRaya, ...(raya || [0, 0]));
      gl.uniform1i(u.uRoma, roma ? 1 : 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, h.b);
      let ini = -1, fin = -1;
      const echar = () => {
        if (ini < 0) return;
        gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 16 * ini);
        gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 16, 16 * ini + 16);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, fin - ini - 1);
      };
      for (const c of h.celdas) {
        if (!ve(c)) continue;
        if (c[4] !== fin) { echar(); ini = c[4]; }
        fin = c[4] + c[5];
      }
      echar();
    }
    gl.bindVertexArray(null);
  }
}

// ------------------------------------------------------------------------------------------------ letreros y marcas
export class Sellos {
  constructor(gl) {
    this.gl = gl;
    this.pr = programa(gl, `uniform vec2 uPant, uEn, uTam; uniform float uGiro; out vec2 vT;
void main() { vec2 e = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)); vT = vec2(e.x, 1.0 - e.y); vec2 q = (e - 0.5) * uTam;
  float c = cos(uGiro), s = sin(uGiro); q = vec2(c * q.x + s * q.y, -s * q.x + c * q.y); gl_Position = vec4((uEn + q) * 2.0 / uPant, 0.0, 1.0); }`,
    `in vec2 vT; uniform sampler2D uT; out vec4 sale; void main() { sale = texture(uT, vT); }`);
    this.vao = gl.createVertexArray();
    this.hechos = new Map();
  }
  /** Textura de lo que dibuje `hacer(ctx)`; se guarda con esa clave. */
  sello(k, w, h, dpr, hacer) {
    let s = this.hechos.get(k);
    if (s) { this.hechos.delete(k); this.hechos.set(k, s); return s; }
    const gl = this.gl, c = document.createElement("canvas");
    c.width = Math.ceil(w * dpr); c.height = Math.ceil(h * dpr);
    const x = c.getContext("2d");
    x.scale(dpr, dpr);
    hacer(x);
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    for (const [a, b] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]])
      gl.texParameteri(gl.TEXTURE_2D, a, b);
    s = {t, w: c.width, h: c.height};
    c.width = c.height = 0;                             // en iOS la memoria de los lienzos se suelta así
    this.hechos.set(k, s);
    if (this.hechos.size > 500) { const [k0, s0] = this.hechos.entries().next().value; gl.deleteTexture(s0.t); this.hechos.delete(k0); }
    return s;
  }
  empezar(w, h) {
    const gl = this.gl;
    this.w = w; this.h = h;
    gl.useProgram(this.pr.p);
    gl.bindVertexArray(this.vao);
    gl.uniform2f(this.pr.u.uPant, w, h);
    gl.uniform1i(this.pr.u.uT, 0);
    gl.activeTexture(gl.TEXTURE0);
  }
  /** Centrado en (x, y), en píxeles desde arriba a la izquierda. */
  poner(s, x, y, giro = 0) {
    const gl = this.gl, u = this.pr.u;
    let px = x - this.w / 2, py = this.h / 2 - y;
    if (!giro) { px = Math.round(px - s.w / 2) + s.w / 2; py = Math.round(py - s.h / 2) + s.h / 2; }
    gl.bindTexture(gl.TEXTURE_2D, s.t);
    gl.uniform2f(u.uEn, px, py);
    gl.uniform2f(u.uTam, s.w, s.h);
    gl.uniform1f(u.uGiro, giro);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}

/** Mi posición: el punto y, si se sabe, hacia dónde miro. `giro`: en radianes desde arriba, en el sentido del reloj. */
export function ponerme(sellos, dpr, x, y, giro) {
  if (giro != null) sellos.poner(sellos.sello("cono", 120, 120, dpr, c => {
    const g = c.createRadialGradient(60, 60, 8, 60, 60, 58);
    g.addColorStop(0, "rgba(20,120,255,.75)"); g.addColorStop(1, "rgba(20,120,255,0)");
    c.fillStyle = g; c.beginPath(); c.moveTo(60, 60); c.arc(60, 60, 58, -Math.PI / 2 - 0.45, -Math.PI / 2 + 0.45); c.fill();
  }), x, y, giro || 1e-6);
  sellos.poner(sellos.sello("yo", 30, 30, dpr, c => {
    c.beginPath(); c.arc(15, 15, 12, 0, 7); c.fillStyle = "#fff"; c.shadowColor = "rgba(0,0,0,.5)"; c.shadowBlur = 3; c.fill(); c.shadowBlur = 0;
    c.beginPath(); c.arc(15, 15, 8.5, 0, 7); c.fillStyle = "#1478ff"; c.fill();
  }), x, y);
}
/** Una cima: el icono en su sitio y debajo el nombre y la altura. Mide `anchoCima` × 40; el icono tiene el centro a 12 de arriba. */
const LETRA_CIMA = '650 13px -apple-system,"Segoe UI",system-ui,sans-serif';
let regla = null;
export function anchoCima(texto) {
  regla ||= document.createElement("canvas").getContext("2d");
  regla.font = LETRA_CIMA;
  return Math.max(26, texto ? regla.measureText(texto).width + 10 : 0);
}
export function ponerCima(sellos, dpr, icono, c, x, y) {
  sellos.poner(sellos.sello("cima" + c.i, c.w, 40, dpr, q => {
    if (icono) q.drawImage(icono, c.w / 2 - 12, 0, 24, 24);
    q.font = LETRA_CIMA; q.textAlign = "center"; q.textBaseline = "middle"; q.lineJoin = "round"; q.lineWidth = 4; q.strokeStyle = "rgba(255,255,255,.9)";
    q.strokeText(c.texto, c.w / 2, 32); q.fillStyle = "#4a3326"; q.fillText(c.texto, c.w / 2, 32);
  }), x, y + 8 * dpr);
}
/** Por dónde va el dron: la bolita de Mapa; a medias si la tapa el monte. */
export function ponerMarca(sellos, dpr, x, y, tapada) {
  sellos.poner(sellos.sello("marca" + tapada, 28, 28, dpr, c => {
    c.globalAlpha = tapada ? 0.45 : 1;
    for (const [r, q] of [[12, "#10333d"], [10.5, "#fff"], [7, "#00d5ff"]]) { c.beginPath(); c.arc(14, 14, r, 0, 7); c.fillStyle = q; c.fill(); }
  }), x, y);
}
export const relativo = (x, y) => [x - OX, y - OY];
