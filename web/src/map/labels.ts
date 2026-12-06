import type { Map as MlMap } from "maplibre-gl";

/**
 * HTML etiket katmanı.
 * Harita etiketleri arayüzle aynı yazı tipinde, dış bir glif sunucusuna
 * bağlı olmadan çizilir. Öncelik sırasına göre açgözlü çakışma denetimi yapılır:
 * önemli etiket yer bulur, sığmayan geri plandaki etiket gizlenir.
 */
export interface MapLabel {
  id: string;
  lon: number;
  lat: number;
  kind: "segment" | "prob" | "point" | "place" | "peak";
  text: string;
  sub?: string;
  priority: number; // küçük olan önce yerleşir
  tone?: string;
  minZoom?: number;
}

interface Placed {
  el: HTMLDivElement;
  label: MapLabel;
}

export class LabelLayer {
  private root: HTMLDivElement;
  private items: Placed[] = [];
  private raf = 0;

  constructor(private map: MlMap) {
    this.root = document.createElement("div");
    this.root.className = "map-labels";
    this.root.setAttribute("aria-hidden", "true");
    map.getCanvasContainer().appendChild(this.root);
    const schedule = () => {
      cancelAnimationFrame(this.raf);
      this.raf = requestAnimationFrame(() => this.layout());
    };
    map.on("move", schedule);
    map.on("resize", schedule);
    map.on("load", schedule);
  }

  set(labels: MapLabel[]) {
    this.root.replaceChildren();
    this.items = [...labels]
      .sort((a, b) => a.priority - b.priority)
      .map((label) => {
        const el = document.createElement("div");
        el.className = `ml ml-${label.kind}`;
        if (label.tone) el.dataset.tone = label.tone;
        const main = document.createElement("span");
        main.className = "ml-main";
        main.textContent = label.text;
        el.appendChild(main);
        if (label.sub) {
          const sub = document.createElement("span");
          sub.className = "ml-sub";
          sub.textContent = label.sub;
          el.appendChild(sub);
        }
        this.root.appendChild(el);
        return { el, label };
      });
    this.layout();
  }

  private layout() {
    const m = this.map;
    const zoom = m.getZoom();
    const { width, height } = m.getCanvas().getBoundingClientRect();
    const taken: [number, number, number, number][] = [];
    for (const it of this.items) {
      const l = it.label;
      if (l.minZoom !== undefined && zoom < l.minZoom) {
        it.el.style.visibility = "hidden";
        continue;
      }
      const p = m.project([l.lon, l.lat]);
      if (p.x < -40 || p.y < -20 || p.x > width + 40 || p.y > height + 20) {
        it.el.style.visibility = "hidden";
        continue;
      }
      const w = it.el.offsetWidth || 40;
      const h = it.el.offsetHeight || 16;
      const dy = l.kind === "point" ? h / 2 + 12 : 0;
      const cy = p.y + dy;
      const box: [number, number, number, number] = [p.x - w / 2 - 2, cy - h / 2 - 2, p.x + w / 2 + 2, cy + h / 2 + 2];
      const hit = taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1]);
      if (hit) {
        it.el.style.visibility = "hidden";
        continue;
      }
      taken.push(box);
      it.el.style.visibility = "visible";
      it.el.style.transform = `translate(${Math.round(p.x - w / 2)}px, ${Math.round(cy - h / 2)}px)`;
    }
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.root.remove();
  }
}
