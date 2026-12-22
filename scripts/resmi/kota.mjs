// Diyanet Awqat Salah servis kotaları (saf). Operasyonel HTTP sınırı (kullanıcı kuralı, D16) bu dosyada DEĞİL: defter.mjs.
//
// Resmî kurallar (kullanıcının aktardığı dokümantasyon, 28.11.2026; config/awqat-sozlesme.json "kota"):
//  R1. DateRange yıllık namaz vakitleri yer bazında AYLIK 10 istek.
//  R2. Erişim limitleri hizmet ve parametre bazında ayrı ayrı uygulanır (normal 10).
//  R3. (Kaldırıldı — D24 revize 12.12.2026: geçici artırılmış kota kavramı sistemde yoktur.)
//  R4. Kotalar günlük, aylık, yıllık dönemlerde ve parametre bazında tutulur; GET /api/Quota/My geçerli kota ve kullanımı verir.
//
// Kayıtlı Quota/My yanıtlarından kanıt (KOTA-ANALIZI.md; doğrulanmamış olanlar "işaret"):
//  - Kayıt hizmet kullanıldıktan sonra oluşur; kullanılmamış hizmet listede yok (pilot 45976882480: önce boş, sonra 4 grup).
//  - Grup = hizmet; totalUsed = o hizmetin bütün parametrelerinin toplamı (eşleme 45995729583: 81 farklı Cities parametresi
//    tek grupta 84). Sınırın (benefit) bu toplama mı, her parametreye mi uygulandığı DOĞRULANMADI → ikisi birden uygulanır.
//  - Giriş ve Quota/My grup oluşturmadı (pilot, Şuhut 46004878195). Token yenileme hiç gözlenmedi.
//  - Günlük dönem: 27.11 21:02 UTC (= 28.11 00:02 İstanbul) okumada bütün listeler boş → İstanbul gece yarısı yenilenme işareti.
//  - Aylık/yıllık listeler, 27.11'deki DateRange dahil kullanımlardan sonra boş göründü: bu dönemlerin sınırları yanıtta
//    görünmüyor. R1 (DateRange aylık yer) bu yüzden kendi kota defterimizle uygulanır.
//
// Karar kuralları:
//  - Quota/My okunamazsa (biçim) → o çalışmada hiçbir istek yok.
//  - Boş liste sıfır hak, sınırsız hak ya da kesin 100 sayılmaz: "sunucu bu dönemde bu hizmet için kullanım bildirmiyor" demektir;
//    sınır o zaman resmî kuraldan (R2: normal 10), kullanım kendi kota defterimizden gelir.
//  - Sunucunun bildirdiği sınır (benefit) ve kullanım (totalUsed), gruba hizmet eşlenebiliyorsa o hizmete uygulanır; eşlenemiyorsa
//    her hizmet için en küçük benefit üst sınır sayılır, kullanım kendi defterimizden gelir (havuz yok).
//  - Aşım (totalExceeded > 0): eşlenen hizmeti durdurur, başka hizmeti durdurmaz. Eşlenemeyen aşımda hangi hizmet olduğu
//    bilinmediği için o çalışma durur (fail-closed) ve raporlanır.
//  - Yabancı kullanım: sunucunun bugünkü toplamı kota defterimizin bugünkü toplamından büyükse (saymadığımız istek) → istek yok.
//  - Pay (D14, kullanıcı onaylı): max(1, ceil(sınır × %5)). Her parametre isteğinden önce en kötü durum (istek + 1 tekrar) sığmalı.
import fsSync from "node:fs";
export const PAY_ORANI = 0.05;
export const BILINMIYOR_GUVENLI_ISTEK = 0;
export const DONEMLER = Object.freeze(["daily", "weekly", "monthly", "yearly"]);
/** Quota/My dönemi → kota defteri sayacı. */
export const DEFTER_DONEMI = Object.freeze({ daily: "gun", monthly: "ay", yearly: "yil" });
export const DATERANGE = "PrayerTime/DateRange";

export const guvenlikPayi = (limit, oran = PAY_ORANI) => Math.max(1, Math.ceil(limit * oran));

const BILINEN_KOTA_UST_ANAHTARLARI = new Set(["date", "role", ...DONEMLER]);
const ISTANBUL_GUN_BICIM = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" });
const ISTANBUL_OFSET_DK = 180;
const tamSayi0 = (v) => Number.isSafeInteger(v) && v >= 0;

/** Sözleşmedeki sayısal resmi kimlik parametre adları (metinsel token vb. kapsam dışı). */
export const SAYISAL_PARAM_ADLARI = Object.freeze(new Set(["cityId", "stateId", "countryId", "placeId"]));
/** Gerçek Diyanet sözleşmesinde parametresiz hizmetler. */
export const PARAMETRESIZ_HIZMETLER = Object.freeze(new Set([
  "DailyContent", "DailyContent/Get", "Place/Countries", "Place/Country", "Place/GetAllStates", "Place/GetAllCities",
]));
/** Gerçek Diyanet sözleşmesinde sayısal resmi kimlik zorunlu hizmetler. */
export const ZORUNLU_PARAMETRELI_HIZMETLER = Object.freeze(new Set([
  "PrayerTime/Monthly", "PrayerTime/PrayerTimeMonthly",
  "PrayerTime/DateRange", "PrayerTime/PrayerTimeDateRange",
  "PrayerTime/Daily", "PrayerTime/PrayerTimeDaily",
  "PrayerTime/Weekly", "PrayerTime/PrayerTimeWeekly",
  "PrayerTime/Eid", "PrayerTime/PrayerTimeEid",
  "PrayerTime/Ramadan", "PrayerTime/PrayerTimeRamadan",
  "Place/CityDetail", "Place/States", "Place/State", "Place/Cities", "Place/City",
]));
/** ROACH-02-EK: Hizmet sözleşmesine göre izin verilen parametre adları (yalnız kanıtlanmış sözleşme adları). */
export const HIZMET_PARAM_ADLARI = Object.freeze({
  "PrayerTime/DateRange": Object.freeze(["cityId"]),
  "PrayerTime/PrayerTimeDateRange": Object.freeze(["cityId"]),
  "PrayerTime/Monthly": Object.freeze(["cityId"]),
  "PrayerTime/PrayerTimeMonthly": Object.freeze(["cityId"]),
  "PrayerTime/Daily": Object.freeze(["cityId"]),
  "PrayerTime/PrayerTimeDaily": Object.freeze(["cityId"]),
  "PrayerTime/Weekly": Object.freeze(["cityId"]),
  "PrayerTime/PrayerTimeWeekly": Object.freeze(["cityId"]),
  "PrayerTime/Eid": Object.freeze(["cityId"]),
  "PrayerTime/PrayerTimeEid": Object.freeze(["cityId"]),
  "PrayerTime/Ramadan": Object.freeze(["cityId"]),
  "PrayerTime/PrayerTimeRamadan": Object.freeze(["cityId"]),
  "Place/CityDetail": Object.freeze(["cityId"]),
  "Place/States": Object.freeze(["countryId"]),
  "Place/State": Object.freeze(["countryId"]),
  "Place/Cities": Object.freeze(["stateId"]),
  "Place/City": Object.freeze(["stateId"]),
});

/**
 * Sayısal resmi kimliği kanonikleştirir (9515 ≡ "9515" ≡ " 09515 " ≡ "cityId:09515").
 * Geçersiz, negatif, kesirli, bilimsel, taşan, boolean, boş veya bilinmeyen parametreli değerlerde null.
 */
