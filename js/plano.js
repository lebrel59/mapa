// Mapa — la isla desde arriba.
import {OX, OY, X0, Y1, mppDe, acota} from "./geo.js";
import {programa, color, ponerme, ponerCima} from "./gl.js";
import * as E from "./estilo.js";

const LETRA = '-apple-system,"Segoe UI",system-ui,sans-serif';
// tamaño, peso, color, cursiva, metros por punto desde los que se ve
const NOMBRE = {ciudad: [16.5, 700, "#1d2430", 0, 999], pueblo: [14.5, 650, "#232b38", 0, 120], aldea: [13.5, 600, "#39414d", 0, 16],
  caserio: [13, 600, "#454c57", 0, 9], barrio: [13, 600, "#454c57", 0, 11], paraje: [12.5, 500, "#5c5140", 1, 5]};
const PASOS = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82, 0.11, 0.89, 0.05, 0.95];

class Hueco {
  d = new Map();
  *_c(r) { for (let i = Math.floor(r[0] / 80); i <= Math.floor(r[2] / 80); i++) for (let j = Math.floor(r[1] / 80); j <= Math.floor(r[3] / 80); j++) yield i * 100003 + j; }
  libre(r) {
    for (const c of this._c(r)) for (const q of this.d.get(c) || []) if (q[0] < r[2] && q[2] > r[0] && q[1] < r[3] && q[3] > r[1]) return false;
    return true;
  }
  ocupar(r) { for (const c of this._c(r)) { const v = this.d.get(c); if (v) v.push(r); else this.d.set(c, [r]); } }
}

export class Plano {
  constructor(app) {
    Object.assign(this, {app, cx: 0, cy: 0, mpp: 60});  // centro relativo al origen; metros por punto de pantalla
    const gl = this.gl = app.gl;
    this.pFoto = programa(gl, `uniform vec4 uCaja, uTrozo; out vec2 vT;
void main() { vec2 e = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)); vT = uTrozo.xy + e * uTrozo.zw; gl_Position = vec4(mix(uCaja.xy, uCaja.zw, e), 0.0, 1.0); }`,
    `in vec2 vT; uniform sampler2D uT; out vec4 sale; void main() { sale = vec4(texture(uT, vT).rgb, 1.0); }`);
    this.pArea = programa(gl, `layout(location=0) in vec2 aP; uniform vec2 uC, uPant; uniform float uM; void main() { gl_Position = vec4((aP - uC) / uM * 2.0 / uPant, 0.0, 1.0); }`,
    `uniform vec4 uColor; uniform vec3 uRaya; uniform float uLlena; out vec4 sale;
void main() { float a = 1.0;
  if (uRaya.x > 0.0) { float s = mod(gl_FragCoord.x + gl_FragCoord.y + uRaya.z, uRaya.x), d = min(s, uRaya.x - s); a = mix(uLlena, uColor.a, clamp((uRaya.y - d) * 0.7071 + 0.5, 0.0, 1.0)); sale = vec4(uColor.rgb, 1.0) * a; }
  else sale = uColor; }`);
    this.pCirculo = programa(gl, `uniform vec2 uPant, uEn; uniform float uR; out vec2 vP;
void main() { vP = (vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0) * (uR + 2.0); gl_Position = vec4((uEn + vP) * 2.0 / uPant, 0.0, 1.0); }`,
    `in vec2 vP; uniform float uR, uB; out vec4 sale; void main() { float d = length(vP), a = clamp(uR + 0.5 - d, 0.0, 1.0), b = a * clamp(d - uR + uB, 0.0, 1.0);
  float q = 0.16 * a + 0.64 * b; sale = vec4(vec3(0.08, 0.47, 1.0) * q, q); }`);
    this.vacio = gl.createVertexArray();
    this.colocados = new Map();
    this.medir = document.createElement("canvas").getContext("2d");
  }

