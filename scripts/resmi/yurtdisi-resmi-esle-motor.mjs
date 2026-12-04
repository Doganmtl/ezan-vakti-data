// GeoNames cities5000 kataloğu (+ cities500 yalnız çapa havuzu, alternateNamesV2 yerel adları); ağ ve dosya sistemi kullanmayan eşleme motoru.
import { nfcAd, aramaAnahtari, haversineKm, dstImzasi } from "./yurtdisi-katalog.mjs";

export const kompaktAnahtar = (ad) => aramaAnahtari(ad).replace(/[^a-z0-9]+/g, "");
const sirala = (a, b) => a < b ? -1 : a > b ? 1 : 0;

// ---- Yerel resmî dil adları (alternateNamesV2) ----
const CH_FR = new Set(["GE", "VD", "NE", "JU", "FR", "VS"]);
/** Ülke (ve gerektiğinde admin1 bölgesi) için öncelik sıralı yerel resmî dil kodları. */
export function yerelDiller(iso2, admin1 = "") {
  switch (iso2) {
    case "DE": case "AT": return ["de"];
    // Çok dilli ülkelerde yalnız bölgenin resmî dili: diğer resmî dildeki tercihli ad exonym'dir (ör. Leuven → "Löwen").
    case "CH": return admin1 === "TI" ? ["it"] : CH_FR.has(admin1) ? ["fr"] : ["de"];
    case "FR": return ["fr"];
    case "NL": return ["nl"];
    case "BE": return admin1 === "VLG" ? ["nl"] : admin1 === "WAL" ? ["fr"] : ["fr", "nl"];
    case "SE": return ["sv"];
    case "DK": return ["da"];
    case "NO": return ["nb", "no"];
    case "BG": return ["bg"];
    case "AZ": return ["az"];
    case "BA": return ["bs"];
    case "MK": return ["mk"];
    case "XK": return ["sq"];
    case "CY": return ["tr"];
    case "SA": case "AE": return ["ar"];
    case "CA": return admin1 === "10" ? ["fr"] : ["en"];
    case "GB": case "US": case "AU": return ["en"];
    default: return [];
  }
}
export const YEREL_DIL_KUMESI = new Set(["de", "fr", "it", "nl", "sv", "da", "nb", "no", "bg", "az", "bs", "mk", "sq", "tr", "ar", "en", ""]);

/** alternateNamesV2 satırlarını süzer: yalnız kimlik kümesi, izinli dil, tarihi/argo/süresi bitmiş olmayan adlar. */
export function alternatifAdSatiriParse(satir, idSet) {
  const t = satir.split("\t");
  if (t.length !== 10) throw Error("alternateNamesV2 satırı 10 sütun olmalı");
  const geonameId = Number(t[1]), id = Number(t[0]);
  if (!kimlik(geonameId) || !kimlik(id)) throw Error("Geçersiz alternateNamesV2 kimliği");
  if (idSet && !idSet.has(geonameId)) return null;
  if (!YEREL_DIL_KUMESI.has(t[2]) || t[6] === "1" || t[7] === "1" || t[9] !== "" || !t[3].trim()) return null;
  return { id, geonameId, dil: t[2], ad: nfcAd(t[3]), tercih: t[4] === "1", kisa: t[5] === "1" };
}

/** Kimlik → aday adlar; deterministik (alternateNameId sırası). */
export function alternatifAdlarIndeksle(kayitlar) {
  const m = new Map();
  for (const k of kayitlar) { if (!k) continue; if (!m.has(k.geonameId)) m.set(k.geonameId, []); m.get(k.geonameId).push(k); }
  for (const l of m.values()) l.sort((a, b) => a.id - b.id);
  return m;
}

/**
 * Yerel resmî ad seçimi (Unicode NFC):
 * 1) yerel dilde isPreferredName=1 (dil sırasıyla; kısa ad, sonra en küçük alternateNameId)
 * 2) İngilizce dışı yerel dilde tercihli olmayan ad (GeoNames adı o dilde zaten yoksa; en küçük alternateNameId)
 * 3) Yalnız KKTC: Diyanet countryId=1 adıyla kompakt anahtarı birebir doğrulanan GeoNames alternatif adı
 * 4) GeoNames name alanı
 */
