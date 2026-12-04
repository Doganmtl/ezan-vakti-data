// Yurt dışı katalog çekici, Unicode NFC orijinal yazım koruyucu ve saat-dilimi güvenli yakın konum eşleyici.
// Saf / bağımlılık enjeksiyonlu modül: kendi başına canlı ağ isteği atmaz.

const RAD = Math.PI / 180;
const DUNYA_YARICAP_KM = 6371.0088;

/** Resmî adı Unicode NFC biçiminde, yerel harf ve aksanları koruyarak döndürür. */
export function nfcAd(ad) {
  if (typeof ad !== "string") throw Error("ad metin olmalı");
  const temiz = ad.replace(/\s+/g, " ").trim().normalize("NFC");
  if (!temiz) throw Error("boş ad");
  return temiz;
}

/** Yalnız arama/indeks katmanı için aksansız küçük harf anahtarı üretir; kaynak adın üzerine yazılmaz. */
export function aramaAnahtari(ad) {
  return nfcAd(ad)
    .replace(/İ/g, "i")
    .replace(/I/g, "ı")
    .toLowerCase()
    .replace(/ı/g, "i")
    .replace(/ß/g, "ss")
    .replace(/ł/g, "l")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .normalize("NFC");
}

/** İki koordinat arasındaki büyük daire mesafesini (km) hesaplar. */
export function haversineKm(lat1, lon1, lat2, lon2) {
  for (const [v, min, max] of [[lat1, -90, 90], [lat2, -90, 90], [lon1, -180, 180], [lon2, -180, 180]]) {
    if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) throw Error("geçersiz koordinat");
  }
  const dLat = (lat2 - lat1) * RAD;
  const dLon = (lon2 - lon1) * RAD;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * DUNYA_YARICAP_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Verilen IANA saat dilimi için o yılın 4 mevsimlik UTC ofset imzasını (DST kuralı dahil) çıkarır. */
export function dstImzasi(tz, yil = 2026) {
  if (typeof tz !== "string" || !tz.trim()) throw Error("geçersiz IANA saat dilimi");
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const ornekler = [
    Date.UTC(yil, 0, 15, 12, 0, 0),
    Date.UTC(yil, 3, 15, 12, 0, 0),
    Date.UTC(yil, 6, 15, 12, 0, 0),
    Date.UTC(yil, 9, 15, 12, 0, 0),
  ];
  return ornekler.map((ms) => {
    const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
    const yerelUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
    return Math.round((yerelUtc - ms) / 60_000);
  }).join(",");
}

/**
 * Diyanet'te ayrı cityId'si olmayan bir yerleşimi yalnız AYNI IANA saat dilimi (tz) ve
 * AYNI DST kuralı içindeki en yakın resmî Diyanet şehrine bağlar.
 * Farklı saat dilimindeki daha yakın bir nokta kesinlikle reddedilir.
 */
export function enYakinResmiSehirEsle(yerlesim, resmiSehirler, { azamiMesafeKm = 150, yil = 2026 } = {}) {
  if (!yerlesim || !Array.isArray(resmiSehirler)) throw Error("geçersiz eşleme girdisi");
  let hedefImza;
  try {
    hedefImza = dstImzasi(yerlesim.tz, yil);
  } catch {
    return { eslesti: false, sebep: "gecersiz-tz" };
  }

  let enIyi = null;
  for (const aday of resmiSehirler) {
    if (!aday || !Number.isSafeInteger(aday.vakitIlceId ?? aday.id) || (aday.vakitIlceId ?? aday.id) <= 0) continue;
    if (aday.tz !== yerlesim.tz) continue;
    let adayImza;
    try {
      adayImza = dstImzasi(aday.tz, yil);
    } catch {
      continue;
    }
    if (adayImza !== hedefImza) continue;
    const mesafeKm = haversineKm(yerlesim.lat, yerlesim.lon, aday.lat, aday.lon);
    if (mesafeKm > azamiMesafeKm) continue;
    if (!enIyi || mesafeKm < enIyi.mesafeKm) {
      enIyi = {
        eslesti: true,
        ad: nfcAd(yerlesim.ad),
        adYerel: nfcAd(yerlesim.adYerel ?? yerlesim.ad),
        vakitIlceId: aday.vakitIlceId ?? aday.id,
        resmiAd: nfcAd(aday.ad),
        tz: yerlesim.tz,
        mesafeKm: Math.round(mesafeKm * 100) / 100,
      };
    }
  }
  return enIyi ?? { eslesti: false, sebep: "ayni-tz-aday-yok" };
}

function yerNormalize(kayit) {
  const id = Number(kayit?.id);
  if (!Number.isSafeInteger(id) || id <= 0) throw Error(`geçersiz yer kimliği: ${kayit?.id}`);
  const ad = nfcAd(kayit?.ad ?? kayit?.name ?? kayit?.code ?? "");
  const adYerel = kayit?.adYerel ? nfcAd(kayit.adYerel) : ad;
  return { id, ad, adYerel };
}

/**
 * Katalog çekici:
 * 1) Öncelik: Place/Countries + Place/GetAllStates + Place/GetAllCities (toplam 3 istek).
 * 2) Yedek: toplu uçlar desteklenmezse Place/States/{countryId} + Place/Cities/{stateId} (D24 kotalı).
 */
