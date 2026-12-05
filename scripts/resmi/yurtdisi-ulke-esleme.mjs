// Diyanet yurt dışı ülke kimliği (countryId) → ISO 3166-1 alpha-2 / ISO 3166-2, CLDR Türkçe ad ve yerel ad.
// Saf modül (ağ yok). config/yurtdisi-ulke-esleme.json bu modülle üretilir ve doğrulanır:
//   node scripts/yurtdisi-ulke-esleme-uret.mjs            (docs/v1/yurtdisi/ulkeler-tumu.json + Node ICU/CLDR)
// Ad kaynağı: Intl.DisplayNames (Node'un gömülü ICU/CLDR verisi); yerel dil CLDR likelySubtags (und-XX → dil).

export const KKTC_ID = 1;
export const TURKIYE_ID = 2;

/** Diyanet countryId → ISO 3166-1 alpha-2 (Diyanet 4 Aralık 2026 tam listesi, 207 kayıt; Türkiye hariç). */
export const ISO_TABLOSU = {
  1: "CY", 3: "MC", 4: "NL", 5: "AZ", 6: "EE", 7: "HU", 8: "IT", 9: "BA", 10: "VA", 11: "BE", 12: "SE", 13: "DE", 14: "SK", 15: "GB",
  16: "CZ", 17: "AD", 18: "XK", 19: "SI", 20: "LV", 21: "FR", 22: "GR", 23: "ES", 24: "MT", 25: "AL", 26: "DK", 27: "RS", 28: "MK",
  29: "UA", 30: "HR", 31: "LU", 32: "IE", 33: "US", 34: "ME", 35: "AT", 36: "NO", 37: "RO", 38: "LI", 39: "PL", 40: "UA", 41: "FI",
  42: "LB", 44: "BG", 45: "PT", 46: "MD", 47: "LT", 48: "GL", 49: "CH", 51: "BM", 52: "CA", 53: "MX", 54: "BS", 55: "MW", 56: "VU",
  57: "CO", 58: "GD", 59: "AU", 60: "MN", 61: "CN", 62: "GE", 63: "GQ", 64: "SA", 65: "BI", 66: "CW", 67: "ZA", 68: "PR", 69: "PE",
  70: "HT", 71: "TG", 72: "DO", 73: "LR", 74: "LK", 75: "UG", 76: "NP", 77: "PK", 79: "GA", 80: "CF", 81: "RW", 82: "GY", 83: "BO",
  84: "NE", 85: "FM", 86: "DZ", 87: "MQ", 88: "KM", 89: "PA", 90: "AG", 91: "BF", 92: "KZ", 93: "AE", 94: "QA", 95: "ET", 96: "TT",
  97: "BN", 98: "MG", 99: "GT", 100: "MO", 101: "TJ", 102: "SN", 103: "MV", 104: "AM", 105: "HN", 106: "MR", 107: "MY", 108: "TW",
  109: "GM", 110: "TZ", 111: "GN", 112: "RE", 113: "HK", 114: "KE", 115: "NC", 116: "JP", 117: "ID", 118: "TN", 119: "JM", 120: "CI",
  122: "IS", 123: "DM", 124: "IQ", 125: "AI", 126: "PH", 127: "NG", 128: "KR", 129: "SD", 130: "TO", 131: "UZ", 132: "BH", 133: "KW",
  134: "LA", 135: "VN", 136: "LC", 137: "TH", 138: "SC", 139: "EC", 140: "AO", 141: "NI", 142: "KP", 143: "GH", 144: "CV", 145: "MA",
  146: "BR", 147: "MS", 148: "YE", 149: "PW", 150: "SO", 151: "MZ", 152: "ML", 153: "AW", 154: "MM", 155: "BT", 156: "TD", 157: "YT",
  158: "ZM", 159: "TM", 160: "DJ", 161: "KH", 162: "CR", 163: "SJ", 164: "MU", 165: "SV", 166: "AF", 167: "BW", 168: "KG", 169: "GU",
  170: "SZ", 171: "GP", 172: "SR", 173: "OM", 174: "LS", 175: "ER", 176: "TL", 177: "BD", 178: "NU", 179: "SG", 180: "CD", 181: "BJ",
  182: "BZ", 183: "PN", 184: "CM", 185: "PG", 186: "VE", 187: "IN", 188: "BB", 189: "EG", 191: "SY", 192: "JO", 193: "NZ", 194: "PY",
  196: "NA", 197: "FJ", 198: "WS", 199: "AR", 200: "CL", 201: "UY", 202: "IR", 203: "LY", 204: "PS", 205: "IL", 206: null, 207: "RU",
  208: "BY", 209: "CU", 210: "SL", 212: "IM", 213: "SH", 214: "SS", 216: "ZW",
};

