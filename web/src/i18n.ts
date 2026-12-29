/**
 * Arayüz dili. Metinler kullanıldıkları yerde L("Türkçe", "English") biçiminde yazılır.
 * Sunucudan veya demo verisinden gelen Türkçe metinler (senaryo, profil, arazi, günlük)
 * gösterilirken tx() ile çevrilir; kayıtlı veri değişmez.
 */
export type Lang = "tr" | "en";
const KEY = "izsurer-lang";

function initial(): Lang {
  let picked: string | null = null;
  try {
    // "lang": aynı adresteki portföy sitesinde seçilen dil
    picked = new URLSearchParams(location.search).get("lang") ?? localStorage.getItem(KEY) ?? localStorage.getItem("lang");
  } catch {
    /* depolama kapalı */
  }
  return /^tr/i.test(picked ?? navigator.language ?? "tr") ? "tr" : "en";
}

export const LANG: Lang = initial();
export const LOCALE = LANG === "tr" ? "tr-TR" : "en-GB";
export const L = (tr: string, en: string): string => (LANG === "tr" ? tr : en);

document.documentElement.lang = LANG;
if (LANG === "en") {
  document.title = "İzsürer · search planning for people lost in forests | Numan AK";
  document
    .querySelector('meta[name="description"]')
    ?.setAttribute("content", "İzsürer is a GIS-based search planning system for people lost in forests.");
}

/** Dil modül yüklenirken belirlenir; değişince sayfa yenilenir, seçim ve adres korunur. */
export function setLang(l: Lang) {
  try {
    localStorage.setItem(KEY, l);
  } catch {
    /* depolama kapalı */
  }
  const u = new URL(location.href);
  if (u.searchParams.has("lang")) {
    u.searchParams.set("lang", l);
    history.replaceState(null, "", u);
  }
  location.reload();
}

const EN: Record<string, string> = {
  // çalışma alanı ve senaryolar
  "Sapanca ve Geyve ormanları": "Sapanca and Geyve forests",
  "Sapanca, Muradiye: kestane toplayıcı": "Sapanca, Muradiye: chestnut gatherer",
  "Geyve, Dereköy: 75 yaşında birey": "Geyve, Dereköy: 75-year-old person",
  "Ekim 2026'da kardeşleriyle kestane toplamaya ormana giren bir kişi geri dönmedi. Haberlere göre Soğucak Yaylası yolu üzerindeki eğimli ormanlık alanda bulundu. Son görülme noktası mahalle merkezi olarak alınmıştır, gerçek nokta farklıdır.":
    "In October 2026 a person who went into the forest with siblings to gather chestnuts did not come back. According to news reports they were found in steep woodland along the Soğucak plateau road. The neighbourhood centre is used as the last known point; the real one is different.",
  "Mart 2026'da 75 yaşındaki bir vatandaşın telefon sinyali Dereköy çevresinde kesildi. 130 kişilik ekip alanı 4 bölgeye ayırdı ve kişi 1 ve 2 numaralı bölgelerde bulundu. Kaybolma nedeni bilinmediği için profil seçimi varsayımdır.":
    "In March 2026 the phone signal of a 75-year-old was lost around Dereköy. A team of 130 split the area into 4 zones and the person was found in zones 1 and 2. The reason for going missing is unknown, so the profile is an assumption.",
  // kişi profilleri
  "Demans veya Alzheimer hastası": "Person with dementia or Alzheimer's",
  Demans: "dementia",
  "Takılıp kalana kadar ilerler, çoğu zaman geri dönemez": "Keeps going until stuck, often cannot turn back",
  "Sık çalılık, dere yatağı ve yol kenarlarında bulunma eğilimi": "Tends to be found in dense brush, stream beds and by roadsides",
  "Geçmişte yaşadığı veya çalıştığı yere gitmeye çalışabilir": "May try to reach a place where they used to live or work",
  "Kestane, mantar veya ot toplayıcı": "Chestnut, mushroom or herb gatherer",
  Toplayıcı: "gatherer",
  "Bulunma yerlerinin yarısı bir çizgisel unsurun 15 m yakınında (Koester, 2023)": "Half are found within 15 m of a linear feature (Koester, 2023)",
  "Yaklaşık %10'u dere kenarında bulunur": "About 10% are found beside a stream",
  "Toplama alanında dikkati yere odaklı ilerler, yön kaybı yaşar": "Moves with eyes on the ground while gathering and loses direction",
  "Yürüyüşçü veya doğa sporcusu": "Hiker or outdoor athlete",
  Yürüyüşçü: "hiker",
  "Patika ve yolları takip etme eğilimi yüksek": "Strong tendency to follow paths and roads",
  "Yön bulmak için tepe veya manzara noktalarına çıkabilir": "May climb to a hilltop or viewpoint to get their bearings",
  "Patika ayrımlarında yanlış kola sapma sık görülür": "Often takes the wrong branch where paths split",
  Çocuk: "Child",
  "Korktuğunda saklanabilir, seslenmeye yanıt vermeyebilir": "May hide when scared and not answer calls",
  "Kısa mesafede kalma eğilimi": "Tends to stay close",
  "Kestirme yollar ve hayvan patikalarına girebilir": "May take shortcuts and animal trails",
  "Yerine geçen dağılım: ISRID Hiker (Koester, 2008). ISRID Gatherer çeyrekleri elde edildiğinde güncellenmeli.":
    "Stand-in distribution: ISRID Hiker (Koester, 2008). To be updated once the ISRID Gatherer quartiles are available.",
  "ISRID, Hiker, n=568 (Koester, 2008; Doherty ve ark., 2014)": "ISRID, Hiker, n=568 (Koester, 2008; Doherty et al., 2014)",
  "Child, n=34 (Twardy, Koester ve Gatt, Missing Person Behaviour: An Australian Study)":
    "Child, n=34 (Twardy, Koester and Gatt, Missing Person Behaviour: An Australian Study)",
  // arazi örtüsü
  Ağaçlık: "Woodland",
  Çalılık: "Shrubland",
  Çayır: "Grassland",
  "Tarım alanı": "Cropland",
  "Yapılaşmış alan": "Built-up area",
  "Çıplak alan": "Bare ground",
  "Kar ve buz": "Snow and ice",
  Su: "Water",
  "Sulak alan": "Wetland",
  Mangrov: "Mangrove",
  "Yosun ve liken": "Moss and lichen",
  // ipucu türleri
  Eşya: "Item",
  "Ayak izi": "Footprint",
  "Tanık ifadesi": "Witness report",
  "Telefon sinyali": "Phone signal",
  "Köpek tepkisi": "Dog alert",
  Diğer: "Other",
  // günlük
  "Bulunma noktası işaretlendi": "Find location marked",
  "Bulunma noktası arama alanının dışında": "Find location is outside the search area",
  // sunucu iletileri
  "Olay bulunamadı": "Incident not found",
  "Son görülme noktası çalışma alanının dışında.": "The last known point is outside the work area.",
  "GPX dosyasında iz bulunamadı": "No track found in the GPX file",
};

