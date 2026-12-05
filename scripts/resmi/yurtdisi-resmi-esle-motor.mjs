// GeoNames cities5000 kataloğu (+ cities500 yalnız çapa havuzu, alternateNamesV2 yerel adları); ağ ve dosya sistemi kullanmayan eşleme motoru.
import { nfcAd, aramaAnahtari, haversineKm, dstImzasi } from "./yurtdisi-katalog.mjs";

export const kompaktAnahtar = (ad) => aramaAnahtari(ad).replace(/[^a-z0-9]+/g, "");
/** Yazı sisteminden bağımsız ad anahtarı: Latin dışı adlarda (Arapça, Kiril) kompakt anahtar boş kalır; o zaman harf/rakam dizisi. */
export const adAnahtari = (ad) => kompaktAnahtar(ad) || aramaAnahtari(ad).replace(/[ً-ْٰـ]/g, "").replace(/[^\p{L}\p{N}]+/gu, "");
const sirala = (a, b) => a < b ? -1 : a > b ? 1 : 0;

// ---- Çöp ve semt temizliği (fail-closed; kullanıcı listesi ve çapa havuzu) ----
/** GeoNames semt/tarihî/terk edilmiş/yıkılmış yerleşim kodları: PPLX bir şehrin bölümü (Paris arrondissement, Zürich Kreis); diğerleri yaşayan yerleşim değildir. */
export const COP_KODLARI = new Set(["PPLX", "PPLH", "PPLQ", "PPLW"]);
/** Kaynak veri gürültüsü: GeoNames düzeltme notu, tarihî ad, sayım bölgesi (Ct 0003), yol, metro durağı, bağlantı; PPL koduyla gelen
 * şehir bölümleri (Paris/Marseille/Lyon arrondissement, Zürich/Winterthur "Kreis", ABD "(balance)" sayım artığı, sokak adları). */
export const COP_KALIPLARI = [/DUPLICATE OF/i, /\(historical\)/i, /^Ct \d/i, /^Highway\b/i, /WMATA/i, /https?:\/\//i,
  /^(Paris|Marseille|Lyon) \d{1,2}(er|e|eme)?\b/i, /\(Kreis \d+\)/i, /\(balance\)/i, /\b\d+(st|nd|rd|th) Street\b/i];
/** BG/MK: kullanıcı listesi GeoNames Latin harf çevirisiyle tek alfabededir (Kiril ad karışmaz). */
export const LATIN_ULKELER = new Set(["BG", "MK"]);
const kirilMi = (ad) => /\p{Script=Cyrillic}/u.test(ad);
/** Görünmez yön/biçim denetim karakterleri (LRM/RLM, gömme/izole, sıfır genişlik, BOM): yerel adda bulunamaz. */
const GORUNMEZ = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
/** Arapça yazım sadeleştirme (SA/AE): hareke/şedde/tatvil kaldırılır, elif vasla (ٱ) düz elife iner; resmî tabelalardaki biçim. */
export const arapcaSade = (ad) => ad.replace(/[\u064B-\u065F\u0670\u0640]/g, "").replace(/\u0671/g, "\u0627").replace(/\u0672/g, "\u0623").replace(/\u0673/g, "\u0625").replace(/\s+/g, " ").trim().normalize("NFC");
/** Ülke kapsamı dışı kayıtlar (kompakt anahtar): Dhekelia İngiliz egemen üssü Kıbrıs'tadır; Vaduz Lihtenştayn'dadır. */
export const ULKE_DISI = { GB: new Set(["dhekelia"]), CH: new Set(["vaduz"]) };
export const copAdMi = (ad) => typeof ad === "string" && COP_KALIPLARI.some((k) => k.test(ad));
export const ulkeDisiMi = (iso2, ...adlar) => adlar.some((a) => a && ULKE_DISI[iso2]?.has(kompaktAnahtar(a)));

/** Azerbaycan Latin yazımı: ǝ/Ǝ (U+01DD/U+018E, "turned e") yerine resmî ə/Ə (U+0259/U+018F); NFC. */
export const azYazim = (ad) => ad.replace(/ǝ/g, "ə").replace(/Ǝ/g, "Ə").normalize("NFC");
/** Bozuk ad kapısı: boş, NFC olmayan, ǝ/Ǝ içeren, çöp kalıplı ya da tamamı büyük harf (≥4 büyük/küçük ayrımlı harf). */
export function bozukAdMi(ad) {
  if (typeof ad !== "string" || !ad.trim() || ad !== ad.normalize("NFC") || /[ǝƎ]/.test(ad) || new RegExp(GORUNMEZ.source).test(ad) || copAdMi(ad)) return true;
  const harfler = (ad.match(/\p{L}/gu) ?? []).filter((h) => h.toLowerCase() !== h.toUpperCase());
  return harfler.length >= 4 && harfler.every((h) => h === h.toUpperCase());
}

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
  const ad = nfcAd(t[3]).replace(GORUNMEZ, "").trim();
  if (!ad) return null;
  return { id, geonameId, dil: t[2], ad, tercih: t[4] === "1", kisa: t[5] === "1" };
}

/** Kimlik → aday adlar; deterministik (alternateNameId sırası). */
export function alternatifAdlarIndeksle(kayitlar) {
  const m = new Map();
  for (const k of kayitlar) { if (!k) continue; if (!m.has(k.geonameId)) m.set(k.geonameId, []); m.get(k.geonameId).push(k); }
  for (const l of m.values()) l.sort((a, b) => a.id - b.id);
  return m;
}

/** Karşılaştırma biçimi: Arapça hareke/şedde ve elif varyantları, Latin aksanları yok sayılır (yalnız tekilleştirme). */
const esdegerAnahtar = (ad) => aramaAnahtari(ad).replace(/[ً-ْٰـ]/g, "").replace(/[أإآٱ]/g, "ا").replace(/\s+/g, " ").trim();
/**
 * Birden çok yerel aday: (1) yalnız hareke/aksan farkı olanlar teke iner (harekesiz biçim); (2) bir aday diğer bütün
 * adayların içinde tam kelime olarak geçiyorsa o seçilir (ör. "Niedersachsen" ⊂ "Land Niedersachsen", "الشارقة" ⊂ "إمارة الشارقة").
 */
export function adayDaralt(adaylar) {
  const tek = new Map();
  for (const a of adaylar) {
    const k = esdegerAnahtar(a.ad), o = tek.get(k);
    if (!o || esdegerAnahtar(a.ad) === aramaAnahtari(a.ad) && esdegerAnahtar(o.ad) !== aramaAnahtari(o.ad)) tek.set(k, a);
  }
  const l = [...tek.values()];
  if (l.length <= 1) return l;
  const kelimeIcinde = (kucuk, buyuk) => ` ${esdegerAnahtar(buyuk)} `.includes(` ${esdegerAnahtar(kucuk)} `);
  const kapsayan = l.filter((a) => l.every((b) => a === b || kelimeIcinde(a.ad, b.ad)));
  return kapsayan.length === 1 ? kapsayan : l;
}