export async function katalogCek(istemci, { ulkeIdleri = null, maxUlke = 25 } = {}) {
  if (!istemci || typeof istemci.getir !== "function") throw Error("geçerli bir istemci gerekli");
  let istekSayisi = 0;
  const cagir = async (uc, params = {}) => {
    istekSayisi++;
    return await istemci.getir(uc, params);
  };

  const hamUlkeler = await cagir("ulkeler", {});
  const tumUlkeler = (Array.isArray(hamUlkeler) ? hamUlkeler : []).map(yerNormalize);
  const hedefSet = Array.isArray(ulkeIdleri) && ulkeIdleri.length ? new Set(ulkeIdleri) : null;
  const ulkeler = hedefSet ? tumUlkeler.filter((u) => hedefSet.has(u.id)) : tumUlkeler;

  try {
    const hamEyaletler = await cagir("tumEyaletler", {});
    const hamSehirler = await cagir("tumSehirler", {});
    const ulkeSet = new Set(ulkeler.map((u) => u.id));
    const eyaletler = (Array.isArray(hamEyaletler) ? hamEyaletler : [])
      .filter((e) => {
        const cid = Number(e?.countryId ?? e?.ulkeId);
        return Number.isSafeInteger(cid) && cid > 0 && (!hedefSet || ulkeSet.has(cid));
      })
      .map((e) => ({ ...yerNormalize(e), countryId: Number(e.countryId ?? e.ulkeId) }));
    const eyaletSet = new Set(eyaletler.map((e) => e.id));
    const sehirler = (Array.isArray(hamSehirler) ? hamSehirler : [])
      .filter((c) => {
        const sid = Number(c?.stateId ?? c?.eyaletId);
        return Number.isSafeInteger(sid) && sid > 0 && eyaletSet.has(sid);
      })
      .map((c) => ({ ...yerNormalize(c), stateId: Number(c.stateId ?? c.eyaletId), vakitIlceId: Number(c.id) }));
    if (ulkeler.length > 0 && (eyaletler.length === 0 || sehirler.length === 0)) {
      throw Error("toplu yanıt üst kimlik (countryId/stateId) içermiyor");
    }
    return { yontem: "toplu", istekSayisi, ulkeler, eyaletler, sehirler };
  } catch {
    // Parametresiz toplu uçlar desteklenmezse D24 kotalı kademeli yedek yol.
    const sinirliUlkeler = ulkeler.slice(0, maxUlke);
    const eyaletler = [];
    const sehirler = [];
    for (const u of sinirliUlkeler) {
      const hamEyaletler = await cagir("iller", { countryId: u.id });
      for (const e of Array.isArray(hamEyaletler) ? hamEyaletler : []) {
        const eyalet = { ...yerNormalize(e), countryId: u.id };
        eyaletler.push(eyalet);
        const hamSehirler = await cagir("ilceler", { stateId: eyalet.id });
        for (const c of Array.isArray(hamSehirler) ? hamSehirler : []) {
          const sehir = yerNormalize(c);
          sehirler.push({ ...sehir, stateId: eyalet.id, vakitIlceId: sehir.id });
        }
      }
    }
    return { yontem: "kademeli", istekSayisi, ulkeler: sinirliUlkeler, eyaletler, sehirler };
  }
}

/** Yurt dışı katalog kayıtlarının NFC, kimlik ve saat dilimi bütünlüğünü doğrular. */
export function yurtdisiKatalogDogrula({ ulkeler = [], eyaletler = [], sehirler = [] }) {
  const kontrolAd = (s, alan) => {
    if (typeof s !== "string" || !s.trim() || s !== s.normalize("NFC")) throw Error(`${alan} NFC değil: ${s}`);
  };
  const ulkeId = new Set();
  for (const u of ulkeler) {
    if (!Number.isSafeInteger(u.id) || u.id <= 0 || ulkeId.has(u.id)) throw Error(`geçersiz/tekrarlı ülke kimliği: ${u.id}`);
    ulkeId.add(u.id);
    kontrolAd(u.ad, "ulke.ad");
    if (u.adYerel !== undefined) kontrolAd(u.adYerel, "ulke.adYerel");
  }
  const eyaletId = new Set();
  for (const e of eyaletler) {
    if (!Number.isSafeInteger(e.id) || e.id <= 0 || eyaletId.has(e.id)) throw Error(`geçersiz/tekrarlı eyalet kimliği: ${e.id}`);
    eyaletId.add(e.id);
    kontrolAd(e.ad, "eyalet.ad");
  }
  for (const s of sehirler) {
    if (!Number.isSafeInteger(s.vakitIlceId) || s.vakitIlceId <= 0) throw Error(`geçersiz vakitIlceId: ${s.vakitIlceId}`);
    kontrolAd(s.ad, "sehir.ad");
    if (s.adYerel !== undefined) kontrolAd(s.adYerel, "sehir.adYerel");
    if (s.tz !== undefined) dstImzasi(s.tz);
  }
  return { ulkeSayisi: ulkeler.length, eyaletSayisi: eyaletler.length, sehirSayisi: sehirler.length };
}
