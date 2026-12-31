// Mapa — el dron: recorre solo el sendero elegido. Las mismas cuentas que recorrido.py y vista3d_recorrer.py de Mapa.
// La cámara va detrás y por encima; se calcula entera de antemano, así no da latigazos en los zigzags ni entra en el suelo.
import {OX, OY, X0, Y1, mppDe, clave, acota} from "./geo.js";

export const VELOCIDADES = [[10, "Muy despacio"], [25, "Despacio"], [50, "Normal"], [100, "Deprisa"], [200, "Muy deprisa"]];
const GIRO_MAX = 0.30 * Math.PI / 180, DETRAS = 230, LOMA = 110, ENCIMA = 70, UNIR = 30, CADA = 5, TRAMO = 50, SUAVE = 0.8, MARGEN = 3;
const LADO = 512 * mppDe(6), VUELTA = 2 * Math.PI;

/** Cuántos de `v` (ordenados) hay antes de x; con `igual`, también los iguales. */
function antes(v, x, igual) {
  let a = 0, b = v.length;
  while (a < b) { const m = a + b >> 1; if (igual ? v[m] <= x : v[m] < x) a = m + 1; else b = m; }
  return a;
}
function entre(d, v, x) {
  const i = acota(antes(d, x, true), 1, d.length - 1), l = d[i] - d[i - 1];
  return l > 0 ? v[i - 1] + (v[i] - v[i - 1]) * acota((x - d[i - 1]) / l, 0, 1) : v[i];
}
function suave(a, metros, paso) {
  const s = Math.max(metros / paso, 1e-6), r = Math.floor(2.5 * s + 0.5), n = a.length, k = [], sal = new Float64Array(n);
  let suma = 0;
  for (let i = -r; i <= r; i++) { k.push(Math.exp(-0.5 * (i / s) ** 2)); suma += k.at(-1); }
  for (let i = 0; i < n; i++) { let t = 0; for (let j = -r; j <= r; j++) t += a[acota(i + j, 0, n - 1)] * k[j + r]; sal[i] = t / suma; }
  return sal;
}
function maximo(a, k) {
  const n = a.length, sal = new Float64Array(n), cola = [];
  for (let i = 0, j = 0, c = 0; i < n; i++) {
    for (; j < n && j <= i + k; j++) { while (cola.length > c && a[cola.at(-1)] <= a[j]) cola.pop(); cola.push(j); }
    while (cola[c] < i - k) c++;
    sal[i] = a[cola[c]];
  }
  return sal;
}
/** La curva más centrada que no cambia más de `t` de una muestra a la siguiente. */
function acotar(a, t) {
  const n = a.length, b = Float64Array.from(a), c = Float64Array.from(a);
  for (let i = 1; i < n; i++) { b[i] = Math.min(b[i], b[i - 1] + t); c[i] = Math.max(c[i], c[i - 1] - t); }
  for (let i = n - 2; i >= 0; i--) { b[i] = Math.min(b[i], b[i + 1] + t); c[i] = Math.max(c[i], c[i + 1] - t); }
  return b.map((v, i) => (v + c[i]) / 2);
}

/** El suelo de alrededor del camino, con todo su detalle: función (x, y) → altura, o NaN si ahí no hay relieve. */
async function sueloDe(lineas, almacen) {
  const faltan = new Set(), R = almacen.tablas.relieve, m = DETRAS + 30;
  for (const a of lineas) for (let i = 0; i < a.length; i += 3) {
    const j = Math.max(0, i - 3), n = Math.max(1, Math.ceil(Math.hypot(a[i] - a[j], a[i + 1] - a[j + 1]) / 100));
    for (let q = 1; q <= n; q++) {
      const x = a[j] + (a[i] - a[j]) * q / n + OX - X0, y = Y1 - OY - a[j + 1] - (a[i + 1] - a[j + 1]) * q / n;
      for (let c = Math.floor((x - m) / LADO); c <= Math.floor((x + m) / LADO); c++) for (let f = Math.floor((y - m) / LADO); f <= Math.floor((y + m) / LADO); f++)
        if (c >= 0 && f >= 0 && c < 512 && f < 512 && R.has(clave(6, c, f))) faltan.add(clave(6, c, f));
    }
  }
  const h = new Map(), v = [...faltan];
  await Promise.all([0, 1, 2, 3, 4, 5].map(async () => { while (v.length) { const k = v.pop(); h.set(k, await almacen.baldosa("relieve", k)); } }));
  return (x, y) => {
    const gx = (x + OX - X0) / LADO, gy = (Y1 - OY - y) / LADO, c = Math.floor(gx), f = Math.floor(gy);
    const e = c >= 0 && f >= 0 && c < 512 && f < 512 && h.get(clave(6, c, f));
    if (!e) return NaN;
    const u = (gx - c) * 64, w = (gy - f) * 64, i = Math.min(63, u | 0), j = Math.min(63, w | 0), p = u - i, q = w - j, o = j * 65 + i;
    return (e[o] * (1 - p) + e[o + 1] * p) * (1 - q) + (e[o + 65] * (1 - p) + e[o + 66] * p) * q;
  };
}