/**
 * Yerel resmî ad seçimi (Unicode NFC):
 * 0) Elle düzeltme (config/yurtdisi-ad-sozlugu.json yerelAd; gerekçeli)
 * 1) yerel dilde isPreferredName=1 (dil sırasıyla; kısa ad, sonra en küçük alternateNameId). İngilizce ülkelerde
 *    tercihli ad GeoNames adının yerine yalnız aksan/harf farkıyla geçer (ör. Jurupa Valley ≠ "Mira Loma").
 * 2) İngilizce dışı birincil dilde tercihli olmayan ad (GeoNames adı o dilde yoksa); adaylar adayDaralt ile tekilleşir.
 * 2b) AZ: dil kodu boş ya da az olup ə içeren ad (ör. "Lǝnkǝran" → Lənkəran)
 * 3) Yalnız KKTC: Diyanet countryId=1 adıyla kompakt anahtarı birebir doğrulanan GeoNames alternatif adı
 * 4) GeoNames name alanı
 * Her adımda başka bir yerleşimin adı (digerAdlar: kompakt anahtar → geonameId kümesi) ve "St." gibi kısaltmalar
 * (GeoNames adı kısaltmasızken) aday olamaz (ör. Yevlax için hatalı "Gəncə", Sankt Augustin için "St. Augustin").
 */
export function yerelAdSec({ ad, adlar = [], diller = [], diyanetAnahtarlari = null, geonameId = null, digerAdlar = null, ozel = null, iso2 = null }) {
  const bitir = (sonuc) => iso2 === "AZ" ? { ...sonuc, ad: azYazim(sonuc.ad) }
    : LATIN_ULKELER.has(iso2) && kirilMi(sonuc.ad) ? { ad: nfcAd(ad), kaynak: "geonames-ad" }
    : iso2 === "SA" || iso2 === "AE" ? { ...sonuc, ad: arapcaSade(sonuc.ad) } : sonuc;
  if (ozel) return bitir({ ad: nfcAd(ozel), kaynak: "duzeltme" });
  const adK = adAnahtari(ad);
  const gecerli = (a) => {
    const k = adAnahtari(a.ad);
    if (!k || (LATIN_ULKELER.has(iso2) && kirilMi(a.ad))) return false;
    if (digerAdlar && k !== adK) { const sahipler = digerAdlar.get(k); if (sahipler && !sahipler.has(geonameId)) return false; }
    if (/\b(St|Ste|Sta|Mt|Ft)\.\s/.test(a.ad) && !/\b(St|Ste|Sta|Mt|Ft)\./.test(ad)) return false;
    return true;
  };
  const ingilizce = diller[0] === "en";
  for (const dil of diller) {
    const t = adlar.filter((a) => a.dil === dil && a.tercih && gecerli(a) && (!ingilizce || kompaktAnahtar(a.ad) === adK))
      .sort((a, b) => Number(b.kisa) - Number(a.kisa) || a.id - b.id);
    if (t.length) return bitir({ ad: t[0].ad, kaynak: "tercihli" });
  }
  // Tercihsiz yedek yalnız birincil (bölge) dilde; GeoNames adının yalnız büyük/küçük harf ya da aksan farkı olan
  // varyantları güvenilmez sayılır. Tekil aday şartı (KKTC'nin Türkçe ad kümesi hariç) tarihî adı tercihli sanmayı önler.
  const birincil = diller[0];
  if (birincil && !ingilizce && !adlar.some((a) => diller.includes(a.dil) && a.ad === ad)) {
    const t = adayDaralt([...new Map(adlar.filter((a) => a.dil === birincil && adAnahtari(a.ad) !== adK && gecerli(a)).map((a) => [a.ad, a])).values()]);
    if (t.length === 1 || (t.length > 1 && birincil === "tr" && diyanetAnahtarlari)) return bitir({ ad: t[0].ad, kaynak: "yerel-dil" });
  }
  if (iso2 === "AZ") {
    const t = adayDaralt([...new Map(adlar.filter((a) => (a.dil === "" || a.dil === "az") && /[əƏǝƎ]/.test(a.ad) && gecerli(a))
      .sort((a, b) => Number(b.tercih) - Number(a.tercih) || a.id - b.id).map((a) => [azYazim(a.ad), { ...a, ad: azYazim(a.ad) }])).values()]);
    if (t.length === 1) return bitir({ ad: t[0].ad, kaynak: "yerel-dil" });
  }
  if (diyanetAnahtarlari) {
    const t = adlar.find((a) => kompaktAnahtar(a.ad) && diyanetAnahtarlari.has(kompaktAnahtar(a.ad)));
    if (t) return bitir({ ad: t.ad, kaynak: "diyanet-dogrulanmis" });
  }
  return bitir({ ad: nfcAd(ad), kaynak: "geonames-ad" });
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
/**
 * KKTC'nin 6 resmî ilçesi (GeoNames admin1'de yok: CY.01/02/04 Kıbrıs Cumhuriyeti bölgeleridir). Kimlik = ilçe merkezinin
 * GeoNames kimliği (kalıcı, tekil). Yerleşim → ilçe ataması KKTC idarî bölünmesine göre elle ve kimlikle yapılır; tabloda
 * olmayan yeni bir kuzey yerleşimi katalog üretimini durdurur (fail-closed).
 */
export const KKTC_ILCELER = [
  { id: 146268, kod: "KKTC.LEFKOSA", ad: "Lefkoşa" }, { id: 146617, kod: "KKTC.GAZIMAGUSA", ad: "Gazimağusa" },
  { id: 146412, kod: "KKTC.GIRNE", ad: "Girne" }, { id: 146286, kod: "KKTC.GUZELYURT", ad: "Güzelyurt" },
  { id: 146027, kod: "KKTC.ISKELE", ad: "İskele" }, { id: 146392, kod: "KKTC.LEFKE", ad: "Lefke" },
];
export const KKTC_ILCE_ATAMA = new Map([
  [146268, 146268], [146617, 146617], [146842, 146617], [146391, 146617], [146189, 146617], [146638, 146617],
  [146412, 146412], [146403, 146412], [146286, 146286], [146392, 146392],
  [146027, 146027], [145955, 146027], [146386, 146027], [146105, 146027],
]);
const KKTC_ILCE_IDLERI = new Set(KKTC_ILCELER.map((e) => e.id));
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

/** GeoNames şehir satırları: yalnız P sınıfı; semt/tarihî/terk edilmiş (COP_KODLARI), çöp kalıplı ve ülke dışı kayıtlar düşer. */
/**
 * GeoNames cities satırları. [semtDahil]: yalnız çapa havuzu için PPLX (şehir bölümü) kayıtları tutulur — Diyanet'in semt
 * kayıtlarının (ör. Sidney/Melbourne banliyöleri, Essen-Steele) gerçek koordinatı; kullanıcı listesine asla girmez.
 * PPLH/PPLQ/PPLW, çöp kalıpları ve ülke dışı kayıtlar her iki kullanımda da dışlanır.
 */
export function citiesParse(metin, iso2Set, { semtDahil = false } = {}) {
  const sonuc = [], gorulen = new Set();
  for (const l of metin.split(/\r?\n/)) {
    if (!l.trim() || l.startsWith("#")) continue;
    const t = l.split("\t");
    if (iso2Set && !iso2Set.has(t[8])) continue;
    if (t.length !== 19) throw Error("GeoNames şehir satırı 19 sütun olmalı");
    if (t[6] !== "P" || (COP_KODLARI.has(t[7]) && !(semtDahil && t[7] === "PPLX")) || copAdMi(t[1]) || copAdMi(t[2]) || ulkeDisiMi(t[8], t[1], t[2])) continue;
    const geonameId = Number(t[0]), nufus = sayi(t[14], "nüfus");
    if (!kimlik(geonameId) || gorulen.has(geonameId) || !Number.isSafeInteger(nufus) || nufus < 0) throw Error("Geçersiz/tekrarlı GeoNames şehir kimliği/nüfus");
    const lat = sayi(t[4], "enlem"), lon = sayi(t[5], "boylam");
    haversineKm(lat, lon, lat, lon);
    gorulen.add(geonameId);
    const az = t[8] === "AZ" ? azYazim : (x) => x;
    // BG/MK: GeoNames birkaç yerleşimde name alanını Kiril verir; Latin asciiname ile alfabe tek tutulur.
    const ad = LATIN_ULKELER.has(t[8]) && kirilMi(t[1]) && t[2] ? t[2] : t[1];
    sonuc.push({ geonameId, ad: az(nfcAd(ad)), adAscii: nfcAd(t[2] || t[1]),
      alternatifler: [...new Set(t[3].split(",").filter(Boolean).map(nfcAd))].sort(sirala),
      lat, lon, iso2: t[8], admin1: t[10], nufus, tz: t[17], kod: t[7] });
  }
  return sonuc.sort((a, b) => a.geonameId - b.geonameId);
}

/** Diyanet kısaltmaları: "A.D." → an der, "O.D." → ob der, "B." → bei, "A." → am, "S/" → sous, "-NECKAR" → am Neckar. */
export function kisaltmaAc(ad) {
  const s = ` ${ad} `
    .replace(/\s+A\.\s?D\.\s?/gi, " an der ").replace(/\s+O\.\s?D\.\s?/gi, " ob der ").replace(/\s+B\.\s?/gi, " bei ")
    .replace(/\s+A\.\s?(?=\p{L})/giu, " am ").replace(/\s+S\/(?=\p{L})/giu, " sous ").replace(/-(NECKAR|MAIN|RHEIN|SAAR)\b/gi, " am $1")
    .replace(/\s+/g, " ").trim();
  return s === ad ? null : s;
}

/**
 * Diyanet ad gürültüsü için yedek varyantlar: "X (Bölge)" / "X/EK" → "X"; "ST. X" → Saint/Sankt/Sint/Sainte X;
 * Almanca/Fransızca kısaltmalar (kisaltmaAc). Parantez içi ad bilinçli olarak denenmez: çoğu komşu büyük şehirdir
 * (ör. "UERDING (KREFELD)") ve yanlış konuma çapa üretir.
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
  const acik = kisaltmaAc(ana || ham);
  if (acik) sonuc.push(["kisaltma", [acik]]);
  return sonuc;
}
/** Diyanet adının eşleme gövdesi: parantez/ek temizlenmiş, kısaltmaları açılmış biçim. */
export const diyanetAnaAd = (ad) => { const v = diyanetAdVaryantlari(ad); return v.find(([t]) => t === "kisaltma")?.[1][0] ?? v[0]?.[1][0] ?? nfcAd(ad); };

/** Damerau-Levenshtein (komşu harf yer değiştirmesi dahil) mesafesi; [azami] aşılırsa azami+1. */
export function damerauLevenshtein(a, b, azami = Infinity) {
  if (Math.abs(a.length - b.length) > azami) return azami + 1;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let enAz = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      enAz = Math.min(enAz, d[i][j]);
    }
    if (enAz > azami) return azami + 1;
  }
  return d[a.length][b.length];
}