export function yerelAdSec({ ad, adlar = [], diller = [], diyanetAnahtarlari = null }) {
  for (const dil of diller) {
    const t = adlar.filter((a) => a.dil === dil && a.tercih).sort((a, b) => Number(b.kisa) - Number(a.kisa) || a.id - b.id);
    if (t.length) return { ad: t[0].ad, kaynak: "tercihli" };
  }
  // Tercihsiz yedek yalnız birincil (bölge) dilde; GeoNames adının yalnız büyük/küçük harf ya da aksan farkı olan
  // varyantları güvenilmez sayılır. Tekil aday şartı (KKTC'nin Türkçe ad kümesi hariç) tarihî adı tercihli sanmayı önler.
  const birincil = diller[0];
  if (birincil && birincil !== "en" && !adlar.some((a) => diller.includes(a.dil) && a.ad === ad)) {
    const t = [...new Map(adlar.filter((a) => a.dil === birincil && kompaktAnahtar(a.ad) !== kompaktAnahtar(ad)).map((a) => [a.ad, a])).values()];
    if (t.length === 1 || (t.length > 1 && birincil === "tr" && diyanetAnahtarlari)) return { ad: t[0].ad, kaynak: "yerel-dil" };
  }
  if (diyanetAnahtarlari) {
    const t = adlar.find((a) => kompaktAnahtar(a.ad) && diyanetAnahtarlari.has(kompaktAnahtar(a.ad)));
    if (t) return { ad: t.ad, kaynak: "diyanet-dogrulanmis" };
  }
  return { ad: nfcAd(ad), kaynak: "geonames-ad" };
}

// ---- KKTC (countryId=1 / CY) sınır koruması: fail-closed ----
/** Yeşil Hat'ın kuzeyinde kalan, güney yerleşimlerini dışarıda bırakacak biçimde temkinli çizilmiş [boylam, enlem] çokgeni. */
export const KKTC_COKGEN = [[32.715, 35.80], [34.80, 35.80], [34.80, 35.50], [34.10, 35.085], [33.90, 35.085], [33.80, 35.075], [33.76, 35.035],
  [33.68, 35.035], [33.60, 35.09], [33.45, 35.17], [33.40, 35.185], [33.20, 35.185], [33.10, 35.17], [33.03, 35.16], [32.95, 35.13],
  [32.88, 35.105], [32.80, 35.105], [32.715, 35.16]];
/** Bölünmüş başkent: GeoNames 146268 Nicosia kaydı Lefkoşa'nın tamamını temsil eder (tr tercihli ad: Lefkoşa). */
export const KKTC_IZINLI_IDLER = new Set([146268]);
/** Açık güney (Kıbrıs Cumhuriyeti / ara bölge / İngiliz üsleri) yerleşim filtresi; kompakt anahtar. */
export const KKTC_GUNEY_ADLARI = new Set(["limassol", "lemesos", "limasol", "larnaca", "larnaka", "paphos", "pafos", "baf", "paralimni",
  "ayianapa", "agianapa", "protaras", "deryneia", "dherynia", "strovolos", "lakatameia", "lakatamia", "aglantzia", "agiosdometios",
  "ayiosdhometios", "latsia", "geri", "dali", "tseri", "athienou", "pyla", "pile", "xylofagou", "kiti", "livadia", "dromolaxia",
  "dhromolaxia", "aradippou", "germasogeia", "polemidia", "ypsonas", "kolossi", "geroskipou", "yeroskipou", "chlorakas", "emba",
  "peyia", "polis", "sotira", "liopetri", "avgorou", "frenaros", "xylotymbou", "achna", "kokkinotrimithia", "mammari", "pyrgos",
  "pomos", "astromeritis", "akaki", "peristerona", "troulloi", "dhekelia", "akrotiri", "episkopi", "ormideia", "deftera", "psimolofou"]);
const KKTC_GUNEY_ADMIN1 = new Set(["05", "06"]);
function cokgenIcinde(lon, lat, cokgen) {
  let ic = false;
  for (let i = 0, j = cokgen.length - 1; i < cokgen.length; j = i++) {
    const [xi, yi] = cokgen[i], [xj, yj] = cokgen[j];
    if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) ic = !ic;
  }
  return ic;
}
export const kktcGuneyAdiMi = (ad) => { const k = kompaktAnahtar(ad); return KKTC_GUNEY_ADLARI.has(k) || KKTC_GUNEY_ADLARI.has(k.replace(/^(kato|pano)/, "")); };
/** true yalnız açıkça kuzeyde (çokgen içi veya bölünmüş başkent) ve güney ad/admin1 filtresine takılmayan yerleşimler için. */
export function kktcKuzeyMi({ geonameId, ad, adAscii, lat, lon, admin1 }) {
  if ([ad, adAscii].some((a) => a && kktcGuneyAdiMi(a))) return false;
  if (KKTC_GUNEY_ADMIN1.has(admin1)) return false;
  if (KKTC_IZINLI_IDLER.has(geonameId)) return true;
  return Number.isFinite(lat) && Number.isFinite(lon) && cokgenIcinde(lon, lat, KKTC_COKGEN);
}
/** GeoNames CY.03 (Larnaka) içinde kalan kuzey yerleşimleri (ör. Pérgamos/Beyarmudu) KKTC idaresinde Gazimağusa'ya bağlıdır. */
const KKTC_ADMIN1_DUZELTME = new Map([["03", "01"]]);
const KKTC_EYALETLER = new Set(["01", "02", "04"]);
const nufusSirasi = (a, b) => b.nufus - a.nufus || a.geonameId - b.geonameId;
const kimlik = (v) => Number.isSafeInteger(v) && v > 0;
function sayi(v, ad) {
  if (String(v).trim() === "" || !Number.isFinite(Number(v))) throw Error(`Geçersiz ${ad}: ${v}`);
  return Number(v);
}