/** ISO 3166-1 listesinde bağımlı/özerk bölge olarak yer alan kayıtlar (egemen devlet değil). */
const BAGIMLI = new Set(["GL", "BM", "CW", "PR", "MQ", "MO", "RE", "HK", "NC", "AI", "MS", "AW", "YT", "SJ", "GU", "GP", "NU", "PN", "IM"]);

/**
 * Özel kayıtlar: ISO alt bölümü (3166-2) veya GeoNames süzgeci ile ayrılan Diyanet ülkeleri. `onay`: kullanıcı/hukuk
 * onayı ile kesinleşecek siyasi sınır kararı; katalog üretimi bu süzgeçleri uygular, kararın kendisini değiştirmez.
 */
export const OZEL = {
  1: { tur: "kktc", ad: "Kuzey Kıbrıs Türk Cumhuriyeti", adYerel: "Kuzey Kıbrıs Türk Cumhuriyeti", iso3166_2: null, yerelDil: "tr",
    geonames: { iso2: "CY", suzgec: "kktc-kuzey" },
    not: "ISO 3166-1'de KKTC kodu yoktur; GeoNames CY kaydının yalnız Yeşil Hat kuzeyi (KKTC çokgeni) kullanılır. 6 ilçe: Lefkoşa, Gazimağusa, Girne, Güzelyurt, İskele, Lefke." },
  29: { tur: "alt-bolge", ad: "Kırım", adYerel: "Крим / Qırım", iso3166_2: "UA-43",
    geonames: { iso2: "UA", admin1: ["11", "20"] }, onay: true,
    not: "ISO 3166-2 UA-43 (Kırım) ve UA-40 (Sivastopol); GeoNames UA.11 + UA.20. Diyanet ayrı ülke kimliği verir." },
  40: { geonames: { iso2: "UA", admin1Haric: ["11", "20"] }, onay: true, not: "Kırım (countryId 29) hariç Ukrayna." },
  204: { geonames: { iso2: "PS", ekAdmin1: ["IL.WE"] }, onay: true,
    not: "ISO 3166-1 PS. GeoNames'in IL.WE (Batı Şeria) kayıtları Filistin'e katılır; Kudüs (countryId 206) ayrıdır." },
  205: { geonames: { iso2: "IL", admin1Haric: ["WE"], geonameHaric: [281184] }, onay: true,
    not: "IL.WE (Batı Şeria) ve Kudüs (GeoNames 281184) hariç." },
  206: { tur: "ozel-sehir", ad: "Kudüs", adYerel: "القدس / ירושלים", iso3166_2: null,
    geonames: { geonameIdler: [281184] }, onay: true,
    not: "ISO 3166'da ayrı kodu yoktur; Diyanet ayrı ülke kimliği verir. Yalnız Kudüs şehri (GeoNames 281184)." },
  213: { tur: "alt-bolge", iso3166_2: "SH-AC", cldrKod: "AC", geonames: { iso2: "SH", admin1: ["01"] },
    not: "ISO 3166-2 SH-AC (Ascension); GeoNames SH.01." },
  154: { ad: "Myanmar", not: "CLDR Türkçe uzun adı parantezli (Myanmar (Burma)); kısa biçim CLDR'de yok." },
  18: { not: "XK, ISO 3166 kullanıcı atamalı koddur (CLDR ve GeoNames ile aynı)." },
  108: { onay: true, not: "ISO 3166-1 TW; Türkçe ad CLDR." },
};

