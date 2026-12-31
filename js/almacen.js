// Mapa — los datos: qué hay en los paquetes, quién los trae y lo que está guardado en el aparato.
import {clave} from "./geo.js";

const BASE = new URL("../datos/", import.meta.url).href;
const MIME = {foto: "image/jpeg", sombra: "image/webp", mascara: "image/png"};

export class Almacen {
  n = 0;

  async abrir() {
    const [j, b] = await Promise.all([fetch(BASE + "indice.json").then(r => r.json()), fetch(BASE + "indice.bin").then(r => r.arrayBuffer())]);
    this.indice = {j, b};
    this.copia = new Worker(new URL("./copia.js", import.meta.url));
    this.encargos = new Map();
    this.copia.onmessage = e => {
      const q = e.data;
      if (q.que === "va") this.alAvanzar?.(q);
      else { const f = this.encargos.get(q.id); this.encargos.delete(q.id); f?.(q); }
    };
    // Si la página trae datos nuevos y aún no están guardados, sin internet valen los guardados de antes
    try {
      if (await this.guardado() < this.total) {
        const v = await this.anterior();
        if (v && !navigator.onLine) this.indice = v;
      }
    } catch { /* sin almacenamiento (ventana privada): todo de internet */ }
    this.montar();
    this.obreros = [0, 1, 2].map(() => {
      const w = new Worker(new URL("./obrero.js", import.meta.url));
      w.postMessage({que: "empezar", base: BASE, tam: Object.fromEntries(this.paquetes)});
      w.onmessage = e => { const f = this.espera.get(e.data.id); this.espera.delete(e.data.id); f?.(e.data); };
      return w;
    });
    this.espera = new Map();

    this.max = null;
    await this.abrirMaxima().catch(() => {});
  }

  get paquetes() { return this.indice.j.paquetes; }
  get total() { return this.paquetes.reduce((s, p) => s + p[1], 0); }

  async anterior() {
    const d = await (await navigator.storage.getDirectory()).getDirectoryHandle("mapa");
    const b = await (await (await d.getFileHandle("indice")).getFile()).arrayBuffer(), n = new DataView(b).getUint32(0, true);
    return {j: JSON.parse(new TextDecoder().decode(b.slice(4, 4 + n))), b: b.slice(4 + n)};
  }

  montar() {
    const v = new DataView(this.indice.b);
    let o = 0;
    this.tablas = {};
    for (const [t, n] of Object.entries(this.indice.j.tablas)) {
      const m = this.tablas[t] = new Map();
      for (let i = 0; i < n; i++, o += 20)
        m.set(v.getUint32(o, true), {o: v.getUint32(o + 4, true), n: v.getUint32(o + 8, true), p: v.getUint16(o + 12, true),
          a: v.getInt16(o + 14, true) / 10, b: v.getInt16(o + 16, true) / 10});
    }
  }

  pedir(que, q) {
    return new Promise((bien, mal) => {
      const id = ++this.n;
      this.espera.set(id, r => r.error ? mal(new Error(r.error)) : bien(r.r));
      this.obreros[id % this.obreros.length].postMessage({...q, que, id});
    });
  }

  /** Una pieza de los paquetes. `que`: "imagen", "alturas", "inflar". */
  pieza(tipo, k = 0, que = "inflar") {
    const e = this.tablas[tipo].get(k);
    if (!e) return Promise.reject(new Error("no hay"));
    return this.pedir(que, {paquete: this.paquetes[e.p][0], o: e.o, n: e.n, tipo: MIME[tipo]});
  }

  baldosa(tipo, k) {
    if (tipo === "relieve") return this.pieza(tipo, k, "alturas");
    if (k >>> 18 < 7) return this.pieza(tipo, k, "imagen");
    const i = this._enMaxima(k);
    return i < 0 ? Promise.reject(new Error("no hay")) : this.pedir("imagen", {o: this.max.o[i], n: this.max.n[i], tipo: MIME.foto});
  }

  hay(tipo, z, c, f) {
    const k = clave(z, c, f);
    return z < 7 ? this.tablas[tipo].has(k) : tipo === "foto" && this.max !== null && this._enMaxima(k) >= 0;
  }

  /** Hasta qué nivel llega cada capa. */
  tope(tipo) { return tipo === "sombra" ? 4 : tipo === "foto" && this.max ? 8 : 6; }

  _enMaxima(k) {
    const v = this.max.k;
    let a = 0, b = v.length - 1;
    while (a <= b) { const m = a + b >> 1; if (v[m] === k) return m; if (v[m] < k) a = m + 1; else b = m - 1; }
    return -1;
  }

  async abrirMaxima() {
    if (!(await this.estadoMaxima()).lista) return false;
    const v = new DataView(await this.pedir("bruto", {o: 0, n: 64})), n = v.getUint32(8, true);
    const t = new DataView(await this.pedir("bruto", {o: v.getUint32(12, true), n: 16 * n}));
    const k = new Uint32Array(n), l = new Uint32Array(n), o = new Float64Array(n);
    for (let i = 0; i < n; i++) { k[i] = t.getUint32(16 * i, true); l[i] = t.getUint32(16 * i + 4, true); o[i] = t.getFloat64(16 * i + 8, true); }
    this.max = {k, n: l, o};
    return true;
  }

  // ---------------------------------------------------------------------------------------- guardar en el aparato
  _encargo(q) {
    return new Promise((bien, mal) => {
      const id = ++this.n || (this.n = 1);
      this.encargos.set(id, r => r.error ? mal(Object.assign(new Error(r.error), {hace: r.hace, hay: r.hay})) : bien(r.r));
      this.copia.postMessage({...q, id});
    });
  }
  async guardado() { return (await this._encargo({que: "estado", paquetes: this.paquetes})).hecho; }
  estadoMaxima() { return this._encargo({que: "estado_maxima"}); }
  olvidar() { this.obreros.forEach(w => w.postMessage({que: "olvidar"})); }
  parar() { this.copia.postMessage({que: "parar"}); }

  async guardar() {
    const t = new TextEncoder().encode(JSON.stringify(this.indice.j)), b = new Uint8Array(4 + t.length + this.indice.b.byteLength);
    new DataView(b.buffer).setUint32(0, t.length, true);
    b.set(t, 4);
    b.set(new Uint8Array(this.indice.b), 4 + t.length);
    const r = await this._encargo({que: "guardar", paquetes: this.paquetes, base: BASE, indice: b});
    this.olvidar();
    return r;
  }

  async guardarMaxima(archivo) {
    const r = await this._encargo({que: "maxima", archivo});
    this.olvidar();
    if (r.bien) await this.abrirMaxima();
    return r;
  }
}
