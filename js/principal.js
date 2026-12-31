// Mapa — arranque, botones y paneles.
import * as G from "./geo.js";
import {Almacen} from "./almacen.js";
import {Baldosas, Lineas, Sellos, anchoCima} from "./gl.js";
import {Plano} from "./plano.js";
import {TresD} from "./tresd.js";
import {Gestos} from "./gestos.js";
import {Buscador} from "./buscador.js";
import {Recorrido, VELOCIDADES} from "./recorrido.js";
import {SENDERO, NOMBRE_TIPO, ORDEN} from "./estilo.js";

const $ = n => document.getElementById(n), {OX, OY} = G;
const lienzo = $("lienzo"), gl = lienzo.getContext("webgl2", {antialias: false, alpha: false, powerPreference: "high-performance"});
const app = window.mapa = {gl, vista: "plano", capas: {GR: true, PR: true, SL: true, carreteras: true, pistas: true, cimas: false}, cimas: [], foto: false, foto3d: true, elegido: null, gpx: [], yo: null, w: 1, h: 1, W: 1, H: 1, dpr: 1, luego: false};
let pedido = 0, antes = 0;

// ------------------------------------------------------------------------------------------------ dibujar
app.pedir = () => { pedido ||= requestAnimationFrame(cuadro); };
function cuadro(t) {
  pedido = 0;
  const dt = G.acota((t - antes) / 1000, 0, 0.5);         // por el reloj: un cuadro lento no retrasa el dron
  antes = t;
  if (!app.listo) return;
  const v = app.tresd.vuelo;
  if (v.mueve) v.paso(dt);
  app.baldosas.empezar();
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, app.W, app.H);
  (app.vista === "plano" ? app.plano : app.tresd).dibujar();
  app.baldosas.acabar();
  app.cuadros = (app.cuadros || 0) + 1;
  if (v.mueve) app.pedir();
}
function medir() {
  const r = lienzo.getBoundingClientRect();
  app.dpr = Math.min(3, devicePixelRatio || 1);
  app.w = r.width; app.h = r.height;
  app.W = lienzo.width = Math.round(r.width * app.dpr); app.H = lienzo.height = Math.round(r.height * app.dpr);
  app.pedir();
}
/** Lo que dejan libre los botones y las tarjetas, en puntos de pantalla. */
app.libre = () => {
  const l = {x: 8, y: 82, w: app.w - 106, h: app.h - 100}, r = $("abajo").getBoundingClientRect();
  if ($("ficha").hidden && $("sitio").hidden || app.vista === "dron") return l;
  if (app.w - r.right > 330) { l.w -= r.right - l.x; l.x = r.right; } else l.h = Math.max(120, r.top - l.y - 6);
  return l;
};
let reloj = 0;
function avisar(t, ms = 5000) {
  $("aviso").textContent = t; $("aviso").hidden = false;
  clearTimeout(reloj);
  if (ms) reloj = setTimeout(() => { $("aviso").hidden = true; }, ms);
}

// ------------------------------------------------------------------------------------------------ vistas
const AYUDA = {tresd: "Un dedo gira · dos dedos acercan y mueven"};
let vuelta = null;                                      // la vista de antes del dron
const camara = () => { const {tx, ty, tz, dist, rumbo, incl, asentar} = app.tresd; return {tx, ty, tz, dist, rumbo, incl, asentar}; };
function ver(v, intacto = false) {
  const {plano, tresd} = app, de = app.vista;
  if (v === de) return;
  if (v === "dron") { vuelta = {vista: de, t: camara()}; tresd.dron = true; tresd.asentar = false; } else if (v === "tresd") {
    if (de === "dron" && vuelta.vista === "tresd") Object.assign(tresd, vuelta.t, {dron: false}); else tresd.desdePlano(plano);
  } else { if (!intacto) tresd.aPlano(plano); tresd.dron = false; }
  if (de === "dron") { tresd.vuelo.quitar(); pantalla(false); }
  app.vista = v;
  document.body.classList.toggle("dron", v === "dron");
  $("recorrer").hidden = $("grafico").hidden = v !== "dron";
  $("b_dron").setAttribute("aria-pressed", v === "dron");
  $("b_3d").querySelector("img").src = v === "plano" ? "iconos/tresd.png" : "iconos/plano.png";
  $("b_3d").querySelector("span").textContent = v === "plano" ? "3D" : "Plano";
  $("ayuda").hidden = !AYUDA[v]; $("ayuda").textContent = AYUDA[v] || "";
  botonFoto();
  if (app.elegido && v !== "dron") pintarPerfil();
  app.pedir();
}
app.ver = ver;
function botonFoto() { $("b_foto").setAttribute("aria-pressed", app.vista === "plano" ? app.foto : app.foto3d); }
$("b_3d").onclick = () => ver(app.vista === "plano" ? "tresd" : "plano");
$("b_dron").onclick = () => app.vista === "dron" ? pararDron() : recorrer();
$("b_foto").onclick = () => { if (app.vista === "plano") app.foto = !app.foto; else app.foto3d = !app.foto3d; botonFoto(); app.pedir(); };

