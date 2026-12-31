// Mapa — buscar senderos y pueblos sin importar tildes, mayúsculas ni espacios. Las normas de buscador.py de Mapa.
const TIPO_LUGAR = {ciudad: "Ciudad", pueblo: "Pueblo", aldea: "Aldea", caserio: "Caserío", barrio: "Barrio", paraje: "Paraje"};
const llano = t => (t || "").toLowerCase().normalize("NFD").replace(/\p{Mn}/gu, "");
const normal = t => llano(t).replace(/[^a-z0-9]+/g, ""), palabras = t => llano(t).match(/[a-z0-9]+/g) || [];

function codigos(c) {
  const ps = palabras(c);
  if (!ps.length) return [];
  const sal = [ps.join("")];
  if (ps.filter(x => /^[a-z]+$/.test(x)).length > 1) sal.push(ps.filter((x, i) => !i || !/^[a-z]+$/.test(x)).join(""));
  return sal;
}

export class Buscador {
  constructor(senderos, lugares, km) {
    this.todo = [];
    const mas = (o, placa, titulo, detalle, codigo, nombre, peso, otro = "") => this.todo.push({o, placa, titulo, detalle, codigos: [...codigos(codigo), ...codigos(otro)],
      nombre: normal(nombre), trozos: [...palabras(codigo), ...palabras(otro), ...palabras(nombre)], peso});
    for (const s of senderos) if (s.codigo || s.nombre)
      mas(s, s.tipo, s.codigo || s.nombre, [s.codigo ? s.nombre : "Sin homologar", km(s.largo)].filter(Boolean).join(" · "), s.codigo, s.nombre, s.tipo === "OTRO" ? 2 : 0, s.catalogo);
    for (const l of lugares) mas(l, "lugar", l.nombre, TIPO_LUGAR[l.tipo] || "Lugar", "", l.nombre, l.tipo === "ciudad" || l.tipo === "pueblo" ? 1 : 2);
  }
  buscar(texto, maximo = 60) {
    const q = normal(texto), ps = palabras(texto), sal = [];
    if (!q) return sal;
    for (const r of this.todo) {
      const n = r.codigos.includes(q) ? 0 : q === r.nombre ? 1 : r.codigos.some(c => c.startsWith(q)) ? 2 : r.nombre.startsWith(q) ? 3
        : ps.every(p => r.trozos.some(t => t.startsWith(p))) ? 4 : q.length > 1 && (r.nombre.includes(q) || r.codigos.some(c => c.includes(q))) ? 5
        : q.length > 2 && ps.every(p => p.length > 1 && r.trozos.some(t => t.includes(p))) ? 6 : -1;
      if (n >= 0) sal.push([n, r.peso, r]);
    }
    return sal.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2].titulo.localeCompare(b[2].titulo, "es", {numeric: true}) || a[2].detalle.localeCompare(b[2].detalle, "es", {numeric: true}))
      .slice(0, maximo).map(v => v[2]);
  }
}