function indeksEkle(m, k, v) {
  if (!k) return;
  if (!m.has(k)) m.set(k, []);
  if (!m.get(k).some((s) => s.geonameId === v.geonameId)) m.get(k).push(v);
}

/**
 * Diyanet eyalet kimliği → GeoNames admin1 kodu. Ad karşılaştırması tutmayan (Türkçe/Almanca yazım, kısaltma, yazım hatası)
 * gerçek eyaletler için elle doğrulanmış sabit tablo: DE 16 eyalet (GeoNames İngilizce adlı), CA'nın ad tutmayan üçü, US HAVAI ADALARI.
 * Tablodaki ya da adı admin1'e çözülen Diyanet eyaletinde başka eyaletteki adaş şehir çapa olamaz (8671 SPRINGFIELD/CO,
 * 8693 VERNON/CT, 8798 CAMDEN/ME ülke nüfus sırasıyla MO/NJ adaşına düşüp 15–37 dk güneş öğlesi kaymasıyla TABAN reddi aldı).
 */
export const DIYANET_EYALET_ADMIN1 = Object.freeze(new Map([
  [850, "DE.01"], [851, "DE.02"], [852, "DE.16"], [853, "DE.11"], [854, "DE.03"], [855, "DE.04"], [856, "DE.05"], [857, "DE.06"],
  [858, "DE.12"], [859, "DE.07"], [860, "DE.08"], [861, "DE.09"], [862, "DE.15"], [863, "DE.13"], [864, "DE.14"], [865, "DE.10"],
  [634, "CA.02"], [636, "CA.05"], [641, "CA.09"], [593, "US.HI"],
]));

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
  // Diyanet eyaletinin GeoNames admin1 kodu (sabit tablo, yoksa tekil ad eşleşmesi); çözülemezse null.
  const eyaletKodu = (e, iso2) => {
    const sabit = DIYANET_EYALET_ADMIN1.get(e.id);
    if (sabit?.startsWith(`${iso2}.`)) return sabit;
    const l = geonamesAdmin1.filter((a) => a.iso2 === iso2 && [e.ad, e.adYerel].filter(Boolean).some((ad) =>
      [a.ad, a.adAscii, a.admin1].some((isim) => aramaAnahtari(ad) === aramaAnahtari(isim) || (kompaktAnahtar(ad) && kompaktAnahtar(ad) === kompaktAnahtar(isim)))));
    return l.length ? l[0].kod : null;
  };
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
      const sabit = DIYANET_EYALET_ADMIN1.get(e.id);
      if (sabit?.startsWith(`${iso2}.`)) return a.kod === sabit;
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
    const kod = seviye === 3 ? eyaletKodu(e, iso2) : null;
    const belirsiz = kod === null && temkinli && adaylar.length > 1;
    // Diyanet eyaleti GeoNames admin1'e çözülebiliyorsa (gerçek eyalet: US, CA, DE), başka eyaletteki ülke düzeyi adaş aday
    // her havuzda reddedilir; kayıt ikincil havuzda/sözlükte eyaletiyle aranır, bulunamazsa çapasız kalır (fail-closed).
    const eyaletUyumsuz = kod !== null;
    const s = belirsiz || eyaletUyumsuz ? undefined : adaylar[0];
    let dst;
    try { if (s) dst = dstImzasi(s.tz); } catch { /* Belirsiz saat dilimi çapa olamaz. */ }
    if (!s || !dst) {
      eslesmeyenler.push({ countryId: d.countryId, iso2, stateId: d.stateId, vakitIlceId: d.vakitIlceId,
        ad: nfcAd(d.ad), sebep: belirsiz ? "belirsiz-ulke-adayi" : eyaletUyumsuz ? "eyalet-uyumsuz-aday" : s ? "gecersiz-tz" : "ad-eslesmesi-yok",
        ...(eyaletUyumsuz ? { admin1Kodu: kod } : {}) });
      continue;
    }
    capalar.push({ countryId: d.countryId, iso2, stateId: d.stateId, vakitIlceId: d.vakitIlceId,
      diyanetAd: nfcAd(d.ad), geonameId: s.geonameId, ad: s.ad, lat: s.lat, lon: s.lon, tz: s.tz,
      admin1: s.admin1, nufus: s.nufus, eslemeSeviyesi: seviye + 1,
      capaYontemi: ["tam-eyalet", "kompakt-eyalet", "alternatif-eyalet", "ulke-nufus"][seviye], adaySayisi: adaylar.length, capaKaynagi: kaynak, ...(adVaryanti ? { adVaryanti } : {}) });
  }
  return { capalar, eslesmeyenler };
}