export function kanonikKimlikAyristir(ham) {
  if (typeof ham === "number") {
    return Number.isSafeInteger(ham) && ham > 0 ? { ad: null, deger: String(ham) } : null;
  }
  if (typeof ham !== "string") return null;
  const s = ham.trim();
  if (!s) return null;
  let ad = null, rakam = s;
  if (s.includes(":")) {
    const m = s.match(/^([A-Za-z][A-Za-z0-9]*)\s*:\s*(\d+)$/);
    if (!m || !SAYISAL_PARAM_ADLARI.has(m[1])) return null;
    ad = m[1];
    rakam = m[2];
  } else if (!/^\d+$/.test(s)) {
    return null;
  }
  const temiz = rakam.replace(/^0+/, "");
  if (!temiz) return null;
  const n = Number(temiz);
  if (!Number.isSafeInteger(n) || n <= 0 || String(n) !== temiz) return null;
  return { ad, deger: temiz };
}

export function kanonikKimlik(ham) {
  return kanonikKimlikAyristir(ham)?.deger ?? null;
}

/** Hizmet sözleşmesine göre parametreyi doğrular ve kanonikleştirir; geçersiz veya uyumsuz türse null. */
export function kanonikParametre(hizmet, ham) {
  const bos = ham === "" || ham === null || ham === undefined || (typeof ham === "string" && !ham.trim());
  if (bos) return ZORUNLU_PARAMETRELI_HIZMETLER.has(hizmet) ? null : "";
  if (PARAMETRESIZ_HIZMETLER.has(hizmet)) return null;
  const ay = kanonikKimlikAyristir(ham);
  if (!ay) return null;
  const izinliAdlar = HIZMET_PARAM_ADLARI[hizmet];
  if (ay.ad !== null && izinliAdlar && !izinliAdlar.includes(ay.ad)) return null;
  return ay.deger;
}

/** Katı ISO takvim günü doğrulaması (YYYY-MM-DD; 31 Şubat ve JS rollover reddedilir). */
export function takvimGunuDogrula(s) {
  if (typeof s !== "string") return false;
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const y = Number(m[1]), a = Number(m[2]), g = Number(m[3]);
  const d = new Date(Date.UTC(y, a - 1, g));
  return d.getUTCFullYear() === y && d.getUTCMonth() === a - 1 && d.getUTCDate() === g;
}

function utcNanoMetin(utcSn, nanoStr) {
  const d = new Date(utcSn * 1000);
  const p2 = (v) => String(v).padStart(2, "0");
  return `${String(d.getUTCFullYear()).padStart(4, "0")}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}T${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:${p2(d.getUTCSeconds())}.${nanoStr}Z`;
}

/**
 * Quota/My tarih/zaman metnini doğrular ve hem İstanbul gününü (YYYY-MM-DD) hem 9 basamak nanosaniye kesinlikli
 * karşılaştırılabilir UTC zaman damgasını (anUtc) döndürür.
 * Gerçek Diyanet sözleşmesi: ofsetsiz periodStart/periodEnd (+03:00 İstanbul yerel saati), 7+ basamak kesir (.9999999).
 */
export function kotaZamanCoz(ham, { varsayilanSaat = "bas" } = {}) {
  if (typeof ham !== "string" || !ham) return null;
  if (takvimGunuDogrula(ham)) {
    const [y, a, g] = ham.split("-").map(Number);
    if (varsayilanSaat === "yok") return { gun: ham, anUtc: null, saatVar: false, ofsetVar: false };
    const son = varsayilanSaat === "son";
    const utcSn = Math.floor(Date.UTC(y, a - 1, g, son ? 23 : 0, son ? 59 : 0, son ? 59 : 0) / 1000) - ISTANBUL_OFSET_DK * 60;
    return { gun: ham, anUtc: utcNanoMetin(utcSn, son ? "999999999" : "000000000"), saatVar: false, ofsetVar: false };
  }
  const m = ham.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,12}))?(Z|([+-])(\d{2}):(\d{2}))?$/);
  if (!m || !takvimGunuDogrula(m[1])) return null;
  const hh = Number(m[2]), mm = Number(m[3]), ss = Number(m[4]);
  if (hh > 23 || mm > 59 || ss > 59) return null;
  let ofsetDk = ISTANBUL_OFSET_DK;
  const ofsetVar = Boolean(m[6]);
  if (ofsetVar) {
    if (m[6] === "Z") ofsetDk = 0;
    else {
      const oh = Number(m[8]), om = Number(m[9]);
      if (oh > 14 || om > 59 || (oh === 14 && om > 0)) return null;
      ofsetDk = (m[7] === "+" ? 1 : -1) * (oh * 60 + om);
    }
  }
  const [y, a, g] = m[1].split("-").map(Number);
  const hamKesir = m[5] ?? "";
  const kesir9 = varsayilanSaat === "son" && hamKesir && /^9+$/.test(hamKesir)
    ? hamKesir.slice(0, 9).padEnd(9, "9")
    : hamKesir.slice(0, 9).padEnd(9, "0");
  const utcSn = Math.floor(Date.UTC(y, a - 1, g, hh, mm, ss) / 1000) - ofsetDk * 60;
  const gun = ofsetVar ? ISTANBUL_GUN_BICIM.format(new Date(utcSn * 1000)) : m[1];
  return { gun, anUtc: utcNanoMetin(utcSn, kesir9), saatVar: true, ofsetVar };
}

/**
 * Quota/My tarih/zaman metnini doğrular ve İstanbul takvim gününe (YYYY-MM-DD) çevirir.
 */
export function kotaTarihGunu(ham) {
  return kotaZamanCoz(ham, { varsayilanSaat: "yok" })?.gun ?? null;
}

/** Çalışma anı değerini (ms, Date, ISO metin veya saat fonksiyonu) doğrular ve UTC nanosaniye/İstanbul gününe çevirir. */
export function simdiCozumle(simdi) {
  const ham = typeof simdi === "function" ? simdi() : simdi;
  if (ham instanceof Date) {
    if (Number.isNaN(ham.getTime())) return null;
    return kotaZamanCoz(ham.toISOString(), { varsayilanSaat: "yok" });
  }
  if (typeof ham === "number") {
    if (!Number.isFinite(ham)) return null;
    return kotaZamanCoz(new Date(ham).toISOString(), { varsayilanSaat: "yok" });
  }
  if (typeof ham === "string" && ham) {
    const c = kotaZamanCoz(ham, { varsayilanSaat: "yok" });
    return c?.anUtc ? c : null;
  }
  return null;
}

const TEST_AG_KORUMA_SEM = Symbol.for("ezanVakti.testAgKoruma.v1");

/** URL kesin yerel loopback (127.0.0.1 / localhost / [::1]) hedefi mi? */
export function yerelLoopbackUrlMi(url) {
  return typeof url === "string" && /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/.test(url);
}

/**
 * ROACH-01-EK: Test zamanı değiştirme (TODAY, TEST_SIMDI, TEST_SAAT_DOSYASI) yalnız doğrulanmış izole test ortamında
 * (aktif test ağ koruması veya test koşucusu bağlamı + yerel loopback hedef) etkindir.
 * Üretimde yalnızca TODAY/TEST_SIMDI verilmesi hiçbir zaman gerçek saati veya İstanbul gününü değiştiremez.
 */
export function izoleTestOrtamiMi(env = process.env, { ekUrlAlanlari = [] } = {}) {
  const testBaglami = globalThis[TEST_AG_KORUMA_SEM] === true
    || (typeof env?.NODE_OPTIONS === "string" && env.NODE_OPTIONS.includes("ag-koruma.mjs"))
    || Boolean(env?.NODE_TEST_CONTEXT || process.env.NODE_TEST_CONTEXT);
  if (!testBaglami) return false;
  if (yerelLoopbackUrlMi(env?.AWQAT_BASE_URL)) return true;
  return ekUrlAlanlari.some((alan) => yerelLoopbackUrlMi(env?.[alan]));
}