/** Líneas seguidas: la cámara las recorre sin cortes. */
class Trozo {
  constructor(d, x, y, suelo) {
    this.suelo = suelo; this.d0 = d[0];
    const largo = d.at(-1) - d[0], n = this.n = Math.max(2, Math.ceil(largo / CADA) + 1), paso = this.paso = largo / (n - 1);
    const s = Array.from({length: n}, (_, i) => d[0] + i * paso), X = s.map(v => entre(d, x, v)), Y = s.map(v => entre(d, y, v));
    this.x = suave(X, Math.min(40, largo / 8), paso); this.y = suave(Y, Math.min(40, largo / 8), paso);
    this.z = suave(this.x.map((v, i) => suelo(v, this.y[i])), Math.min(60, largo / 8), paso);
    const a = suave(X, Math.min(120, largo / 5), paso), b = suave(Y, Math.min(120, largo / 5), paso), g = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const p = Math.max(0, i - 1), q = Math.min(n - 1, i + 1);
      g[i] = Math.atan2(a[q] - a[p], b[q] - b[p]);
      if (i) g[i] -= Math.round((g[i] - g[i - 1]) / VUELTA) * VUELTA;
    }
    this.giro = suave(acotar(g, GIRO_MAX * paso), 40, paso);
    this.ojos = {};
  }
  /** Dónde va la cámara en cada muestra, yendo en ese sentido: por encima del suelo y sin que una loma tape el camino. */
  ojo(sentido) {
    return this.ojos[sentido] ||= (() => {
      const {n, suelo} = this, x = new Float64Array(n), y = new Float64Array(n), h = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        const ux = Math.sin(this.giro[i]) * sentido, uy = Math.cos(this.giro[i]) * sentido, z = Math.max(this.z[i], suelo(this.x[i], this.y[i]));
        x[i] = this.x[i] - ux * DETRAS; y[i] = this.y[i] - uy * DETRAS;
        let m = z;
        for (const [a, b] of [[0, 0], [10, 0], [-10, 0], [0, 10], [0, -10], [7, 7], [-7, 7], [7, -7], [-7, -7]]) m = Math.max(m, suelo(x[i] + a, y[i] + b));
        const techo = m + LOMA;
        for (let f = 0.25; f < 1; f += 0.1) m = Math.max(m, Math.min(techo, z + (suelo(this.x[i] - ux * DETRAS * f, this.y[i] - uy * DETRAS * f) - z) / f));
        h[i] = m;
      }
      return {x, y, h: suave(maximo(h, Math.floor(2.5 * 70 / this.paso + 0.5) + 1), 70, this.paso)};
    })();
  }
}

export class Recorrido {
  static async de(lineas, perfil, almacen) { return new Recorrido(lineas, perfil, await sueloDe(lineas, almacen)); }

  /** `d` son siempre los metros desde el principio del trazado, también al revés: entonces van bajando. */
  constructor(lineas, perfil, altura) {
    this.altura = altura; this.perfil = perfil;
    this.suelo = (x, y) => { const z = altura(x, y); return z > 0 ? z : 0; };
    this.lineas = []; this.trozos = []; this.largo = 0;
    let junto = null;
    const cerrar = () => { if (junto) this.trozos.push(new Trozo(junto.d, junto.x, junto.y, this.suelo)); junto = null; };
    for (const a of lineas) {
      const l = {d0: this.largo, d: [], x: [], y: [], z: []};
      for (let i = 0, d = this.largo; i < a.length; i += 3) {
        if (i) d += Math.hypot(a[i] - a[i - 3], a[i + 1] - a[i - 2]);
        l.d.push(d); l.x.push(a[i]); l.y.push(a[i + 1]); l.z.push(a[i + 2]);
      }
      if (!(l.d.at(-1) > l.d0)) continue;
      this.largo = l.d.at(-1);
      this.lineas.push(l);
      if (junto && Math.hypot(junto.x.at(-1) - l.x[0], junto.y.at(-1) - l.y[0]) > UNIR) cerrar();
      if (junto) for (const k of ["d", "x", "y"]) junto[k] = junto[k].concat(l[k]); else junto = {d: l.d, x: l.x, y: l.y};
    }
    cerrar();
  }
  _cual(v, d, s) { return v[Math.max(0, antes(v.map(q => q.d0), d, s > 0) - 1)]; }

