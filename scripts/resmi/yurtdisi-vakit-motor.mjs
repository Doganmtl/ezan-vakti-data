// Faz 1C: yurt dışı 365 günlük ofsetli (o) yıllık vakit motoru. Saf ve çevrimdışı: ağ isteği yok; dosya okuması yalnız
// açıkça çağrılan katalog/durum okuyucularında. Ağ, kota ve defter işleri CLI'dadır (scripts/yurtdisi-vakit-cek.mjs).
//
// Kurallar:
//  - Hedefler (Faz 1C.2, fail-closed): docs/v1/yurtdisi/sehirler/*.json içindeki tekil vakitIlceId kayıtlarından YALNIZ
//    docs/v1/yurtdisi/resmi/meta.json `capalar` listesinde geçerli lat/lon ve IANA tz bilgisiyle çapalanmış olanlar
//    (Diyanet cityId = resmiId). Konumu/tz'si olmayan kayıt çekilmez (ofset düzeltmesi yapılamaz).
//  - Öncelik (deterministik): resmî kullanıcı kataloğunda (docs/v1/yurtdisi/resmi/sehirler/*.json) çapa olarak aktif kullanılanlar
//    önce; sonra hizmet ettiği yerleşim sayısı (çok → az), hizmet ettiği nüfus, ülkenin resmî yerleşim sayısı, en son vakitIlceId.
//  - Tazelik: geçerli sözleşme 2 dosyasının son günü bugun + YENILEME_ONCESI_GUN (130) ötesindeyse atlanır; dosyası yok, eski ya da
//    geçersizse aday olur.
//  - DateRange yanıtı fail-closed doğrulanır: tam 365 gün, kesintisiz, 6 vakit sıralı, ISO tarih kısmı gün tarihiyle aynı.
//  - Ofset/DST (Faz 1C.2, scripts/resmi/yurtdisi-ofset.mjs): `o` Diyanet'in ISO alanından ALINMAZ. Günün fiilî taban ofseti güneş
//    öğlesinden çıkarılır, vakitler şehrin IANA tz ofsetine kaydırılır ve `o` = IANA ofseti yazılır (DST sıçraması yalnız 30/60 dk).
//    Sapma/taban/gece yarısı kapılarından biri ihlal edilirse → dosya üretilmez. kaynak.ofset düzeltme izini taşır.
//  - Yayın dosyası sözleşme 2, kaynak.tur "resmi-yillik", uc "DateRange"; surum = sha256(kanonik metin, o dahil).
//  - Karantina/geri çekilme (D24 kademeli çekim): reddedilen hedef vakit-meta.json `karantina` listesine yazılır ve
//    sonrakiDeneme gününe kadar aday olmaz (doğrulama redleri 30/90/180 gün, geçici HTTP redleri 7 gün). Başarılı çekim kaydı
//    siler. Böylece kalıcı red, aylık 10'luk DateRange hakkını ve çalışma başı 100'lük dilimi tüketmez; her şey taze ya da
//    karantinadaysa aday 0 → giriş/Quota/DateRange isteği yok.
import crypto from "node:crypto";
import { vakitAdresleri } from "./capa-gecis.mjs";
import fs from "node:fs/promises";
import path from "node:path";
import { gunEkle, isoTarih, gunlerDogrula } from "../v1-dogrulama.mjs";
import { SOZLESME, sirali as yolASirali, surumHesapla, gunlerKesintisiz, sozlesme2Dogrula, gecisTuru, zamanDogrula } from "./sozlesme2.mjs";
import { YIL_GUN, YENILEME_ONCESI_GUN, aralikDogrula } from "./yillik.mjs";
import { vakitDonustur } from "./awqat-adaptor.mjs";
import { ofsetDuzelt, ofsetlerIanaIle, hamOfsetlerDogrula, tzGecerli } from "./yurtdisi-ofset.mjs";
import { taniUret, taniDogrula } from "./yurtdisi-tani.mjs";
export { taniUret, taniDogrula };

export { YENILEME_ONCESI_GUN, YIL_GUN };
export const VAKIT_META_SURUM = 1;
/**
 * DateRange başlangıcı İstanbul gününden bir gün önce: hedeflerin çoğu İstanbul'un batısında (ABD −10 saate kadar). İstanbul'da
 * yeni gün başladığında yerel takvimde hâlâ dün olan şehirler için o günün vakitleri dosyada bulunur. Aralık yine 365 gündür.
 */
export const BASLANGIC_KAYMASI_GUN = -1;