export function admin1Parse(metin) {
  const gorulen = new Set();
  return metin.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith("#")).map((l) => {
    const [kod, ad, adAscii, hamId] = l.split("\t");
    const geonameId = Number(hamId);
    if (!/^[A-Z]{2}\.[A-Za-z0-9]+$/.test(kod) || !kimlik(geonameId) || gorulen.has(kod)) throw Error(`Geçersiz/tekrarlı admin1: ${kod}`);
    gorulen.add(kod);
    return { kod, iso2: kod.slice(0, 2), admin1: kod.slice(3), ad: nfcAd(ad), adAscii: nfcAd(adAscii || ad), geonameId };
  }).sort((a, b) => sirala(a.kod, b.kod));
}

export function citiesParse(metin, iso2Set) {
  const sonuc = [], gorulen = new Set();
  for (const l of metin.split(/\r?\n/)) {
    if (!l.trim() || l.startsWith("#")) continue;
    const t = l.split("\t");
    if (iso2Set && !iso2Set.has(t[8])) continue;
    if (t.length !== 19) throw Error("GeoNames şehir satırı 19 sütun olmalı");
    if (t[6] !== "P") continue;
    const geonameId = Number(t[0]), nufus = sayi(t[14], "nüfus");
    if (!kimlik(geonameId) || gorulen.has(geonameId) || !Number.isSafeInteger(nufus) || nufus < 0) throw Error("Geçersiz/tekrarlı GeoNames şehir kimliği/nüfus");
    const lat = sayi(t[4], "enlem"), lon = sayi(t[5], "boylam");
    haversineKm(lat, lon, lat, lon);
    gorulen.add(geonameId);
    sonuc.push({ geonameId, ad: nfcAd(t[1]), adAscii: nfcAd(t[2] || t[1]),
      alternatifler: [...new Set(t[3].split(",").filter(Boolean).map(nfcAd))].sort(sirala),
      lat, lon, iso2: t[8], admin1: t[10], nufus, tz: t[17], kod: t[7] });
  }
  return sonuc.sort((a, b) => a.geonameId - b.geonameId);
}

/**
 * Diyanet ad gürültüsü için yedek varyantlar: "X (Bölge)" / "X/EK" → "X"; "ST. X" → Saint/Sankt/Sint/Sainte X.
 * Parantez içi ad bilinçli olarak denenmez: çoğu komşu büyük şehirdir (ör. "UERDING (KREFELD)") ve yanlış konuma çapa üretir.
 */
export function diyanetAdVaryantlari(ad) {
  const ham = nfcAd(ad), sonuc = [];
  const ana = ham.replace(/\([^)]*\)/g, " ").replace(/\s*\/.*$/, "").replace(/\s+/g, " ").trim();
  const anaListe = [];
  if (ana) {
    if (ana !== ham) anaListe.push(ana);
    const st = /^(st|ste|sta)\.?\s+(.+)$/i.exec(ana);
    if (st) anaListe.push(...["Saint", "Sankt", "Sint", "Sainte", "Santa"].map((on) => `${on} ${st[2]}`));
  }
  if (anaListe.length) sonuc.push(["parantezsiz", [...new Set(anaListe)]]);
  return sonuc;
}

function indeksEkle(m, k, v) {
  if (!k) return;
  if (!m.has(k)) m.set(k, []);
  if (!m.get(k).some((s) => s.geonameId === v.geonameId)) m.get(k).push(v);
}