  /** Dónde se está: x, y, z (NaN = sin dato) y pendiente en tanto por ciento, + si se sube yendo en ese sentido. */
  en(d, s) {
    const l = this._cual(this.lineas, d, s), x = entre(l.d, l.x, d), y = entre(l.d, l.y, d), z = this.altura(x, y), {d: D, z: Z, t: T} = this.perfil;
    let j = Math.min(D.length - 1, antes(D, d, false)), a = -1, b = -1;
    if (j && Math.abs(D[j - 1] - d) <= Math.abs(D[j] - d)) j--;
    const n = D.length;
    for (let i = j; i >= 0 && T[i] === T[j] && D[i] >= D[j] - TRAMO; i--) if (Number.isFinite(Z[i])) { a = i; if (b < 0) b = i; }
    for (let i = j + 1; i < n && T[i] === T[j] && D[i] <= D[j] + TRAMO; i++) if (Number.isFinite(Z[i])) { b = i; if (a < 0) a = i; }
    return {x, y, z: Number.isFinite(z) ? Math.max(0, z) : entre(l.d, l.z, d), pendiente: a >= 0 && D[b] - D[a] >= 1 ? (Z[b] - Z[a]) / (D[b] - D[a]) * 100 * s : NaN};
  }
  camara(d, s) {
    const t = this._cual(this.trozos, d, s), o = t.ojo(s), q = acota((d - t.d0) / t.paso, 0, t.n - 1), i = Math.min(q | 0, t.n - 2), f = q - i;
    const v = a => a[i] * (1 - f) + a[i + 1] * f, z = v(o.h) + ENCIMA;
    return {ojo: [v(o.x), v(o.y), z], rumbo: v(t.giro) + (s > 0 ? 0 : Math.PI), incl: -Math.atan2(z - v(t.z), DETRAS)};
  }
}

/** Quien anda. Va con el reloj, no con los cuadros, y solo tras `marcha(true)`. */
export class Dron {
  r = null; d = 0; s = 1; anda = false; mezcla = null; v = 50; linea = true;

  constructor(tresd, avisa) { this.tresd = tresd; this.avisa = avisa; }
  get mueve() { return this.r !== null && (this.anda || this.mezcla !== null); }
  get principio() { return this.s > 0 ? 0 : this.r.largo; }
  get fin() { return this.s > 0 ? this.r.largo : 0; }

  poner(r) { Object.assign(this, {r, d: 0, s: 1, anda: false, mezcla: null}); this.colocar(); this.avisa(); }
  quitar() { this.r = this.mezcla = null; this.anda = false; }
  _desdeAqui() { const t = this.tresd; this.mezcla = {ojo: [...t.ojo], rumbo: t.rumbo, incl: t.incl, t: 0}; }

  marcha(si) {
    if (!this.r || si === this.anda) return;
    if (si && Math.abs(this.d - this.fin) < 0.05) { this.d = this.principio; this.mezcla = null; this.colocar(); }   // había llegado: otra vez
    else if (si) this._desdeAqui(); else this.mezcla = null;                          // si se había mirado alrededor, vuelve con calma
    this.anda = si;
    this.avisa();
  }
  ir(d) { this.d = acota(d, 0, this.r.largo); this.mezcla = null; this.colocar(); this.avisa(); }
  sentido(s) {
    if (s === this.s) return;
    const sinEmpezar = Math.abs(this.d - this.principio) < 0.05;
    this.s = s;
    if (sinEmpezar) return this.ir(this.principio);
    this._desdeAqui(); this.avisa();
  }
  paso(dt) {
    let llega = false;
    if (this.anda) {
      this.d += this.s * this.v * dt;
      if ((this.d - this.fin) * this.s >= 0) { this.d = this.fin; llega = true; }
    }
    if (this.mezcla) this.mezcla.t += dt;
    this.colocar();
    if (llega && !this.mezcla) this.anda = false;
    this.avisa();
  }
  colocar() {
    const c = this.r.camara(this.d, this.s), t = this.tresd, m = this.mezcla;
    if (m) {
      let k = m.t / SUAVE;
      if (k >= 1) this.mezcla = null; else {
        k = k * k * (3 - 2 * k);
        c.ojo = c.ojo.map((v, i) => m.ojo[i] + (v - m.ojo[i]) * k);
        c.ojo[2] += 48 * k * (1 - k);
        c.incl = m.incl + (c.incl - m.incl) * k;
        const g = c.rumbo - m.rumbo;
        c.rumbo = m.rumbo + (g - Math.round(g / VUELTA) * VUELTA) * k;
      }
    }
    c.ojo[2] = Math.max(c.ojo[2], this.tope(c.ojo[0], c.ojo[1]));
    Object.assign(t, c);
  }
  tope(x, y) {
    let s = 0;
    for (const [a, b] of [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]]) s = Math.max(s, this.r.suelo(x + a, y + b));
    return s + MARGEN;
  }
}
