// Mapa — hilo que guarda en el aparato: los paquetes de la página y la foto máxima. Siempre por partes, para no llenar la
// memoria, y si se corta sigue donde iba.
const PARTE = 256 * 2 ** 20, TROZO = 4 * 2 ** 20;
let parar = false;

const raiz = () => navigator.storage.getDirectory();
const carpeta = async n => (await raiz()).getDirectoryHandle(n, {create: true});

async function tamano(dir, n) {
  try { return (await (await dir.getFileHandle(n)).getFile()).size; } catch { return -1; }
}

async function escribir(dir, n, datos) {
  const h = await (await dir.getFileHandle(n, {create: true})).createSyncAccessHandle();
  try {
    await h.truncate(0);
    if (h.write(datos, {at: 0}) !== datos.byteLength) throw new Error("sin sitio");
    await h.flush();
  } finally { await h.close(); }
}

async function leerTexto(dir, n) {
  try { return await (await (await dir.getFileHandle(n)).getFile()).text(); } catch { return ""; }
}

async function libre() {
  const e = await navigator.storage.estimate();
  return e.quota == null ? Infinity : e.quota - (e.usage || 0);
}

class Falta extends Error { constructor(hace, hay) { super("sitio"); this.hace = hace; this.hay = hay; } }

async function hayGuardado(paquetes) {
  const d = await carpeta("mapa");
  let hecho = 0;
  for (const [n, t] of paquetes) if (await tamano(d, n) === t) hecho += t;
  return hecho;
}

async function guardar({paquetes, base, indice}) {
  const d = await carpeta("mapa"), total = paquetes.reduce((s, p) => s + p[1], 0), faltan = [];
  let hecho = 0;
  for (const p of paquetes) if (await tamano(d, p[0]) === p[1]) hecho += p[1]; else faltan.push(p);
  const hay = await libre();
  if (hay < (total - hecho) * 1.03) throw new Falta(total - hecho, hay);
  self.postMessage({que: "va", hecho, total});
  const uno = async () => {
    while (faltan.length && !parar) {
      const [n, t] = faltan.shift();
      let b = null;
      for (let i = 0; ; i++) {
        try {
          const r = await fetch(base + n);
          if (!r.ok) throw new Error("respuesta " + r.status);
          b = await r.arrayBuffer();
          if (b.byteLength !== t) throw new Error("ha llegado cortado");
          break;
        } catch (x) {
          if (i >= 3 || parar) throw x;
          await new Promise(s => setTimeout(s, 800 * (i + 1)));
        }
      }
      await escribir(d, n, new Uint8Array(b));
      hecho += t;
      self.postMessage({que: "va", hecho, total});
    }
  };
  const r = await Promise.allSettled([uno(), uno(), uno()]), mal = r.find(q => q.status === "rejected");
  if (mal) throw mal.reason;
  if (parar) return {hecho, total, bien: false};
  await escribir(d, "indice", new Uint8Array(indice));
  const vale = new Set([...paquetes.map(p => p[0]), "indice"]);
  const sobran = [];
  for await (const n of d.keys()) if (!vale.has(n)) sobran.push(n);     // de una versión anterior de la página
  for (const n of sobran) await d.removeEntry(n);
  return {hecho, total, bien: true};
}

async function cabecera(f) {
  const b = await f.slice(0, 64).arrayBuffer(), v = new DataView(b);
  if (b.byteLength < 64 || new TextDecoder().decode(b.slice(0, 8)) !== "MAPAFOT1") throw new Error("Ese archivo no es la foto máxima (foto_maxima.mapa).");
  const total = v.getFloat64(16, true);
  if (f.size !== total) throw new Error("El archivo está incompleto: cópialo otra vez al aparato.");
  return {total, id: [...new Uint8Array(b, 24, 20)].map(x => x.toString(16).padStart(2, "0")).join("")};
}

async function copiado(d, total) {
  let s = 0;
  for (let k = 0; k * PARTE < total; k++) {
    const t = await tamano(d, String(k)), l = Math.min(PARTE, total - k * PARTE);
    if (t < 0) break;
    s += Math.min(t, l);
    if (t < l) break;
  }
  return s;
}

async function maxima({archivo}) {
  const {total, id} = await cabecera(archivo);
  let d = await carpeta("maxima");
  const misma = await leerTexto(d, "id") === `${id} ${total}`, cabe = await libre();
  if (!misma && cabe < total * 1.01) throw new Falta(total, cabe);
  if (!misma) {
    await (await raiz()).removeEntry("maxima", {recursive: true});
    d = await carpeta("maxima");
    await escribir(d, "id", new TextEncoder().encode(`${id} ${total}`));
  }
  let hecho = await copiado(d, total);
  if (hecho < total) hecho = Math.max(0, Math.floor(hecho / TROZO) * TROZO - TROZO);     // lo último, otra vez: pudo quedar a medias
  const hay = await libre();
  if (hay < (total - hecho) * 1.01) throw new Falta(total - hecho, hay);
  self.postMessage({que: "va", hecho, total, sigue: hecho > 0});
  while (hecho < total && !parar) {
    const k = Math.floor(hecho / PARTE), fin = Math.min(total, (k + 1) * PARTE);
    const h = await (await d.getFileHandle(String(k), {create: true})).createSyncAccessHandle();
    try {
      await h.truncate(hecho - k * PARTE);
      while (hecho < fin && !parar) {
        const b = new Uint8Array(await archivo.slice(hecho, Math.min(fin, hecho + TROZO)).arrayBuffer());
        if (!b.length) throw new Error("No se puede seguir leyendo el archivo.");
        if (h.write(b, {at: hecho - k * PARTE}) !== b.length) throw new Error("El aparato se ha quedado sin sitio.");
        hecho += b.length;
        if (hecho % (16 * TROZO) === 0) await h.flush();
        self.postMessage({que: "va", hecho, total});
      }
      await h.flush();
    } finally { await h.close(); }
  }
  if (hecho < total) return {hecho, total, bien: false};
  await escribir(d, "listo", new TextEncoder().encode(id));
  return {hecho, total, bien: true};
}

async function estadoMaxima() {
  let d;
  try { d = await (await raiz()).getDirectoryHandle("maxima"); } catch { return {hecho: 0, total: 0, lista: false}; }
  const [id, t] = (await leerTexto(d, "id")).split(" "), total = +t || 0, hecho = total ? await copiado(d, total) : 0;
  return {hecho, total, lista: !!total && hecho === total && await leerTexto(d, "listo") === id};
}

self.onmessage = async e => {
  const q = e.data;
  if (q.que === "parar") { parar = true; return; }
  parar = false;
  try {
    const r = q.que === "guardar" ? await guardar(q) : q.que === "maxima" ? await maxima(q)
      : q.que === "estado_maxima" ? await estadoMaxima() : {hecho: await hayGuardado(q.paquetes)};
    self.postMessage({que: "fin", id: q.id, r});
  } catch (x) {
    self.postMessage({que: "fin", id: q.id, error: x instanceof Falta || x?.name === "QuotaExceededError" ? "sitio" : String(x?.message || x), hace: x?.hace, hay: x?.hay});
  }
};