// ------------------------------------------------------------------------------------------------ capas
const recordar = (n, v) => { try { localStorage.setItem(n, v); } catch { /* no deja */ } }, recordado = n => { try { return localStorage.getItem(n); } catch { return null; } };
try { const v = JSON.parse(recordado("capas") || "{}"); for (const k in app.capas) if (typeof v[k] === "boolean") app.capas[k] = v[k]; } catch { /* como de serie */ }
function verCapas(si) { $("capas").hidden = !si; $("b_capas").setAttribute("aria-pressed", si); }
$("b_capas").onclick = () => { cerrarLista(); verCapas($("capas").hidden); };
$("capas").querySelector(".cerrar").onclick = () => verCapas(false);
for (const c of $("capas").querySelectorAll("input")) {
  c.checked = app.capas[c.value];
  c.onchange = () => { app.capas[c.value] = c.checked; recordar("capas", JSON.stringify(app.capas)); app.plano?.recolocar(); if (app.tresd && c.value === "cimas") app.tresd.cimas = null; app.pedir(); };
}
/** Las carreteras y pistas con su altura y las cimas: van en su archivo, que se guarda con la página. */
async function leerCapas() {
  const r = await fetch("capas.bin");
  if (!r.ok) throw new Error("respuesta " + r.status);
  const o = app.lineas.otras(await new Response((await r.blob()).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer());
  const im = new Image();
  im.src = "iconos/punto_cima.png";
  await im.decode().then(() => { app.iconoCima = im; }, () => {});
  app.vias = o;
  app.cimas = o.cab.cimas.map(([nombre, x, y, z, alt], i) => {
    const texto = nombre ? nombre + (alt == null ? "" : ` · ${G.miles(alt)} m`) : alt == null ? "" : `${G.miles(alt)} m`;
    return {i, nombre, x, y, z, texto, w: Math.ceil(anchoCima(texto))};
  });
  app.plano.recolocar(); app.pedir();
}

// ------------------------------------------------------------------------------------------------ el dron
let preparando = 0, vela = null, grafico = null;
/** La marca del gráfico, a los `d` metros del recorrido. */
function marcar(d) {
  $("g_marca").hidden = !grafico;
  if (!grafico) return;
  const {p, X, Y} = grafico, v = d;
  let i = 1, j = p.d.length - 1;
  while (i < j) { const m = i + j >> 1; if (p.d[m] < v) i = m + 1; else j = m; }
  const t = p.d[i] > p.d[i - 1] ? G.acota((v - p.d[i - 1]) / (p.d[i] - p.d[i - 1]), 0, 1) : 0, z = p.z[i - 1] + (p.z[i] - p.z[i - 1]) * t;
  $("g_marca").style.transform = `translateX(${X(v)}px)`;
  $("g_marca").firstElementChild.hidden = !Number.isFinite(z);
  if (Number.isFinite(z)) $("g_marca").firstElementChild.style.transform = `translateY(${Y(z)}px)`;
}
new ResizeObserver(() => { if (app.vista === "dron" && app.tresd.vuelo.r) { grafico = pintarPerfil($("g_perfil")); marcar(app.tresd.vuelo.d); } }).observe($("g_perfil"));
/** Se pone al principio de lo elegido y espera a que se pulse «Empezar». */
async function recorrer() {
  if (!app.listo) return;
  if (!app.elegido) return avisar("Elige antes un sendero");
  const e = app.elegido, n = ++preparando, vale = () => n === preparando && e === app.elegido && app.vista !== "dron";
  avisar("Preparando el recorrido…", 0);
  let r = null;
  try { r = await Recorrido.de(e.lineas, e.de.perfil ||= G.perfil(e.lineas), app.almacen); } catch (x) { console.error(x); }
  if (n === preparando) $("aviso").hidden = true;
  if (!vale()) return;
  if (!r?.trozos.length) return avisar("No se puede recorrer: no se han podido leer el camino o las alturas.");
  cerrarLista();
  $("r_barra").max = Math.ceil(r.largo / 10);
  ver("dron");
  grafico = pintarPerfil($("g_perfil"));
  app.tresd.vuelo.poner(r);
  app.pedir();
}
app.recorrer = recorrer;
function pararDron() { ver(vuelta.vista, true); }
/** Que no se apague la pantalla mientras anda. */
async function pantalla(si) {
  if (!si) { vela?.release().catch(() => {}); vela = null; return; }
  try { const w = await navigator.wakeLock?.request("screen"); if (app.tresd.vuelo.anda && !vela) vela = w; else w?.release(); } catch { /* no se puede */ }
}
function marchar(si) { antes = performance.now(); app.tresd.vuelo.marcha(si); pantalla(si); app.pedir(); }
app.alVolar = () => {
  const v = app.tresd.vuelo, {r, d, s} = v, q = r.en(d, s), k = m => (m / 1000).toLocaleString("es-ES", {minimumFractionDigits: 2, maximumFractionDigits: 2});
  const pon = (n, t) => { if ($(n).textContent !== t) $(n).textContent = t; }, b = $("b_marcha"), texto = v.anda ? "Pausa" : "Empezar";
  if (b.lastElementChild.textContent !== texto) { b.lastElementChild.textContent = texto; b.firstElementChild.src = v.anda ? "iconos/pausa.png" : "iconos/empezar.png"; }
  if (!v.anda && vela) pantalla(false);
  $("b_reves").setAttribute("aria-pressed", s < 0);
  if (Math.min(r.largo, $("r_barra").value * 10) !== d) $("r_barra").value = Math.round(d / 10);
  marcar(d);
  pon("r_km", `${k(s > 0 ? d : r.largo - d)} de ${k(r.largo)} km`);
  pon("r_alto", Number.isFinite(q.z) ? `A ${G.miles(q.z)} m` : "Altura: sin dato");
  const p = Math.round(Math.abs(q.pendiente));
  pon("r_cuesta", Number.isNaN(p) ? "Pendiente: sin dato" : p < 1 ? "Llano" : `${q.pendiente > 0 ? "Sube" : "Baja"} ${p} %`);
};
$("b_marcha").onclick = () => marchar(!app.tresd.vuelo.anda);
$("b_parar").onclick = pararDron;
$("b_reves").onclick = () => { antes = performance.now(); app.tresd.vuelo.sentido(-app.tresd.vuelo.s); app.pedir(); };
$("r_barra").oninput = () => { const v = app.tresd.vuelo; v.ir(Math.min(v.r.largo, $("r_barra").value * 10)); app.pedir(); };
// la velocidad y la línea se recuerdan, como en Mapa
$("r_vel").replaceChildren(...VELOCIDADES.map(([n, t]) => new Option(t, n)));
$("r_vel").value = VELOCIDADES.some(([n]) => n === +recordado("velocidad")) ? recordado("velocidad") : 50;
$("r_vel").onchange = () => { app.tresd.vuelo.v = +$("r_vel").value; recordar("velocidad", $("r_vel").value); };
function linea(si) { app.tresd.vuelo.linea = si; $("b_linea").setAttribute("aria-pressed", si); }
$("b_linea").onclick = () => { linea(!app.tresd.vuelo.linea); recordar("linea", app.tresd.vuelo.linea ? "si" : "no"); app.pedir(); };
document.addEventListener("visibilitychange", () => { if (!document.hidden) app.pedir(); else if (app.vista === "dron") marchar(false); });

let comido = false;                                     // ese toque solo ha servido para pausar
lienzo.addEventListener("pointerdown", () => {
  if (app.vista !== "dron") return;
  if (app.tresd.vuelo.anda) { marchar(false); comido = true; } else app.tresd.vuelo.mezcla = null;
});
app.gestos = new Gestos(lienzo, {
  arrastre: (dx, dy) => { if (!app.listo || comido) return; app.vista === "plano" ? app.plano.mover(dx, dy) : app.tresd.girar(dx, dy); app.pedir(); },
  pinza: (...a) => { if (!app.listo) return; (app.vista === "plano" ? app.plano : app.tresd).pinza(...a); app.pedir(); },
  toque: (x, y) => { cerrarLista(); if (app.listo && app.vista !== "dron") tocar(x, y); },
  fin: () => { comido = false; if (app.luego) { app.luego = false; app.pedir(); } },
});

// ------------------------------------------------------------------------------------------------ tocar y elegir
function tocar(x, y) {
  let mx, my, radio;
  if (app.vista === "plano") { [mx, my] = app.plano.enMapa(x, y); radio = 24 * app.plano.mpp; } else {
    const q = app.tresd.rayo(x, y);
    if (!q) return;
    [mx, my] = q; radio = 26 * q[2] / (app.tresd.foco / app.dpr);
  }
  const v = [];
  for (const s of [...app.gpx, ...app.senderos]) {
    if (app.capas[s.tipo] === false && s !== app.elegido?.de) continue;
    const c = s.caja;
    if (mx < c[0] - radio || mx > c[2] + radio || my < c[1] - radio || my > c[3] + radio) continue;
    const d = G.cerca(s.lineas, mx, my).dist;
    if (d < radio) v.push([d + (s.tipo === "OTRO" ? radio * 0.35 : 0) - ORDEN.indexOf(s.tipo) * radio * 0.03, s]);
  }
  if (!v.length) return;
  v.sort((a, b) => a[0] - b[0]);
  // varios por el mismo camino: al tocar otra vez sale el siguiente
  const juntos = v.filter(q => q[0] < v[0][0] + radio * 0.4).map(q => q[1]), i = juntos.indexOf(app.elegido && app.elegido.de);
  elegir(juntos[(i + 1) % juntos.length]);
}

const NO_OFICIAL = " Lo pone OpenStreetMap: no es un aviso oficial.";
function elegir(s, encuadrar = false) {
  if (app.elegido) app.lineas.soltar(app.elegido.h);
  app.elegido = s ? {de: s, tipo: s.tipo, lineas: s.lineas, h: app.lineas.suelto(s.lineas)} : null;
  $("ficha").hidden = !s;
  if (s) {
    const p = $("placa");
    p.className = "placa " + s.tipo; p.textContent = s.codigo || (s.tipo === "GPX" ? "GPX" : ""); p.hidden = !p.textContent;
    $("titulo").textContent = s.nombre || (s.codigo ? "Sin nombre en los datos" : "Camino sin nombre");
    $("clase").textContent = NOMBRE_TIPO[s.tipo];
    $("cerrado").hidden = !s.cerrado; $("cerrado").textContent = s.cerrado ? s.cerrado + NO_OFICIAL : "";
    $("numeros").replaceChildren(...[["Longitud", G.km(s.largo)], ["Sube", G.metros(s.sube)], ["Baja", G.metros(s.baja)],
      ["Alturas", s.min == null ? "sin dato" : `${G.miles(s.min)}–${G.miles(s.max)} m`]].map(([n, v]) => {
      const d = document.createElement("div"), b = document.createElement("b"), t = document.createElement("small");
      b.textContent = v; t.textContent = n; d.append(b, t); return d;
    }));
    $("ficha").scrollTop = 0;
    pintarPerfil();
    if (encuadrar) {
      if (app.vista === "dron") ver("tresd");
      (app.vista === "plano" ? app.plano : app.tresd).encuadrar(s.caja);
    }
  }
  if (app.yo) pintarSitio();
  app.pedir();
}
app.elegir = elegir;
$("ficha").querySelector(".cerrar").onclick = () => elegir(null);

/** Dibuja el perfil de lo elegido y dice dónde cae cada distancia y cada altura; null si no hay alturas. */
function pintarPerfil(c = $("perfil")) {
  const r = c.getBoundingClientRect(), s = app.elegido.de, d = app.dpr;
  if (!r.width) return null;
  c.width = Math.round(r.width * d); c.height = Math.round(r.height * d);
  const x = c.getContext("2d"), p = s.perfil ||= G.perfil(s.lineas), W = r.width, H = r.height, bien = p.z.filter(Number.isFinite);
  x.scale(d, d);
  x.font = '12px -apple-system,"Segoe UI",sans-serif'; x.fillStyle = "#a3b0c0";
  if (bien.length < 2) { x.textAlign = "center"; x.fillText("Sin alturas", W / 2, H / 2); return null; }
  let a = Infinity, b = -Infinity;
  for (const v of bien) { a = Math.min(a, v); b = Math.max(b, v); }
  const medio = (a + b) / 2, alto = Math.max(40, b - a) * 1.08, x0 = 52, x1 = W - 12, y0 = 12, y1 = H - 22;
  const X = v => x0 + v / p.largo * (x1 - x0), Y = v => y1 - (v - medio + alto / 2) / alto * (y1 - y0), paso = redondo(alto / 3), pasoD = redondo(p.largo / (W > 330 ? 5 : 3.4));
  x.strokeStyle = "#2a3541"; x.lineWidth = 1; x.textBaseline = "middle"; x.textAlign = "right";
  for (let v = Math.ceil((medio - alto / 2) / paso) * paso; v <= medio + alto / 2; v += paso) {
    x.beginPath(); x.moveTo(x0, Y(v)); x.lineTo(x1, Y(v)); x.stroke(); x.fillText(`${G.miles(Math.round(v) || 0)} m`, x0 - 5, Y(v));
  }
  x.textBaseline = "alphabetic"; x.textAlign = "center";
  for (let v = 0; v <= p.largo; v += pasoD) if (X(v) < x1 - 12 || !v) x.fillText(p.largo < 2000 ? G.miles(v) + " m" : (v / 1000).toLocaleString("es-ES") + " km", Math.max(X(v), x0 + 8), H - 6);
  const trazo = new Path2D(), lleno = new Path2D();
  let t = -1, ult = 0;
  p.d.forEach((v, i) => {
    if (!Number.isFinite(p.z[i])) { if (t >= 0) { lleno.lineTo(ult, y1); lleno.closePath(); } t = -1; return; }
    const q = X(v), y = Y(p.z[i]);
    if (p.t[i] !== t) { if (t >= 0) { lleno.lineTo(ult, y1); lleno.closePath(); } trazo.moveTo(q, y); lleno.moveTo(q, y1); lleno.lineTo(q, y); t = p.t[i]; } else { trazo.lineTo(q, y); lleno.lineTo(q, y); }
    ult = q;
  });
  lleno.lineTo(ult, y1); lleno.closePath();
  const col = SENDERO[s.tipo][0];
  x.globalAlpha = 0.28; x.fillStyle = col; x.fill(lleno); x.globalAlpha = 1;
  x.strokeStyle = s.tipo === "GPX" ? "#a77bff" : s.tipo === "OTRO" ? "#d8794f" : col; x.lineWidth = 2; x.lineJoin = "round"; x.stroke(trazo);
  return {p, X, Y};
}
function redondo(v) { const p = 10 ** Math.floor(Math.log10(v)); return [1, 2, 2.5, 5, 10].map(m => m * p).find(m => m >= v * 0.999); }

// ------------------------------------------------------------------------------------------------ buscador
function cerrarLista() { $("resultados").hidden = true; }
function ir(r) {
  $("texto").blur(); cerrarLista();
  if (r.placa === "lugar") {
    if (app.vista === "dron") ver("tresd");
    app.vista === "plano" ? app.plano.centrar(r.o.x, r.o.y, 3) : app.tresd.encuadrar([r.o.x - 700, r.o.y - 700, r.o.x + 700, r.o.y + 700]);
    app.pedir();
  } else elegir(r.o, true);
}
let hallados = [];
$("texto").addEventListener("input", () => {
  const t = $("texto").value;
  $("b_limpiar").hidden = !t;
  if (!app.buscador || !t.trim()) return cerrarLista();
  hallados = app.buscador.buscar(t);
  $("resultados").replaceChildren(...(hallados.length ? hallados.map(r => {
    const li = document.createElement("li"), p = document.createElement("span"), d = document.createElement("div"), b = document.createElement("b"), s = document.createElement("small");
    p.className = "placa " + r.placa; p.textContent = r.placa === "lugar" ? "Lugar" : r.placa === "OTRO" ? "Camino" : r.titulo;
    b.textContent = r.placa === "lugar" || r.placa === "OTRO" ? r.titulo : r.o.nombre || r.titulo;
    s.textContent = r.placa === "lugar" ? r.detalle : r.placa === "OTRO" ? r.detalle : G.km(r.o.largo);
    d.append(b, s); li.append(p, d); li.onclick = () => ir(r);
    return li;
  }) : [Object.assign(document.createElement("li"), {className: "nada", textContent: "No hay ningún sendero ni pueblo con ese nombre"})]));
  $("resultados").hidden = false; $("resultados").scrollTop = 0;
});
$("texto").addEventListener("focus", () => { if ($("texto").value.trim() && hallados.length) $("resultados").hidden = false; });
$("buscador").addEventListener("submit", e => { e.preventDefault(); if (!$("resultados").hidden && hallados.length) ir(hallados[0]); });
$("b_limpiar").onclick = () => { $("texto").value = ""; $("b_limpiar").hidden = true; cerrarLista(); $("texto").focus(); };

// ------------------------------------------------------------------------------------------------ dónde estoy
const MARGEN = 50;
let vigia = null, centrarYa = false, brujula = false;
function donde() {
  if (vigia !== null) { if (app.yo) irAMi(); else avisar("Buscando tu posición…"); return; }
  if (!navigator.geolocation) return avisar("Este aparato no da la ubicación.");
  // las dos cosas, con el mismo toque: iOS solo deja pedir la brújula así
  if (!brujula) {
    const oir = () => { brujula = true; addEventListener("deviceorientation", rumbo); addEventListener("deviceorientationabsolute", rumbo); };
    const D = window.DeviceOrientationEvent;
    if (D?.requestPermission) D.requestPermission().then(r => { if (r === "granted") oir(); }).catch(() => {}); else if (D) oir();
  }
  centrarYa = true;
  $("b_donde").setAttribute("aria-pressed", "true");
  $("sitio").hidden = false; $("sitio_texto").textContent = "Buscando tu posición…";
  vigia = navigator.geolocation.watchPosition(posicion, fallo, {enableHighAccuracy: true, maximumAge: 2000, timeout: 30000});
}
function dejar() {
  if (vigia !== null) navigator.geolocation.clearWatch(vigia);
  vigia = null; app.yo = null; app.rumbo = null;
  $("sitio").hidden = $("alerta").hidden = true;
  $("b_donde").setAttribute("aria-pressed", "false");
  app.pedir();
}
function irAMi() {
  const x = app.yo.x - OX, y = app.yo.y - OY, r = Math.max(app.yo.margen, 60);
  if (app.vista === "dron") return;
  if (app.vista === "plano") app.plano.encuadrar([x - r, y - r, x + r, y + r], Math.min(app.plano.mpp, 2)); else app.tresd.encuadrar([x - 300, y - 300, x + 300, y + 300]);
  app.pedir();
}
function posicion(p) {
  const c = p.coords, [x, y] = G.aUtm(c.latitude, c.longitude);
  app.yo = {x, y, margen: c.accuracy, rumbo: app.rumbo ?? (c.speed > 0.7 && Number.isFinite(c.heading) ? c.heading : null)};
  pintarSitio();
  if (centrarYa) { centrarYa = false; irAMi(); }
  app.pedir();
}
function fallo(e) {
  if (e.code === 1) {
    dejar();
    avisar("No hay permiso para la ubicación. Actívalo en Ajustes → Privacidad y seguridad → Localización.", 9000);
  } else if (!app.yo) $("sitio_texto").textContent = "Aún no hay posición. A cielo abierto tarda menos. En el iPad, la da el iPhone al compartirle internet.";
}
function rumbo(e) {
  let r = null;
  if (Number.isFinite(e.webkitCompassHeading) && !(e.webkitCompassAccuracy < 0)) r = e.webkitCompassHeading;
  else if (e.absolute && Number.isFinite(e.alpha)) r = 360 - e.alpha;
  if (r === null) return;
  r = (r + (screen.orientation?.angle ?? window.orientation ?? 0) + 360) % 360;
  if (app.rumbo != null && Math.abs((r - app.rumbo + 540) % 360 - 180) < 2) return;
  app.rumbo = r;
  if (app.yo) { app.yo.rumbo = r; app.pedir(); }
}
function pintarSitio() {
  const {x, y, margen} = app.yo, L = [], e = app.elegido, malo = margen > MARGEN;
  if (malo) L.push(["malo", `Posición poco fiable: el margen de error es de ${G.metros(margen)}.`], ["", "Puedes estar en cualquier punto del círculo. A cielo abierto suele mejorar."]);
  else L.push(["", `Margen de error: ${G.metros(margen)}`]);
  if (e) {
    const n = e.de.codigo || e.de.nombre || "este camino", q = G.cerca(e.lineas, x - OX, y - OY);
    if (malo) L.push(["", `Con ese margen no se puede decir cuánto llevas de ${n}.`]);
    else if (q.dist <= Math.max(25, margen)) {
      const k = e.de.largo / q.total || 1;
      L.push(["grande", `Llevas ${G.km(q.llevo * k)} · quedan ${G.km((q.total - q.llevo) * k)}`], ["", `En ${n}, contando desde «Inicio».`]);
    } else L.push(["", `No estás en ${n}: pasa a ${G.km(q.dist)}.`]);
    if (e.de.cerrado) L.push(["cerrado", `${n}. ${e.de.cerrado}${NO_OFICIAL}`]);
  }
  $("sitio_texto").replaceChildren(...L.map(([c, t]) => Object.assign(document.createElement("p"), {className: c, textContent: t})));
  let texto = "", norma = "";
  for (const z of app.zonas) {
    const q = G.enZona(z, x, y);
    if (q.dentro) texto = "ESTÁS DENTRO DE LA ZONA PROHIBIDA DEL VOLCÁN"; else if (q.borde < margen) texto ||= "Puede que estés dentro de la zona prohibida del volcán";
    if (texto) norma = `${z.nombre}. ${z.norma}`;
  }
  $("alerta").hidden = !texto;
  $("alerta").replaceChildren(texto, Object.assign(document.createElement("small"), {textContent: norma}));
}
$("b_donde").onclick = donde;
$("sitio").querySelector(".cerrar").onclick = dejar;

// ------------------------------------------------------------------------------------------------ menú
const menu = $("menu");
$("b_menu").onclick = () => { cerrarLista(); menu.showModal(); estadoGuardado(); };
menu.querySelector(".cerrar").onclick = () => menu.close();
menu.addEventListener("click", e => { if (e.target === menu) menu.close(); });

$("b_gpx").onclick = () => $("f_gpx").click();
$("f_gpx").onchange = async () => {
  const f = $("f_gpx").files[0];
  $("f_gpx").value = "";
  if (!f || !app.listo) return;
  try { await abrirGpx(await f.text(), f.name); menu.close(); } catch (x) {
    $("gpx_texto").hidden = false; $("gpx_texto").className = "nota mal"; $("gpx_texto").textContent = `«${f.name}»: ${x.message}`;
  }
};
async function abrirGpx(texto, archivo) {
  const v = G.leerGpx(texto);
  $("gpx_texto").hidden = true;
  for (const s of v) {
    await ponerAlturas(s.lineas);
    const d = s.lineas.map(a => G.desnivel(a.filter((_, i) => i % 3 === 2))).filter(q => Number.isFinite(q[0])), z = s.lineas.flatMap(a => [...a].filter((q, i) => i % 3 === 2 && Number.isFinite(q)));
    const suma = i => d.length ? d.reduce((t, q) => t + q[i], 0) : null, h = app.lineas.suelto(s.lineas);
    app.gpx.push({tipo: "GPX", codigo: "", nombre: s.nombre || archivo.replace(/\.gpx$/i, ""), lineas: s.lineas, h, caja: h.caja, largo: G.longitud(s.lineas), sube: suma(0), baja: suma(1),
      min: z.length ? z.reduce((a, b) => Math.min(a, b)) : null, max: z.length ? z.reduce((a, b) => Math.max(a, b)) : null});
  }
  elegir(app.gpx.at(-v.length), true);
}
app.abrirGpx = abrirGpx;
/** Las alturas que no trae el GPX, del relieve de la página. */
async function ponerAlturas(lineas) {
  const t = 512 * G.mppDe(6), hechas = new Map(), R = app.almacen.tablas.relieve;
  for (const a of lineas) for (let i = 0; i < a.length; i += 3) {
    if (Number.isFinite(a[i + 2])) continue;
    const gx = (a[i] + OX - G.X0) / t, gy = (G.Y1 - OY - a[i + 1]) / t, c = Math.floor(gx), f = Math.floor(gy), k = G.clave(6, c, f);
    if (c < 0 || f < 0 || c > 511 || f > 511 || !R.has(k)) continue;
    if (!hechas.has(k)) hechas.set(k, await app.almacen.baldosa("relieve", k).catch(() => null));
    const h = hechas.get(k);
    if (!h) continue;
    const u = (gx - c) * 64, v = (gy - f) * 64, p = Math.min(63, u | 0), q = Math.min(63, v | 0), m = u - p, n = v - q, o = q * 65 + p;
    const z = (h[o] * (1 - m) + h[o + 1] * m) * (1 - n) + (h[o + 65] * (1 - m) + h[o + 66] * m) * n;
    if (z > -1) a[i + 2] = Math.max(0, z);
  }
}

const nota = (n, t, c = "") => { $(n).textContent = t; $(n).className = "nota " + c; };
const instalada = () => navigator.standalone !== false;             // en iOS, false = abierta en Safari y no desde su icono
let trabajo = "", despierta = null;
async function empezar(q) {
  trabajo = q;
  $("b_guardar").disabled = q !== "guardar"; $("b_maxima").disabled = q !== "maxima";
  $("b_" + q).textContent = "Parar"; $("p_" + q).hidden = false; $("p_" + q).value = 0;
  try { despierta = await navigator.wakeLock?.request("screen"); } catch { /* no se puede: que no se apague la pantalla */ }
}
function acabar() {
  const q = trabajo;
  trabajo = "";
  $("p_" + q).hidden = true;
  $("b_guardar").disabled = $("b_maxima").disabled = false;
  $("b_guardar").textContent = "Guardar en este aparato"; $("b_maxima").textContent = "Añadir foto máxima";
  despierta?.release?.().catch(() => {}); despierta = null;
}
const faltaSitio = x => x.hace == null ? "El aparato se ha quedado sin sitio. Libera espacio y vuelve a probar: sigue donde iba." : `No cabe: hacen falta ${G.peso(x.hace)} y quedan ${G.peso(Math.max(0, x.hay))} para la página. Libera espacio y vuelve a probar.`;

async function arranqueGuardado() {
  if (!("serviceWorker" in navigator)) return false;
  const r = await Promise.race([navigator.serviceWorker.ready, new Promise(s => setTimeout(s, 60000))]);
  if (!r?.active) return false;
  return new Promise(s => { const c = new MessageChannel(); c.port1.onmessage = e => s(e.data.bien); r.active.postMessage("completo", [c.port2]); setTimeout(() => s(false), 60000); });
}
async function estadoGuardado() {
  if (trabajo || !app.listo) return;
  const al = app.almacen;
  try {
    const h = await al.guardado();
    if (h >= al.total && await arranqueGuardado()) {
      const fijo = await navigator.storage.persisted?.();
      $("b_guardar").hidden = true;
      nota("t_guardar", `Completo: ${G.peso(al.total)} guardados. Ya funciona sin cobertura.${fijo ? "" : " El aparato no asegura que no lo borre si se queda sin sitio."}`, "bien");
    } else {
      $("b_guardar").hidden = false;
      nota("t_guardar", (h ? `A medias: ${G.peso(h)} de ${G.peso(al.total)}. Al pulsar sigue donde iba.` : `Ocupa ${G.peso(al.total)}. Después funciona sin cobertura.`)
        + (instalada() ? "" : " Antes, añade Mapa a la pantalla de inicio y ábrelo desde su icono: lo que se guarda aquí no pasa allí."), instalada() ? "" : "mal");
    }
    const m = al.max ? {lista: true} : await al.estadoMaxima();
    $("b_maxima").hidden = m.lista;
    if (m.lista) nota("t_maxima", "Foto máxima puesta: al acercarte se usa sola.", "bien");
    else nota("t_maxima", m.hecho ? `A medias: ${G.peso(m.hecho)} de ${G.peso(m.total)}. Pulsa y elige otra vez el mismo archivo: sigue donde iba.` : "Elige foto_maxima.mapa en Archivos. Ocupa 5,31 GB.");
  } catch (x) { nota("t_guardar", "Este navegador no deja guardar: " + x.message, "mal"); }
}
$("b_guardar").onclick = async () => {
  const al = app.almacen;
  if (trabajo) return al.parar();
  await empezar("guardar");
  const pp = (navigator.storage.persist?.() ?? Promise.resolve(false)).catch(() => false);
  al.alAvanzar = q => { $("p_guardar").value = q.hecho / q.total; nota("t_guardar", `Guardando: ${G.peso(q.hecho)} de ${G.peso(q.total)}. No cierres Mapa.`); };
  try {
    const r = await al.guardar();
    await pp;
    if (r.bien) nota("t_guardar", "Comprobando…");
    const bien = r.bien && await arranqueGuardado();
    acabar();
    if (r.bien && !bien) nota("t_guardar", "Los mapas están guardados, pero la página no: con internet, cierra Mapa, ábrelo y pulsa otra vez.", "mal"); else await estadoGuardado();
  } catch (x) { acabar(); nota("t_guardar", x.message === "sitio" ? faltaSitio(x) : `Se ha cortado (${x.message}). Pulsa otra vez y sigue donde iba.`, "mal"); }
};
$("b_maxima").onclick = () => { if (trabajo) app.almacen.parar(); else $("f_maxima").click(); };
$("f_maxima").onchange = () => { const f = $("f_maxima").files[0]; if (f) ponerMaxima(f); };
async function ponerMaxima(f) {
  const al = app.almacen;
  await empezar("maxima");
  nota("t_maxima", "Leyendo el archivo…");
  navigator.storage.persist?.().catch(() => {});
  al.alAvanzar = q => { $("p_maxima").value = q.hecho / q.total; nota("t_maxima", `Copiando: ${G.peso(q.hecho)} de ${G.peso(q.total)}. No cierres Mapa.`); };
  try {
    await al.guardarMaxima(f);
    acabar(); await estadoGuardado(); app.pedir();
  } catch (x) { acabar(); nota("t_maxima", x.message === "sitio" ? faltaSitio(x) : `${x.message} Lo copiado no se pierde.`, "mal"); }
  $("f_maxima").value = "";
}

function creditos(v) {
  const p = (...h) => { const e = document.createElement("p"); e.append(...h); return e; }, el = (n, t) => Object.assign(document.createElement(n), {textContent: t});
  const fecha = f => f ? f.split("-").reverse().map(Number).join("-") : "";
  $("creditos").replaceChildren(...v.map(f => {
    const a = el("a", f.url);
    Object.assign(a, {href: f.url, target: "_blank", rel: "noopener"});
    return p(el("b", f.que), ". ", f.de, ". ", el("span", f.cita), ". Licencia: ", f.licencia, f.fecha ? `. Dato del ${fecha(f.fecha)}. ` : ". ", a);
  }), p("El relieve sombreado, las curvas de nivel y las alturas de los senderos están calculados con los dos relieves de arriba. Los datos se han simplificado y ordenado para esta página; los que vienen de OpenStreetMap siguen bajo la ODbL 1.0."),
  p("Los trazados homologados del Cabildo se recorrieron en 2008. Este mapa no sabe si un sendero está cerrado hoy."));
}

// ------------------------------------------------------------------------------------------------ arranque
async function arrancar() {
  if (!gl) return avisar("Este navegador no puede dibujar el mapa (falta WebGL 2).", 0);
  avisar("Cargando el mapa…", 0);
  new ResizeObserver(medir).observe(lienzo);
  new ResizeObserver(() => { if (app.elegido) pintarPerfil(); }).observe($("perfil"));
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  const al = app.almacen = new Almacen();
  await al.abrir();
  app.baldosas = new Baldosas(gl, al, app.pedir); app.lineas = new Lineas(gl); app.sellos = new Sellos(gl); app.plano = new Plano(app); app.tresd = new TresD(app);
  const [textos, lin, sen, tri, mas, avi] = await Promise.all([al.pieza("textos"), al.pieza("lineas"), al.pieza("senderos"), al.pieza("triangulos"), al.pieza("mascara", 0, "imagen"), al.pieza("avisos")]);
  const T = JSON.parse(new TextDecoder().decode(textos)), cab = new DataView(tri), nm = cab.getUint32(0, true), nz = cab.getUint32(4, true);
  app.zonas = T.zonas;
  app.lugares = T.lugares.map(([nombre, tipo, x, y]) => ({nombre, tipo, x: x - OX, y: y - OY}));
  app.lineas.leer(lin);
  app.plano.areas(new Float32Array(tri, 8, 2 * nm), new Float32Array(tri, 8 + 8 * nm, 2 * nz));
  app.tresd.mascara(mas, T.mascara);
  const v = new DataView(sen), n = v.getUint32(0, true), nl = v.getUint32(4, true), largos = new Uint32Array(sen, 8, nl), xyz = Lineas.enteros(new Uint8Array(sen, 8 + 4 * nl), n);
  let l = 0, o = 0;
  app.senderos = T.senderos.map(([codigo, nombre, tipo, fuente, largo, sube, baja, min, max, cuantas, catalogo]) => {
    const lineas = [], caja = [1e9, 1e9, -1e9, -1e9];
    for (let i = 0; i < cuantas; i++, l++) {
      const a = new Float32Array(3 * largos[l]);
      for (let j = 0; j < a.length; j += 3, o += 3) {
        const x = a[j] = xyz[o] / 10, y = a[j + 1] = xyz[o + 1] / 10;
        a[j + 2] = xyz[o + 2] / 10;
        caja[0] = Math.min(caja[0], x); caja[1] = Math.min(caja[1], y); caja[2] = Math.max(caja[2], x); caja[3] = Math.max(caja[3], y);
      }
      lineas.push(a);
    }
    return {codigo, nombre, tipo, fuente, largo, sube, baja, min, max, lineas, caja, catalogo};
  });
  for (const [i, t] of Object.entries(JSON.parse(new TextDecoder().decode(avi)))) app.senderos[i].cerrado = /[.»]$/.test(t) ? t : t + ".";
  const g = new Map();
  for (const s of app.senderos) if (s.codigo && s.tipo !== "OTRO") {
    if (!g.has(s.codigo)) g.set(s.codigo, {codigo: s.codigo, tipo: s.tipo, trozos: [], largo: 0});
    for (const a of s.lineas) {
      const d = new Float32Array(a.length / 3);
      for (let i = 1; i < d.length; i++) d[i] = d[i - 1] + Math.hypot(a[3 * i] - a[3 * i - 3], a[3 * i + 1] - a[3 * i - 2]);
      g.get(s.codigo).trozos.push({a, d, largo: d.at(-1)}); g.get(s.codigo).largo += d.at(-1);
    }
  }
  app.codigos = [...g.values()].sort((a, b) => ORDEN.indexOf(b.tipo) - ORDEN.indexOf(a.tipo) || b.largo - a.largo);
  for (const c of app.codigos) c.trozos.sort((a, b) => b.largo - a.largo);
  app.buscador = new Buscador(app.senderos, app.lugares, G.km);
  creditos(T.fuentes);
  app.tresd.vuelo.v = +$("r_vel").value; linea(recordado("linea") !== "no");
  medir();
  app.plano.isla();
  app.listo = true;
  leerCapas().catch(x => console.warn("capas", x));
  $("aviso").hidden = true;
  recuperar();
  app.pedir();
}

// Si el aparato le quita la tarjeta gráfica a la página (al dejarla mucho rato atrás), se vuelve a cargar donde estaba
lienzo.addEventListener("webglcontextlost", e => {
  e.preventDefault();
  if (!app.listo) return;
  const {plano: p, tresd: t} = app;
  sessionStorage.setItem("vista", JSON.stringify({vista: app.vista, foto: app.foto, foto3d: app.foto3d, p: [p.cx, p.cy, p.mpp], t: [t.tx, t.ty, t.tz, t.dist, t.rumbo, t.incl], vuelo: app.vista === "dron" ? [t.vuelo.d, t.vuelo.s, vuelta] : null, el: app.elegido ? app.senderos.indexOf(app.elegido.de) : -1}));
  const otra = () => document.hidden ? document.addEventListener("visibilitychange", otra, {once: true}) : location.reload();
  otra();
});
function recuperar() {
  const s = JSON.parse(sessionStorage.getItem("vista") || "null");
  sessionStorage.removeItem("vista");
  if (!s) return;
  if (s.el >= 0) elegir(app.senderos[s.el]);
  [app.plano.cx, app.plano.cy, app.plano.mpp] = s.p;
  app.foto = s.foto; app.foto3d = s.foto3d;
  const vista = s.vuelo ? s.vuelo[2].vista : s.vista, t = app.tresd;
  if (vista !== "plano") { ver(vista); if (s.vuelo) Object.assign(t, s.vuelo[2].t); else { [t.tx, t.ty, t.tz, t.dist, t.rumbo, t.incl] = s.t; t.asentar = false; } }
  if (s.vuelo && app.elegido) recorrer().then(() => { if (app.vista === "dron") { t.vuelo.sentido(s.vuelo[1]); t.vuelo.ir(s.vuelo[0]); app.pedir(); } });
  botonFoto();
}
app.sitio = () => app.baldosas?.quieto && !pedido;
arrancar().catch(x => {
  console.error(x);
  avisar(navigator.onLine ? `No se ha podido cargar el mapa: ${x.message}` : "Sin internet y sin guardar: ábrelo con internet y pulsa «Guardar en este aparato».", 0);
});
