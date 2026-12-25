import { L } from "./i18n";
/**
 * Gün doğumu ve gün batımı (NOAA güneş hesabının sadeleştirilmiş hali, ±1 dk).
 * Gece aramaları çok daha zor ve tehlikeli olduğu için koordinatöre
 * gün ışığının ne kadar kaldığı gösterilir.
 */
const rad = Math.PI / 180;

function sunTime(date: Date, lat: number, lon: number, rising: boolean): Date | null {
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  const day = Math.floor((date.getTime() - start) / 86400000);
  const lngHour = lon / 15;
  const t = day + ((rising ? 6 : 18) - lngHour) / 24;
  const M = 0.9856 * t - 3.289;
  let L = M + 1.916 * Math.sin(M * rad) + 0.02 * Math.sin(2 * M * rad) + 282.634;
  L = ((L % 360) + 360) % 360;
  let RA = Math.atan(0.91764 * Math.tan(L * rad)) / rad;
  RA = ((RA % 360) + 360) % 360;
  RA = (RA + Math.floor(L / 90) * 90 - Math.floor(RA / 90) * 90) / 15;
  const sinDec = 0.39782 * Math.sin(L * rad);
  const cosDec = Math.cos(Math.asin(sinDec));
  const cosH = (Math.cos(90.833 * rad) - sinDec * Math.sin(lat * rad)) / (cosDec * Math.cos(lat * rad));
  if (cosH > 1 || cosH < -1) return null;
  const H = (rising ? 360 - Math.acos(cosH) / rad : Math.acos(cosH) / rad) / 15;
  const T = H + RA - 0.06571 * t - 6.622;
  const UT = (((T - lngHour) % 24) + 24) % 24;
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  return new Date(d.getTime() + UT * 3600000);
}

export interface Daylight {
  isDay: boolean;
  next: Date;
  label: string;
  remainingMin: number;
}

export function daylight(lat: number, lon: number, now = new Date()): Daylight | null {
  const rise = sunTime(now, lat, lon, true);
  const set = sunTime(now, lat, lon, false);
  if (!rise || !set) return null;
  if (now < rise) return { isDay: false, next: rise, label: L("Gün doğumu", "Sunrise"), remainingMin: (rise.getTime() - now.getTime()) / 60000 };
  if (now < set) return { isDay: true, next: set, label: L("Gün batımı", "Sunset"), remainingMin: (set.getTime() - now.getTime()) / 60000 };
  const tomorrow = new Date(now.getTime() + 86400000);
  const rise2 = sunTime(tomorrow, lat, lon, true);
  if (!rise2) return null;
  return { isDay: false, next: rise2, label: L("Gün doğumu", "Sunrise"), remainingMin: (rise2.getTime() - now.getTime()) / 60000 };
}