export function diyanetCapalariniKoordinatla({ diyanetEyaletler, diyanetSehirler, geonamesAdmin1, geonamesSehirler, ulkeSeviyesiTekil = false, kaynak = "cities5000" }) {
  const eyaletler = new Map(diyanetEyaletler.map((e) => [e.id, e]));
  const adminler = new Map(geonamesAdmin1.map((a) => [a.kod, a]));
  const tam = new Map(), kompakt = new Map(), alternatif = new Map();
  const ekle = (indeks, iso2, anahtar, s) => { if (anahtar) indeksEkle(indeks, `${iso2}:${anahtar}`, s); };
  for (const s of geonamesSehirler) {
    ekle(tam, s.iso2, aramaAnahtari(s.ad), s);
    ekle(kompakt, s.iso2, kompaktAnahtar(s.ad), s);
    for (const ad of [s.adAscii, ...s.alternatifler]) {
      ekle(alternatif, s.iso2, aramaAnahtari(ad), s);
      ekle(alternatif, s.iso2, kompaktAnahtar(ad), s);
    }
  }
  const capalar = [], eslesmeyenler = [], gorulen = new Set();
  // Parantez/ek silinince aynı ülkede birden çok Diyanet kaydına düşen ad (ör. HORSENS (Aalborg) / HORSENS (Vejle)) varyantla çapalanmaz.
  const anaAnahtar = (d) => `${d.iso2 ?? eyaletler.get(d.stateId)?.iso2}:${kompaktAnahtar(diyanetAdVaryantlari(d.ad)[0]?.[1][0] ?? d.ad)}`;
  const anaSayisi = new Map();
  for (const d of diyanetSehirler) anaSayisi.set(anaAnahtar(d), (anaSayisi.get(anaAnahtar(d)) ?? 0) + 1);
  const eyaletCozulur = (e, iso2) => geonamesAdmin1.some((a) => a.iso2 === iso2 && [e.ad, e.adYerel].filter(Boolean).some((ad) =>
    [a.ad, a.adAscii, a.admin1].some((isim) => aramaAnahtari(ad) === aramaAnahtari(isim) || (kompaktAnahtar(ad) && kompaktAnahtar(ad) === kompaktAnahtar(isim)))));
  for (const d of [...diyanetSehirler].sort((a, b) => a.vakitIlceId - b.vakitIlceId)) {
    if (!kimlik(d.vakitIlceId) || gorulen.has(d.vakitIlceId)) throw Error("Geçersiz/tekrarlı Diyanet vakitIlceId");
    gorulen.add(d.vakitIlceId);
    const e = eyaletler.get(d.stateId), iso2 = d.iso2 ?? e?.iso2;
    if (!e || !iso2 || e.countryId !== d.countryId) throw Error("Diyanet ülke/eyalet ilişkisi bozuk");
    const adayBul = (adlar) => {
    const bul = (indeks, fn) => [...new Map(adlar.flatMap((ad) => fn(ad) ? indeks.get(`${iso2}:${fn(ad)}`) ?? [] : []).map((s) => [s.geonameId, s])).values()];
    const tamlar = bul(tam, aramaAnahtari), kompaktlar = bul(kompakt, kompaktAnahtar);
    const alternatifler = [...new Map([...bul(alternatif, aramaAnahtari), ...bul(alternatif, kompaktAnahtar)].map((s) => [s.geonameId, s])).values()];
    const eyaletUyumlu = (s) => {
      const a = adminler.get(`${iso2}.${s.admin1}`);
      if (!a) return false;
      return [e.ad, e.adYerel].filter(Boolean).some((ad) =>
        [a.ad, a.adAscii, a.admin1, a.kod].some((isim) => aramaAnahtari(ad) === aramaAnahtari(isim) ||
          (kompaktAnahtar(ad) && kompaktAnahtar(ad) === kompaktAnahtar(isim))));
    };
    const gruplar = [tamlar.filter(eyaletUyumlu), kompaktlar.filter(eyaletUyumlu), alternatifler.filter(eyaletUyumlu),
      [...new Map([...tamlar, ...kompaktlar, ...alternatifler].map((s) => [s.geonameId, s])).values()]];
    const seviye = gruplar.findIndex((g) => g.length);
    return { seviye, adaylar: seviye < 0 ? [] : gruplar[seviye].sort(nufusSirasi) };
    };
    let { seviye, adaylar } = adayBul([...new Set([d.ad, d.adYerel].filter(Boolean))]), adVaryanti;
    // Ad hiç eşleşmezse yalnız o zaman temizlenmiş Diyanet ad varyantları denenir (mevcut eşleşmeler değişmez).
    if (seviye < 0 && anaSayisi.get(anaAnahtar(d)) === 1) for (const [tur, liste] of diyanetAdVaryantlari(d.ad)) {
      const r = adayBul(liste);
      if (r.seviye >= 0) { ({ seviye, adaylar } = r); adVaryanti = tur; break; }
    }
    // İkincil (cities500) havuzda veya ad varyantında eyalet doğrulaması olmayan ülke düzeyi eşleşme yalnız tekil adayla kabul edilir.
    const temkinli = (ulkeSeviyesiTekil || adVaryanti) && seviye === 3;
    const belirsiz = temkinli && adaylar.length > 1;
    // Diyanet eyaleti GeoNames admin1'e çözülebiliyorsa, başka eyaletteki ülke düzeyi aday temkinli modda reddedilir.
    const eyaletUyumsuz = temkinli && !belirsiz && eyaletCozulur(e, iso2);
    const s = belirsiz || eyaletUyumsuz ? undefined : adaylar[0];
    let dst;
    try { if (s) dst = dstImzasi(s.tz); } catch { /* Belirsiz saat dilimi çapa olamaz. */ }
    if (!s || !dst) {
      eslesmeyenler.push({ countryId: d.countryId, iso2, stateId: d.stateId, vakitIlceId: d.vakitIlceId,
        ad: nfcAd(d.ad), sebep: belirsiz ? "belirsiz-ulke-adayi" : eyaletUyumsuz ? "eyalet-uyumsuz-aday" : s ? "gecersiz-tz" : "ad-eslesmesi-yok" });
      continue;
    }
    capalar.push({ countryId: d.countryId, iso2, stateId: d.stateId, vakitIlceId: d.vakitIlceId,
      diyanetAd: nfcAd(d.ad), geonameId: s.geonameId, ad: s.ad, lat: s.lat, lon: s.lon, tz: s.tz,
      admin1: s.admin1, nufus: s.nufus, eslemeSeviyesi: seviye + 1,
      capaYontemi: ["tam-eyalet", "kompakt-eyalet", "alternatif-eyalet", "ulke-nufus"][seviye], adaySayisi: adaylar.length, capaKaynagi: kaynak, ...(adVaryanti ? { adVaryanti } : {}) });
  }
  return { capalar, eslesmeyenler };
}

