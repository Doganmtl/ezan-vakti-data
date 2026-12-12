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
export function adaylariDene({ iso2, ad, imaBoylam, varsayilanOfsetDk }, adaylar, { kisGunu = "2027-01-15", yazGunu = "2027-07-15", ekToleransDk = 0 } = {}) {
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
      if (sapmaDk <= SAPMA_ESIK_DK + ekToleransDk && (!en || sapmaDk < en.sapmaDk)) en = { sapmaDk: Math.round(sapmaDk * 10) / 10, tabanDk: taban, kisDst: tabanlar.length > 1 };
    }
    const bilgi = { geonameId: a.geonameId, ad: a.ad, lat: a.lat, lon: a.lon, tz: a.tz, nufus: a.nufus };
    if (en) uygun.push({ ...bilgi, ...en }); else elenen.push({ ...bilgi, neden: tabanlar.length === 0 ? "tz" : "boylam/ofset" });
  }
  const durum = uygun.length === 1 ? "net" : uygun.length === 0 ? "aday-yok" : "belirsiz";
  return { durum, secilen: durum === "net" ? uygun[0] : null, uygun, elenen };
}

/**
 * Karantina kaydının Katman 0 tanısından (D11: saat içermez) girdi türetir: tani.f = {h: ham ofset (15 dk'ya yuvarlı), i: IANA ofseti}.
 * ima boylam = çapa boylamı − (h − i)/4. Ham ofset 15 dk yuvarlandığı için sonuç ±1,9° belirsizdir: çağıran
 * adaylariDene'ye ekToleransDk = TANI_EK_TOLERANS_DK vermelidir. Tanı yoksa null (kayıt toplu hazırlığa girmez; aday-yok sayılır).
 */
export const TANI_EK_TOLERANS_DK = 8;
export function tanidanGirdi({ ad, iso2, capaLon, tani }) {
  const f = tani?.f;
  if (!f || !Number.isFinite(f.h) || !Number.isFinite(f.i) || !Number.isFinite(capaLon)) return null;
  return { iso2, ad, imaBoylam: capaLon - (f.h - f.i) / 4, varsayilanOfsetDk: f.i };
}

/**
 * Toplu hazırlık: TABAN karantinasındaki BÜTÜN hedefleri aynı kuralla sınıflar (şehir listesi/istisna yok; gelecekteki hedefler de girer).
 * hedefler: [{ id, ad, iso2, imaBoylam, varsayilanOfsetDk, ekToleransDk? }]; adaylar: GeoNames kayıtları; katalogYerlesimIds: üretici
 * katalogunda yerleşim olarak bulunan geonameId kümesi (verilirse). Dönüş: sınıf başına liste + onay paketi. Hiçbir şeyi uygulamaz.
 * kayipRiski: seçilen adayın yerleşim kataloğunda bulunmaması (mevcut eşleşmeler kaybolabilir) → "onaya sunulmaz, yalnız bildirilir".
 */
export function topluHazirla(hedefler, adaylar, { katalogYerlesimIds = null } = {}) {
  const sonuc = { net: [], belirsiz: [], adayYok: [], kayipRiskli: [] };
  for (const h of hedefler) {
    const r = adaylariDene(h, adaylar, { ekToleransDk: h.ekToleransDk ?? 0 });
    const kayit = { id: h.id, ad: h.ad, iso2: h.iso2, durum: r.durum, secilen: r.secilen, adaylar: r.uygun.map((x) => x.geonameId) };
    if (r.durum === "net") (katalogYerlesimIds && !katalogYerlesimIds.has(r.secilen.geonameId) ? sonuc.kayipRiskli : sonuc.net).push(kayit);
    else (r.durum === "belirsiz" ? sonuc.belirsiz : sonuc.adayYok).push(kayit);
  }
  return { ...sonuc, ozet: { net: sonuc.net.length, kayipRiskli: sonuc.kayipRiskli.length, belirsiz: sonuc.belirsiz.length, adayYok: sonuc.adayYok.length }, uygulandi: false };
}