/** config/yurtdisi-ad-sozlugu.json doğrulaması (yapı; kimlik varlığı katalog üretiminde denetlenir). */
export function adSozluguDogrula(sozluk) {
  if (sozluk?.surum !== 1 || !Array.isArray(sozluk.capa) || !Array.isArray(sozluk.reddet) || !Array.isArray(sozluk.yerelAd)) throw Error("geçersiz ad sözlüğü");
  const anahtarlar = new Set();
  for (const k of [...sozluk.capa, ...sozluk.reddet]) {
    if (!/^[A-Z]{2}$/.test(k.iso2) || typeof k.diyanet !== "string" || !k.diyanet.trim()) throw Error(`geçersiz sözlük kaydı: ${JSON.stringify(k)}`);
    const a = `${k.iso2}:${nfcAd(k.diyanet)}`;
    if (anahtarlar.has(a)) throw Error(`tekrarlı sözlük kaydı: ${a}`);
    anahtarlar.add(a);
  }
  for (const k of sozluk.capa) if (!kimlik(k.geonameId) || !["ekzonim", "yazim", "tarihi", "ayni-ad"].includes(k.tur)) throw Error(`geçersiz sözlük çapası: ${k.diyanet}`);
  for (const k of sozluk.reddet) if (typeof k.sebep !== "string" || !k.sebep.trim()) throw Error(`gerekçesiz red: ${k.diyanet}`);
  const ids = new Set();
  for (const k of sozluk.yerelAd) {
    if (!kimlik(k.geonameId) || ids.has(k.geonameId) || bozukAdMi(k.adYerel) || typeof k.gerekce !== "string" || !k.gerekce.trim()) throw Error(`geçersiz yerel ad düzeltmesi: ${k.geonameId}`);
    ids.add(k.geonameId);
  }
  return sozluk;
}
export const BOS_SOZLUK = { surum: 1, capa: [], reddet: [], yerelAd: [] };

/**
 * Yazım/kısaltma toleranslı ek çapa (Damerau-Levenshtein ≤ 2 ya da "PART." gibi kesik kısaltmanın öneki), fail-closed:
 * aday Diyanet eyaletinin GeoNames admin1'inde (eyalet, çapalarının ≥%80'iyle tek admin1'e çözülüyorsa; çözülmüyorsa yalnız
 * cities5000 ve nüfus ≥ 5000), aynı eyaletin mevcut çapalarından biriyle aynı IANA tz'de, ilk harfi aynı, daha önce çapa
 * almamış ve en küçük mesafede TEK aday olmalı. Mesafe 1 için anahtar ≥ 6, mesafe 2 için ≥ 8 harf.
 */
