// Mapa — coordenadas, medidas y perfil. Las mismas cuentas que geo.py, modelo.py y zonas.py de Mapa.
export const OX = 220000, OY = 3172000;                 // origen de las líneas (EPSG:4083)
export const X0 = 205000, Y1 = 3197000;                 // esquina de la rejilla de baldosas
export const mppDe = z => 51.2 / 2 ** z;
export const clave = (z, c, f) => ((z << 18) | (c << 9) | f) >>> 0;
export const acota = (v, a, b) => v < a ? a : v > b ? b : v;

const A = 6378137.0, F = 1 / 298.257222101, K0 = 0.9996, LON0 = -15.0, FE = 500000.0, E2 = F * (2 - F), EP2 = E2 / (1 - E2);

/** [x, y] en metros UTM 28N (EPSG:4083) de una posición en grados. Igual que geo.a_utm. */
export function aUtm(lat, lon) {
  lat = lat * (Math.PI / 180);
  const dl = (lon - LON0) * (Math.PI / 180), s = Math.sin(lat), c = Math.cos(lat);
  const n = A / Math.sqrt(1 - E2 * s * s), t = Math.tan(lat) ** 2, cc = EP2 * c * c, a = c * dl;
  const m = A * ((1 - E2 / 4 - 3 * E2 ** 2 / 64 - 5 * E2 ** 3 / 256) * lat
    - (3 * E2 / 8 + 3 * E2 ** 2 / 32 + 45 * E2 ** 3 / 1024) * Math.sin(2 * lat)
    + (15 * E2 ** 2 / 256 + 45 * E2 ** 3 / 1024) * Math.sin(4 * lat)
    - (35 * E2 ** 3 / 3072) * Math.sin(6 * lat));
  const x = FE + K0 * n * (a + (1 - t + cc) * a ** 3 / 6 + (5 - 18 * t + t * t + 72 * cc - 58 * EP2) * a ** 5 / 120);
  const y = K0 * (m + n * Math.tan(lat) * (a * a / 2 + (5 - t + 9 * cc + 4 * cc * cc) * a ** 4 / 24
    + (61 - 58 * t + t * t + 600 * cc - 330 * EP2) * a ** 6 / 720));
  return [x, y];
}

export function longitud(lineas) {
  let s = 0;
  for (const a of lineas) for (let i = 3; i < a.length; i += 3) s += Math.hypot(a[i] - a[i - 3], a[i + 1] - a[i - 2]);
  return s;
}

/** [sube, baja] sin contar los temblores de menos de 5 m. */
export function desnivel(z, umbral = 5) {
  let sube = 0, baja = 0, ref = null, n = 0;
  for (const v of z) {
    if (!Number.isFinite(v)) continue;
    n++;
    if (ref === null) { ref = v; continue; }
    if (v - ref >= umbral) { sube += v - ref; ref = v; } else if (v - ref <= -umbral) { baja -= v - ref; ref = v; }
  }
  return n < 2 ? [NaN, NaN] : [sube, baja];
}

/** {d, z, t}: distancia, altura y línea de un punto cada 20 m. */
export function perfil(lineas, paso = 20) {
  const D = [], Z = [], T = [];
  let base = 0;
  lineas.forEach((a, n) => {
    const m = a.length / 3, d = new Float64Array(m);
    for (let i = 1; i < m; i++) d[i] = d[i - 1] + Math.hypot(a[3 * i] - a[3 * i - 3], a[3 * i + 1] - a[3 * i - 2]);
    const largo = d[m - 1];
    if (!(largo > 0)) return;
    const c = Math.max(2, Math.round(largo / paso) + 1);
    for (let k = 0, i = 1; k < c; k++) {
      const s = largo * k / (c - 1);
      while (i < m - 1 && d[i] < s) i++;
      const t = d[i] > d[i - 1] ? (s - d[i - 1]) / (d[i] - d[i - 1]) : 0;
      D.push(base + s); Z.push(a[3 * i - 1] + t * (a[3 * i + 2] - a[3 * i - 1])); T.push(n);
    }
    base += largo;
  });
  return {d: D, z: Z, t: T, largo: base};
}