/** Üretimde daima gerçek Date.now(); enjekte edilmiş saat veya yalnızca doğrulanmış izole test saati desteklenir. */
export function calismaSaati(env = process.env, { simdi, ekUrlAlanlari = [] } = {}) {
  const sayiya = (v) => {
    if (typeof v === "number") return v;
    if (v instanceof Date) return v.getTime();
    if (typeof v === "string" && v) {
      const c = kotaZamanCoz(v, { varsayilanSaat: "yok" });
      if (c?.anUtc) return Date.parse(c.anUtc);
      const ms = Date.parse(v);
      return Number.isFinite(ms) ? ms : NaN;
    }
    return NaN;
  };
  if (typeof simdi === "function") return () => sayiya(simdi());
  if (simdi !== undefined) return () => sayiya(simdi);
  const izole = izoleTestOrtamiMi(env, { ekUrlAlanlari });
  if (izole && env?.TEST_SAAT_DOSYASI) {
    return () => {
      try { return sayiya(fsSync.readFileSync(env.TEST_SAAT_DOSYASI, "utf8").trim()); }
      catch { return NaN; }
    };
  }
  const baslangic = Date.now();
  if (izole && env?.TEST_SIMDI) {
    const t0 = sayiya(env.TEST_SIMDI);
    return () => (Number.isFinite(t0) ? t0 + (Date.now() - baslangic) : NaN);
  }
  const gercekGun = ISTANBUL_GUN_BICIM.format(new Date(baslangic));
  if (izole && env?.TODAY && takvimGunuDogrula(env.TODAY) && env.TODAY !== gercekGun) {
    const t0 = Date.parse(`${env.TODAY}T12:00:00+03:00`);
    return () => t0 + (Date.now() - baslangic);
  }
  return () => Date.now();
}

/** Üretimde daima gerçek İstanbul takvim günü; TODAY yalnızca doğrulanmış izole test ortamında geçerlidir. */
export function calismaGunu(env = process.env, saatFn = null, { ekUrlAlanlari = [] } = {}) {
  if (izoleTestOrtamiMi(env, { ekUrlAlanlari }) && env?.TODAY !== undefined) return env.TODAY;
  const an = typeof saatFn === "function" ? saatFn() : Date.now();
  if (!Number.isFinite(an)) return "";
  return ISTANBUL_GUN_BICIM.format(new Date(an));
}

/** Mevcut kota durumunun gerçek istek anındaki taze saate göre hâlâ geçerli (süresi dolmamış ve gün devretmemiş) olduğunu doğrular. */
export function kotaZamanKontrol(durum, simdi = Date.now()) {
  const s = simdiCozumle(simdi);
  if (!s || !s.anUtc) return { gecerli: false, sebep: `geçersiz çalışma zamanı (${String(typeof simdi === "function" ? "fn" : simdi)})` };
  if (durum?.tarihGunu && s.gun !== durum.tarihGunu) {
    return { gecerli: false, sebep: `${durum.hizmet ?? "kota"}: çalışma sırasında gün devretti (${durum.tarihGunu} -> ${s.gun})` };
  }
  for (const [donem, d] of Object.entries(durum?.donemler ?? {})) {
    const meta = durum?.donemMeta?.[donem];
    const basAn = meta?.basAn ?? (d.bas ? kotaZamanCoz(d.bas, { varsayilanSaat: "bas" })?.anUtc : null);
    const sonAn = meta?.sonAn ?? (d.son ? kotaZamanCoz(d.son, { varsayilanSaat: "son" })?.anUtc : null);
    if (basAn && s.anUtc < basAn) return { gecerli: false, sebep: `${durum?.hizmet ?? "kota"}: çalışma zamanı ${donem} dönemi başlamadan önce (${d.bas})` };
    if (sonAn && s.anUtc > sonAn) return { gecerli: false, sebep: `${durum?.hizmet ?? "kota"}: çalışma sırasında ${donem} dönemi sona erdi (${d.son})` };
  }
  return { gecerli: true, simdiCoz: s };
}

function defterSayaci(kotaDefteri, donem, anahtar) {
  const s = kotaDefteri?.sayac ?? {};
  const g = s.gun?.[anahtar] ?? 0;
  if (donem === "daily") return g;
  if (donem === "monthly") return Math.max(s.ay?.[anahtar] ?? 0, g);
  if (donem === "yearly") return Math.max(s.yil?.[anahtar] ?? 0, s.ay?.[anahtar] ?? 0, g);
  return 0;
}

function defterAcik(kotaDefteri, donem, anahtar) {
  const a = kotaDefteri?.acik ?? {};
  const g = a.gun?.[anahtar] ?? 0;
  if (donem === "daily") return g;
  if (donem === "monthly") return Math.max(a.ay?.[anahtar] ?? 0, g);
  if (donem === "yearly") return Math.max(a.yil?.[anahtar] ?? 0, a.ay?.[anahtar] ?? 0, g);
  return 0;
}

const kanonikGrupImzasi = (x) => JSON.stringify({
  limit: x.limit,
  kullanilan: x.kullanilan,
  asildi: x.asildi,
  asimToplam: x.asimToplam,
  donemBas: x.donemBas,
  donemSon: x.donemSon,
  parametreler: [...x.parametreler].sort((a, b) => `${a.ad ?? ""}:${a.deger}`.localeCompare(`${b.ad ?? ""}:${b.deger}`)),
});

const yolBul = (x, derinlik = 0, bulunan = new Set()) => {
  if (derinlik > 4 || x == null) return bulunan;
  if (typeof x === "string") { const m = x.match(/(?:^|\/)api\/([A-Za-z]+\/[A-Za-z]+)(?:\/[^/?\s]+)?(?:\?.*)?$/); if (m) bulunan.add(m[1]); return bulunan; }
  if (Array.isArray(x)) { for (const y of x) yolBul(y, derinlik + 1, bulunan); return bulunan; }
  if (typeof x === "object") for (const v of Object.values(x)) yolBul(v, derinlik + 1, bulunan);
  return bulunan;
};

/**
 * Quota/My yanıtını doğrular ve normalize eder. Biçim beklenmedikse null (okunamadı).
 * Gerçek şema (run 46126362363, 28.11.2026; test/vektorler/quota-my-2026-11-28.json):
 *   { date, role, daily|weekly|monthly|yearly: [{ controllerName, resultName, period, benefit, periodStart, periodEnd,
 *     totalUsed, totalExceeded, lines: [{ parameter: "cityId:9541", used, remainingUse, exceededCount }] }] }
 *   benefit: hizmet+parametre başına sınır (lines[].remainingUse = benefit − o parametrenin used'ı); totalUsed: satırların toplamı.
 */