export function toleransliCapalar({ eslesmeyenler, capalar, havuzlar }) {
  const capaliGeo = new Set(capalar.map((c) => c.geonameId));
  const eyaletCapalari = new Map();
  for (const c of capalar) { if (!eyaletCapalari.has(c.stateId)) eyaletCapalari.set(c.stateId, []); eyaletCapalari.get(c.stateId).push(c); }
  const eyaletAdmin1 = (stateId) => {
    const l = eyaletCapalari.get(stateId) ?? [];
    if (l.length < 3) return null;
    const say = new Map();
    for (const c of l) say.set(c.admin1, (say.get(c.admin1) ?? 0) + 1);
    const [enCok, n] = [...say].sort((a, b) => b[1] - a[1])[0];
    return n / l.length >= 0.8 ? enCok : null;
  };
  const yeni = [], kalan = [];
  for (const e of eslesmeyenler) {
    if (e.sebep !== "ad-eslesmesi-yok") { kalan.push(e); continue; }
    const tzler = new Set((eyaletCapalari.get(e.stateId) ?? []).map((c) => c.tz));
    const admin1 = eyaletAdmin1(e.stateId);
    const ham = diyanetAnaAd(e.ad), k = kompaktAnahtar(ham.replace(/\./g, " "));
    const kesik = /\.\s*$/.test(ham) || /[A-Za-z]{3,}\.(?=\s|$)/.test(ham.replace(/\b(St|Ste)\./gi, ""));
    let enIyi = null;
    if (tzler.size && k.length >= 6) for (const [havuzAdi, havuz] of havuzlar) {
      if (!admin1 && havuzAdi !== "cities5000") continue;
      const adaylar = new Map();
      for (const s of havuz) {
        if (s.iso2 !== e.iso2 || capaliGeo.has(s.geonameId) || !tzler.has(s.tz)) continue;
        if (admin1 ? s.admin1 !== admin1 : s.nufus < 5000) continue;
        for (const ad of [s.ad, s.adAscii, ...s.alternatifler]) {
          const kk = kompaktAnahtar(ad);
          if (!kk || kk[0] !== k[0]) continue;
          let mesafe;
          if (kesik && k.length >= 8 && kk.startsWith(k)) mesafe = 0.5;
          else { const dl = damerauLevenshtein(k, kk, 2); if (dl > 2 || (dl === 2 && k.length < 8) || dl === 0) continue; mesafe = dl; }
          if (!adaylar.has(s.geonameId) || adaylar.get(s.geonameId).mesafe > mesafe) adaylar.set(s.geonameId, { s, mesafe });
        }
      }
      if (!adaylar.size) continue;
      const enAz = Math.min(...[...adaylar.values()].map((a) => a.mesafe));
      const en = [...adaylar.values()].filter((a) => a.mesafe === enAz);
      enIyi = en.length === 1 ? en[0] : { belirsiz: true };
      break;
    }
    if (!enIyi || enIyi.belirsiz) { kalan.push(enIyi?.belirsiz ? { ...e, sebep: "tolerans-belirsiz" } : e); continue; }
    const s = enIyi.s;
    capaliGeo.add(s.geonameId);
    yeni.push({ countryId: e.countryId, iso2: e.iso2, stateId: e.stateId, vakitIlceId: e.vakitIlceId, diyanetAd: e.ad, geonameId: s.geonameId, ad: s.ad,
      lat: s.lat, lon: s.lon, tz: s.tz, admin1: s.admin1, nufus: s.nufus, eslemeSeviyesi: 6,
      capaYontemi: enIyi.mesafe === 0.5 ? "kisaltma-onek" : `yazim-dl${enIyi.mesafe}`, adaySayisi: 1, capaKaynagi: havuzlar.find(([, h]) => h.includes(s))[0] });
  }
  return { capalar: yeni, eslesmeyenler: kalan };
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

/** Komşu ihlali için büyük şehir nüfus alt sınırı. */
export const BUYUK_SEHIR_NUFUS = 10000;
/** Diyanet adının (ve ad varyantlarının) kompakt anahtarları. */
const diyanetAnahtarlari = (ad) => new Set([ad, ...diyanetAdVaryantlari(ad).flatMap(([, l]) => l)].map((x) => kompaktAnahtar(x.replace(/\./g, " "))).filter((k) => k.length >= 4));
/**
 * Kendi Diyanet kaydı varken komşu çapaya bağlanan büyük şehir: yakın-konumla eşlenmiş (nüfus ≥ BUYUK_SEHIR_NUFUS) bir
 * şehrin adlarından biri, aynı ülkede çapasız kalan bir Diyanet kaydıyla aynı (ya da DL ≤ 1, ≥ 6 harf, aynı ilk harf) ise ihlal.
 */
export function komsuIhlalleri(sehirler, eslesmeyenDiyanet, adlarFn) {
  const muaf = new Set(["kktc-guney-dislandi", "ulke-disi", "sozluk-red"]);
  const adaylar = eslesmeyenDiyanet.filter((e) => !muaf.has(e.sebep)).map((e) => ({ e, k: diyanetAnahtarlari(e.ad) }));
  const ihlaller = [];
  for (const s of sehirler) {
    if (s.eslemeYontemi !== "yakin-konum" || s.nufus < BUYUK_SEHIR_NUFUS) continue;
    const adK = new Set(adlarFn(s).map(kompaktAnahtar).filter((k) => k.length >= 4));
    for (const { e, k } of adaylar) {
      if (e.countryId !== s.countryId) continue;
      // Eyaleti bilinen (eyalet-uyumsuz-aday) kayıt yalnız kendi eyaletindeki büyük şehirle karşılaştırılır: başka eyaletteki adaş komşu değildir.
      if (e.admin1Kodu && s.admin1Kodu && e.admin1Kodu !== s.admin1Kodu) continue;
      const tut = [...k].some((dk) => adK.has(dk) || (dk.length >= 6 && [...adK].some((ak) => ak[0] === dk[0] && damerauLevenshtein(dk, ak, 1) <= 1)));
      if (tut) ihlaller.push({ sehirId: s.id, sehir: s.adYerel, nufus: s.nufus, vakitIlceId: s.vakitIlceId, diyanet: e.ad, diyanetVakitIlceId: e.vakitIlceId });
    }
  }
  return ihlaller;
}

export function resmiKatalogUret({ faz1Ulkeler, diyanetVerisi, geonamesAdmin1, geonamesSehirler, geonamesSehirlerIkincil = [], yerelAdlar = new Map(), azamiMesafeKm = 250, yil = 2026, adSozlugu = BOS_SOZLUK }) {
  if (!Number.isFinite(azamiMesafeKm) || azamiMesafeKm < 0 || !Number.isInteger(yil) || yil < 1900 || yil > 9999) throw Error("Geçersiz mesafe/yıl");
  adSozluguDogrula(adSozlugu);
  const ulkeler = [...(faz1Ulkeler.ulkeler ?? faz1Ulkeler)].sort((a, b) => a.countryId - b.countryId);
  if (new Set(ulkeler.map((u) => u.countryId)).size !== ulkeler.length || new Set(ulkeler.map((u) => u.iso2)).size !== ulkeler.length || ulkeler.some((u) => !kimlik(u.countryId) || u.countryId === 2 || !/^[A-Z]{2}$/.test(u.iso2))) throw Error("Geçersiz/tekrarlı Faz 1 ülkesi");
  if (ulkeler.some((u) => (u.iso2 === "CY") !== (u.countryId === 1))) throw Error("CY yalnız countryId=1 (KKTC) olabilir");
  const isoById = new Map(ulkeler.map((u) => [u.countryId, u.iso2]));
  const ey = diyanetVerisi.eyaletler.filter((e) => isoById.has(e.countryId)).map((e) => ({ ...e, iso2: isoById.get(e.countryId) }));
  const eyById = new Map(ey.map((e) => [e.id, e]));
  const tumSeh = diyanetVerisi.sehirler.filter((s) => eyById.has(s.stateId)).map((s) => ({ ...s, countryId: eyById.get(s.stateId).countryId, iso2: eyById.get(s.stateId).iso2 }));
  // KKTC sınır koruması: CY havuzlarından güney yerleşimleri, çapa ve kullanıcı listesine girmeden önce düşer.
  const kuzeySuz = (liste) => liste.filter((s) => s.iso2 !== "CY" || kktcKuzeyMi(s));
  const birincil = kuzeySuz(geonamesSehirler), ikincil = kuzeySuz(geonamesSehirlerIkincil);
  const birinciIdler = new Set(geonamesSehirler.map((s) => s.geonameId));
  const ikincilYalniz = ikincil.filter((s) => !birinciIdler.has(s.geonameId));
  const geoById = new Map([...birincil, ...ikincilYalniz].map((s) => [s.geonameId, s]));

  // 0) Ülke dışı Diyanet kayıtları (ör. CH içindeki VADUZ) ve sözlük kararları ad eşlemesinden önce uygulanır.
  const sozlukAnahtari = (iso2, ad) => `${iso2}:${kompaktAnahtar(ad)}`;
  const sozlukCapa = new Map(adSozlugu.capa.map((k) => [sozlukAnahtari(k.iso2, k.diyanet), k]));
  const sozlukRed = new Map(adSozlugu.reddet.map((k) => [sozlukAnahtari(k.iso2, k.diyanet), k]));
  const kullanilanSozluk = new Set();
  const onEslesmeyen = [], sozlukCapalari = [], seh = [];
  for (const d of tumSeh) {
    const a = sozlukAnahtari(d.iso2, d.ad);
    if (ulkeDisiMi(d.iso2, d.ad)) { onEslesmeyen.push({ countryId: d.countryId, iso2: d.iso2, stateId: d.stateId, vakitIlceId: d.vakitIlceId, ad: nfcAd(d.ad), sebep: "ulke-disi" }); continue; }
    if (sozlukRed.has(a)) { kullanilanSozluk.add(a); onEslesmeyen.push({ countryId: d.countryId, iso2: d.iso2, stateId: d.stateId, vakitIlceId: d.vakitIlceId, ad: nfcAd(d.ad), sebep: "sozluk-red", not: sozlukRed.get(a).sebep }); continue; }
    if (sozlukCapa.has(a)) {
      const k = sozlukCapa.get(a), s = geoById.get(k.geonameId);
      if (kullanilanSozluk.has(a)) throw Error(`Sözlük anahtarı birden çok Diyanet kaydına düşüyor: ${a}`);
      if (!s || s.iso2 !== d.iso2) throw Error(`Sözlük çapası GeoNames havuzunda yok/ülke dışı: ${k.diyanet} → ${k.geonameId}`);
      dstImzasi(s.tz, yil);
      kullanilanSozluk.add(a);
      sozlukCapalari.push({ countryId: d.countryId, iso2: d.iso2, stateId: d.stateId, vakitIlceId: d.vakitIlceId, diyanetAd: nfcAd(d.ad), geonameId: s.geonameId, ad: s.ad,
        lat: s.lat, lon: s.lon, tz: s.tz, admin1: s.admin1, nufus: s.nufus, eslemeSeviyesi: 0, capaYontemi: `sozluk-${k.tur}`, adaySayisi: 1,
        capaKaynagi: birinciIdler.has(s.geonameId) ? "cities5000" : "cities500" });
      continue;
    }
    seh.push(d);
  }
  const kullanilmayan = [...sozlukCapa.keys(), ...sozlukRed.keys()].filter((a) => !kullanilanSozluk.has(a) && isoById.size && [...isoById.values()].includes(a.slice(0, 2)));
  if (kullanilmayan.length) throw Error(`Sözlükte Diyanet kaydına düşmeyen anahtar: ${kullanilmayan.join(", ")}`);

  const ilk = diyanetCapalariniKoordinatla({ diyanetEyaletler: ey, diyanetSehirler: seh, geonamesAdmin1, geonamesSehirler: birincil });
  const kalan = new Set(ilk.eslesmeyenler.map((e) => e.vakitIlceId));
  const ikinci = ikincil.length && kalan.size ? diyanetCapalariniKoordinatla({ diyanetEyaletler: ey, diyanetSehirler: seh.filter((s) => kalan.has(s.vakitIlceId)),
    geonamesAdmin1, geonamesSehirler: ikincilYalniz, ulkeSeviyesiTekil: true, kaynak: "cities500" }) : { capalar: [], eslesmeyenler: ilk.eslesmeyenler };
  // Aynı GeoNames yerleşimine sözlükle bağlanan kayıt varsa ad eşlemesi o yerleşimi ikinci kez almaz (sözlük önceliklidir).
  const adCapalari = [...ilk.capalar, ...ikinci.capalar];
  const tolerans = toleransliCapalar({ eslesmeyenler: ikinci.eslesmeyenler, capalar: [...sozlukCapalari, ...adCapalari], havuzlar: [["cities5000", birincil], ["cities500", ikincilYalniz]] });
  const eslesmeyenDiyanet = [...onEslesmeyen, ...tolerans.eslesmeyenler].map((e) => e.countryId === 1 && kktcGuneyAdiMi(e.ad) ? { ...e, sebep: "kktc-guney-dislandi" } : e)
    .sort((a, b) => a.vakitIlceId - b.vakitIlceId);
  const capalar = [...sozlukCapalari, ...adCapalari, ...tolerans.capalar].map((c) => ({ ...c, dst: dstImzasi(c.tz, yil) })).sort((a, b) => a.vakitIlceId - b.vakitIlceId);
  const diyanetKktcAnahtarlari = new Set(tumSeh.filter((s) => s.countryId === 1).flatMap((s) => [s.ad, s.adYerel]).filter(Boolean).map(kompaktAnahtar).filter(Boolean));
  const ozelYerel = new Map(adSozlugu.yerelAd.map((k) => [k.geonameId, k.adYerel]));
  const kullanilanOzel = new Set();
  const yerelAdKaynaklari = { tercihli: 0, "yerel-dil": 0, "diyanet-dogrulanmis": 0, duzeltme: 0, "geonames-ad": 0 };
  const eyaletler = {}, sehirler = {}, istatistikler = [], tumDusurulen = [];
  for (const u of ulkeler) {
    const kktc = u.iso2 === "CY";
    // KKTC kullanıcı listesi: cities5000 İskele/Geçitkale gibi kuzey ilçe merkezlerini içermediği için yalnız CY'de kuzey-süzülmüş cities500.
    const havuz = (kktc && ikincil.some((s) => s.iso2 === "CY") ? [...birincil, ...ikincilYalniz] : birincil).filter((s) => s.iso2 === u.iso2 && !COP_KODLARI.has(s.kod));
    // Başka yerleşimin adı yerel ad olamaz: ülke içindeki bütün GeoNames adlarından kompakt anahtar → kimlik kümesi.
    const digerAdlar = new Map();
    const adEkle = (k, id) => { if (!k) return; if (!digerAdlar.has(k)) digerAdlar.set(k, new Set()); digerAdlar.get(k).add(id); };
    for (const s of havuz) for (const ad of [s.ad, s.adAscii, ...s.alternatifler]) adEkle(adAnahtari(ad), s.geonameId);
    const yerelAd = (geonameId, ad, admin1) => {
      if (ozelYerel.has(geonameId)) kullanilanOzel.add(geonameId);
      const y = yerelAdSec({ ad, adlar: yerelAdlar.get(geonameId) ?? [], diller: yerelDiller(u.iso2, admin1), diyanetAnahtarlari: kktc ? diyanetKktcAnahtarlari : null,
        geonameId, digerAdlar, ozel: ozelYerel.get(geonameId), iso2: u.iso2 });
      yerelAdKaynaklari[y.kaynak]++;
      return y.ad;
    };
    let admin, eyaletBul;
    if (kktc) {
      // KKTC: 6 resmî ilçe; yerleşim → ilçe ataması kimlikle (tabloda olmayan kuzey yerleşimi = hata).
      admin = KKTC_ILCELER;
      eyaletler[u.countryId] = KKTC_ILCELER.map((e) => ({ id: e.id, kod: e.kod, ad: e.ad, adYerel: e.ad })).sort((a, b) => sirala(a.ad, b.ad) || a.id - b.id);
      yerelAdKaynaklari.duzeltme += KKTC_ILCELER.length;
      eyaletBul = (s) => { const id = KKTC_ILCE_ATAMA.get(s.geonameId); if (!id) throw Error(`KKTC ilçe ataması yok: ${s.geonameId} ${s.ad}`); return id; };
    } else {
      admin = geonamesAdmin1.filter((a) => a.iso2 === u.iso2);
      const adminByCode = new Map(admin.map((a) => [a.admin1, a]));
      eyaletler[u.countryId] = admin.map((a) => ({ id: a.geonameId, kod: a.kod, ad: u.iso2 === "AZ" ? azYazim(nfcAd(a.ad)) : nfcAd(a.ad), adYerel: yerelAd(a.geonameId, a.ad, a.admin1) }))
        .sort((a, b) => sirala(a.ad, b.ad) || a.id - b.id);
      eyaletBul = (s) => adminByCode.get(s.admin1)?.geonameId ?? null;
    }
    const ulkeCapalari = capalar.filter((c) => c.countryId === u.countryId);
    const dogrudan = new Map();
    for (const c of [...ulkeCapalari].sort((a, b) => a.eslemeSeviyesi - b.eslemeSeviyesi || a.vakitIlceId - b.vakitIlceId)) if (!dogrudan.has(c.geonameId)) dogrudan.set(c.geonameId, c);
    const tzCapalari = new Map();
    for (const c of ulkeCapalari) { if (!tzCapalari.has(c.tz)) tzCapalari.set(c.tz, []); tzCapalari.get(c.tz).push(c); }
    const kaynakSatir = new Map();
    sehirler[u.countryId] = havuz.map((s) => {
      kaynakSatir.set(s.geonameId, s);
      const kayit = { id: s.geonameId, ad: nfcAd(s.ad), adYerel: yerelAd(s.geonameId, s.ad, s.admin1), eyaletId: eyaletBul(s),
        admin1Kodu: `${u.iso2}.${s.admin1}`, lat: s.lat, lon: s.lon, tz: s.tz, nufus: s.nufus };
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
    const komsu = komsuIhlalleri(sehirler[u.countryId].map((s) => ({ ...s, countryId: u.countryId })), eslesmeyenDiyanet, (s) => {
      const k = kaynakSatir.get(s.id); return [s.ad, s.adYerel, k.adAscii, ...k.alternatifler]; });
    // Komşu kapısı fail-closed: kendi Diyanet kaydı çapasız kalan büyük şehir komşu çapanın vaktini almaz; eşleşmesiz kalır
    // (sözlükle kendi kaydına çapalanana kadar). Sayaç komsuDusurulen; kapı (komsuIhlali) bu şehirler için 0 olur.
    const komsuIdler = new Set(komsu.map((k) => k.sehirId));
    sehirler[u.countryId] = sehirler[u.countryId].map((s) => {
      if (!komsuIdler.has(s.id)) return s;
      const { vakitIlceId, eslemeYontemi, capaGeonameId, mesafeKm, ...kayit } = s;
      return { ...kayit, eslesti: false, sebep: "kendi-diyanet-kaydi-capasiz" };
    });
    const ss = sehirler[u.countryId];
    tumDusurulen.push(...komsu);
    istatistikler.push({ countryId: u.countryId, iso2: u.iso2, ad: nfcAd(u.ad), resmiEyalet: admin.length, resmiSehir: ss.length,
      diyanetSehir: tumSeh.filter((s) => s.countryId === u.countryId).length, capalananDiyanet: ulkeCapalari.length,
      capalananIkincil: ulkeCapalari.filter((c) => c.capaKaynagi === "cities500").length,
      capalananSozluk: ulkeCapalari.filter((c) => c.capaYontemi.startsWith("sozluk-")).length,
      capalananTolerans: ulkeCapalari.filter((c) => c.eslemeSeviyesi === 6).length,
      dogrudan: ss.filter((s) => s.eslemeYontemi === "dogrudan").length, yakinKonum: ss.filter((s) => s.eslemeYontemi === "yakin-konum").length,
      eslesmeyen: ss.filter((s) => !s.eslesti).length, caprazTzIhlali: 0, maksMesafeKm: Math.max(0, ...ss.map((s) => s.mesafeKm ?? 0)),
      admin1Eksik: ss.filter((s) => s.eyaletId === null).length, komsuIhlali: 0, komsuDusurulen: komsuIdler.size });
  }
  const ozelFazla = [...ozelYerel.keys()].filter((id) => !kullanilanOzel.has(id));
  if (ozelFazla.length) throw Error(`Yerel ad düzeltmesi katalogda olmayan kimliğe: ${ozelFazla.join(", ")}`);
  const katalog = { ulkeler: ulkeler.map((u) => ({ id: u.countryId, iso2: u.iso2, ad: nfcAd(u.ad), adYerel: nfcAd(u.adYerel ?? u.ad) })), eyaletler, sehirler,
    meta: { surum: 1, yil, azamiMesafeKm, caprazTzIhlali: 0, kirikIdSayisi: 0, kktcGuneyIhlali: 0, komsuIhlali: 0, komsuDusurulen: new Set(tumDusurulen.map((k) => k.sehirId)).size, bozukAdSayisi: 0, istatistikler, yerelAdKaynaklari, capalar, eslesmeyenDiyanet,
      ...(tumDusurulen.length ? { komsuDusurulenler: tumDusurulen } : {}),
      kapsam: "Kullanıcı listesi GeoNames cities5000 (nüfusu >5000 veya PPLA) ve admin1CodesASCII; KKTC (countryId=1) için kuzey-süzülmüş cities500. cities500 diğer ülkelerde yalnız Diyanet çapa koordinatı havuzudur (cities5000'de eşleşmeyen kayıtlar; ülke düzeyinde yalnız tekil aday). Semt/tarihî/terk edilmiş yerleşimler (PPLX, PPLH, PPLQ, PPLW), arrondissement/Kreis bölümleri, GeoNames düzeltme notları, sayım bölgeleri, yol/metro kayıtları ve ülke dışı kayıtlar (GB Dhekelia, CH Vaduz) kullanıcı listesine girmez; PPLX yalnız Diyanet semt kaydının çapa koordinatı olarak kullanılır. Bütün yerleşimlerin/hukuken resmî sicilin tamamı değildir.",
      adlar: "ad: GeoNames name alanı (NFC; AZ'de ǝ→ə). adYerel: config/yurtdisi-ad-sozlugu.json gerekçeli düzeltmesi; yoksa alternateNamesV2'den ülkenin (CH/BE/CA-QC için bölgenin) resmî yerel dilinde isPreferredName=1, tarihi/argo/süresi bitmiş olmayan ad (İngilizce ülkelerde GeoNames adı korunur); yoksa İngilizce dışı yerel dilde tekilleşen ad (hareke/aksan eşdeğerleri ve idari ekli biçimler tek ada iner); AZ'de ə içeren ad; KKTC'de Diyanet adıyla doğrulanan alternatif ad; son çare GeoNames name. Başka yerleşimin adı ve kısaltmalı biçimler yerel ad olamaz. Unicode NFC.",
      eslemeSiniri: "Ad/eyalet/nüfus tabanlı çapa koordinatları aday eşlemedir; yakın konum aynı tz/DST olsa da namaz vakitlerinin birebir doğruluğunu kanıtlamaz. Diyanet ad sözlüğü (ekzonim/tarihî ad/yazım) GeoNames kimliğine sabitlenir; yazım toleransı (Damerau-Levenshtein ≤ 2) yalnız aynı eyalet + aynı IANA tz + tek aday ile uygulanır. Vakit üretilmez; mevcut üretim katalogları değiştirilmez.",
      cyUyarisi: "GeoNames CY kapsamı Kıbrıs adasıdır. countryId=1 çıktısı fail-closed süzülür: yalnız temkinli KKTC çokgeni içindeki (Yeşil Hat kuzeyi) yerleşimler ve bölünmüş başkent Lefkoşa (GeoNames 146268); açık güney ad listesi (Limassol, Larnaca, Paphos, Paralimni, Ayia Napa, Protaras, Pyla vb.) ve CY.05/CY.06 dışlanır. Eyaletler KKTC'nin 6 resmî ilçesidir (Lefkoşa, Gazimağusa, Girne, Güzelyurt, İskele, Lefke); kimlik ilçe merkezinin GeoNames kimliğidir ve yerleşimler ilçelere kimlikle atanır. Diyanet countryId=1 içindeki güney kayıtları (LARNAKA, LIMASOL, BAF, PILE) çapalanmaz. Mobil üretime bağlanmamıştır." } };
  resmiKatalogDogrula(katalog, diyanetVerisi);
  return katalog;
}

export function resmiKatalogDogrula(katalog, diyanetVerisi) {
  const eyById = new Map(diyanetVerisi.eyaletler.map((e) => [e.id, e]));
  const diyanetById = new Map(diyanetVerisi.sehirler.map((s) => [s.vakitIlceId, { ...s, countryId: eyById.get(s.stateId)?.countryId }]));
  const capaById = new Map(katalog.meta.capalar.map((c) => [c.vakitIlceId, c]));
  const imzalar = new Map();
  const imza = (tz) => { if (!imzalar.has(tz)) imzalar.set(tz, dstImzasi(tz, katalog.meta.yil)); return imzalar.get(tz); };
  let caprazTzIhlali = 0, kirikIdSayisi = 0, kktcGuneyIhlali = 0, bozukAdSayisi = 0;
  const bozukOrnek = [];
  const adDenetle = (ad, yer) => { if (bozukAdMi(ad)) { bozukAdSayisi++; if (bozukOrnek.length < 10) bozukOrnek.push(`${yer}: ${ad}`); } };
  // BG/MK alfabe tutarlılığı: eyalet/şehir adlarında Kiril harf bozuk ad sayılır.
  const alfabeDenetle = (iso2, x, yer) => { if (LATIN_ULKELER.has(iso2) && (kirilMi(x.ad) || kirilMi(x.adYerel))) { bozukAdSayisi++; if (bozukOrnek.length < 10) bozukOrnek.push(`${iso2} ${yer} alfabe: ${x.adYerel}`); } };
  for (const c of katalog.meta.capalar) {
    if (!diyanetById.has(c.vakitIlceId) || diyanetById.get(c.vakitIlceId).countryId !== c.countryId) kirikIdSayisi++;
    if (c.dst !== imza(c.tz)) caprazTzIhlali++;
    if ((c.countryId === 1 || c.iso2 === "CY") && !kktcKuzeyMi({ geonameId: c.geonameId, ad: c.ad, lat: c.lat, lon: c.lon, admin1: c.admin1 })) kktcGuneyIhlali++;
  }
  for (const u of katalog.ulkeler) {
    const adminSet = new Set(katalog.eyaletler[u.id].map((e) => e.id));
    const ids = new Set();
    if (u.iso2 === "CY" || u.id === 1) {
      if (adminSet.size !== KKTC_ILCELER.length || [...adminSet].some((id) => !KKTC_ILCE_IDLERI.has(id))) kktcGuneyIhlali++;
      for (const e of katalog.eyaletler[u.id]) if (kktcGuneyAdiMi(e.ad) || kktcGuneyAdiMi(e.adYerel)) kktcGuneyIhlali++;
      for (const s of katalog.sehirler[u.id]) if (!kktcKuzeyMi({ geonameId: s.id, ad: s.ad, adAscii: s.adYerel, lat: s.lat, lon: s.lon, admin1: s.admin1Kodu.slice(3) }) || KKTC_ILCE_ATAMA.get(s.id) !== s.eyaletId) kktcGuneyIhlali++;
    }
    for (const e of katalog.eyaletler[u.id]) { if (e.adYerel !== e.adYerel.normalize("NFC") || !e.adYerel.trim()) throw Error("Eyalet yerel adı NFC bozuk"); adDenetle(e.ad, `${u.iso2} eyalet`); adDenetle(e.adYerel, `${u.iso2} eyalet`); alfabeDenetle(u.iso2, e, "eyalet"); }
    for (const s of katalog.sehirler[u.id]) {
      if (!kimlik(s.id) || ids.has(s.id) || s.ad !== s.ad.normalize("NFC") || s.adYerel !== s.adYerel.normalize("NFC") || !s.adYerel.trim()) throw Error("Şehir kimliği/NFC bozuk");
      ids.add(s.id);
      adDenetle(s.ad, `${u.iso2} şehir`); adDenetle(s.adYerel, `${u.iso2} şehir`); alfabeDenetle(u.iso2, s, "şehir");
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
  for (const u of katalog.ulkeler) adDenetle(u.ad, "ülke");
  // Komşu ihlali katalog adlarıyla bağımsız olarak yeniden sayılır (üretimdeki alternatif adlı sayım daha geniştir).
  const komsu = katalog.ulkeler.flatMap((u) => komsuIhlalleri(katalog.sehirler[u.id].map((s) => ({ ...s, countryId: u.id })), katalog.meta.eslesmeyenDiyanet, (s) => [s.ad, s.adYerel]));
  const komsuIhlali = Math.max(komsu.length, katalog.meta.komsuIhlali ?? 0);
  if (kirikIdSayisi || caprazTzIhlali || kktcGuneyIhlali || bozukAdSayisi || komsuIhlali) {
    const ornek = [...bozukOrnek, ...(katalog.meta.komsuIhlalleri ?? komsu).slice(0, 10).map((k) => `komşu: ${k.sehir} (${k.nufus}) ↔ Diyanet ${k.diyanet} #${k.diyanetVakitIlceId}`)];
    throw Error(`Güvenlik kapısı: kirikIdSayisi=${kirikIdSayisi}, caprazTzIhlali=${caprazTzIhlali}, kktcGuneyIhlali=${kktcGuneyIhlali}, bozukAdSayisi=${bozukAdSayisi}, komsuIhlali=${komsuIhlali}${ornek.length ? `\n  ${ornek.join("\n  ")}` : ""}`);
  }
  return { caprazTzIhlali, kirikIdSayisi, kktcGuneyIhlali, bozukAdSayisi, komsuIhlali };
}
