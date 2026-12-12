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
export const PAY_ORANI = 0.05;
export const BILINMIYOR_GUVENLI_ISTEK = 0;
export const DONEMLER = Object.freeze(["daily", "weekly", "monthly", "yearly"]);
/** Quota/My dönemi → kota defteri sayacı. Haftalık sayaç tutulmaz (sunucu bildirirse yalnız sunucu değeri kullanılır). */
export const DEFTER_DONEMI = Object.freeze({ daily: "gun", monthly: "ay", yearly: "yil" });
export const DATERANGE = "PrayerTime/DateRange";

export const guvenlikPayi = (limit, oran = PAY_ORANI) => Math.max(1, Math.ceil(limit * oran));

const yolBul = (x, derinlik = 0, bulunan = new Set()) => {
  if (derinlik > 4 || x == null) return bulunan;
  if (typeof x === "string") { const m = x.match(/\/?api\/([A-Za-z]+\/[A-Za-z]+)/); if (m) bulunan.add(m[1]); return bulunan; }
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
 * Zorunlu: nesne, `date` metni, `daily` dizisi; diğer dönemler varsa dizi. Boş dizi geçerlidir.
 * Grup: { donem, limit, kullanilan, asildi, hizmet (controllerName/resultName; yoksa yol eşlemesi; yoksa null), donemBas,
 *         donemSon, parametreler: [{ ad, deger, kullanilan, kalan, asim }] }.
 */
export function kotaOku(kota) {
  if (!kota || typeof kota !== "object" || Array.isArray(kota)) return null;
  if (typeof kota.date !== "string" || !kota.date || !Array.isArray(kota.daily)) return null;
  const g = [];
  for (const donem of DONEMLER) {
    const liste = kota[donem];
    if (liste === undefined) continue;
    if (!Array.isArray(liste)) return null;
    for (const x of liste) {
      if (!Number.isFinite(x?.benefit) || !Number.isFinite(x?.totalUsed) || x.benefit < 0 || x.totalUsed < 0) return null;
      if (x.totalExceeded !== undefined && !Number.isFinite(x.totalExceeded)) return null;
      const yollar = yolBul(x);
      const ad = typeof x.controllerName === "string" && typeof x.resultName === "string" ? `${x.controllerName}/${x.resultName}` : yollar.size === 1 ? [...yollar][0] : null;
      const parametreler = (Array.isArray(x.lines) ? x.lines : []).filter((l) => typeof l?.parameter === "string").map((l) => {
        const i = l.parameter.indexOf(":");
        return { ad: i > 0 ? l.parameter.slice(0, i) : null, deger: i > 0 ? l.parameter.slice(i + 1) : l.parameter,
          kullanilan: Number.isFinite(l.used) ? l.used : null, kalan: Number.isFinite(l.remainingUse) ? l.remainingUse : null, asim: Number.isFinite(l.exceededCount) ? l.exceededCount : null };
      });
      g.push({ donem, limit: x.benefit, kullanilan: x.totalUsed, asildi: (x.totalExceeded ?? 0) > 0 || parametreler.some((p) => p.asim > 0), asimToplam: Number.isFinite(x.totalExceeded) ? x.totalExceeded : null, hizmet: ad,
        donemBas: typeof x.periodStart === "string" ? x.periodStart : null, donemSon: typeof x.periodEnd === "string" ? x.periodEnd : null, parametreler });
    }
  }
  return { tarih: kota.date, rol: typeof kota.role === "string" ? kota.role : null, gruplar: g };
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
  else for (const donem of DONEMLER) {
    const liste = kota[donem];
    if (liste === undefined) continue;
    if (!Array.isArray(liste)) { neden = `${donem} liste değil`; break; }
    const i = liste.findIndex((x) => !Number.isFinite(x?.benefit) || !Number.isFinite(x?.totalUsed) || x.benefit < 0 || x.totalUsed < 0 || (x.totalExceeded !== undefined && !Number.isFinite(x.totalExceeded)));
    if (i >= 0) { neden = `${donem}[${i}] benefit/totalUsed/totalExceeded sayı değil`; break; }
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
  const m = String(anahtar).match(/^[A-Z]+ \/api\/([A-Za-z]+(?:\/[A-Za-z]+)?)(?:\/([^ ?]+))?(?: (\{.*\}))?$/);
  if (!m || m[1] === "Quota/My") return null;
  let parametre = m[2] ?? "";
  if (m[3]) { try { const b = JSON.parse(m[3]); parametre = String(b.cityId ?? b.placeId ?? parametre); } catch { parametre = m[3]; } }
  return { hizmet: m[1], parametre };
}
export const ciftAnahtari = (hizmet, parametre) => `${hizmet}|${parametre}`;

/**
 * Çalışma başı karar (tek hizmet için). kotaDefteri: kota-defteri.mjs okuması ({ sayac: { gun, ay, yil } }).
 * Bir grup bu hizmete aitse (adı URL hizmeti ya da eşlenen Quota/My adı) ya da adı yoksa (eşlenemedi) dikkate alınır.
 * Aşım (D24): satırlarda (lines[].exceededCount) kaynağı belli olan aşım yalnız o parametreleri durdurur; grubun totalExceeded
 * değeri satırlarla açıklanamıyorsa (hizmet geneli ya da kaynağı belirsiz) bu hizmet durur; adı eşlenemeyen grupta aşım → durur.
 * Dönüş: { izin, sebep, donemler: { donem: { sinir, pay, kullanim, kalan, bas, son } },
 *          parametreler (günlük), donemParametreleri: { donem: { deger: {kullanilan, kalan, asim} } }, engelli: [deger], kalan, hizmetToplami }.
 */
export function hizmetDurumu(kota, { hizmet, kotaDefteri, kural, bugun }) {
  const k = kotaOku(kota);
  if (!k) return { izin: false, sebep: "Quota/My okunamadı (biçim beklenmedik)", donemler: {}, kalan: 0 };
  const adlar = new Set([hizmet, kotaAdi(kural, hizmet)].filter(Boolean));
  const bu = (x) => x.hizmet === null || adlar.has(x.hizmet);
  const engelli = new Set();
  for (const x of k.gruplar.filter((g) => g.asildi && bu(g))) {
    const satirAsim = x.parametreler.filter((p) => p.asim > 0);
    const aciklanan = satirAsim.reduce((a, p) => a + p.asim, 0);
    const toplam = Number.isFinite(x.asimToplam) ? x.asimToplam : null;
    if (x.hizmet === null || !satirAsim.length || (toplam !== null && aciklanan < toplam))
      return { izin: false, sebep: `${hizmet}: Quota/My ${x.donem} aşım bildiriyor (${x.hizmet === null ? "hizmet eşlenemedi" : satirAsim.length ? "hizmet geneli, satırlarla açıklanmıyor" : "kaynağı belirsiz"})`, donemler: {}, kalan: 0 };
    for (const p of satirAsim) engelli.add(p.deger);
  }
  // Yabancı kullanım: bu hizmetin sunucudaki bugünkü kullanımı > kota defterinin bu hizmet için bugünkü sayımı.
  const defterH = kotaDefteri.sayac.gun[hizmet] ?? 0;
  const sunucuH = Math.max(0, ...k.gruplar.filter((x) => x.donem === "daily" && x.hizmet !== null && adlar.has(x.hizmet)).map((x) => x.kullanilan));
  const sunucuAdsiz = k.gruplar.filter((x) => x.donem === "daily" && x.hizmet === null).reduce((a, x) => a + x.kullanilan, 0);
  const defterToplam = Object.entries(kotaDefteri.sayac.gun).filter(([a]) => !a.includes("|")).reduce((a, [, n]) => a + n, 0);
  if (sunucuH > defterH) return { izin: false, sebep: `${hizmet}: Quota/My bugün ${sunucuH} kullanım bildiriyor, kota defteri ${defterH} saydı (saymadığımız kullanım)`, donemler: {}, kalan: 0, yabanci: true };
  if (sunucuAdsiz > defterToplam) return { izin: false, sebep: `Quota/My bugün ${sunucuAdsiz} kullanım bildiriyor, kota defteri ${defterToplam} saydı (saymadığımız kullanım)`, donemler: {}, kalan: 0, yabanci: true };
  const donemler = {}, donemParametreleri = {};
  for (const donem of DONEMLER) {
    const ilgili = k.gruplar.filter((x) => x.donem === donem && bu(x));
    const defterAdi = DEFTER_DONEMI[donem];
    const kullanim = Math.max(defterAdi ? (kotaDefteri.sayac[defterAdi][hizmet] ?? 0) : 0, ...ilgili.filter((x) => x.hizmet !== null).map((x) => x.kullanilan));
    let sinir = ilgili.length ? Math.min(...ilgili.map((x) => x.limit)) : null;
    if (donem === "daily") sinir = Math.min(sinir ?? Infinity, kuralSiniri(kural, bugun)); // planlama sınırı (D24: 10) her zaman üst sınır
    if (sinir === null) continue; // sunucu bu dönem için bu hizmete sınır bildirmiyor
    const ilk = ilgili.find((x) => x.donemBas);
    donemler[donem] = { sinir, pay: guvenlikPayi(sinir), kullanim, kalan: sinir - guvenlikPayi(sinir) - kullanim, bas: ilk?.donemBas ?? null, son: ilk?.donemSon ?? null };
    donemParametreleri[donem] = {};
    for (const x of ilgili) for (const p of x.parametreler) donemParametreleri[donem][p.deger] = p;
  }
  const hizmetToplami = kural?.hizmetToplamSiniri !== false;
  const dar = Object.entries(donemler).sort((a, b) => a[1].kalan - b[1].kalan)[0];
  // Hizmet toplamı kapalıysa (parametre başına; D24) çalışma kalanını Diyanet bağlamaz: her yeni parametre kendi sınırına sahip.
  const kalan = hizmetToplami ? (dar ? Math.max(0, dar[1].kalan) : 0) : (donemler.daily ? Infinity : 0);
  // R1 (DateRange yer bazında aylık) Quota/My'de görünmez; kota defterimizle uygulanır (parametreIzni). Özet yalnız bunu da gösterir.
  const ekAylik = hizmet === DATERANGE && !donemler.monthly && Number.isFinite(kural?.dateRangeYerAylik) ? `, monthly ${kural.dateRangeYerAylik} (defter)` : "";
  return { izin: true, donemler, parametreler: donemParametreleri.daily ?? {}, donemParametreleri, engelli: [...engelli], kalan, hizmetToplami,
    sebep: `${hizmet}: ${hizmetToplami ? `en dar dönem ${dar[0]} (sınır ${dar[1].sinir}, kullanım ${dar[1].kullanim}, kalan ${dar[1].kalan}; hizmet toplamı geçici tedbir)` : `parametre başına sınır ${Object.entries(donemler).map(([d, v]) => `${d} ${v.sinir}`).join(", ")}`}${ekAylik}${engelli.size ? `; aşımdaki parametreler: ${[...engelli].join(", ")}` : ""}` };
}

/**
 * Bir parametre isteği gönderilebilir mi? (istek + olası 1 tekrar = azami)
 *  - Hizmet toplamı (geçici tedbir; kural.hizmetToplamSiniri): her dönemde kullanım + bu çalışma + azami ≤ sınır − pay
 *  - Parametre (R2, D24): HER dönemde (günlük/haftalık/aylık/yıllık) max(defter, Quota/My satırı) + azami ≤ sınır − pay;
 *    hizmet toplamı kapalıyken de uygulanır. Satırı aşım bildiren parametre istenmez (yalnız o parametre).
 *  - R1: DateRange yer bazında aylık: kullanım + azami ≤ 10 − pay
 * calisma: bu çalışmada şimdiye kadar { hizmet: n, "hizmet|parametre": n }.
 */
export function parametreIzni({ durum, hizmet, parametre, kotaDefteri, calisma = {}, kural, azami = 2 }) {
  if (!durum?.izin) return { izin: false, sebep: durum?.sebep ?? "kota durumu yok", hizmetDoldu: true };
  const p = String(parametre), ch = calisma[hizmet] ?? 0, cc = calisma[ciftAnahtari(hizmet, p)] ?? 0;
  if (durum.hizmetToplami !== false)
    for (const [donem, d] of Object.entries(durum.donemler))
      if (d.kullanim + ch + azami > d.sinir - d.pay) return { izin: false, sebep: `${hizmet} ${donem}: ${d.kullanim + ch}/${d.sinir}`, hizmetDoldu: true };
  if ((durum.engelli ?? []).includes(p)) return { izin: false, sebep: `${hizmet} parametre ${p}: Quota/My aşım bildiriyor` };
  for (const [donem, d] of Object.entries(durum.donemler)) {
    const api = durum.donemParametreleri?.[donem]?.[p] ?? (donem === "daily" ? durum.parametreler?.[p] : undefined);
    if (api?.asim > 0) return { izin: false, sebep: `${hizmet} parametre ${p} ${donem}: Quota/My aşım bildiriyor (${api.asim})` };
    const defterAdi = DEFTER_DONEMI[donem];
    const kul = Math.max(defterAdi ? (kotaDefteri.sayac[defterAdi][ciftAnahtari(hizmet, p)] ?? 0) : 0, api?.kullanilan ?? 0) + cc;
    if (kul + azami > d.sinir - d.pay) return { izin: false, sebep: `${hizmet} parametre ${p} ${donem === "daily" ? "günlük" : donem}: ${kul}/${d.sinir}` };
  }
  if (hizmet === DATERANGE) {
    const s = kural.dateRangeYerAylik, ca = (kotaDefteri.sayac.ay[ciftAnahtari(hizmet, p)] ?? 0) + cc;
    if (ca + azami > s - guvenlikPayi(s)) return { izin: false, sebep: `DateRange yer ${p} bu ay: ${ca}/${s}` };
  }
  return { izin: true };
}

/** Eşleme/test araçları (tek hizmet): en kısıtlayıcı grup kalanı (pay öncesi). Okunamadı/boş → null, aşım → 0. */
export function enAzKalan(kota) {
  const k = kotaOku(kota);
  if (!k) return null;
  if (k.gruplar.some((x) => x.asildi)) return 0;
  return k.gruplar.length ? Math.max(0, Math.min(...k.gruplar.map((x) => x.limit - x.kullanilan))) : null;
}
/**
 * Eşleme/test araçları: güvenli kalan (pay sonrası). Okunamadı/aşım → 0. Liste boşsa sunucu sınır bildirmiyor: araç
 * `bosSinir` (resmî kural sınırı) verirse o kullanılır, vermezse 0 (boş liste "sınırsız" sayılmaz).
 */
export function izinVerilen(kota, { pay, bosSinir } = {}) {
  const k = kotaOku(kota);
  if (!k || k.gruplar.some((x) => x.asildi)) return BILINMIYOR_GUVENLI_ISTEK;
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
