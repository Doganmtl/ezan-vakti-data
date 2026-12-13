// Faz 1C.2: yurt dışı vakitlerinin ofset/DST düzeltmesi. Saf ve çevrimdışı (ağ ve dosya sistemi yok).
//
// Sorun (pilot run 47398015110): Awqat DateRange her şehrin 365 gününü TEK BİR SABİT taban ofsette verir (yaz saati yok) ve
// gregorianDateLongIso8601 alanı şehrin değil İstanbul'un ofsetini (+03:00) taşır. Bu yüzden `o` hiçbir Diyanet alanından
// alınmaz; üçüncü taraf ayna/yedek kaynak kullanılmaz.
// Örnek (pilot): Londra taban +0, St. Louis taban −6 (yazın +60 kaydırılır); Calgary taban −6 = Alberta'nın 2026'dan beri kalıcı
// UTC−6 saati (tzdata 2026c+), kaydırma 0.
//
// Kural (her gün için):
//   gunesOglesi = UTC güneş öğlesi (dk) = 720 − 4·boylam − zamanDenklemi(gün)          (enlem öğle için gerekmez)
//   x           = öğleDk − gunesOglesi − TEMKIN_DK                                     (Diyanet öğlesi ≈ güneş öğlesi + ~5 dk)
//   hamOfset    = round15(x)                                                          (verinin fiilî üretildiği ofset)
//   kapı 1      : |x − hamOfset| > SAPMA_ESIK_DK → RED (güneş öğlesinden sapma)
//   gercekOfset = IANA tz'nin o tarihteki yerel öğlesindeki UTC ofseti                  (`o` alanına yazılan tek değer)
//   farkDk      = gercekOfset − hamOfset
//   kapı 2      : farkDk ∉ IZINLI_FARK_DK (−60, 0, +60) → RED (taban ofset tz ile uyumsuz; ör. 20 dk kaymış veri)
//   6 vakit farkDk kadar kaydırılır. Diyanet DST'yi zaten uyguluyorsa hamOfset = gercekOfset → farkDk = 0 (çift kaydırma yok).
//   Gece yarısı kuralı: kaydırılan bir vakit 00:00'dan önceye (< 0) ya da 24:00 ve sonrasına (≥ 1440) taşarsa DOSYA REDDEDİLİR.
//   Sözleşme 2'de her gün 6 vakti aynı takvim gününde, 00:00–23:59 ve kesin artan sırada tutar; vakti 23:59/00:00'a
//   sıkıştırmak namazı gerçek vaktinden önce/sonra gösterir. Bu yüzden kırpma ya da ertesi güne taşıma yapılmaz (fail-closed).
//   Bir günün 24 saatlik yerel saati DST geçiş anına göre değil, o günün yerel öğlesindeki ofsete göre verilir.
import { geceGecisiEtkin, sirali, sureklilikIhlali, YATSI_UST_SINIR_DK } from "./sozlesme2.mjs";
export const TEMKIN_DK = 5;
export const SAPMA_ESIK_DK = 10;
export const IZINLI_FARK_DK = Object.freeze([-60, 0, 60]);
export const OFSET_YONTEMI = "gunes-oglesi+iana-tz";
/**
 * Asgari tz veritabanı (Node/ICU process.versions.tz). 2026c: Alberta (America/Edmonton) 2026'dan itibaren kalıcı UTC−6.
 * Daha eski tzdata Calgary'yi kışın −7 sanır ve doğru Diyanet verisini 1 saat geri kaydırır; bu yüzden eski tzdata ile üretim
 * ve yayın doğrulaması fail-closed durur.
 */
export const TZ_ASGARI = "2026c";
export function tzVerisiDogrula(surum = process.versions.tz) {
  if (typeof surum !== "string" || !/^\d{4}[a-z]$/.test(surum) || surum < TZ_ASGARI)
    throw new OfsetHatasi("TZ_VERI", `tz veritabanı ${surum ?? "bilinmiyor"} < ${TZ_ASGARI}: IANA ofsetleri güncel değil; üretim/doğrulama yapılmaz`);
  return surum;
}
const SAAT = /^([01]\d|2[0-3]):([0-5]\d)$/;
const ISO_GUN = /^(\d{4})-(\d{2})-(\d{2})$/;

export class OfsetHatasi extends Error {
  constructor(kod, mesaj) { super(mesaj); this.kod = kod; }
}

const gunParcala = (iso) => {
  const m = ISO_GUN.exec(String(iso));
  if (!m) throw new OfsetHatasi("TARIH", `geçersiz ISO gün: ${iso}`);
  const [y, a, g] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const ms = Date.UTC(y, a - 1, g);
  if (new Date(ms).toISOString().slice(0, 10) !== iso) throw new OfsetHatasi("TARIH", `geçersiz ISO gün: ${iso}`);
  return { y, ms };
};
export const dkSaat = (s) => { const m = SAAT.exec(s); if (!m) throw new OfsetHatasi("SAAT", "geçersiz saat biçimi"); return Number(m[1]) * 60 + Number(m[2]); };
export const saatDk = (dk) => `${String(Math.floor(dk / 60)).padStart(2, "0")}:${String(dk % 60).padStart(2, "0")}`;

