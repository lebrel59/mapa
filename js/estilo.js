// Mapa — colores y anchos: los de estilo_mapa.py y plano_dibujo.py de Mapa. Los de los senderos son los de las marcas oficiales.
import {color} from "./gl.js";

export const GROSOR = 0.5, GROSOR_VIAS = 0.5, HALO = [7.8, 9.1], RESALTE = "#00d5ff";
export const SENDERO = {
  GR: ["#e01b24", "#ffffff", "#2a0c0e", 6.0], PR: ["#ffd500", "#ffffff", "#332b00", 5.5], SL: ["#12a150", "#ffffff", "#06290f", 5.0],
  OTRO: ["#b4532a", null, "#fff6e8", 2.6], GPX: ["#7b2ff7", null, "#ffffff", 4.5]};
export const NOMBRE_TIPO = {GR: "Gran Recorrido (GR)", PR: "Pequeño Recorrido (PR)", SL: "Sendero Local (SL)", OTRO: "Camino sin homologar", GPX: "GPX"};
export const ORDEN = ["OTRO", "SL", "PR", "GR"];
export const ZONA = {color: "#e3000f", raya: 0.75, separa: 11, ancho: 2, borde: 2.2, relleno: 0.10};
export const VIA = {                                    // relleno, borde, ancho, metros por punto máximos
  pista: ["#ffffff", "#a3a5a8", 1.9, 26], calle: ["#ffffff", "#b3b5ba", 2.1, 9], local: ["#ffffff", "#858c99", 2.5, 34],
  tunel: ["#dfe2e8", "#8a92a1", 3.0, 34], secundaria: ["#d3d8e1", "#69728a", 3.3, 999], principal: ["#aab4c8", "#4c576e", 3.9, 999]};
export const CAPA_VIA = {pista: "pistas", calle: "carreteras", local: "carreteras", tunel: "carreteras", secundaria: "carreteras", principal: "carreteras"};
export const VIA3D = {pista: ["#f3ecdd", "#8d8069", 12000], calle: ["#ffffff", "#b3b5ba", 5000], local: ["#ffffff", "#858c99", 25000]};   // relleno, borde y hasta qué distancia
export const CURVA = {c10: [0.6, 3.2], c50: [0.7, 9], c100: [1.15, 14], c200: [1.15, 24]};
export const PAPEL = "#f6f3e9", MAR = "#bfddea", ORILLA = "#4f8aa3";

function escala(m, t) {
  if (m <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) if (m <= t[i][0]) {
    const a = Math.log(t[i - 1][0]), b = Math.log(t[i][0]);
    return t[i - 1][1] + (t[i][1] - t[i - 1][1]) * (Math.log(m) - a) / (b - a);
  }
  return t.at(-1)[1];
}
export const anchoSendero = m => escala(m, [[0.4, 1.5], [1.5, 1.25], [6, 1.0], [20, 0.82], [55, 0.58], [110, 0.45]]);
export const anchoOtro = m => escala(m, [[0.4, 1.6], [1.5, 1.3], [6, 1.0], [14, 0.9], [30, 0.68], [60, 0.42]]);
export const anchoVia = m => escala(m, [[0.4, 3.2], [1.2, 2.1], [3, 1.35], [8, 0.95], [20, 0.62], [55, 0.42]]);

/** Los pases de un sendero, de abajo arriba: [líneas, color, radio, rayas]. */
export function pasesSendero(tipo, h, mpp, d, mas = 1, liso = false) {
  const [c, segundo, borde, an] = SENDERO[tipo];
  if (tipo === "OTRO") {
    const a = an * anchoOtro(mpp) * mas * GROSOR;
    return [[h, color(borde), (a + (mpp < 20 ? 2.2 : 1.4) * GROSOR) * d / 2, null],
      [h, color(c), a * d / 2, !liso && (mpp < 40 || mas > 1) ? [3.2 * a * d, 2.3 * a * d] : null]];
  }
  if (segundo) {
    const a = Math.max(2, Math.round(an * anchoSendero(mpp) * mas * 0.86 * d * GROSOR)), filo = Math.max(1, Math.round(a * 0.27));
    return [[h, color(borde), a / 2 + filo + Math.max(1, Math.round(0.9 * d * GROSOR)), null], [h, color(segundo), a / 2 + filo, null], [h, color(c), a / 2, null]];
  }
  const a = an * anchoSendero(mpp) * mas * GROSOR;
  return [[h, color("#2a0d55"), (a + 3.6 * GROSOR) * d / 2, null], [h, color(borde), (a + 2.2 * GROSOR) * d / 2, null], [h, color(c), a * d / 2, null]];
}

export function pasesElegido(tipo, h, mpp, d, liso) {
  const otro = tipo === "OTRO", mas = otro ? (mpp < 14 ? 1.5 : 2.2) : 1.3;
  const an = SENDERO[tipo][3] * (otro ? anchoOtro(mpp) : anchoSendero(mpp)) * mas * GROSOR;
  return [[h, color("#003844"), (an + HALO[1]) * d / 2, null], [h, color(RESALTE), (an + HALO[0]) * d / 2, null], ...pasesSendero(tipo, h, mpp, d, mas, liso)];
}