export function kotaOku(kota) {
  if (!kota || typeof kota !== "object" || Array.isArray(kota)) return null;
  if (typeof kota.date !== "string" || !kota.date || !Array.isArray(kota.daily)) return null;
  const tarihCoz = kotaZamanCoz(kota.date, { varsayilanSaat: "yok" });
  if (!tarihCoz) return null;
  const tarihGunu = tarihCoz.gun;
  for (const [k, v] of Object.entries(kota)) {
    if (!BILINEN_KOTA_UST_ANAHTARLARI.has(k) && Array.isArray(v)) return null;
  }
  const g = [];
  const gorulenAdliGrup = new Map();
  for (const donem of DONEMLER) {
    const liste = kota[donem];
    if (liste === undefined) continue;
    if (!Array.isArray(liste)) return null;
    for (const x of liste) {
      if (!x || typeof x !== "object" || Array.isArray(x)) return null;
      if (!tamSayi0(x.benefit) || !tamSayi0(x.totalUsed)) return null;
      if (x.totalExceeded !== undefined && !tamSayi0(x.totalExceeded)) return null;
      if (x.period !== undefined && (typeof x.period !== "string" || x.period.toLowerCase() !== donem)) return null;
      let donemBas = null, donemBasGunu = null, donemBasAn = null, donemSon = null, donemSonGunu = null, donemSonAn = null;
      if (x.periodStart !== undefined && x.periodStart !== null) {
        if (typeof x.periodStart !== "string") return null;
        const c = kotaZamanCoz(x.periodStart, { varsayilanSaat: "bas" });
        if (!c) return null;
        donemBas = x.periodStart; donemBasGunu = c.gun; donemBasAn = c.anUtc;
      }
      if (x.periodEnd !== undefined && x.periodEnd !== null) {
        if (typeof x.periodEnd !== "string") return null;
        const c = kotaZamanCoz(x.periodEnd, { varsayilanSaat: "son" });
        if (!c) return null;
        donemSon = x.periodEnd; donemSonGunu = c.gun; donemSonAn = c.anUtc;
      }
      if (donemBasAn && donemSonAn && donemBasAn > donemSonAn) return null;
      if (x.lines !== undefined && !Array.isArray(x.lines)) return null;
      const yollar = yolBul(x);
      if (yollar.size > 1) return null; // aynı grupta birden fazla çelişkili hizmet yolu
      const cVar = typeof x.controllerName === "string" && x.controllerName.trim();
      const rVar = typeof x.resultName === "string" && x.resultName.trim();
      const ad = cVar && rVar
        ? `${cVar}/${rVar}`
        : (!cVar && !rVar && yollar.size === 1) ? [...yollar][0] : null;
      const paramHarita = new Map();
      for (const l of (x.lines ?? [])) {
        if (!l || typeof l !== "object" || Array.isArray(l)) return null;
        if (l.used !== undefined && !tamSayi0(l.used)) return null;
        if (l.remainingUse !== undefined && !tamSayi0(l.remainingUse)) return null;
        if (l.exceededCount !== undefined && !tamSayi0(l.exceededCount)) return null;
        const sayiVar = l.used !== undefined || l.remainingUse !== undefined || l.exceededCount !== undefined;
        const epHam = typeof l.endpoint === "string"
          ? l.endpoint.match(/(?:^|\/)api\/[A-Za-z]+\/[A-Za-z]+\/([^/?#\s]+)(?:[?#].*)?$/)?.[1]
          : undefined;
        let epPar = null;
        if (epHam !== undefined) {
          epPar = kanonikKimlikAyristir(epHam);
          if (!epPar) return null; // endpoint içinde geçersiz konum kimliği → fail-closed
        }
        let par = null;
        if (l.parameter === undefined) {
          if (!sayiVar) continue; // yalnızca yol eşleme ipucu (sayısal kota alanı yok)
          if (!epPar) return null; // sayısal kota satırında parametre yok → fail-closed
          par = epPar;
        } else {
          par = kanonikKimlikAyristir(l.parameter);
          if (!par) return null;
          if (epPar && epPar.deger !== par.deger) return null; // ROACH-02: endpoint ve parameter farklı yer kimliği → fail-closed
        }
        for (const alan of SAYISAL_PARAM_ADLARI) {
          if (l[alan] !== undefined) {
            const alanPar = kanonikKimlikAyristir(l[alan]);
            if (!alanPar || alanPar.deger !== par.deger) return null;
            if (ad !== null && HIZMET_PARAM_ADLARI[ad] && !HIZMET_PARAM_ADLARI[ad].includes(alan)) return null;
          }
        }
        if (ad !== null && par.ad !== null && HIZMET_PARAM_ADLARI[ad] && !HIZMET_PARAM_ADLARI[ad].includes(par.ad)) {
          return null; // ROACH-02-EK: hizmet sözleşmesiyle uyumsuz parametre adı → fail-closed
        }
        if (l.used === undefined && l.remainingUse === undefined) return null;
        if (l.remainingUse !== undefined && l.remainingUse > x.benefit) return null;
        if (l.used !== undefined && l.remainingUse !== undefined && Math.max(0, x.benefit - l.used) !== l.remainingUse) return null;
        const pObj = {
          ad: par.ad,
          deger: par.deger,
          kullanilan: l.used !== undefined ? l.used : Math.max(0, x.benefit - l.remainingUse),
          kalan: l.remainingUse !== undefined ? l.remainingUse : null,
          asim: l.exceededCount !== undefined ? l.exceededCount : null,
        };
        const oncekiP = paramHarita.get(pObj.deger);
        if (oncekiP) {
          if (oncekiP.kullanilan !== pObj.kullanilan || oncekiP.kalan !== pObj.kalan || oncekiP.asim !== pObj.asim || (oncekiP.ad && pObj.ad && oncekiP.ad !== pObj.ad)) return null;
          if (!oncekiP.ad && pObj.ad) paramHarita.set(pObj.deger, pObj);
          continue; // tam eş tekrar satırı tekilleştir
        }
        paramHarita.set(pObj.deger, pObj);
      }
      const parametreler = [...paramHarita.values()];
      const grup = {
        donem, limit: x.benefit, kullanilan: x.totalUsed,
        asildi: (x.totalExceeded ?? 0) > 0 || parametreler.some((p) => (p.asim ?? 0) > 0),
        asimToplam: x.totalExceeded !== undefined ? x.totalExceeded : null,
        hizmet: ad, yollar: [...yollar],
        donemBas, donemBasGunu, donemBasAn, donemSon, donemSonGunu, donemSonAn, parametreler,
      };
      if (ad !== null) {
        const gKey = `${donem}|${ad}`;
        const imza = kanonikGrupImzasi(grup);
        const oncekiImza = gorulenAdliGrup.get(gKey);
        if (oncekiImza !== undefined) {
          if (oncekiImza !== imza) return null; // aynı hizmet+dönem için çelişkili mükerrer grup (sıradan bağımsız ret)
          continue; // tam eş tekrar grubu tekilleştir
        }
        gorulenAdliGrup.set(gKey, imza);
      }
      g.push(grup);
    }
  }
  return { tarih: kota.date, tarihGunu, tarihAn: tarihCoz.anUtc, rol: typeof kota.role === "string" ? kota.role : null, gruplar: g };
}

/** URL hizmeti (istemci anahtarı, ör. PrayerTime/Monthly) → Quota/My hizmet adı (controllerName/resultName). Eşleme yoksa null. */
export function kotaAdi(kural, hizmet, { parametreli = true } = {}) {
  const e = kural?.hizmetEslemesi?.[hizmet];
  if (!e) return null;
  return !parametreli && e.kotaParametresiz ? e.kotaParametresiz : e.kota;
}
export function gruplar(kota) { return kotaOku(kota)?.gruplar ?? null; }

/**
 * Güvenli yapı özeti ve okunamama nedeni (PR #13'ten taşındı): yalnız anahtar adları, türler, uzunluklar ve sayılar; metin
 * içeriği yok. kotaOku() null döndüğünde neden loglanır. Boş liste D23'te okunamama nedeni DEĞİLDİR.
 */
export function kotaYapisi(kota) {
  const ozet = (x, d = 0) => {
    if (d > 5) return "…";
    if (Array.isArray(x)) return { tur: "liste", uzunluk: x.length, ogeler: x.slice(0, 5).map((y) => ozet(y, d + 1)) };
    if (x && typeof x === "object") return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, ozet(v, d + 1)]));
    if (typeof x === "string") return { tur: "metin", uzunluk: x.length };
    return { tur: x === null ? "null" : typeof x, deger: typeof x === "number" || typeof x === "boolean" ? x : null };
  };
  let neden = null;
  if (!kota || typeof kota !== "object" || Array.isArray(kota)) neden = `yanıt nesne değil (${kota === null ? "null" : Array.isArray(kota) ? "liste" : typeof kota})`;
  else if (typeof kota.date !== "string" || !kota.date) neden = "date alanı yok ya da metin değil";
  else if (!Array.isArray(kota.daily)) neden = kota.daily === undefined ? "daily anahtarı yok" : "daily liste değil";
  else {
    for (const [k, v] of Object.entries(kota)) {
      if (!BILINEN_KOTA_UST_ANAHTARLARI.has(k) && Array.isArray(v)) { neden = `tanınmayan kota dönemi: ${k}`; break; }
    }
    if (neden === null) for (const donem of DONEMLER) {
      const liste = kota[donem];
      if (liste === undefined) continue;
      if (!Array.isArray(liste)) { neden = `${donem} liste değil`; break; }
      const i = liste.findIndex((x) => !x || typeof x !== "object" || Array.isArray(x) || !tamSayi0(x.benefit) || !tamSayi0(x.totalUsed) || (x.totalExceeded !== undefined && !tamSayi0(x.totalExceeded)));
      if (i >= 0) { neden = `${donem}[${i}] benefit/totalUsed/totalExceeded sayı değil`; break; }
    }
    if (neden === null && !kotaTarihGunu(kota.date)) neden = "date geçerli tarih değil";
    if (neden === null && !kotaOku(kota)) neden = "kota satır/dönem tutarsız veya çelişkili";
  }
  return { ozet: ozet(kota), okunabilir: neden === null, neden };
}