const okuJson = async (f) => JSON.parse(await fs.readFile(f, "utf8"));
const sayisal = (a) => a.filter((f) => /^[0-9]+\.json$/.test(f)).sort((x, y) => parseInt(x) - parseInt(y));

/**
 * resmi/meta.json `capalar` → Map(vakitIlceId → { lat, lon, tz }). Yalnız sonlu lat/lon ve geçerli IANA tz'li kayıtlar.
 * Aynı vakitIlceId iki kez → hata. Saf (yayin-dogrula da kullanır).
 */
export function capaKonumlari(resmiMeta) {
  if (!Array.isArray(resmiMeta?.capalar)) throw Error("resmi/meta.json capalar listesi yok");
  const m = new Map(), gorulen = new Set();
  for (const c of resmiMeta.capalar) {
    const id = c?.vakitIlceId;
    if (!Number.isSafeInteger(id) || id <= 0) continue;
    if (gorulen.has(id)) throw Error(`çapa listesinde tekrarlanan vakitIlceId: ${id}`);
    gorulen.add(id);
    if (Number.isFinite(c.lat) && Math.abs(c.lat) <= 90 && Number.isFinite(c.lon) && Math.abs(c.lon) <= 180 && tzGecerli(c.tz))
      m.set(id, { lat: c.lat, lon: c.lon, tz: c.tz });
  }
  return m;
}

/** Yayın kapısı: dosyanın her günündeki `o`, hedefin IANA tz ofsetine eşit olmalı. */
export const dosyaOfsetDogrula = (dosya, tz) =>
  dosya.kaynak?.ofset?.sagiama?.aday === "ham" ? hamOfsetlerDogrula(dosya.gunler, tz, isoTarih, dosya.kaynak.ofset) : ofsetlerIanaIle(dosya.gunler, tz, isoTarih);

/**
 * Yerel katalogdan hedef listesi. Dönüş: [{ vakitIlceId, ad, adYerel, countryId, iso2, eyaletId, lat, lon, tz, aktif, yerlesim, nufus, ulkeYerlesim }]
 * Tekil olmayan vakitIlceId → hata (katalog bozuk; fail-closed). resmi/meta.json yoksa → hata. Çapası (lat/lon/tz) olmayan kayıt
 * hedef değildir; dönen dizinin `kapsamDisi` özelliği bu kayıtların sayısını taşır.
 */
export async function hedefleriOku(katalogDizini) {
  const konumlar = capaKonumlari(await okuJson(path.join(katalogDizini, "resmi", "meta.json")));
  const ulkeler = await okuJson(path.join(katalogDizini, "ulkeler.json"));
  if (!Array.isArray(ulkeler) || !ulkeler.length) throw Error("ulkeler.json okunamadı");
  const hedefler = [], gorulen = new Set();
  let kapsamDisi = 0;
  for (const u of ulkeler) {
    if (!Number.isSafeInteger(u?.id) || u.id === 2) throw Error("geçersiz ülke kaydı ya da Türkiye");
    let eyaletler;
    try { eyaletler = await okuJson(path.join(katalogDizini, "eyaletler", `${u.id}.json`)); } catch { continue; }
    for (const e of eyaletler) {
      let sehirler;
      try { sehirler = await okuJson(path.join(katalogDizini, "sehirler", `${e.id}.json`)); } catch { continue; }
      for (const s of sehirler) {
        const id = s?.vakitIlceId;
        if (!Number.isSafeInteger(id) || id <= 0) throw Error(`geçersiz vakitIlceId (eyalet ${e.id})`);
        if (gorulen.has(id)) throw Error(`tekrarlanan vakitIlceId: ${id}`);
        gorulen.add(id);
        const k = konumlar.get(id);
        if (!k) { kapsamDisi++; continue; }
        hedefler.push({ vakitIlceId: id, ad: s.ad, adYerel: s.adYerel ?? s.ad, countryId: u.id, iso2: u.iso2 ?? null, eyaletId: e.id,
          lat: k.lat, lon: k.lon, tz: k.tz, aktif: false, yerlesim: 0, nufus: 0, ulkeYerlesim: 0 });
      }
    }
  }
  // Resmî kullanıcı kataloğu (çapalar): yoksa öncelik yalnız ülke/ID sırasına düşer.
  const hizmet = new Map(), ulkeYerlesim = new Map();
  let resmiDosyalar = [];
  try { resmiDosyalar = sayisal(await fs.readdir(path.join(katalogDizini, "resmi", "sehirler"))); } catch { /* resmi katalog yok */ }
  for (const f of resmiDosyalar) {
    const liste = await okuJson(path.join(katalogDizini, "resmi", "sehirler", f));
    ulkeYerlesim.set(parseInt(f), Array.isArray(liste) ? liste.length : 0);
    for (const x of Array.isArray(liste) ? liste : []) {
      if (!Number.isSafeInteger(x?.vakitIlceId)) continue;
      const h = hizmet.get(x.vakitIlceId) ?? { yerlesim: 0, nufus: 0 };
      h.yerlesim++; h.nufus += Number.isFinite(x.nufus) ? x.nufus : 0;
      hizmet.set(x.vakitIlceId, h);
    }
  }
  for (const h of hedefler) {
    const x = hizmet.get(h.vakitIlceId);
    if (x) Object.assign(h, { aktif: true, yerlesim: x.yerlesim, nufus: x.nufus });
    h.ulkeYerlesim = ulkeYerlesim.get(h.countryId) ?? 0;
  }
  return Object.assign(hedefleriSirala(hedefler), { kapsamDisi });
}