/** Lo más cerca que pasa un recorrido de (x, y), relativo al origen: {dist, llevo, total}. */
export function cerca(lineas, x, y) {
  let mejor = Infinity, llevo = 0, base = 0;
  for (const a of lineas) for (let i = 3; i < a.length; i += 3) {
    const ux = a[i] - a[i - 3], uy = a[i + 1] - a[i - 2], l2 = ux * ux + uy * uy, l = Math.sqrt(l2);
    const t = l2 ? acota(((x - a[i - 3]) * ux + (y - a[i - 2]) * uy) / l2, 0, 1) : 0;
    const q = Math.hypot(a[i - 3] + t * ux - x, a[i - 2] + t * uy - y);
    if (q < mejor) { mejor = q; llevo = base + t * l; }
    base += l;
  }
  return {dist: mejor, llevo, total: base};
}

/** {dentro, borde}: si (x, y) en metros de verdad cae en la zona y a cuántos metros está su borde. */
export function enZona(zona, x, y) {
  let dentro = false, borde = Infinity;
  for (const q of zona.poligonos) {
    let si = false;
    for (const an of q) for (let i = 0, j = an.length - 1; i < an.length; j = i++) {
      const [x1, y1] = an[i], [x2, y2] = an[j];
      if ((y1 > y) !== (y2 > y) && x < (x2 - x1) * (y - y1) / (y2 - y1) + x1) si = !si;
      const ux = x2 - x1, uy = y2 - y1, l2 = ux * ux + uy * uy;
      const t = l2 ? acota(((x - x1) * ux + (y - y1) * uy) / l2, 0, 1) : 0;
      borde = Math.min(borde, Math.hypot(x1 + t * ux - x, y1 + t * uy - y));
    }
    dentro ||= si;
  }
  return {dentro, borde};
}

const numero = d => new Intl.NumberFormat("es-ES", {minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: "always"});
const N0 = numero(0), N1 = numero(1), N2 = numero(2);
export const miles = v => N0.format(v);
export const metros = v => v == null || !Number.isFinite(v) ? "sin dato" : `${N0.format(v)} m`;
export const km = m => m == null || !Number.isFinite(m) ? "sin dato" : Math.round(m) < 1000 ? `${N0.format(m)} m` : `${(m < 99995 ? N2 : N1).format(m / 1000)} km`;
export const peso = b => b < 1e9 ? `${N0.format(b / 1e6)} MB` : `${N2.format(b / 1e9)} GB`;

/** Los recorridos de un GPX: [{nombre, lineas: [Float64Array x, y, z…]}], relativos al origen. z = NaN si no la trae. */
export function leerGpx(texto) {
  const doc = new DOMParser().parseFromString(texto, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Error("El archivo está roto o no es un GPX.");
  if (doc.documentElement.localName !== "gpx") throw new Error("El archivo no es un GPX.");
  const hijos = (e, n) => [...e.children].filter(h => h.localName === n), txt = (e, n) => (hijos(e, n)[0]?.textContent || "").trim();
  const linea = ps => {
    const v = [];
    for (const p of ps) {
      const la = parseFloat(p.getAttribute("lat")), lo = parseFloat(p.getAttribute("lon"));
      if (!(Math.abs(la) <= 90 && Math.abs(lo) <= 180)) continue;
      const [x, y] = aUtm(la, lo);
      v.push(x - OX, y - OY, parseFloat(txt(p, "ele").replace(",", ".")));
    }
    return v.length >= 6 ? Float64Array.from(v) : null;
  };
  const sal = [];
  for (const t of hijos(doc.documentElement, "trk")) sal.push([txt(t, "name"), hijos(t, "trkseg").map(s => linea(hijos(s, "trkpt")))]);
  for (const r of hijos(doc.documentElement, "rte")) sal.push([txt(r, "name"), [linea(hijos(r, "rtept"))]]);
  const bien = sal.map(([nombre, l]) => ({nombre, lineas: l.filter(Boolean)})).filter(s => s.lineas.length);
  if (!bien.length) throw new Error("El GPX no tiene ningún recorrido.");
  return bien;
}