/** IANA kimliği eşitliği ve o yılın hesaplanan imzası zorunlu; beyan edilen bozuk imza reddedilir. */
export function yakinCapaBul(s, capalar, { azamiMesafeKm = 250, yil = 2026 } = {}) {
  let dst;
  try { dst = dstImzasi(s.tz, yil); } catch { return null; }
  let enIyi = null;
  for (const c of capalar) {
    if (c.iso2 !== s.iso2 || c.tz !== s.tz || c.dst !== dst) continue;
    const mesafe = haversineKm(s.lat, s.lon, c.lat, c.lon);
    if (mesafe > azamiMesafeKm) continue;
    if (!enIyi || mesafe < enIyi.mesafe || (mesafe === enIyi.mesafe && c.vakitIlceId < enIyi.capa.vakitIlceId)) enIyi = { capa: c, mesafe };
  }
  return enIyi;
}

export function resmiKatalogUret({ faz1Ulkeler, diyanetVerisi, geonamesAdmin1, geonamesSehirler, geonamesSehirlerIkincil = [], yerelAdlar = new Map(), azamiMesafeKm = 250, yil = 2026 }) {
  if (!Number.isFinite(azamiMesafeKm) || azamiMesafeKm < 0 || !Number.isInteger(yil) || yil < 1900 || yil > 9999) throw Error("Geçersiz mesafe/yıl");
  const ulkeler = [...(faz1Ulkeler.ulkeler ?? faz1Ulkeler)].sort((a, b) => a.countryId - b.countryId);
  if (new Set(ulkeler.map((u) => u.countryId)).size !== ulkeler.length || new Set(ulkeler.map((u) => u.iso2)).size !== ulkeler.length || ulkeler.some((u) => !kimlik(u.countryId) || u.countryId === 2 || !/^[A-Z]{2}$/.test(u.iso2))) throw Error("Geçersiz/tekrarlı Faz 1 ülkesi");
  if (ulkeler.some((u) => (u.iso2 === "CY") !== (u.countryId === 1))) throw Error("CY yalnız countryId=1 (KKTC) olabilir");
  const isoById = new Map(ulkeler.map((u) => [u.countryId, u.iso2]));
  const ey = diyanetVerisi.eyaletler.filter((e) => isoById.has(e.countryId)).map((e) => ({ ...e, iso2: isoById.get(e.countryId) }));
  const eyById = new Map(ey.map((e) => [e.id, e]));
  const seh = diyanetVerisi.sehirler.filter((s) => eyById.has(s.stateId)).map((s) => ({ ...s, countryId: eyById.get(s.stateId).countryId, iso2: eyById.get(s.stateId).iso2 }));
  // KKTC sınır koruması: CY havuzlarından güney yerleşimleri, çapa ve kullanıcı listesine girmeden önce düşer.
  const kuzeySuz = (liste) => liste.filter((s) => s.iso2 !== "CY" || kktcKuzeyMi(s));
  const birincil = kuzeySuz(geonamesSehirler), ikincil = kuzeySuz(geonamesSehirlerIkincil);
  const birinciIdler = new Set(geonamesSehirler.map((s) => s.geonameId));
  const ilk = diyanetCapalariniKoordinatla({ diyanetEyaletler: ey, diyanetSehirler: seh, geonamesAdmin1, geonamesSehirler: birincil });
  const kalan = new Set(ilk.eslesmeyenler.map((e) => e.vakitIlceId));
  const ikinci = ikincil.length && kalan.size ? diyanetCapalariniKoordinatla({ diyanetEyaletler: ey, diyanetSehirler: seh.filter((s) => kalan.has(s.vakitIlceId)),
    geonamesAdmin1, geonamesSehirler: ikincil.filter((s) => !birinciIdler.has(s.geonameId)), ulkeSeviyesiTekil: true, kaynak: "cities500" }) : { capalar: [], eslesmeyenler: ilk.eslesmeyenler };
  const eslesmeyenDiyanet = ikinci.eslesmeyenler.map((e) => e.countryId === 1 && kktcGuneyAdiMi(e.ad) ? { ...e, sebep: "kktc-guney-dislandi" } : e)
    .sort((a, b) => a.vakitIlceId - b.vakitIlceId);
  const capalar = [...ilk.capalar, ...ikinci.capalar].map((c) => ({ ...c, dst: dstImzasi(c.tz, yil) })).sort((a, b) => a.vakitIlceId - b.vakitIlceId);
  const diyanetKktcAnahtarlari = new Set(seh.filter((s) => s.countryId === 1).flatMap((s) => [s.ad, s.adYerel]).filter(Boolean).map(kompaktAnahtar).filter(Boolean));
  const yerelAd = (geonameId, ad, iso2, admin1) => yerelAdSec({ ad, adlar: yerelAdlar.get(geonameId) ?? [], diller: yerelDiller(iso2, admin1),
    diyanetAnahtarlari: iso2 === "CY" ? diyanetKktcAnahtarlari : null });
  const yerelAdKaynaklari = { tercihli: 0, "yerel-dil": 0, "diyanet-dogrulanmis": 0, "geonames-ad": 0 };
  const eyaletler = {}, sehirler = {}, istatistikler = [];
  for (const u of ulkeler) {
    const kktc = u.iso2 === "CY";
    // KKTC kullanıcı listesi: cities5000 İskele/Geçitkale gibi kuzey ilçe merkezlerini içermediği için yalnız CY'de kuzey-süzülmüş cities500.
    const havuz = (kktc && ikincil.some((s) => s.iso2 === "CY") ? [...birincil, ...ikincil.filter((s) => !birinciIdler.has(s.geonameId))] : birincil)
      .filter((s) => s.iso2 === u.iso2).map((s) => kktc && KKTC_ADMIN1_DUZELTME.has(s.admin1) ? { ...s, admin1: KKTC_ADMIN1_DUZELTME.get(s.admin1), admin1Kaynak: s.admin1 } : s);
    const admin = geonamesAdmin1.filter((a) => a.iso2 === u.iso2 && (!kktc || KKTC_EYALETLER.has(a.admin1)));
    const adminByCode = new Map(admin.map((a) => [a.admin1, a]));
    eyaletler[u.countryId] = admin.map((a) => {
      const y = yerelAd(a.geonameId, a.ad, u.iso2, a.admin1); yerelAdKaynaklari[y.kaynak]++;
      return { id: a.geonameId, kod: a.kod, ad: nfcAd(a.ad), adYerel: y.ad };
    }).sort((a, b) => sirala(a.ad, b.ad) || a.id - b.id);
    const ulkeCapalari = capalar.filter((c) => c.countryId === u.countryId);
    const dogrudan = new Map();
    for (const c of [...ulkeCapalari].sort((a, b) => a.eslemeSeviyesi - b.eslemeSeviyesi || a.vakitIlceId - b.vakitIlceId)) if (!dogrudan.has(c.geonameId)) dogrudan.set(c.geonameId, c);
    const tzCapalari = new Map();
    for (const c of ulkeCapalari) { if (!tzCapalari.has(c.tz)) tzCapalari.set(c.tz, []); tzCapalari.get(c.tz).push(c); }
    sehirler[u.countryId] = havuz.map((s) => {
      const y = yerelAd(s.geonameId, s.ad, u.iso2, s.admin1); yerelAdKaynaklari[y.kaynak]++;
      const kayit = { id: s.geonameId, ad: nfcAd(s.ad), adYerel: y.ad, eyaletId: adminByCode.get(s.admin1)?.geonameId ?? null,
        admin1Kodu: `${u.iso2}.${s.admin1}`, ...(s.admin1Kaynak ? { admin1Kaynak: `${u.iso2}.${s.admin1Kaynak}` } : {}), lat: s.lat, lon: s.lon, tz: s.tz, nufus: s.nufus };
      let esleme = null;
      if (kayit.eyaletId !== null) {
        const c = dogrudan.get(s.geonameId);
        esleme = c ? { capa: c, mesafe: 0 } : yakinCapaBul(s, tzCapalari.get(s.tz) ?? [], { azamiMesafeKm, yil });
      }
      return esleme ? { ...kayit, eslesti: true, vakitIlceId: esleme.capa.vakitIlceId,
        eslemeYontemi: dogrudan.has(s.geonameId) ? "dogrudan" : "yakin-konum", capaGeonameId: esleme.capa.geonameId,
        mesafeKm: Math.round(esleme.mesafe * 1000) / 1000 } :
        { ...kayit, eslesti: false, sebep: kayit.eyaletId === null ? "admin1-yok" : "ayni-tz-dst-mesafede-capa-yok" };
    }).sort((a, b) => (a.eyaletId ?? Infinity) - (b.eyaletId ?? Infinity) || sirala(a.ad, b.ad) || a.id - b.id);
    const ss = sehirler[u.countryId];
    istatistikler.push({ countryId: u.countryId, iso2: u.iso2, ad: nfcAd(u.ad), resmiEyalet: admin.length, resmiSehir: ss.length,
      diyanetSehir: seh.filter((s) => s.countryId === u.countryId).length, capalananDiyanet: ulkeCapalari.length,
      capalananIkincil: ulkeCapalari.filter((c) => c.capaKaynagi === "cities500").length, dogrudan: ss.filter((s) => s.eslemeYontemi === "dogrudan").length, yakinKonum: ss.filter((s) => s.eslemeYontemi === "yakin-konum").length,
      eslesmeyen: ss.filter((s) => !s.eslesti).length, caprazTzIhlali: 0, maksMesafeKm: Math.max(0, ...ss.map((s) => s.mesafeKm ?? 0)),
      admin1Eksik: ss.filter((s) => s.eyaletId === null).length });
  }
  const katalog = { ulkeler: ulkeler.map((u) => ({ id: u.countryId, iso2: u.iso2, ad: nfcAd(u.ad), adYerel: nfcAd(u.adYerel ?? u.ad) })), eyaletler, sehirler,
    meta: { surum: 1, yil, azamiMesafeKm, caprazTzIhlali: 0, kirikIdSayisi: 0, kktcGuneyIhlali: 0, istatistikler, yerelAdKaynaklari, capalar, eslesmeyenDiyanet,
      kapsam: "Kullanıcı listesi GeoNames cities5000 (nüfusu >5000 veya PPLA) ve admin1CodesASCII; KKTC (countryId=1) için kuzey-süzülmüş cities500. cities500 diğer ülkelerde yalnız Diyanet çapa koordinatı havuzudur (cities5000'de eşleşmeyen kayıtlar; ülke düzeyinde yalnız tekil aday). Bütün yerleşimlerin/hukuken resmî sicilin tamamı değildir.",
      adlar: "ad: GeoNames name alanı (NFC). adYerel: alternateNamesV2'den ülkenin (CH/BE/CA-QC için bölgenin) resmî yerel dilinde isPreferredName=1, tarihi/argo/süresi bitmiş olmayan ad; yoksa İngilizce dışı yerel dilde ilk ad, KKTC'de Diyanet adıyla doğrulanan alternatif ad, son çare GeoNames name. Unicode NFC.",
      eslemeSiniri: "Ad/eyalet/nüfus tabanlı çapa koordinatları aday eşlemedir; yakın konum aynı tz/DST olsa da namaz vakitlerinin birebir doğruluğunu kanıtlamaz. Vakit üretilmez; mevcut üretim katalogları değiştirilmez.",
      cyUyarisi: "GeoNames CY kapsamı Kıbrıs adasıdır. countryId=1 çıktısı fail-closed süzülür: yalnız temkinli KKTC çokgeni içindeki (Yeşil Hat kuzeyi) yerleşimler ve bölünmüş başkent Lefkoşa (GeoNames 146268); açık güney ad listesi (Limassol, Larnaca, Paphos, Paralimni, Ayia Napa, Protaras, Pyla vb.) ve CY.05/CY.06 dışlanır. Eyaletler GeoNames admin1'dir (KKTC'nin 6 ilçesi GeoNames'te yok): Gazimağusa/Girne/Lefkoşa; CY.03 içindeki kuzey yerleşimleri KKTC idaresine göre CY.01'e bağlanır. Diyanet countryId=1 içindeki güney kayıtları (LARNAKA, LIMASOL, BAF, PILE) çapalanmaz. Mobil üretime bağlanmamıştır." } };
  resmiKatalogDogrula(katalog, diyanetVerisi);
  return katalog;
}

