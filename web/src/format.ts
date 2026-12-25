import { L, LANG, LOCALE } from "./i18n";
const nf = (d: number) => new Intl.NumberFormat(LOCALE, { minimumFractionDigits: d, maximumFractionDigits: d });

export const pct = (v: number, d = 1) => (LANG === "tr" ? `%${nf(d).format(v * 100)}` : `${nf(d).format(v * 100)}%`);
export const num = (v: number, d = 1) => nf(d).format(v);
export const km2 = (v: number) => `${nf(v < 1 ? 2 : 1).format(v)} km²`;

export function hours(h: number | null | undefined): string {
  if (h === null || h === undefined) return L("bilinmiyor", "unknown");
  if (h < 1) return `${Math.round(h * 60)} ${L("dk", "min")}`;
  if (h < 48) return `${num(h, h % 1 ? 1 : 0)} ${L("sa", "h")}`;
  return `${num(h / 24, 1)} ${L("gün", "days")}`;
}

export function clock(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" });
}

export function dayClock(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleString(LOCALE, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

export const STATUS_LABEL: Record<string, string> = {
  aktif: L("Aktif arama", "Active search"),
  bulundu: L("Kişi bulundu", "Person found"),
  askida: L("Askıda", "Suspended"),
  kapandi: L("Kapandı", "Closed"),
  bekliyor: L("Bekliyor", "Waiting"),
  atandi: L("Atandı", "Assigned"),
  arandi: L("Tarandı", "Searched"),
};

export function coordText(lon: number, lat: number): string {
  return `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
}
