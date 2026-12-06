const nf = (d: number) => new Intl.NumberFormat("tr-TR", { minimumFractionDigits: d, maximumFractionDigits: d });

export const pct = (v: number, d = 1) => `%${nf(d).format(v * 100)}`;
export const num = (v: number, d = 1) => nf(d).format(v);
export const km2 = (v: number) => `${nf(v < 1 ? 2 : 1).format(v)} km²`;

export function hours(h: number | null | undefined): string {
  if (h === null || h === undefined) return "bilinmiyor";
  if (h < 1) return `${Math.round(h * 60)} dk`;
  if (h < 48) return `${num(h, h % 1 ? 1 : 0)} sa`;
  return `${num(h / 24, 1)} gün`;
}

export function clock(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
}

export function dayClock(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleString("tr-TR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

export const STATUS_LABEL: Record<string, string> = {
  aktif: "Aktif arama",
  bulundu: "Kişi bulundu",
  askida: "Askıda",
  kapandi: "Kapandı",
  bekliyor: "Bekliyor",
  atandi: "Atandı",
  arandi: "Tarandı",
};

export function coordText(lon: number, lat: number): string {
  return `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
}
