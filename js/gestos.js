// Mapa — los dedos sobre el mapa: tocar, arrastrar con uno y pellizcar con dos. Nada sigue moviéndose al soltar.
export class Gestos {
  constructor(el, {arrastre, pinza, toque, fin}) {
    this.d = new Map();
    this.quieto = null;                                 // donde empezó un toque que aún no se ha movido
    const xy = e => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    el.addEventListener("pointerdown", e => {
      if (e.button) return;
      e.preventDefault();
      if (document.activeElement !== document.body) document.activeElement?.blur();
      el.setPointerCapture(e.pointerId);
      this.d.set(e.pointerId, xy(e));
      this.quieto = this.d.size === 1 ? [...xy(e), performance.now()] : null;
    });
    el.addEventListener("pointermove", e => {
      const a = this.d.get(e.pointerId);
      if (!a) return;
      const b = xy(e);
      if (this.quieto) {
        if (Math.hypot(b[0] - this.quieto[0], b[1] - this.quieto[1]) < 9) return;
        this.quieto = null;
      }
      if (this.d.size === 1) arrastre(b[0] - a[0], b[1] - a[1]);
      else if (this.d.size === 2) {
        const c = [...this.d].find(([k]) => k !== e.pointerId)[1], u = [a[0] - c[0], a[1] - c[1]], v = [b[0] - c[0], b[1] - c[1]];
        let g = Math.atan2(v[1], v[0]) - Math.atan2(u[1], u[0]);
        g = Math.atan2(Math.sin(g), Math.cos(g));
        const s = Math.max(20, Math.hypot(...v)) / Math.max(20, Math.hypot(...u));
        pinza(s, (b[0] + c[0]) / 2, (b[1] + c[1]) / 2, (b[0] - a[0]) / 2, (b[1] - a[1]) / 2, g);
      }
      this.d.set(e.pointerId, b);
    });
    const soltar = e => {
      if (!this.d.delete(e.pointerId)) return;
      const q = this.quieto;
      this.quieto = null;
      if (q && e.type === "pointerup" && performance.now() - q[2] < 700) toque(q[0], q[1]);
      if (!this.d.size) fin();
    };
    el.addEventListener("pointerup", soltar);
    el.addEventListener("pointercancel", soltar);
    el.addEventListener("wheel", e => { e.preventDefault(); const [x, y] = xy(e); pinza(Math.exp(-e.deltaY * 0.0015), x, y, 0, 0, 0); fin(); }, {passive: false});
    for (const n of ["gesturestart", "gesturechange", "dblclick", "contextmenu"]) document.addEventListener(n, e => e.preventDefault(), {passive: false});
  }
  get activo() { return this.d.size > 0; }
}