/**
 * Kalıcı kota politikası (D24 revize, 12.12.2026): hizmet ve parametre başına günlük sınır ucParametreGunluk (10), DateRange yer
 * başına aylık dateRangeYerAylik (10). Geçici artırılmış kota kavramı sistemde yoktur; Sunucu daha düşük bildirirse düşük olan uygulanır.
 * `bugun` imzası çağıranlar için korunur; sınır tarihe bağlı değildir.
 */
export function kuralSiniri(kural, _bugun) {
  kotaPolitikasiDogrula(kural);
  return kural.ucParametreGunluk;
}

/** Kaldırılmış (geçersiz) kota politikası anahtarları. Yapılandırmada bulunması hata sayılır; yeniden etkinleştirme yolu yoktur. */
export const YASAKLI_KOTA_ANAHTARLARI = Object.freeze([
  "artirilmisDonemPlanlamada", "artirilmisEmniyetGun", "ilk15GunUcParametreGunluk", "ilkGunSayisi", "hesapAcilis", "toplamGunluk",
]);

/** Kural nesnesi kalıcı politikayı sağlamıyorsa hata fırlatır (sessiz düşüş yok). */
export function kotaPolitikasiDogrula(kural) {
  if (!kural || typeof kural !== "object") throw new Error("kota kuralı: nesne yok");
  const var_ = YASAKLI_KOTA_ANAHTARLARI.filter((k) => Object.hasOwn(kural, k));
  if (var_.length) throw new Error(`kota kuralı: kaldırılmış politika anahtarı: ${var_.join(", ")}`);
  if (kural.ucParametreGunluk !== 10) throw new Error(`kota kuralı: ucParametreGunluk 10 olmalı (${kural.ucParametreGunluk})`);
  if (kural.dateRangeYerAylik !== 10) throw new Error(`kota kuralı: dateRangeYerAylik 10 olmalı (${kural.dateRangeYerAylik})`);
  return kural;
}

/**
 * İstemci sayaç anahtarından (hizmet, parametre). Giriş, yenileme ve Quota/My kota sayılmaz (null; kanıt: grup oluşturmadılar).
 *  "GET /api/PrayerTime/Monthly/9541" → {PrayerTime/Monthly, 9541}; 'POST /api/PrayerTime/DateRange {"cityId":9541,…}' → {PrayerTime/DateRange, 9541};
 *  "GET /api/DailyContent" → {DailyContent, ""}
 */
export function hizmetParametre(anahtar) {
  const m = String(anahtar).match(/^[A-Z]+ \/api\/([A-Za-z]+(?:\/[A-Za-z]+)?)(?:\/([^ ?]+))?(?:\?[^ ]*)?(?: (\{.*\}))?$/);
  if (!m || m[1] === "Quota/My") return null;
  let hamParam = m[2] ?? "";
  if (hamParam) { try { hamParam = decodeURIComponent(hamParam); } catch { return null; } }
  if (m[3]) {
    try {
      const b = JSON.parse(m[3]);
      const izinliAdlar = HIZMET_PARAM_ADLARI[m[1]];
      const bulunan = [];
      for (const alan of SAYISAL_PARAM_ADLARI) {
        if (b[alan] === undefined) continue;
        if (izinliAdlar && !izinliAdlar.includes(alan)) return null;
        const k = kanonikKimlik(b[alan]);
        if (!k) return null;
        bulunan.push(k);
      }
      if (new Set(bulunan).size > 1) return null; // çelişkili kimlik alanları
      hamParam = bulunan[0] ?? hamParam;
    } catch { return null; }
  }
  const parametre = kanonikParametre(m[1], hamParam);
  if (parametre === null) return null;
  return { hizmet: m[1], parametre };
}
export const ciftAnahtari = (hizmet, parametre) => `${hizmet}|${parametre}`;