/** Deterministik öncelik: aktif çapa → yerleşim ↓ → nüfus ↓ → ülke büyüklüğü ↓ → vakitIlceId ↑. */
export function hedefleriSirala(hedefler) {
  return [...hedefler].sort((a, b) => (Number(b.aktif) - Number(a.aktif)) || (b.yerlesim - a.yerlesim) || (b.nufus - a.nufus)
    || (b.ulkeYerlesim - a.ulkeYerlesim) || (a.vakitIlceId - b.vakitIlceId));
}

/** --ulke süzgeci: countryId (sayı) ya da iso2 (büyük/küçük harf duyarsız). */
export function ulkeSuz(hedefler, ulke) {
  if (ulke === undefined || ulke === null || ulke === "") return hedefler;
  const s = String(ulke).trim();
  const sonuc = /^\d+$/.test(s) ? hedefler.filter((h) => h.countryId === Number(s)) : hedefler.filter((h) => String(h.iso2 ?? "").toUpperCase() === s.toUpperCase());
  if (!sonuc.length) throw Error(`--ulke ${s}: katalogda hedef yok`);
  return sonuc;
}

/**
 * Mevcut yayın dosyasının durumu: { durum: "yok"|"gecersiz"|"eski"|"taze", dosya?, son?, sebep? }.
 * tz verilirse her günün `o` değeri IANA ofsetiyle karşılaştırılır; uymayan (ör. Faz 1C pilotundaki o=180) dosya geçersizdir.
 */
export function dosyaDurumu(dosya, { bugun, simdi, tz, sagiamaGerekli = false }) {
  if (dosya === null || dosya === undefined) return { durum: "yok" };
  try {
    sozlesme2Dogrula(dosya, { simdi, ofsetZorunlu: true });
    if (dosya.kaynak.tur !== "resmi-yillik") throw Error("resmi-yillik değil");
    if (tz !== undefined) dosyaOfsetDogrula(dosya, tz);
  } catch (e) { return { durum: "gecersiz", sebep: e.message }; }
  const son = dosya.gecerlilik.son;
  // D30: her güne aynı ±kaydırma yazılmış (tek ve sıfır olmayan kaydırma anahtarı) ve site sağlaması kaydı olmayan dosya taze sayılmaz; sağlamayla yeniden üretilmek üzere aday olur (yayında kalır).
  if (sagiamaGerekli && !dosya.kaynak.ofset?.sagiama) {
    const k = Object.keys(dosya.kaynak.ofset?.kaydirma ?? {});
    if (k.length === 1 && k[0] !== "0") return { durum: "eski", dosya, son, sebep: "sabit kaydırma: site sağlaması gerekli" };
  }
  return { durum: son > gunEkle(bugun, YENILEME_ONCESI_GUN) ? "taze" : "eski", dosya, son };
}