/** UTC güneş öğlesi (dakika, 00:00 UTC'den), NOAA/Spencer zaman denklemi (±0,5 dk). lon: doğu +, batı −. */
export function gunesOglesiUtcDk(iso, lon) {
  if (!Number.isFinite(lon) || lon < -180 || lon > 180) throw new OfsetHatasi("KONUM", `geçersiz boylam: ${lon}`);
  const { y, ms } = gunParcala(iso);
  const yilGun = (Date.UTC(y + 1, 0, 1) - Date.UTC(y, 0, 1)) / 86_400_000;
  const g = (2 * Math.PI / yilGun) * ((ms - Date.UTC(y, 0, 1)) / 86_400_000); // öğle: (saat − 12)/24 = 0
  const denklem = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  return 720 - 4 * lon - denklem;
}

const bicimler = new Map();
/** Geçerli IANA saat dilimi mi (Intl/ICU)? */
export function tzGecerli(tz) {
  if (typeof tz !== "string" || !tz) return false;
  try { bicimci(tz); return true; } catch { return false; }
}
function bicimci(tz) {
  let f = bicimler.get(tz);
  if (!f) { f = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "longOffset" }); bicimler.set(tz, f); }
  return f;
}
function anlikOfsetDk(tz, ms) {
  const s = bicimci(tz).formatToParts(new Date(ms)).find((p) => p.type === "timeZoneName")?.value ?? "";
  const m = /^GMT(?:([+-])(\d{1,2}):(\d{2}))?$/.exec(s);
  if (!m) throw new OfsetHatasi("TZ", `${tz}: ofset okunamadı (${s})`);
  return m[1] ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
}
/** IANA tz'nin verilen ISO gündeki yerel öğle (12:00) anındaki UTC ofseti (dk). DST geçiş günü: o günün öğlesindeki ofset. */
export function ianaOfsetDk(tz, iso) {
  if (!tzGecerli(tz)) throw new OfsetHatasi("TZ", `geçersiz IANA saat dilimi: ${tz}`);
  const ogle = gunParcala(iso).ms + 12 * 3_600_000;
  return anlikOfsetDk(tz, ogle - anlikOfsetDk(tz, ogle) * 60_000);
}

/** Bir günün fiilî (ham) ofseti ve gerekli kaydırma. Kapı ihlalinde OfsetHatasi. */
export function gunOfseti({ iso, ogle, konum }) {
  const x = dkSaat(ogle) - gunesOglesiUtcDk(iso, konum.lon) - TEMKIN_DK;
  const hamOfset = Math.round(x / 15) * 15;
  const sapma = x - hamOfset;
  if (!Number.isFinite(sapma) || Math.abs(sapma) > SAPMA_ESIK_DK)
    throw new OfsetHatasi("SAPMA", `${iso}: öğle güneş öğlesinden ${sapma.toFixed(1)} dk sapıyor (eşik ${SAPMA_ESIK_DK})`);
  const gercekOfset = ianaOfsetDk(konum.tz, iso);
  const farkDk = gercekOfset - hamOfset;
  if (!IZINLI_FARK_DK.includes(farkDk))
    throw new OfsetHatasi("TABAN", `${iso}: veri ofseti ${hamOfset} dk, ${konum.tz} ${gercekOfset} dk; fark ${farkDk} dk izinli değil (${IZINLI_FARK_DK.join("/")})`);
  return { hamOfset, gercekOfset, farkDk, sapma };
}

/**
 * Ham gün listesini ({t: "DD.MM.YYYY", v: [6 saat], h?}) düzeltir: v farkDk kadar kaydırılır, o = gercekOfset.
 * isoFn: "DD.MM.YYYY" → "YYYY-MM-DD". konum: { lat, lon, tz }. Dönüş: { gunler, iz } (iz: kaynak.ofset için özet).
 */