export function hizmetDurumu(kota, { hizmet, kotaDefteri, kural, bugun, parametreli = true, simdi } = {}) {
  kotaPolitikasiDogrula(kural);
  const k = kotaOku(kota);
  if (!k) return { izin: false, sebep: "Quota/My okunamadı (biçim beklenmedik veya çelişkili)", donemler: {}, kalan: 0 };
  if (!takvimGunuDogrula(bugun)) return { izin: false, sebep: `geçersiz çalışma tarihi (${bugun})`, donemler: {}, kalan: 0 };
  if (k.tarihGunu < bugun) return { izin: false, sebep: `Quota/My yanıtı geçmiş tarihli (${k.tarihGunu} < ${bugun})`, donemler: {}, kalan: 0 };
  if (k.tarihGunu > bugun) return { izin: false, sebep: `Quota/My yanıtı gelecek tarihli (${k.tarihGunu} > ${bugun})`, donemler: {}, kalan: 0 };
  // ROACH-01: simdi verilmezse gerçek zaman (Date.now()) kullanılır; doğrulama asla devre dışı kalmaz.
  const etkinSimdi = simdi === undefined ? Date.now() : simdi;
  const simdiCoz = simdiCozumle(etkinSimdi);
  if (!simdiCoz || !simdiCoz.anUtc) return { izin: false, sebep: `geçersiz çalışma zamanı (${String(etkinSimdi)})`, donemler: {}, kalan: 0 };
  if (simdiCoz.gun !== bugun) return { izin: false, sebep: `${hizmet}: çalışma zamanı günü (${simdiCoz.gun}) çalışma günüyle (${bugun}) uyuşmuyor`, donemler: {}, kalan: 0 };
  const adlar = new Set([hizmet, kotaAdi(kural, hizmet, { parametreli })].filter(Boolean));
  const adsizlar = k.gruplar.filter((x) => x.hizmet === null);
  const adliIlgili = k.gruplar.filter((x) => x.hizmet !== null && adlar.has(x.hizmet));
  // 1) Önce aşım kontrolü (adsız grupta aşım dahil fail-closed).
  const engelli = new Set();
  for (const x of [...adsizlar, ...adliIlgili].filter((g) => g.asildi)) {
    const satirAsim = x.parametreler.filter((p) => (p.asim ?? 0) > 0);
    const aciklanan = satirAsim.reduce((a, p) => a + p.asim, 0);
    const toplam = Number.isFinite(x.asimToplam) ? x.asimToplam : null;
    if (x.hizmet === null || !satirAsim.length || (toplam !== null && aciklanan < toplam))
      return { izin: false, sebep: `${hizmet}: Quota/My ${x.donem} aşım bildiriyor (${x.hizmet === null ? "hizmet eşlenemedi" : satirAsim.length ? "hizmet geneli, satırlarla açıklanmıyor" : "kaynağı belirsiz"})`, donemler: {}, kalan: 0 };
    for (const p of satirAsim) engelli.add(p.deger);
  }
  // 2) Yabancı kullanım kontrolü (adsız gruplar dahil fail-closed).
  for (const [donem, defterAd] of [["daily", "gun"], ["monthly", "ay"], ["yearly", "yil"]]) {
    const etiket = donem === "daily" ? "bugün" : donem;
    const defterH = defterSayaci(kotaDefteri, donem, hizmet);
    const sunucuH = Math.max(0, ...adliIlgili.filter((x) => x.donem === donem).map((x) => x.kullanilan));
    if (sunucuH > defterH) {
      return { izin: false, sebep: `${hizmet}: Quota/My ${etiket} ${sunucuH} kullanım bildiriyor, kota defteri ${defterH} saydı (saymadığımız kullanım)`, donemler: {}, kalan: 0, yabanci: true };
    }
    const sunucuAdsiz = adsizlar.filter((x) => x.donem === donem).reduce((a, x) => a + x.kullanilan, 0);
    const defterToplam = Object.entries(kotaDefteri?.sayac?.[defterAd] ?? {}).filter(([a]) => !a.includes("|")).reduce((a, [, n]) => a + n, 0);
    if (sunucuAdsiz > defterToplam) {
      return { izin: false, sebep: `Quota/My ${etiket} ${sunucuAdsiz} kullanım bildiriyor, kota defteri ${defterToplam} saydı (saymadığımız kullanım)`, donemler: {}, kalan: 0, yabanci: true };
    }
  }
  // 3) Hizmet kimliği doğrulanamayan hiçbir grup hak üretemez ve kapsamı belirsiz bırakamaz (Bölüm 07).
  if (adsizlar.length) {
    return { izin: false, sebep: `${hizmet}: Quota/My yanıtında hizmet kimliği doğrulanamayan grup var (kalan hak doğrulanamadı)`, donemler: {}, kalan: 0 };
  }
  const ilgiliTum = adliIlgili;
  if (!ilgiliTum.length) {
    return { izin: false, sebep: `${hizmet}: Quota/My yanıtında ilgili hizmet grubu bulunamadı (kalan hak doğrulanamadı)`, donemler: {}, kalan: 0 };
  }
  // 4) Grup adı ile içerdiği hizmet yolu çelişiyorsa reddet (Bölüm 07 madde 8).
  for (const x of ilgiliTum) {
    if (x.yollar?.length) {
      for (const y of x.yollar) {
        if (!adlar.has(y)) {
          return { izin: false, sebep: `${hizmet}: Quota/My grup adı (${x.hizmet}) ile hizmet yolu (${y}) çelişiyor`, donemler: {}, kalan: 0 };
        }
      }
    }
  }
  const haftalik = ilgiliTum.find((x) => x.donem === "weekly");
  if (haftalik) {
    return {
      izin: false,
      sebep: `${hizmet}: Quota/My doğrulanmamış weekly dönemi bildiriyor (haftalık dönem başlangıcı/kuralı doğrulanmadı); yalnız ilgili işlem durduruldu`,
      donemler: {},
      kalan: 0,
    };
  }
  // 5) Dönem başlangıç/bitiş doğrulaması: hem takvim günü hem kesin saat/dakika/saniye/ofset (Bölüm 10).
  const gunBasAn = kotaZamanCoz(bugun, { varsayilanSaat: "bas" }).anUtc;
  const gunSonAn = kotaZamanCoz(bugun, { varsayilanSaat: "son" }).anUtc;
  for (const x of ilgiliTum) {
    if (x.donemBasGunu && bugun < x.donemBasGunu) return { izin: false, sebep: `${hizmet}: Quota/My ${x.donem} dönemi henüz başlamamış (${x.donemBasGunu} > ${bugun})`, donemler: {}, kalan: 0 };
    if (x.donemSonGunu && bugun > x.donemSonGunu) return { izin: false, sebep: `${hizmet}: Quota/My ${x.donem} dönemi sona ermiş (${x.donemSonGunu} < ${bugun})`, donemler: {}, kalan: 0 };
    if (k.tarihAn) {
      if (x.donemBasAn && k.tarihAn < x.donemBasAn) return { izin: false, sebep: `${hizmet}: Quota/My ${x.donem} dönemi henüz başlamamış (${x.donemBas} > ${k.tarih})`, donemler: {}, kalan: 0 };
      if (x.donemSonAn && k.tarihAn > x.donemSonAn) return { izin: false, sebep: `${hizmet}: Quota/My ${x.donem} dönemi sona ermiş (${x.donemSon} < ${k.tarih})`, donemler: {}, kalan: 0 };
    } else {
      // Salt tarihli Quota/My date: dönem başlangıcı gün başından sonraysa veya bitişi gün sonundan önceyse saat doğrulanamaz.
      if (x.donemBasAn && x.donemBasAn > gunBasAn) return { izin: false, sebep: `${hizmet}: Quota/My saat bilgisi yok; ${x.donem} dönem başlangıcı (${x.donemBas}) doğrulanamadı`, donemler: {}, kalan: 0 };
      if (x.donemSonAn && x.donemSonAn < gunSonAn) return { izin: false, sebep: `${hizmet}: Quota/My saat bilgisi yok; ${x.donem} dönem bitişi (${x.donemSon}) doğrulanamadı`, donemler: {}, kalan: 0 };
    }
    if (simdiCoz?.anUtc) {
      if (x.donemBasAn && simdiCoz.anUtc < x.donemBasAn) return { izin: false, sebep: `${hizmet}: çalışma zamanı ${x.donem} dönemi başlamadan önce`, donemler: {}, kalan: 0 };
      if (x.donemSonAn && simdiCoz.anUtc > x.donemSonAn) return { izin: false, sebep: `${hizmet}: çalışma sırasında ${x.donem} dönemi sona erdi (${x.donemSon})`, donemler: {}, kalan: 0 };
    }
  }
  const hizmetParametresiz = PARAMETRESIZ_HIZMETLER.has(hizmet) || !parametreli;
  const donemler = {}, donemParametreleri = {}, donemMeta = {};
  for (const donem of DONEMLER) {
    if (donem === "weekly") continue;
    const ilgili = ilgiliTum.filter((x) => x.donem === donem);
    if (!ilgili.length) continue;
    const sunucuKullanim = Math.max(0, ...ilgili.map((x) => x.kullanilan));
    const kullanim = Math.max(defterSayaci(kotaDefteri, donem, hizmet), sunucuKullanim);
    const sunucuSinir = Math.min(...ilgili.map((x) => x.limit));
    // Bölüm 06: Doğan'ın kalıcı proje tavanı (10) tüm doğrulanmış dönemlerde (daily, monthly, yearly) uygulanır; sunucu daha düşükse düşük olan kazanır.
    const projeTavani = hizmet === DATERANGE && donem === "monthly" ? kural.dateRangeYerAylik : kuralSiniri(kural, bugun);
    const sinir = Math.min(sunucuSinir, projeTavani);
    const ilk = ilgili.find((x) => x.donemBas);
    donemParametreleri[donem] = {};
    for (const x of ilgili) {
      for (const p of x.parametreler) {
        if (p.ad !== null && HIZMET_PARAM_ADLARI[hizmet] && !HIZMET_PARAM_ADLARI[hizmet].includes(p.ad)) {
          return { izin: false, sebep: `${hizmet}: ${donem} parametre türü (${p.ad}) hizmet sözleşmesiyle uyumsuz`, donemler: {}, kalan: 0 };
        }
        const onceki = donemParametreleri[donem][p.deger];
        if (onceki && (onceki.kullanilan !== p.kullanilan || onceki.kalan !== p.kalan || onceki.asim !== p.asim)) {
          return { izin: false, sebep: `${hizmet}: ${donem} parametre ${p.deger} için çelişkili mükerrer kayıt`, donemler: {}, kalan: 0 };
        }
        donemParametreleri[donem][p.deger] = p;
      }
    }
    const satirToplami = Object.values(donemParametreleri[donem]).reduce((a, p) => a + (p.kullanilan ?? 0), 0);
    if (satirToplami > sunucuKullanim) {
      return { izin: false, sebep: `${hizmet}: Quota/My ${donem} satır toplamı (${satirToplami}) totalUsed (${sunucuKullanim}) değerini aşıyor`, donemler: {}, kalan: 0 };
    }
    if (!hizmetParametresiz && sunucuKullanim !== satirToplami) {
      return { izin: false, sebep: `${hizmet}: Quota/My ${donem} totalUsed (${sunucuKullanim}) parametre satırlarıyla (${satirToplami}) uyuşmuyor`, donemler: {}, kalan: 0 };
    }
    const baslar = ilgili.filter((x) => x.donemBasAn).sort((a, b) => b.donemBasAn.localeCompare(a.donemBasAn));
    const sonlar = ilgili.filter((x) => x.donemSonAn).sort((a, b) => a.donemSonAn.localeCompare(b.donemSonAn));
    const darBas = baslar[0] ?? null;
    const darSon = sonlar[0] ?? null;
    donemler[donem] = {
      sinir, pay: guvenlikPayi(sinir), kullanim, kalan: sinir - guvenlikPayi(sinir) - kullanim,
      bas: darBas?.donemBas ?? null, son: darSon?.donemSon ?? null,
    };
    donemMeta[donem] = {
      sunucuKullanim, satirToplami, sunucuSinir,
      basAn: darBas?.donemBasAn ?? null, sonAn: darSon?.donemSonAn ?? null,
    };
  }
  const hizmetToplami = kural?.hizmetToplamSiniri !== false;
  const dar = Object.entries(donemler).sort((a, b) => a[1].kalan - b[1].kalan)[0];
  const kalan = hizmetToplami ? (dar ? Math.max(0, dar[1].kalan) : 0) : (Object.keys(donemler).length ? Infinity : 0);
  const ekAylik = hizmet === DATERANGE && !donemler.monthly && Number.isFinite(kural?.dateRangeYerAylik) ? `, monthly ${kural.dateRangeYerAylik} (defter)` : "";
  return { izin: true, hizmet, tarihGunu: k.tarihGunu, tarihAn: k.tarihAn, donemler, donemMeta, parametreler: donemParametreleri.daily ?? {}, donemParametreleri, engelli: [...engelli], kalan, hizmetToplami,
    sebep: `${hizmet}: ${hizmetToplami ? (dar ? `en dar dönem ${dar[0]} (sınır ${dar[1].sinir}, kullanım ${dar[1].kullanim}, kalan ${dar[1].kalan}; hizmet toplamı geçici tedbir)` : "dönem yok") : `parametre başına sınır ${Object.entries(donemler).map(([d, v]) => `${d} ${v.sinir}`).join(", ")}`}${ekAylik}${engelli.size ? `; aşımdaki parametreler: ${[...engelli].join(", ")}` : ""}` };
}

