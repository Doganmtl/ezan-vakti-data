// Çapa kontrolü (B): Diyanet şehri TABAN ile reddedildiğinde AYNI ÜLKEDEKİ adaş GeoNames adayları çevrimdışı denenir.
// Saf ve çevrimdışı: ağ yok, dosya yazmaz, sisteme veri bağlamaz. Diyanet vakit kaynağı değişmez; GeoNames yalnız konum/tz kontrolüdür.
// Girdi (Diyanet verisinden türetilen, saat içermeyen özet): iso2, ad, imaBoylam, varsayilanOfsetDk.
//   imaBoylam, Diyanet öğlesinden "taban ofset = varsayilanOfsetDk (mevcut çapanın kış IANA ofseti)" varsayımıyla bulunan boylamdır.
//   Aday farklı bir taban ofsete sahipse ima edilen boylam (b' − b)/4 derece kayar; bu hesaba katılır.
// Bir aday ancak ŞUNLARIN HEPSİNİ sağlarsa uygundur (D26: aynı ülke, IANA/DST, zorla eşleştirme yok):
//   1. aynı ülke ve ad eşleşmesi (katlanmış ad ya da alternatif ad);
//   2. aday tz'sinin yıl içindeki ofsetlerinden en az biri b' için (TABAN kapısı: günlük fark ∈ −60/0/+60)
//      |aday boylamı − (imaBoylam + (b'−b)/4)| · 4 dk ≤ SAPMA_ESIK_DK (güneş öğlesi kapısı, yurtdisi-ofset ile aynı eşik).
// Sonuç yalnız TEK uygun aday varsa "net"tir; 0 aday "aday-yok", ≥2 aday "belirsiz" (karantina sürer).
import { SAPMA_ESIK_DK, ianaOfsetDk } from "./yurtdisi-ofset.mjs";

export const katla = (s) => String(s ?? "").normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/ı/g, "i").replace(/ł/g, "l").replace(/ø/g, "o").replace(/đ/g, "d").toLocaleUpperCase("en-US").replace(/[^A-Z0-9]/g, "");

/** aday: { geonameId, iso2, ad, adlar: [alternatifler], lat, lon, tz, nufus }. */
export function adaylariDene({ iso2, ad, imaBoylam, varsayilanOfsetDk }, adaylar, { kisGunu = "2027-01-15", yazGunu = "2027-07-15" } = {}) {
  const anahtar = katla(ad.replace(/\s*\(.*\)\s*$/, ""));
  const uygun = [], elenen = [];
  for (const a of adaylar) {
    if (a.iso2 !== iso2) continue;
    if (![a.ad, ...(a.adlar ?? [])].some((x) => katla(x) === anahtar)) continue;
    // Taban ofset hipotezleri: adayın tz'sinin yıl içindeki gerçek ofsetleri (DST'siz tz'de tek: fark yalnız 0). Böylece
    // DST'si olmayan bir ülkede ±60 dk "kayması" sahte aday üretmez.
    let tabanlar = [];
    try { tabanlar = [...new Set([ianaOfsetDk(a.tz, kisGunu), ianaOfsetDk(a.tz, yazGunu)])]; } catch { /* geçersiz tz: elenir */ }
    let en = null;
    for (const taban of tabanlar) {
      const sapmaDk = Math.abs(a.lon - (imaBoylam + (taban - varsayilanOfsetDk) / 4)) * 4;
      if (sapmaDk <= SAPMA_ESIK_DK && (!en || sapmaDk < en.sapmaDk)) en = { sapmaDk: Math.round(sapmaDk * 10) / 10, tabanDk: taban, kisDst: tabanlar.length > 1 };
    }
    const bilgi = { geonameId: a.geonameId, ad: a.ad, lat: a.lat, lon: a.lon, tz: a.tz, nufus: a.nufus };
    if (en) uygun.push({ ...bilgi, ...en }); else elenen.push({ ...bilgi, neden: tabanlar.length === 0 ? "tz" : "boylam/ofset" });
  }
  const durum = uygun.length === 1 ? "net" : uygun.length === 0 ? "aday-yok" : "belirsiz";
  return { durum, secilen: durum === "net" ? uygun[0] : null, uygun, elenen };
}