export function ofsetDuzelt(gunler, konum, isoFn, { ham: hamAday = false } = {}) {
  if (!konum || !Number.isFinite(konum.lat) || !Number.isFinite(konum.lon) || !tzGecerli(konum.tz)) throw new OfsetHatasi("KONUM", "hedefin lat/lon/tz bilgisi yok ya da geçersiz");
  const tzSurum = tzVerisiDogrula();
  const gece = geceGecisiEtkin();
  const ham = {}, kaydirma = {};
  const sonuc = gunler.map((g) => {
    const iso = isoFn(g.t);
    const { hamOfset, gercekOfset, farkDk: donusumFarki } = gunOfseti({ iso, ogle: g.v[2], konum });
    // D30 HAM ADAY: Diyanet'in API'de verdiği saatler DEĞİŞTİRİLMEDEN (fark 0) ve gerçek ofset yerine verinin fiilî ofsetiyle (hamOfset) yazılır.
    // Yalnız site sağlaması ham adayı seçerse yayınlanır (scripts/resmi/site-sagiama.mjs); kapılar aynen uygulanır.
    const farkDk = hamAday ? 0 : donusumFarki;
    // Yol A (kapı açıkken): ham yatsı akşamdan küçükse (kaynak gece yarısını geçmiş yazıyor) ertesi gün sayılır (+1440);
    // kaydırma yatsıyı 24:00 ile yatsiUstSinir arasına taşırsa 00:MM yazılır. Başka her vakit eski kuralla reddedilir.
    const ertesiHam = gece && dkSaat(g.v[5]) < dkSaat(g.v[4]);
    const v = g.v.map((s, i) => {
      const dk = dkSaat(s) + farkDk + (i === 5 && ertesiHam ? 1440 : 0);
      if (i === 5 && gece && dk >= 1440 && dk - 1440 < YATSI_UST_SINIR_DK) return saatDk(dk - 1440);
      if (dk < 0 || dk >= 1440)
        throw new OfsetHatasi("GECE_YARISI", `${iso}: ${["imsak", "güneş", "öğle", "ikindi", "akşam", "yatsı"][i]} ${farkDk > 0 ? "+" : ""}${farkDk} dk kaydırmayla gece yarısını aşıyor; dosya yazılmaz`);
      return saatDk(dk);
    });
    if (gece && !sirali(v, gece)) throw new OfsetHatasi("GECE_YARISI", `${iso}: vakitler kaydırma sonrası sıralı değil (yatsı gece geçişi kanıtı yok); dosya yazılmaz`);
    ham[hamOfset] = (ham[hamOfset] ?? 0) + 1;
    kaydirma[farkDk] = (kaydirma[farkDk] ?? 0) + 1;
    const o = hamAday ? hamOfset : gercekOfset;
    return g.h ? { t: g.t, v, h: g.h, o } : { t: g.t, v, o };
  });
  const ihlal = sureklilikIhlali(sonuc.map((x) => x.v), gece);
  if (ihlal >= 0) throw new OfsetHatasi("GECE_YARISI", `${isoFn(sonuc[ihlal].t)}: yatsı gece geçişi günden güne süreksiz (bozuk veri); dosya yazılmaz`);
  return { gunler: sonuc, iz: { yontem: OFSET_YONTEMI, tz: konum.tz, tzVeri: tzSurum, temkinDk: TEMKIN_DK, hamOfset: ham, kaydirma } };
}

/** Yayın kapısı: her günün `o` değeri şehrin IANA ofsetine eşit olmalı. Uymayan ilk günde hata. */
export function ofsetlerIanaIle(gunler, tz, isoFn) {
  tzVerisiDogrula();
  for (const g of gunler) {
    const iso = isoFn(g.t), beklenen = ianaOfsetDk(tz, iso);
    if (g.o !== beklenen) throw new OfsetHatasi("IANA", `${iso}: o=${g.o} ≠ ${tz} ofseti ${beklenen}`);
  }
  return true;
}

/**
 * D30: site sağlamasıyla seçilmiş HAM aday dosyasının ofset kapısı. Saatler Diyanet'in verdiği gibidir; `o` verinin fiilî ofsetidir (IANA ofseti değil).
 * Koşullar: kayıtta sagiama {aday:"ham", sonuc:"eslesti", tamFark:0, tamGun ≥ 7}; her günün o'su kaynak.ofset.hamOfset'in TEK anahtarına eşit;
 * IANA ofsetiyle fark izinli kümede (−60/0/+60). Bunlardan biri sağlanmazsa OfsetHatasi.
 */
export function hamOfsetlerDogrula(gunler, tz, isoFn, ofsetIzi) {
  tzVerisiDogrula();
  const s = ofsetIzi?.sagiama;
  if (s?.aday !== "ham" || s.sonuc !== "eslesti" || s.tamFark !== 0 || !(s.tamGun >= 7)) throw new OfsetHatasi("SAGLAMA", "ham aday için geçerli site sağlama kaydı yok");
  const anahtar = Object.keys(ofsetIzi.hamOfset ?? {});
  if (anahtar.length !== 1) throw new OfsetHatasi("SAGLAMA", "ham aday tek sabit ofset taşımalı");
  const ham = Number(anahtar[0]);
  for (const g of gunler) {
    if (g.o !== ham) throw new OfsetHatasi("IANA", `${isoFn(g.t)}: o=${g.o} ≠ ham ofset ${ham}`);
    const fark = ianaOfsetDk(tz, isoFn(g.t)) - ham;
    if (!IZINLI_FARK_DK.includes(fark)) throw new OfsetHatasi("TABAN", `${isoFn(g.t)}: ham ofset ${ham} dk, ${tz} ${ham + fark} dk; fark ${fark} dk izinli değil`);
  }
  return true;
}