/** Log/JSON için güvenli durum serileştirici (Infinity → JSON null sızıntısını önler). */
export function kotaDurumJson(durum) {
  if (!durum || typeof durum !== "object") return durum;
  return { ...durum, kalan: durum.kalan === Infinity ? "parametre-basina" : Number.isFinite(durum.kalan) ? durum.kalan : 0 };
}

/**
 * Tek ortak karar ve güvenli kalan hesabı (ROACH-01, ROACH-03, ROACH-04).
 * Hem parametreIzni() hem kotaTablosu() aynı hesabı paylaşır; paralel kota motoru yoktur.
 */
function parametreHesapla({ durum, hizmet, parametre, kotaDefteri, calisma = {}, kural, azami = 1, simdi }) {
  if (!durum?.izin) return { izin: false, guvenliKalan: 0, durumKodu: "belirsiz", sebep: durum?.sebep ?? "kota durumu yok", hizmetDoldu: true };
  if (!Number.isSafeInteger(azami) || azami < 1) return { izin: false, guvenliKalan: 0, durumKodu: "belirsiz", sebep: `geçersiz istek sayısı (${azami})`, hizmetDoldu: true };
  if (kural) kotaPolitikasiDogrula(kural);
  const etkinSimdi = simdi === undefined ? Date.now() : simdi;
  const zk = kotaZamanKontrol(durum, etkinSimdi);
  if (!zk.gecerli) return { izin: false, guvenliKalan: 0, durumKodu: "belirsiz", sebep: zk.sebep, hizmetDoldu: true };
  const p = kanonikParametre(hizmet, parametre);
  if (p === null) return { izin: false, guvenliKalan: 0, durumKodu: "belirsiz", sebep: `${hizmet}: geçersiz parametre (${String(parametre)})` };
  const ch = calisma[hizmet] ?? 0, cc = calisma[ciftAnahtari(hizmet, p)] ?? 0;
  let enDarHak = Infinity;
  let ilkRet = null;
  const retKaydet = (sebep, hizmetDoldu = false, belirsiz = false) => {
    if (!ilkRet) ilkRet = { sebep, hizmetDoldu, belirsiz };
  };
  if (durum.hizmetToplami !== false) {
    for (const [donem, d] of Object.entries(durum.donemler ?? {})) {
      const tavan = kural ? (hizmet === DATERANGE && donem === "monthly" ? kural.dateRangeYerAylik : kural.ucParametreGunluk) : d.sinir;
      const sinir = Math.min(d.sinir, tavan), pay = guvenlikPayi(sinir);
      const hak = Math.max(0, sinir - pay - (d.kullanim + ch));
      enDarHak = Math.min(enDarHak, hak);
      if (d.kullanim + ch + azami > sinir - pay) retKaydet(`${hizmet} ${donem}: ${d.kullanim + ch}/${sinir}`, true);
    }
  }
  if ((durum.engelli ?? []).includes(p)) {
    return { izin: false, guvenliKalan: 0, durumKodu: "dolu", sebep: `${hizmet} parametre ${p}: Quota/My aşım bildiriyor` };
  }
  for (const [donem, d] of Object.entries(durum.donemler ?? {})) {
    const tavan = kural ? (hizmet === DATERANGE && donem === "monthly" ? kural.dateRangeYerAylik : kural.ucParametreGunluk) : d.sinir;
    const sinir = Math.min(d.sinir, tavan), pay = guvenlikPayi(sinir);
    const api = durum.donemParametreleri?.[donem]?.[p] ?? (donem === "daily" ? durum.parametreler?.[p] : undefined);
    if ((api?.asim ?? 0) > 0) return { izin: false, guvenliKalan: 0, durumKodu: "dolu", sebep: `${hizmet} parametre ${p} ${donem}: Quota/My aşım bildiriyor (${api.asim})` };
    if (api && api.kalan === 0) return { izin: false, guvenliKalan: 0, durumKodu: "dolu", sebep: `${hizmet} parametre ${p} ${donem}: Quota/My kalan hak yetersiz (0)` };
    const meta = durum.donemMeta?.[donem];
    if (p !== "" && meta && meta.sunucuKullanim !== meta.satirToplami) {
      return { izin: false, guvenliKalan: 0, durumKodu: "belirsiz", sebep: `${hizmet} parametre ${p} ${donem}: Quota/My totalUsed (${meta.sunucuKullanim}) parametre satırlarıyla (${meta.satirToplami}) uyuşmuyor`, hizmetDoldu: true };
    }
    const hamSinir = Number.isSafeInteger(meta?.sunucuSinir) ? meta.sunucuSinir : d.sinir;
    const defterAnahtar = p === "" ? hizmet : ciftAnahtari(hizmet, p);
    const defterKullanim = defterSayaci(kotaDefteri, donem, defterAnahtar);
    const acikRez = defterAcik(kotaDefteri, donem, defterAnahtar);
    // ROACH-04: parametresiz (lines: []) hizmette defter zaten açık rezervasyonu içerir; yalnızca saf sunucu kullanımına açık rezervasyon eklenir.
    const safSunucuVar = Number.isSafeInteger(meta?.sunucuKullanim);
    const apiKullanim = api
      ? Math.max(api.kullanilan ?? 0, api.kalan !== null ? Math.max(0, hamSinir - api.kalan) : 0)
      : (p === "" ? (safSunucuVar ? meta.sunucuKullanim : d.kullanim) : 0);
    const sunucuArtiAcik = (!api && p === "" && !safSunucuVar) ? apiKullanim : apiKullanim + acikRez;
    const kul = Math.max(defterKullanim, sunucuArtiAcik) + cc;
    const hakSinir = Math.max(0, sinir - pay - kul);
    const hakKalan = api && api.kalan !== null ? Math.max(0, api.kalan - pay - acikRez - cc) : Infinity;
    enDarHak = Math.min(enDarHak, hakSinir, hakKalan);
    if (kul + azami > sinir - pay) retKaydet(`${hizmet} parametre ${p} ${donem === "daily" ? "günlük" : donem}: ${kul}/${sinir}`);
    else if (api && api.kalan !== null && api.kalan - pay - acikRez - cc < azami) retKaydet(`${hizmet} parametre ${p} ${donem}: Quota/My kalan hak yetersiz (${api.kalan})`);
  }
  if (hizmet === DATERANGE) {
    const s = kural.dateRangeYerAylik, pay = guvenlikPayi(s);
    const apiAy = durum.donemParametreleri?.monthly?.[p];
    const acikAy = defterAcik(kotaDefteri, "monthly", ciftAnahtari(hizmet, p));
    if (apiAy && apiAy.kalan !== null && apiAy.kalan === 0) {
      return { izin: false, guvenliKalan: 0, durumKodu: "dolu", sebep: `DateRange yer ${p} bu ay: kalan hak yetersiz (${apiAy.kalan})` };
    }
    const ayHamSinir = Number.isSafeInteger(durum.donemMeta?.monthly?.sunucuSinir) ? durum.donemMeta.monthly.sunucuSinir : s;
    const apiAyKul = apiAy ? Math.max(apiAy.kullanilan ?? 0, apiAy.kalan !== null ? Math.max(0, ayHamSinir - apiAy.kalan) : 0) : 0;
    const ca = Math.max(defterSayaci(kotaDefteri, "monthly", ciftAnahtari(hizmet, p)), apiAyKul + acikAy) + cc;
    const ayHakSinir = Math.max(0, s - pay - ca);
    const ayHakKalan = apiAy && apiAy.kalan !== null ? Math.max(0, apiAy.kalan - pay - acikAy - cc) : Infinity;
    enDarHak = Math.min(enDarHak, ayHakSinir, ayHakKalan);
    if (apiAy && apiAy.kalan !== null && apiAy.kalan - pay - acikAy - cc < azami) retKaydet(`DateRange yer ${p} bu ay: kalan hak yetersiz (${apiAy.kalan})`);
    else if (ca + azami > s - pay) retKaydet(`DateRange yer ${p} bu ay: ${ca}/${s}`);
  }
  const guvenliKalan = Number.isFinite(enDarHak) ? Math.max(0, enDarHak) : 0;
  if (ilkRet) {
    return {
      izin: false,
      guvenliKalan,
      durumKodu: ilkRet.belirsiz ? "belirsiz" : guvenliKalan === 0 ? "dolu" : "uygun",
      sebep: ilkRet.sebep,
      ...(ilkRet.hizmetDoldu ? { hizmetDoldu: true } : {}),
    };
  }
  return { izin: true, guvenliKalan, durumKodu: guvenliKalan > 0 ? "uygun" : "dolu" };
}

