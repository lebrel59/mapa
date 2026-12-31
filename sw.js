// Mapa — lo que hace que la página abra sin internet. Lo escribe `preparar.py pagina` a partir de sw_base.js.
// Los paquetes grandes (fotos, relieve, líneas) no pasan por aquí: los guarda js/almacen.js en el almacenamiento de la página.
const VERSION = "mapa-249a4c15a6ff", LISTA = ["./", "capas.bin", "estilo.css", "index.html", "manifest.webmanifest", "datos/indice.bin", "datos/indice.json", "iconos/abrir_gpx.png", "iconos/buscar.png", "iconos/capa_carreteras.png", "iconos/capa_ortofoto.png", "iconos/capa_pistas.png", "iconos/cerrar.png", "iconos/dar_la_vuelta.png", "iconos/empezar.png", "iconos/mapa_180.png", "iconos/mapa_192.png", "iconos/mapa_512.png", "iconos/parar.png", "iconos/pausa.png", "iconos/plano.png", "iconos/punto_cima.png", "iconos/ruta.png", "iconos/tresd.png", "js/almacen.js", "js/buscador.js", "js/copia.js", "js/estilo.js", "js/geo.js", "js/gestos.js", "js/gl.js", "js/obrero.js", "js/plano.js", "js/principal.js", "js/recorrido.js", "js/tresd.js"];

self.addEventListener("install", e => e.waitUntil((async () => {
  const c = await caches.open(VERSION);
  await c.addAll(LISTA.map(u => new Request(u, {cache: "reload"})));
})()));

self.addEventListener("activate", e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith("mapa-") && k !== VERSION) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || /\/datos\/[0-9a-f]{12}\.bin$/.test(u.pathname)) return;
  e.respondWith((async () => {
    const c = await caches.open(VERSION);
    const r = await c.match(e.request, {ignoreSearch: true}) || (e.request.mode === "navigate" && await c.match("./"));
    return r || fetch(e.request);
  })());
});

self.addEventListener("message", e => {
  if (e.data === "completo") e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    const falta = [];
    for (const u of LISTA) if (!await c.match(u)) falta.push(u);
    if (falta.length) await c.addAll(falta);
    e.ports[0].postMessage({bien: true, version: VERSION});
  })().catch(x => e.ports[0].postMessage({bien: false, error: String(x)})));
});
