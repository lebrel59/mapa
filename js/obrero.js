// Mapa — hilo que trae trozos de los paquetes (del aparato si están guardados; si no, de internet) y los prepara.
let base = "", tam = {}, dir = null, dirMax = null;
const PARTE = 256 * 2 ** 20;                            // la foto máxima va en archivos de este tamaño
const abiertos = new Map(), enteros = new Map();

async function local(n) {
  if (abiertos.has(n)) return abiertos.get(n);
  let f = null;
  try {
    dir ||= await (await navigator.storage.getDirectory()).getDirectoryHandle("mapa");
    f = await (await dir.getFileHandle(n)).getFile();
    if (f.size !== tam[n]) f = null;
  } catch { /* no está guardado */ }
  abiertos.set(n, f);
  return f;
}

async function trozo(n, o, l) {
  const f = await local(n);
  if (f) {
    try { return await f.slice(o, o + l).arrayBuffer(); } catch { abiertos.delete(n); }
  }
  if (enteros.has(n)) return (await enteros.get(n)).slice(o, o + l);
  const r = await fetch(base + n, {headers: {Range: `bytes=${o}-${o + l - 1}`}});
  if (r.status === 206) {
    const d = await r.arrayBuffer();
    if (d.byteLength !== l) throw new Error("trozo cortado");
    return d;
  }
  if (!r.ok) throw new Error("respuesta " + r.status);
  const d = await r.arrayBuffer();                      // el servidor no da trozos: se guarda el paquete un rato
  if (d.byteLength !== tam[n]) throw new Error("paquete cortado");
  enteros.set(n, d);
  if (enteros.size > 3) enteros.delete(enteros.keys().next().value);
  return d.slice(o, o + l);
}

async function deMaxima(o, l) {
  dirMax ||= await (await navigator.storage.getDirectory()).getDirectoryHandle("maxima");
  const v = [];
  while (l > 0) {
    const k = Math.floor(o / PARTE), a = o - k * PARTE, m = Math.min(l, PARTE - a), n = "max" + k;
    if (!abiertos.get(n)) abiertos.set(n, await (await dirMax.getFileHandle(String(k))).getFile());
    const d = await abiertos.get(n).slice(a, a + m).arrayBuffer();
    if (d.byteLength !== m) { abiertos.delete(n); throw new Error("foto máxima incompleta"); }
    v.push(d); o += m; l -= m;
  }
  return v.length === 1 ? v[0] : new Blob(v).arrayBuffer();
}

const inflar = d => new Response(new Blob([d]).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer();

function alturas(b) {
  const u = new Uint8Array(b), n = 65, a = new Int32Array(n * n), s = new Float32Array(n * n), m = n * n;
  for (let j = 0, i = 0; j < n; j++) {
    let fila = 0;
    for (let c = 0; c < n; c++, i++) {
      fila += (u[i] | u[i + m] << 8) << 16 >> 16;
      a[i] = fila + (j ? a[i - n] : 0);
      s[i] = a[i] / 10;
    }
  }
  return s;
}

self.onmessage = async e => {
  const q = e.data;
  if (q.que === "empezar") { base = q.base; tam = q.tam; return; }
  if (q.que === "olvidar") { abiertos.clear(); dir = dirMax = null; return; }
  try {
    const d = q.paquete ? await trozo(q.paquete, q.o, q.n) : await deMaxima(q.o, q.n);
    if (q.que === "imagen") {
      const b = await createImageBitmap(new Blob([d], {type: q.tipo}));
      self.postMessage({id: q.id, r: b}, [b]);
    } else {
      const r = q.que === "alturas" ? alturas(await inflar(d)) : q.que === "inflar" ? await inflar(d) : d;
      self.postMessage({id: q.id, r}, [r.buffer || r]);
    }
  } catch (x) {
    self.postMessage({id: q.id, error: String(x && x.message || x)});
  }
};