  areas(tm, tz) {
    const gl = this.gl, hacer = a => {
      const v = gl.createVertexArray(), b = gl.createBuffer();
      gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, a, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null);
      return [v, a.length / 2];
    };
    this.mar = hacer(tm); this.zona = hacer(tz);
  }

  get minimo() { return this.app.almacen.max ? 0.06 : 0.15; }
  limitar() {
    this.mpp = acota(this.mpp, this.minimo, 130);
    this.cx = acota(this.cx, -17000, 17000); this.cy = acota(this.cy, -25000, 26000);
  }
  /** Que quepa esa caja en lo que dejan libre los paneles. */
  encuadrar([x0, y0, x1, y1], minimo = 0.5) {
    const l = this.app.libre();
    this.mpp = Math.max(minimo, (x1 - x0) / (l.w * 0.86), (y1 - y0) / (l.h * 0.86));
    this.limitar();
    this.cx = (x0 + x1) / 2 - (l.x + l.w / 2 - this.app.w / 2) * this.mpp;
    this.cy = (y0 + y1) / 2 + (l.y + l.h / 2 - this.app.h / 2) * this.mpp;
  }
  centrar(x, y, mpp = this.mpp) { this.encuadrar([x, y, x, y], mpp); }
  isla() { this.encuadrar([-14900, -21700, 13500, 24200]); }

  mover(dx, dy) { this.cx -= dx * this.mpp; this.cy += dy * this.mpp; this.limitar(); }
  pinza(s, x, y, dx, dy) {
    const [mx, my] = this.enMapa(x - dx, y - dy);
    this.mpp = acota(this.mpp / s, this.minimo, 130);
    this.cx = mx - (x - this.app.w / 2) * this.mpp; this.cy = my + (y - this.app.h / 2) * this.mpp;
    this.limitar();
  }
  enMapa(x, y) { return [this.cx + (x - this.app.w / 2) * this.mpp, this.cy - (y - this.app.h / 2) * this.mpp]; }
  enPantalla(x, y) { return [(x - this.cx) / this.mpp + this.app.w / 2, this.app.h / 2 - (y - this.cy) / this.mpp]; }

  // ------------------------------------------------------------------------------------------ dibujar
  dibujar() {
    const {app, gl} = this, {W, H, dpr} = app, m = this.mpp / dpr, foto = app.foto;
    gl.disable(gl.DEPTH_TEST);
    gl.clearColor(...color(E.PAPEL)); gl.clear(gl.COLOR_BUFFER_BIT);
    const mx = W / 2 * m, my = H / 2 * m, caja = [this.cx - mx, this.cy - my, this.cx + mx, this.cy + my];
    const aire = 14 * this.mpp, ve = c => c[0] < caja[2] + aire && c[2] > caja[0] - aire && c[1] < caja[3] + aire && c[3] > caja[1] - aire;

    // el fondo, por baldosas
    gl.disable(gl.BLEND);
    gl.useProgram(this.pFoto.p); gl.bindVertexArray(this.vacio); gl.activeTexture(gl.TEXTURE0); gl.uniform1i(this.pFoto.u.uT, 0);
    const tipo = foto ? "foto" : "sombra", z = acota(Math.ceil(Math.log2(51.2 / m) - 0.25), 0, app.almacen.tope(tipo)), t = 512 * mppDe(z);
    const c0 = Math.floor((caja[0] + OX - X0) / t), c1 = Math.floor((caja[2] + OX - X0) / t), f0 = Math.floor((Y1 - OY - caja[3]) / t), f1 = Math.floor((Y1 - OY - caja[1]) / t);
    for (let f = Math.max(0, f0); f <= f1; f++) for (let c = Math.max(0, c0); c <= c1; c++) {
      if (c > 511 || f > 511) continue;
      const q = app.baldosas.mejor(tipo, z, c, f, Math.hypot(c - (c0 + c1) / 2, f - (f0 + f1) / 2));
      if (!q) continue;
      const x = c * t + X0 - OX, y = Y1 - OY - f * t;
      gl.bindTexture(gl.TEXTURE_2D, q.e.t);
      gl.uniform4f(this.pFoto.u.uCaja, (x - this.cx) / mx, (y - this.cy) / my, (x + t - this.cx) / mx, (y - t - this.cy) / my);
      gl.uniform4f(this.pFoto.u.uTrozo, q.x, q.y, q.s, q.s);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (!app.lineas.capas) return;
    this._area(this.mar, color(E.MAR), m, null);

    const L = app.lineas, mpp = this.mpp, pases = [[L.nivel("costa", m), color(E.ORILLA), 0.6 * dpr, null]];
    for (const k of ["c10", "c50", "c100", "c200"]) {
      const [an, hasta] = E.CURVA[k];
      if (mpp <= (foto ? hasta * 0.6 : hasta))
        pases.push([L.nivel(k, m), color(foto ? "#fff3d6" : "#a8763e", k === "c10" ? (foto ? 0.28 : 0.45) : foto ? 0.42 : 0.6), an * dpr / 2, null, true]);
    }
    const f = E.anchoVia(mpp) * E.GROSOR_VIAS, gv = E.GROSOR_VIAS, vias = ["pista", "calle", "local", "tunel", "secundaria", "principal"].filter(c => mpp <= E.VIA[c][3] && app.capas[E.CAPA_VIA[c]]);
    for (const c of vias) {
      const an = E.VIA[c][2] * f, fino = an < 2 * gv;
      pases.push([L.nivel("v:" + c, m), color(E.VIA[c][1]), (fino ? Math.max(0.75, an * (c === "pista" ? 0.62 : 0.8)) * dpr : Math.max(1, an * dpr) + Math.max(1, 1.6 * gv * dpr)) / 2,
        c === "tunel" && !fino ? [3 * an * dpr, 2.4 * an * dpr] : null]);
    }
    for (const c of vias) { const an = E.VIA[c][2] * f; if (an >= 2 * gv) pases.push([L.nivel("v:" + c, m), color(E.VIA[c][0]), an * dpr / 2, null]); }
    this._lineas(pases, ve, m);

    const raya = E.ZONA.separa * Math.SQRT2 * dpr;
    this._area(this.zona, color(E.ZONA.color, 1).map((v, i) => i < 3 ? v : E.ZONA.raya), m,
      [raya, E.ZONA.ancho * Math.SQRT2 * dpr / 2, (((caja[0] + caja[1]) / m) % raya + raya) % raya]);
    const sobre = [[L.nivel("zona", m), color(E.ZONA.color), E.ZONA.borde * dpr / 2, null]];
    for (const t of E.ORDEN) if (app.capas[t] !== false) sobre.push(...E.pasesSendero(t, L.nivel("s:" + t, m), mpp, dpr));
    for (const g of app.gpx) sobre.push(...E.pasesSendero("GPX", g.h, mpp, dpr));
    if (app.elegido) sobre.push(...E.pasesElegido(app.elegido.tipo, app.elegido.h, mpp, dpr));
    this._lineas(sobre, ve, m);
    this._letreros(ve);
  }

  _lineas(pases, ve, m) {
    const {gl, app} = this, p = app.lineas.plano;
    gl.useProgram(p.p);
    gl.uniform2f(p.u.uC, this.cx, this.cy); gl.uniform2f(p.u.uPant, app.W, app.H); gl.uniform1f(p.u.uM, m);
    app.lineas.pintar(p, pases, ve);
  }
  _area([v, n], col, m, raya) {
    const {gl, app} = this, {p, u} = this.pArea;
    gl.useProgram(p); gl.bindVertexArray(v);
    gl.uniform2f(u.uC, this.cx, this.cy); gl.uniform2f(u.uPant, app.W, app.H); gl.uniform1f(u.uM, m);
    gl.uniform4fv(u.uColor, col); gl.uniform3f(u.uRaya, ...(raya || [0, 0, 0])); gl.uniform1f(u.uLlena, E.ZONA.relleno);
    gl.drawArrays(gl.TRIANGLES, 0, n); gl.bindVertexArray(null);
  }

  _letreros(ve) {
    const {app, gl} = this, {W, H, dpr} = app, S = app.sellos;
    if (app.yo) {
      const [x, y] = this.enPantalla(app.yo.x - OX, app.yo.y - OY), {p, u} = this.pCirculo;
      gl.useProgram(p); gl.bindVertexArray(this.vacio);
      gl.uniform2f(u.uPant, W, H); gl.uniform2f(u.uEn, x * dpr - W / 2, H / 2 - y * dpr); gl.uniform1f(u.uR, app.yo.margen / this.mpp * dpr); gl.uniform1f(u.uB, 1.5 * dpr);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    S.empezar(W, H);
    for (const r of this.sitios()) {
      const a = 90 * this.mpp;
      if (!ve([r.x - a, r.y - a / 4, r.x + a, r.y + a / 4])) continue;
      const [x, y] = this.enPantalla(r.x, r.y);
      if (r.cima) { ponerCima(S, dpr, app.iconoCima, r.cima, x * dpr, y * dpr); continue; }
      S.poner(r.placa ? this.placa(r.t, r.n) : this.nombre(r.t, r.n), x * dpr, y * dpr);
    }
    const e = app.elegido;
    if (e) for (const [t, a, i] of [["Fin", e.lineas.at(-1), e.lineas.at(-1).length - 3], ["Inicio", e.lineas[0], 0]]) {
      const [x, y] = this.enPantalla(a[i], a[i + 1]);
      S.poner(this.placa("punta", t), x * dpr, (y - 17) * dpr);
    }
    if (app.yo) { const [x, y] = this.enPantalla(app.yo.x - OX, app.yo.y - OY); ponerme(S, dpr, x * dpr, y * dpr, app.yo.rumbo == null ? null : app.yo.rumbo * Math.PI / 180); }
    gl.bindVertexArray(null);
  }

  ancho(t, letra) { this.medir.font = letra; return this.medir.measureText(t).width; }
  letra(t) { const n = NOMBRE[t]; return `${n[3] ? "italic " : ""}${n[1]} ${n[0]}px ${LETRA}`; }
  nombre(t, texto) {
    const l = this.letra(t), h = NOMBRE[t][0] * 1.5, w = this.ancho(texto, l) + 10;
    return this.app.sellos.sello(t + texto, w, h, this.app.dpr, c => {
      c.font = l; c.textAlign = "center"; c.textBaseline = "middle"; c.lineJoin = "round"; c.lineWidth = 4; c.strokeStyle = "rgba(255,255,255,.88)";
      c.strokeText(texto, w / 2, h / 2); c.fillStyle = NOMBRE[t][2]; c.fillText(texto, w / 2, h / 2);
    });
  }
  placa(t, texto) {
    const l = `700 12px ${LETRA}`, w = this.ancho(texto, l) + 14, h = 21, fondo = t === "punta" ? "#10151c" : E.SENDERO[t][0];
    return this.app.sellos.sello("p" + t + texto, w, h, this.app.dpr, c => {
      c.beginPath(); c.roundRect(0.5, 0.5, w - 1, h - 1, 5); c.fillStyle = "rgba(0,0,0,.55)"; c.fill();
      c.beginPath(); c.roundRect(1.2, 1.2, w - 2.4, h - 2.4, 4.4); c.fillStyle = "#fff"; c.fill();
      c.beginPath(); c.roundRect(2.6, 2.6, w - 5.2, h - 5.2, 3.2); c.fillStyle = fondo; c.fill();
      c.font = l; c.textAlign = "center"; c.textBaseline = "middle"; c.fillStyle = t === "PR" ? "#1c1700" : "#fff"; c.fillText(texto, w / 2, h / 2 + 0.5);
    });
  }

  /** Dónde va cada letrero en este zoom, sin pisarse. Se calcula para unos pocos zooms: al mover el mapa no saltan de sitio. */
  sitios() {
    const k = Math.ceil(Math.log2(this.mpp) * 4 - 1e-6);
    let v = this.colocados.get(k);
    if (!v) {
      if (this.app.gestos.activo && this.ultimos) { this.app.luego = true; return this.ultimos; }
      v = this._colocar(2 ** (k / 4));
      this.colocados.set(k, v);
      if (this.colocados.size > 30) this.colocados.delete(this.colocados.keys().next().value);
    }
    return this.ultimos = v;
  }
  /** Al encender o apagar una capa, los letreros se reparten otra vez. */
  recolocar() { this.colocados.clear(); this.ultimos = null; }
  _colocar(mpp) {
    const h = new Hueco(), sal = [], poner = (x, y, mw, mh, o, baja = 0) => {
      const px = x / mpp, py = y / mpp - baja, r = [px - mw - 2, py - mh - 2, px + mw + 2, py + mh + 2];
      if (!h.libre(r)) return false;
      h.ocupar(r); sal.push({x, y, ...o});
      return true;
    };
    const nombres = t => {
      if (mpp > NOMBRE[t][4]) return;
      for (const l of this.app.lugares) if (l.tipo === t) {
        const mw = this.ancho(l.nombre, this.letra(t)) / 2 + 2, mh = NOMBRE[t][0] * 0.62;
        for (const [dx, dy] of [[0, 0], [0, 18], [0, -18], [mw + 8, 0], [-mw - 8, 0]]) if (poner(l.x + dx * mpp, l.y + dy * mpp, mw, mh, {t, n: l.nombre})) break;
      }
    };
    const repetir = [], placas = ts => {
      for (const g of this.app.codigos) {
        if (!ts.includes(g.tipo) || !this.app.capas[g.tipo] || g.tipo === "SL" && mpp > 45) continue;
        const mw = this.ancho(g.codigo, `700 12px ${LETRA}`) / 2 + 7, sitios = [], a = g.trozos[0];
        if (a.largo / mpp < 14) continue;
        for (const f of PASOS) { const [x, y] = en(a, f); if (poner(x, y, mw, 10.5, {placa: 1, t: g.tipo, n: g.codigo})) { sitios.push([x, y]); break; } }
        repetir.push([g, mw, sitios]);
      }
    };
    nombres("ciudad");
    if (mpp > 25) { placas(["GR"]); nombres("pueblo"); placas(["PR", "SL"]); } else { placas(["GR", "PR", "SL"]); nombres("pueblo"); }
    for (const [g, mw, sitios] of repetir) for (const a of g.trozos) {
      const n = Math.floor(a.largo / mpp / 360);
      for (let i = 0; i < n; i++) for (const q of [0, 40, -40, 80, -80]) {
        const [x, y] = en(a, acota((i + 0.5) / n + q * mpp / a.largo, 0, 1));
        if (sitios.some(s => Math.hypot(s[0] - x, s[1] - y) < 200 * mpp)) continue;
        if (poner(x, y, mw, 10.5, {placa: 1, t: g.tipo, n: g.codigo})) { sitios.push([x, y]); break; }
      }
    }
    if (this.app.capas.cimas && mpp <= 30) for (const c of this.app.cimas) if (c.nombre || mpp <= 8) poner(c.x, c.y, c.w / 2, 20, {cima: c}, 8);
    for (const t of ["aldea", "barrio", "caserio", "paraje"]) nombres(t);
    return sal;
  }
}

/** El punto a esa parte (0 a 1) de una línea. */
function en({a, d, largo}, f) {
  const s = f * largo;
  let i = 0, j = d.length - 1;
  while (j - i > 1) { const m = i + j >> 1; if (d[m] <= s) i = m; else j = m; }
  const t = d[j] > d[i] ? (s - d[i]) / (d[j] - d[i]) : 0;
  return [a[3 * i] + t * (a[3 * j] - a[3 * i]), a[3 * i + 1] + t * (a[3 * j + 1] - a[3 * i + 1])];
}