/**
 * Bir parametre isteği gönderilebilir mi? (istek + olası 1 tekrar = azami)
 */
export function parametreIzni({ durum, hizmet, parametre, kotaDefteri, calisma = {}, kural, azami = 2, simdi }) {
  const r = parametreHesapla({ durum, hizmet, parametre, kotaDefteri, calisma, kural, azami, simdi });
  if (!r.izin) return { izin: false, sebep: r.sebep, ...(r.hizmetDoldu ? { hizmetDoldu: true } : {}) };
  return { izin: true };
}

/** Raporlama için fiilî izin motoruyla birebir aynı güvenli kalan hakkı döndürür (paralel motor yok). */
export function parametreGuvenliKalan({ durum, hizmet, parametre, kotaDefteri, calisma = {}, kural, simdi }) {
  const r = parametreHesapla({ durum, hizmet, parametre, kotaDefteri, calisma, kural, azami: 1, simdi });
  return { guvenliKalan: r.guvenliKalan, izin: r.izin, durumKodu: r.durumKodu, ...(r.sebep ? { sebep: r.sebep } : {}) };
}

/** Eşleme/test araçları (tek hizmet): en kısıtlayıcı grup kalanı (pay öncesi). Okunamadı/boş/weekly → null, aşım → 0. */
export function enAzKalan(kota, { bugun } = {}) {
  const k = kotaOku(kota);
  if (!k) return null;
  if (bugun !== undefined && (!takvimGunuDogrula(bugun) || k.tarihGunu !== bugun)) return null;
  if (k.gruplar.some((x) => x.donem === "weekly")) return null;
  if (k.gruplar.some((x) => x.asildi)) return 0;
  return k.gruplar.length ? Math.max(0, Math.min(...k.gruplar.map((x) => x.limit - x.kullanilan))) : null;
}
/**
 * Eşleme/test araçları: güvenli kalan (pay sonrası). Okunamadı/aşım/weekly → 0. Liste boşsa sunucu sınır bildirmiyor: araç
 * `bosSinir` (resmî kural sınırı) verirse o kullanılır, vermezse 0 (boş liste "sınırsız" sayılmaz).
 */
export function izinVerilen(kota, { pay, bosSinir, bugun } = {}) {
  const k = kotaOku(kota);
  if (!k || k.gruplar.some((x) => x.asildi || x.donem === "weekly")) return BILINMIYOR_GUVENLI_ISTEK;
  if (bugun !== undefined && (!takvimGunuDogrula(bugun) || k.tarihGunu !== bugun)) return BILINMIYOR_GUVENLI_ISTEK;
  if (!k.gruplar.length) return Number.isSafeInteger(bosSinir) ? Math.max(0, bosSinir - (pay ?? guvenlikPayi(bosSinir))) : BILINMIYOR_GUVENLI_ISTEK;
  return Math.max(0, Math.min(...k.gruplar.map((x) => x.limit - x.kullanilan - (pay ?? guvenlikPayi(x.limit)))));
}

/** Log için güvenli kota özeti: sayılar, satır sayısı, satır anahtar adları ve yalnız yol/kimlik biçimli kısa değerler. */
export function kotaLogOzeti(kota) {
  const k = kotaOku(kota);
  if (!k) return { okunamadi: true, ust: kota && typeof kota === "object" ? Object.keys(kota).slice(0, 10) : typeof kota };
  const gizli = /token|auth|pass|sifre|email|mail|user|kullanici/i;
  const guvenli = (v) => typeof v === "number" || typeof v === "boolean" ? v
    : typeof v === "string" && /^[\w/.{}:+-]{1,60}$/.test(v) && !/@/.test(v) && !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(v) ? v : undefined;
  const satir = (s) => Object.fromEntries(Object.entries(s ?? {}).filter(([a]) => !gizli.test(a)).map(([a, v]) => [a, guvenli(v)]).filter(([, v]) => v !== undefined));
  const ozet = { tarih: k.tarih };
  for (const donem of DONEMLER) {
    if (!Array.isArray(kota[donem])) continue;
    ozet[donem] = kota[donem].map((x) => ({ period: guvenli(x.period), benefit: x.benefit, totalUsed: x.totalUsed, totalExceeded: x.totalExceeded,
      satir: Array.isArray(x.lines) ? x.lines.length : null,
      satirAnahtarlari: Array.isArray(x.lines) ? [...new Set(x.lines.flatMap((s) => Object.keys(s ?? {})))].filter((a) => !gizli.test(a)).slice(0, 20) : [],
      ornek: Array.isArray(x.lines) ? x.lines.slice(0, 3).map(satir) : [] }));
  }
  return ozet;
}

/** Bir çalışmanın toplam HTTP istek tavanı (operasyonel; giriş, yenileme, kota okumaları dahil). */
export function calismaTavani({ veriIstegi, tahminiDakika = 10, giris = 1, kotaOkuma = 2, tekrarPayi = 0 }) {
  const yenileme = Math.ceil(Math.max(0, tahminiDakika) / 25);
  return veriIstegi + giris + yenileme + kotaOkuma + tekrarPayi;
}