export function resmiKatalogDogrula(katalog, diyanetVerisi) {
  const eyById = new Map(diyanetVerisi.eyaletler.map((e) => [e.id, e]));
  const diyanetById = new Map(diyanetVerisi.sehirler.map((s) => [s.vakitIlceId, { ...s, countryId: eyById.get(s.stateId)?.countryId }]));
  const capaById = new Map(katalog.meta.capalar.map((c) => [c.vakitIlceId, c]));
  const imzalar = new Map();
  const imza = (tz) => { if (!imzalar.has(tz)) imzalar.set(tz, dstImzasi(tz, katalog.meta.yil)); return imzalar.get(tz); };
  let caprazTzIhlali = 0, kirikIdSayisi = 0, kktcGuneyIhlali = 0;
  for (const c of katalog.meta.capalar) {
    if (!diyanetById.has(c.vakitIlceId) || diyanetById.get(c.vakitIlceId).countryId !== c.countryId) kirikIdSayisi++;
    if (c.dst !== imza(c.tz)) caprazTzIhlali++;
    if ((c.countryId === 1 || c.iso2 === "CY") && !kktcKuzeyMi({ geonameId: c.geonameId, ad: c.ad, lat: c.lat, lon: c.lon, admin1: c.admin1 })) kktcGuneyIhlali++;
  }
  for (const u of katalog.ulkeler) {
    const adminSet = new Set(katalog.eyaletler[u.id].map((e) => e.id));
    const ids = new Set();
    if (u.iso2 === "CY" || u.id === 1) {
      for (const e of katalog.eyaletler[u.id]) if (!KKTC_EYALETLER.has(e.kod.slice(3)) || kktcGuneyAdiMi(e.ad) || kktcGuneyAdiMi(e.adYerel)) kktcGuneyIhlali++;
      for (const s of katalog.sehirler[u.id]) if (!kktcKuzeyMi({ geonameId: s.id, ad: s.ad, adAscii: s.adYerel, lat: s.lat, lon: s.lon, admin1: (s.admin1Kaynak ?? s.admin1Kodu).slice(3) })) kktcGuneyIhlali++;
    }
    for (const e of katalog.eyaletler[u.id]) if (e.adYerel !== e.adYerel.normalize("NFC") || !e.adYerel.trim()) throw Error("Eyalet yerel adı NFC bozuk");
    for (const s of katalog.sehirler[u.id]) {
      if (!kimlik(s.id) || ids.has(s.id) || s.ad !== s.ad.normalize("NFC") || s.adYerel !== s.adYerel.normalize("NFC") || !s.adYerel.trim()) throw Error("Şehir kimliği/NFC bozuk");
      ids.add(s.id);
      if (!s.eslesti) { if ("vakitIlceId" in s) throw Error("Eşleşmeyen şehirde vakitIlceId var"); continue; }
      const c = capaById.get(s.vakitIlceId), d = diyanetById.get(s.vakitIlceId);
      if (!d || !c || d.countryId !== u.id || c.countryId !== u.id || c.iso2 !== u.iso2 || c.geonameId !== s.capaGeonameId) { kirikIdSayisi++; continue; }
      if (s.tz !== c.tz || imza(s.tz) !== c.dst) caprazTzIhlali++;
      const mesafe = haversineKm(s.lat, s.lon, c.lat, c.lon);
      if (!adminSet.has(s.eyaletId) || mesafe > katalog.meta.azamiMesafeKm || Math.abs(s.mesafeKm - mesafe) > 0.00051) throw Error("Admin1/mesafe bozuk");
      if (!["dogrudan", "yakin-konum"].includes(s.eslemeYontemi) || (s.eslemeYontemi === "dogrudan" && (mesafe !== 0 || s.id !== c.geonameId))) throw Error("Doğrudan eşleme bozuk");
    }
    const i = katalog.meta.istatistikler.find((s) => s.countryId === u.id), ss = katalog.sehirler[u.id];
    if (!i || i.resmiSehir !== ss.length || i.resmiEyalet !== adminSet.size || i.dogrudan !== ss.filter((s) => s.eslemeYontemi === "dogrudan").length || i.yakinKonum !== ss.filter((s) => s.eslemeYontemi === "yakin-konum").length || i.eslesmeyen !== ss.filter((s) => !s.eslesti).length) throw Error("Ülke istatistiği bozuk");
  }
  if (kirikIdSayisi || caprazTzIhlali || kktcGuneyIhlali) throw Error(`Güvenlik kapısı: kirikIdSayisi=${kirikIdSayisi}, caprazTzIhlali=${caprazTzIhlali}, kktcGuneyIhlali=${kktcGuneyIhlali}`);
  return { caprazTzIhlali, kirikIdSayisi, kktcGuneyIhlali };
}