const STATUS_EN: Record<string, string> = { aktif: "active search", bulundu: "person found", askida: "suspended", kapandi: "closed", "aktif arama": "active search", "kişi bulundu": "person found", "askıya alındı": "suspended", kapatıldı: "closed" };

const PATTERNS: [RegExp, (...m: string[]) => string][] = [
  [/^%(\d+)$/, (_, p) => `${p}%`],
  [/^(.+?): (.+) tarandı, kişi bulunamadı$/, (_, team, list) => `${tx(team)}: searched ${list.replace(/POD %(\d+)/g, "POD $1%")}, person not found`],
  [/^(.+) ekibinin (\S+) taraması geri alındı$/, (_, team, code) => `Search of ${code} by ${tx(team)} undone`],
  [/^(\S+) sektörü atandı: (.+)$/, (_, code, team) => `Sector ${code} assigned to ${tx(team)}`],
  [/^(\S+) sektörünün ataması kaldırıldı$/, (_, code) => `Assignment of sector ${code} removed`],
  [/^Yeni ipucu: ([^,]+)(, .+)?$/, (_, kind, note) => `New clue: ${tx(kind)}${note ?? ""}`],
  [/^Olay durumu: (.+)$/, (_, s) => `Status: ${STATUS_EN[s] ?? s}`],
  [/^Bulunma noktası (\S+) sektöründe\. Başlangıç önceliği (\d+)\. sıra, POA %([\d.]+)$/, (_, code, rank, poa) => `Found in sector ${code}. Initial rank ${rank}, POA ${poa}%`],
  [/^(\S+) açıldı: (.+) profili, (\d+) sektör$/, (_, code, prof, n) => `${code} opened: ${tx(prof)} profile, ${n} sectors`],
  [/^GPX okunamadı: /, () => "Could not read the GPX file"],
  [/^(.+) \(dron\)$/, (_, team) => `${tx(team)} (drone)`],
  [/^Ekip (\d+)$/, (_, n) => `Team ${n}`],
];

/** Veriden gelen Türkçe metnin İngilizcesi; karşılığı yoksa metin olduğu gibi kalır. */
export function tx(s: string): string;
export function tx(s: string | null | undefined): string | null | undefined;
export function tx(s: string | null | undefined): string | null | undefined {
  if (!s || LANG === "tr") return s;
  if (EN[s]) return EN[s];
  for (const [re, f] of PATTERNS) {
    const m = s.match(re);
    if (m) return f(...m);
  }
  return s;
}