/** Hedef dosyalarını okur (yoksa null; JSON bozuksa "gecersiz"). Dönüş: Map(vakitIlceId → durum). */
/** Taşıma kaydı (varsa): ciktiDizini/resmi/tasima.json. Yok/okunamıyorsa anlam adresi yok sayılır (eski davranış). */
export async function tasimaOku(ciktiDizini) {
  try { return await okuJson(path.join(ciktiDizini, "resmi", "tasima.json")); } catch { return null; }
}
/** Bir kimliğin vakit dosyasının YAZILACAK/OKUNACAK yolu (yayın hattı adresi; anlamı değişen kimlik → vakitler-anlam). Tek kural: capa-gecis.vakitAdresleri. */
export function vakitDosyaYolu(ciktiDizini, tasima, vakitIlceId, { yaGecisli = false } = {}) {
  const adres = vakitAdresleri(tasima, vakitIlceId, { yaGecisli }).yaz; // "yurtdisi/…" docs/v1 köküne göre; Yol A günü içeren dosya yalnız vakitler-ya (veya anlam adresi)
  return path.join(ciktiDizini, adres.replace(/^yurtdisi\//, ""));
}
export async function durumlariOku(ciktiDizini, hedefler, { bugun, simdi, tasima, sagiamaGerekli = false }) {
  const m = new Map();
  if (tasima === undefined) tasima = await tasimaOku(ciktiDizini);
  for (const h of hedefler) {
    let d = null, bozuk = false;
    // Okuma sırası vakitAdresleri'ndedir: anlamsız kimlik için önce vakitler-ya (Yol A serisi), yoksa vakitler; anlamlı kimlik için yalnız anlam adresi.
    const _a = vakitAdresleri(tasima, h.vakitIlceId); // sunucu anlamlı kimlikte en yeni anlam adresini okur (istemci konumuna göre değil)
    for (const adres of _a.anlamli ? [_a.yaz] : _a.okuSirasi) {
      try { d = await okuJson(path.join(ciktiDizini, adres.replace(/^yurtdisi\//, ""))); bozuk = false; break; }
      catch (e) { bozuk = e.code !== "ENOENT"; if (bozuk) break; }
    }
    m.set(h.vakitIlceId, bozuk ? { durum: "gecersiz", sebep: "okunamadı" } : dosyaDurumu(d, { bugun, simdi, tz: h.tz, sagiamaGerekli }));
  }
  return m;
}

/** Karantina: doğrulama redlerinin geri çekilme basamakları (gün; deneme 1, 2, 3+) ve geçici HTTP redinin süresi. */
export const KARANTINA_DOGRULAMA_GUN = Object.freeze([30, 90, 180]);
export const KARANTINA_HTTP_GUN = 7;
/** Karantina kayıt kodları: ofset kapıları (yurtdisi-ofset.mjs), genel doğrulama (sıra, gün sayısı, ISO) ve geçici HTTP. */
export const KARANTINA_KODLARI = Object.freeze(["GECE_YARISI", "SAPMA", "TABAN", "IANA", "KONUM", "TARIH", "SAAT", "TZ", "DOGRULAMA", "HTTP", "SAGLAMA", "SITE"]);
/** D30: SAGLAMA = hiçbir API adayı Diyanet sitesiyle eşleşmedi; SITE = site okunamadı (sağlanamayan dosya bekler, API isteği atılmaz). */
export const KARANTINA_SITE_GUN = 1;
const GUN_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Red hatası → karantina kodu. tur "http": DateRange isteği başarısız (durdurmayan); "dogrulama": yanıt reddedildi. */
export function redKodu(hata, tur) {
  if (tur === "http") return "HTTP";
  const k = hata?.kod;
  return KARANTINA_KODLARI.includes(k) && k !== "HTTP" ? k : "DOGRULAMA";
}

/** Bir sonraki denemeye kadar beklenecek gün: HTTP → 7; doğrulama → deneme 1: 30, 2: 90, 3+: 180. */
export function geriCekilmeGun(kod, deneme) {
  if (kod === "HTTP") return KARANTINA_HTTP_GUN;
  if (kod === "SITE") return KARANTINA_SITE_GUN;
  return KARANTINA_DOGRULAMA_GUN[Math.min(Math.max(deneme, 1), KARANTINA_DOGRULAMA_GUN.length) - 1];
}

/** Yeni red sonrası karantina kaydı (önceki kayıt varsa deneme artar, ilkRed korunur). Saf. */
export function karantinayaAl(onceki, { id, kod, bugun, tani = null, girdi = null }) {
  if (!GUN_RE.test(bugun)) throw Error(`karantina: geçersiz gün ${bugun}`);
  const deneme = (onceki?.deneme ?? 0) + 1;
  const kayit = { id, kod, ilkRed: onceki?.ilkRed ?? bugun, sonRed: bugun, deneme, sonrakiDeneme: gunEkle(bugun, geriCekilmeGun(kod, deneme)) };
  // O5: ret anındaki girdi parmak izi (isteğe bağlı; yoksa kayıt eski davranışla yeniden denenir).
  if (typeof girdi === "string" && /^[0-9a-f]{16}$/.test(girdi)) kayit.girdi = girdi;
  // Katman 0 tanısı isteğe bağlıdır; geçersizse kayda EKLENMEZ (karantina kaydı/süreleri tanıdan etkilenmez). Eski tanı taşınmaz.
  if (tani !== null && tani !== undefined) { try { kayit.tani = taniDogrula(tani); } catch { /* tanı düşer, karantina korunur */ } }
  return kayit;
}

/** Kayıt bugün hâlâ geçerli mi (bugun < sonrakiDeneme). */
export const karantinaAktif = (k, bugun) => !!k && bugun < k.sonrakiDeneme;

/** Karantina listesi → Map(id → kayıt). Biçim fail-closed doğrulanır (bozuk liste → hata; istek gönderilmez). */
export function karantinaHaritasi(liste = []) {
  karantinaDogrula(liste);
  return new Map(liste.map((k) => [k.id, k]));
}

/** Karantina listesi doğrulayıcısı: tekil id, bilinen kod, YYYY-MM-DD günler, ilkRed ≤ sonRed < sonrakiDeneme, deneme ≥ 1. */
export function karantinaDogrula(liste) {
  if (!Array.isArray(liste)) throw Error("vakit-meta.karantina liste değil");
  const gorulen = new Set();
  for (const k of liste) {
    if (!Number.isSafeInteger(k?.id) || k.id <= 0) throw Error("vakit-meta.karantina: geçersiz id");
    if (gorulen.has(k.id)) throw Error(`vakit-meta.karantina: tekrarlanan id ${k.id}`);
    gorulen.add(k.id);
    if (!KARANTINA_KODLARI.includes(k.kod)) throw Error(`vakit-meta.karantina: bilinmeyen kod ${k.kod} (${k.id})`);
    for (const a of ["ilkRed", "sonRed", "sonrakiDeneme"]) if (!GUN_RE.test(k[a] ?? "")) throw Error(`vakit-meta.karantina.${a} (${k.id})`);
    if (!Number.isSafeInteger(k.deneme) || k.deneme < 1) throw Error(`vakit-meta.karantina.deneme (${k.id})`);
    if (!(k.ilkRed <= k.sonRed && k.sonRed < k.sonrakiDeneme)) throw Error(`vakit-meta.karantina günleri tutarsız (${k.id})`);
    if (k.girdi !== undefined && !/^[0-9a-f]{16}$/.test(k.girdi)) throw Error(`vakit-meta.karantina.girdi (${k.id})`);
    if (k.tani !== undefined) { try { taniDogrula(k.tani); } catch (e) { throw Error(`vakit-meta.karantina.${e.message} (${k.id})`); } }
  }
  return liste;
}

/**
 * Aday listesi (öncelik sırası korunur): taze olmayan ve aktif karantinada (bugun < sonrakiDeneme) olmayan her hedef.
 * karantina: Map(id → kayıt) ya da kayıt dizisi; verilmezse karantina yok sayılır.
 * ornekleme (O5, Dogan onaylı B politikası; yalnız verilirse): vadesi gelmiş karantina kaydı, ret anındaki girdi parmak iziyle AYNI girdideyse ve sınıf politikası
 * "her-zaman" değilse yalnız 7 günlük dönemde kontrollü örnekleme ile aday olur (sınıf başına en çok ORNEKLEME_BOYUT kayıt, deterministik sıra). Girdi değiştiyse
 * (kapı/çapa/katalog/Yol A/tanı), parmak izi yoksa ya da politika "her-zaman" ise normal vade kuralı aynen geçerlidir. Hiçbir doğrulama/eşik gevşemez.
 * ornekleme: { politika(kayit) → yenidenDeneme dizgesi, girdi(kayit, hedef) → parmak izi, boyut? }
 */
export const ORNEKLEME_GUN = 7, ORNEKLEME_BOYUT = 5, KAPI_SURUMU = "1";
export function adaylariSec(hedefler, durumlar, karantina = new Map(), bugun = null, ornekleme = null) {
  const km = karantina instanceof Map ? karantina : karantinaHaritasi(karantina);
  if (km.size && !GUN_RE.test(bugun ?? "")) throw Error("adaylariSec: karantina için bugun zorunlu");
  // Erken yeniden değerlendirme: yalnız girdisi sınıfın tetikleyicisine bağlı kayıtlar (ornekleme.erken; ör. Yol A şalteri açıldı) vadesini
  // beklemeden aday olur. Başka sınıf, süre ya da kota kuralı değişmez; aday sayısı yine çalışma başına istek sınırlarıyla (D16/D24) kısıtlanır.
  const erkenMi = (k, h) => !!ornekleme?.erken && karantinaAktif(k, bugun) && ornekleme.erken(k, h) === true;
  const adaylar = hedefler.filter((h) => { const k = km.get(h.vakitIlceId); return durumlar.get(h.vakitIlceId)?.durum !== "taze" && (!karantinaAktif(k, bugun) || erkenMi(k, h)); });
  if (!ornekleme || !km.size) return adaylar;
  const donem = Math.floor(Date.UTC(...bugun.split("-").map((x, i) => (i === 1 ? Number(x) - 1 : Number(x)))) / 86_400_000 / ORNEKLEME_GUN);
  const bekleyen = new Map(); // sınıf politikası → aynı girdili vadesi gelmiş kayıtlar
  const atla = new Set();
  for (const h of adaylar) {
    const k = km.get(h.vakitIlceId);
    if (!k || !k.girdi || erkenMi(k, h)) continue;
    const pol = ornekleme.politika(k);
    if (pol === "her-zaman" || ornekleme.girdi(k, h) !== k.girdi) continue;
    const grup = bekleyen.get(pol) ?? []; grup.push(h.vakitIlceId); bekleyen.set(pol, grup);
  }
  for (const ids of bekleyen.values()) {
    const sirali = [...ids].sort((x, y) => { const f = (i) => crypto.createHash("sha256").update(`${donem}|${i}`).digest("hex"); return f(x) < f(y) ? -1 : f(x) > f(y) ? 1 : x - y; });
    for (const id of sirali.slice(ornekleme.boyut ?? ORNEKLEME_BOYUT)) atla.add(id);
  }
  return adaylar.filter((h) => !atla.has(h.vakitIlceId));
}

/** O5 girdi parmak izi: aynı id/kod/tanı/kapı sürümü/Yol A durumu/katalog imzası/konum+tz ise ret girdisi aynıdır. */
export function girdiParmakIzi({ id, kod, tani = null, kapiSurumu = KAPI_SURUMU, yolAAcik = false, katalogImza = "", lat = null, lon = null, tz = null }) {
  return crypto.createHash("sha256").update(JSON.stringify([id, kod, tani, kapiSurumu, !!yolAAcik, katalogImza, lat, lon, tz])).digest("hex").slice(0, 16);
}

/** DateRange gövdesi (365 gün; başlangıç İstanbul günü + BASLANGIC_KAYMASI_GUN). */
export function aralikIstegi(resmiId, bugun, gun = YIL_GUN) {
  const ilk = gunEkle(bugun, BASLANGIC_KAYMASI_GUN), son = gunEkle(ilk, gun - 1);
  return { cityId: resmiId, startDate: `${ilk}T00:00:00`, endDate: `${son}T00:00:00`, ilk, son };
}

/**
 * Ham DateRange yanıtı → doğrulanmış, ofset/DST düzeltilmiş {t, v, h?, o} günleri. Fail-closed: herhangi bir gün bozuksa hata.
 * sozlesme.vakit.ofsetIso (gregorianDateLongIso8601) yalnız biçim ve tarih denetimi içindir (tarih kısmı gregorianDateShort ile
 * aynı olmalı); Awqat'ta bu ofset İstanbul'unkidir ve KULLANILMAZ. `o` ve kaydırma konumdan (lat/lon/tz) hesaplanır.
 * Dönüş: gün listesi; dizinin `ofsetIzi` özelliği kaynak.ofset için düzeltme özetini taşır.
 */
export function aralikAyristir(ham, sozlesme, { ilk, son, resmiId, konum }) {
  const g = aralikGunleri(ham, sozlesme, { ilk, son, resmiId });
  const { gunler: duzeltilmis, iz } = ofsetDuzelt(g, konum, isoTarih);
  gunlerKesintisiz(duzeltilmis, { ofsetZorunlu: true });
  return Object.assign(duzeltilmis, { ofsetIzi: iz });
}

/** Ham DateRange yanıtı → doğrulanmış, ofset UYGULANMAMIŞ gün listesi (Diyanet'in verdiği saatler). */
function aralikGunleri(ham, sozlesme, { ilk, son, resmiId }) {
  if (!Array.isArray(ham)) throw Error("DateRange yanıtı liste değil");
  if (ham.length !== YIL_GUN) throw Error(`DateRange yanıtı ${YIL_GUN} gün değil (${ham.length})`);
  const isoAlani = sozlesme.vakit.ofsetIso ?? "gregorianDateLongIso8601";
  const gunler = ham.map((x) => {
    const { o: _isoOfset, ...g } = vakitDonustur(x, sozlesme, { ofsetEkle: true }); // ISO biçimi doğrulanır, ofseti atılır
    const isoGun = String(x?.[isoAlani] ?? "").slice(0, 10);
    if (isoGun !== isoTarih(g.t)) throw Error(`${g.t}: ISO tarih (${isoGun ? "var" : "yok"}) gün tarihiyle uyuşmuyor`);
    return g;
  });
  gunlerKesintisiz(gunler);
  aralikDogrula(gunler, { ilk, son, resmiId, yanitKimlikleri: ham.map((x) => x?.cityId ?? x?.placeId) });
  gunler.sort((a, b) => (isoTarih(a.t) < isoTarih(b.t) ? -1 : 1));
  return gunler;
}

/**
 * D30: site sağlaması için iki API-kaynaklı aday. "donusum": yaz saati/ofset dönüşümü uygulanmış (bugünkü davranış); "ham": Diyanet'in verdiği
 * saatler değiştirilmeden (o = verinin fiilî ofseti). Biri üretilemezse (kapı reddi) yalnız diğeri döner; ikisi de reddedilirse donusum hatası fırlatılır.
 */
export function aralikAdaylari(ham, sozlesme, { ilk, son, resmiId, konum }) {
  const g = aralikGunleri(ham, sozlesme, { ilk, son, resmiId });
  const uret = (hamAday) => { const { gunler: d, iz } = ofsetDuzelt(g, konum, isoTarih, { ham: hamAday }); gunlerKesintisiz(d, { ofsetZorunlu: true }); return Object.assign(d, { ofsetIzi: iz }); };
  let donusum = null, hamAday = null, hata = null;
  try { donusum = uret(false); } catch (e) { hata = e; }
  try { hamAday = uret(true); } catch (e) { hata ??= e; }
  if (!donusum && !hamAday) throw hata;
  const ayni = donusum && hamAday && donusum.every((d, i) => d.v.join() === hamAday[i].v.join() && d.o === hamAday[i].o);
  return { donusum, ham: ayni ? null : hamAday };
}

/**
 * Sözleşme 2 yayın dosyası (ofsetli). İçerik ve aralık eskisiyle aynıysa eski dosya korunur, yalnız doğrulama ilerler
 * (sahte güncellik yok). Üretilen dosya sozlesme2Dogrula (ofset zorunlu) + gecisTuru + gunlerDogrula(bugun, 14) geçmelidir.
 */
export function yayinDosyasiUret({ resmiId, gunler, alindi, calisma, eski = null, bugun, ofsetIzi = gunler.ofsetIzi ?? null }) {
  zamanDogrula(alindi, alindi, "alindi");
  const k = gunlerKesintisiz(gunler, { ofsetZorunlu: true });
  const temiz = gunler.map((g) => (g.h ? { t: g.t, v: [...g.v], h: g.h, o: g.o } : { t: g.t, v: [...g.v], o: g.o }));
  const surum = surumHesapla(temiz);
  let dosya;
  if (eski?.sozlesme === SOZLESME && eski.surum === surum && eski.gecerlilik?.ilk === k.ilk && eski.gecerlilik?.son === k.son)
    dosya = { ...eski, dogrulama: { zaman: alindi, uc: "DateRange", ilk: k.ilk, son: k.son, gun: k.gun, sonuc: "esit", calisma } };
  else
    dosya = { guncelleme: alindi, gunler: temiz, sozlesme: SOZLESME,
      kaynak: { tur: "resmi-yillik", uc: "DateRange", alindi, resmiId, calisma, ...(ofsetIzi ? { ofset: ofsetIzi } : {}) },
      gecerlilik: { ilk: k.ilk, son: k.son }, duzeltmeler: [], dogrulama: null, surum };
  sozlesme2Dogrula(dosya, { simdi: alindi, ofsetZorunlu: true });
  const tur = gecisTuru(eski?.sozlesme === SOZLESME ? eski : null, dosya);
  gunlerDogrula(dosya.gunler, bugun, 14, { siraliFn: yolASirali }); // Yol A günü varsa dosya vakitler-ya'ya gider; sirali, şalter kapalıyken kesin artan sırayı şart koşar
  return { dosya, tur };
}

/**
 * vakit-meta.json (özet). durumlar: çalışma SONRASI durum haritası.
 * { surum, sozlesme, guncelleme, gun, toplamHedef, hazir, taze, karantinaSayisi, bekleyen, enErkenBitis, sonVakitGuncelleme,
 *   hataSayisi, sonCalisma, karantina }
 *   Kesişimsiz bölüm (gun'e göre): toplamHedef = taze + karantinaSayisi + bekleyen.
 *     taze: yenilemesi gelmemiş geçerli dosya; karantinaSayisi: taze OLMAYAN ve aktif karantinadaki hedef (eski dosyası yayında
 *     kalabilir); bekleyen: taze olmayan, karantinada olmayan (sonraki çalışmada aday) hedef.
 *   hazir (bölümden bağımsız): geçerli dosyası olan hedef (taze + eski); hazir ≥ taze.
 *   karantina: kayıt listesi (id ↑; süresi dolmuş kayıtlar deneme sayısı için korunur, başarılı çekimde silinir).
 *   enErkenBitis: hazır dosyaların en erken gecerlilik.son değeri; sonVakitGuncelleme: hazır dosyaların en yeni guncelleme damgası.
 */
export function vakitMetaUret({ hedefler, durumlar, simdi, gun, karantina = [], hataSayisi = 0, sonCalisma = null }) {
  if (!GUN_RE.test(gun ?? "")) throw Error("vakitMetaUret: gun zorunlu (YYYY-MM-DD)");
  const liste = [...(karantina instanceof Map ? karantina.values() : karantina)].sort((a, b) => a.id - b.id);
  const km = karantinaHaritasi(liste);
  let hazir = 0, taze = 0, karantinaSayisi = 0, enErkenBitis = null, sonVakit = null;
  for (const h of hedefler) {
    const d = durumlar.get(h.vakitIlceId);
    if (d?.durum !== "taze" && karantinaAktif(km.get(h.vakitIlceId), gun)) karantinaSayisi++;
    if (!d || !d.dosya) continue;
    hazir++;
    if (d.durum === "taze") taze++;
    if (enErkenBitis === null || d.son < enErkenBitis) enErkenBitis = d.son;
    if (sonVakit === null || Date.parse(d.dosya.guncelleme) > Date.parse(sonVakit)) sonVakit = d.dosya.guncelleme;
  }
  return { surum: VAKIT_META_SURUM, sozlesme: SOZLESME, guncelleme: simdi, gun, toplamHedef: hedefler.length, hazir, taze,
    karantinaSayisi, bekleyen: hedefler.length - taze - karantinaSayisi, enErkenBitis, sonVakitGuncelleme: sonVakit, hataSayisi,
    sonCalisma, karantina: liste };
}

/**
 * vakit-meta.json doğrulayıcısı (yayın ve test için). karantina/karantinaSayisi/gun eklemeli alanlardır: karantina öncesi
 * biçimde (alanlar yok) karantinaSayisi 0 sayılır. Bölüm kesişimsizdir: toplamHedef = taze + karantinaSayisi + bekleyen.
 */
export function vakitMetaDogrula(m) {
  if (m?.surum !== VAKIT_META_SURUM || m.sozlesme !== SOZLESME) throw Error("vakit-meta sürümü");
  zamanDogrula(m.guncelleme, null, "vakit-meta.guncelleme");
  for (const k of ["toplamHedef", "hazir", "taze", "bekleyen", "hataSayisi"]) if (!Number.isSafeInteger(m[k]) || m[k] < 0) throw Error(`vakit-meta.${k}`);
  const yeniBicim = m.karantina !== undefined || m.karantinaSayisi !== undefined || m.gun !== undefined;
  if (yeniBicim) {
    if (!GUN_RE.test(m.gun ?? "")) throw Error("vakit-meta.gun");
    karantinaDogrula(m.karantina);
    if (!Number.isSafeInteger(m.karantinaSayisi) || m.karantinaSayisi < 0) throw Error("vakit-meta.karantinaSayisi");
    if (m.karantinaSayisi > m.karantina.filter((k) => karantinaAktif(k, m.gun)).length) throw Error("vakit-meta.karantinaSayisi aktif kayıt sayısını aşıyor");
    for (let i = 1; i < m.karantina.length; i++) if (m.karantina[i].id <= m.karantina[i - 1].id) throw Error("vakit-meta.karantina sırası");
  }
  const ks = m.karantinaSayisi ?? 0;
  if (m.taze > m.hazir || m.hazir > m.toplamHedef || m.taze + ks + m.bekleyen !== m.toplamHedef) throw Error("vakit-meta sayıları tutarsız");
  if (m.enErkenBitis !== null && !/^\d{4}-\d{2}-\d{2}$/.test(m.enErkenBitis)) throw Error("vakit-meta.enErkenBitis");
  if ((m.hazir === 0) !== (m.enErkenBitis === null)) throw Error("vakit-meta.enErkenBitis hazır sayısıyla tutarsız");
  return m;
}