// CLDR uzun adında idari ek ya da parantez varsa CLDR kısa ad (Filistin, Hong Kong, Makao, Myanmar); yerel ad da kısa biçimde.
const KISA_AD_KALIBI = /Bölgeleri$|ÖİB$|\(/;

function displayAd(locale, kod, style) {
  const dn = new Intl.DisplayNames([locale], { type: "region", style });
  // ICU bu dil için veri taşımıyorsa varsayılan dile düşer: o durumda ad kullanılmaz.
  if (dn.resolvedOptions().locale.split("-")[0] !== locale.split("-")[0]) return null;
  const ad = dn.of(kod);
  return ad && ad !== kod ? ad : null;
}

/** [iso2] için CLDR Türkçe ad ve ülkenin olası birincil dilinde (likelySubtags) yerel ad; [cldrKod] ISO 3166-2 alt bölümünün CLDR bölge kodu (ör. AC). */
function cldrAdlari(iso2, cldrKod = iso2) {
  const uzun = displayAd("tr", cldrKod, "long");
  const kisa = KISA_AD_KALIBI.test(uzun ?? "") ? displayAd("tr", cldrKod, "short") : null;
  const style = kisa ? "short" : "long";
  const l = new Intl.Locale(`und-${cldrKod}`).maximize();
  const yerel = displayAd(`${l.language}-${l.script}-${cldrKod}`, cldrKod, style) ?? displayAd("en", cldrKod, style);
  if (!uzun || !yerel) throw Error(`CLDR adı yok: ${cldrKod}`);
  return { ad: kisa ?? uzun, adYerel: yerel, dil: displayAd(`${l.language}-${l.script}-${cldrKod}`, cldrKod, style) ? l.language : "en" };
}

/**
 * Eşleme tablosunu üretir. [ulkelerTumu]: Diyanet ham ülke listesi [{id, ad, adYerel?}] (Türkiye hariç).
 * [faz1]: mevcut Faz 1 ülkeleri; onların Türkçe/yerel adları (ör. çok dilli Belçika) aynen korunur.
 */
export function ulkeEslemeUret(ulkelerTumu, { faz1 = [] } = {}) {
  const faz1ById = new Map(faz1.map((u) => [u.countryId, u]));
  const ulkeler = [...ulkelerTumu].filter((u) => u.id !== TURKIYE_ID).sort((a, b) => a.id - b.id).map((u) => {
    if (!(u.id in ISO_TABLOSU)) throw Error(`ISO tablosunda olmayan Diyanet ülkesi: ${u.id} ${u.ad}`);
    const iso2 = ISO_TABLOSU[u.id], o = OZEL[u.id] ?? {}, f = faz1ById.get(u.id);
    const cldr = iso2 ? cldrAdlari(iso2, o.cldrKod) : null;
    const ad = (o.ad ?? f?.ad ?? cldr.ad).normalize("NFC");
    const adYerel = (o.adYerel ?? f?.adYerel ?? cldr.adYerel).normalize("NFC");
    return {
      countryId: u.id, diyanetAd: u.ad.normalize("NFC"), iso2, iso3166_2: o.iso3166_2 ?? null,
      tur: o.tur ?? (BAGIMLI.has(iso2) ? "bagimli-bolge" : "ulke"), ad, adYerel,
      adKaynagi: o.ad ? "elle" : f ? "faz1" : "cldr", yerelDil: o.yerelDil ?? cldr?.dil ?? null,
      geonames: o.geonames ?? { iso2 }, faz1: Boolean(f), ...(o.onay ? { onayGerekli: true } : {}), ...(o.not ? { not: o.not } : {}),
    };
  });
  const tablo = { surum: 1, kaynak: { diyanet: "docs/v1/yurtdisi/ulkeler-tumu.json", cldr: process.versions.cldr ?? null, icu: process.versions.icu ?? null },
    ulkeSayisi: ulkeler.length, ulkeler };
  ulkeEslemeDogrula(tablo, ulkelerTumu);
  return tablo;
}

/** Fail-closed: her Diyanet ülkesi tam bir kez; ISO biçimi; GeoNames kapsamı çakışmasız; adlar NFC ve büyük harf değil. */
export function ulkeEslemeDogrula(tablo, ulkelerTumu = null) {
  if (tablo?.surum !== 1 || !Array.isArray(tablo.ulkeler) || tablo.ulkeSayisi !== tablo.ulkeler.length) throw Error("geçersiz ülke eşleme tablosu");
  const idler = new Set();
  const kapsam = new Map(); // iso2 → [{countryId, geonames}]
  for (const u of tablo.ulkeler) {
    if (!Number.isSafeInteger(u.countryId) || u.countryId <= 0 || u.countryId === TURKIYE_ID || idler.has(u.countryId)) throw Error(`geçersiz/tekrarlı countryId: ${u.countryId}`);
    idler.add(u.countryId);
    if (u.iso2 !== null && !/^[A-Z]{2}$/.test(u.iso2)) throw Error(`geçersiz iso2: ${u.countryId}`);
    if (u.iso3166_2 !== null && !/^[A-Z]{2}-[A-Z0-9]{1,3}$/.test(u.iso3166_2)) throw Error(`geçersiz ISO 3166-2: ${u.countryId}`);
    for (const ad of [u.ad, u.adYerel]) {
      if (typeof ad !== "string" || !ad.trim() || ad !== ad.normalize("NFC")) throw Error(`ad NFC değil/boş: ${u.countryId}`);
      if (/\p{Lu}{4,}/u.test(ad) && ad === ad.toUpperCase() && /\p{L}/u.test(ad) && ad.toLowerCase() !== ad) throw Error(`ad tamamı büyük harf: ${u.countryId} ${ad}`);
      if (/ǝ/.test(ad)) throw Error(`ǝ (U+01DD) içeren ad: ${u.countryId}`);
    }
    const g = u.geonames;
    if (!g || (!g.iso2 && !g.geonameIdler)) throw Error(`GeoNames kapsamı yok: ${u.countryId}`);
    if (g.iso2) { if (!kapsam.has(g.iso2)) kapsam.set(g.iso2, []); kapsam.get(g.iso2).push(u); }
  }
  // Aynı GeoNames ülkesini paylaşan kayıtlar admin1 ile ayrık olmalı (Ukrayna/Kırım).
  for (const [iso2, liste] of kapsam) {
    if (liste.length === 1) continue;
    const tumu = liste.filter((u) => !u.geonames.admin1);
    const parcali = liste.filter((u) => u.geonames.admin1);
    if (tumu.length > 1) throw Error(`GeoNames ${iso2} birden çok ülkeye tamamen atanmış`);
    const parcaKodlar = parcali.flatMap((u) => u.geonames.admin1);
    if (new Set(parcaKodlar).size !== parcaKodlar.length) throw Error(`GeoNames ${iso2} admin1 çakışması`);
    for (const u of tumu) for (const k of parcaKodlar) if (!(u.geonames.admin1Haric ?? []).includes(k)) throw Error(`GeoNames ${iso2}.${k} iki ülkede`);
  }
  if (ulkelerTumu) {
    const beklenen = new Set(ulkelerTumu.filter((u) => u.id !== TURKIYE_ID).map((u) => u.id));
    if (beklenen.size !== idler.size || [...beklenen].some((id) => !idler.has(id))) throw Error("eşleme tablosu Diyanet ülke listesiyle birebir değil");
  }
  return { ulkeSayisi: idler.size };
}
