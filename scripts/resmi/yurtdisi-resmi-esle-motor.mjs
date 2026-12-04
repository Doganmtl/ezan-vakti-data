// GeoNames cities5000 kataloğu; ağ ve dosya sistemi kullanmayan eşleme motoru.
import { nfcAd, aramaAnahtari, haversineKm, dstImzasi } from "./yurtdisi-katalog.mjs";

export const kompaktAnahtar = (ad) => aramaAnahtari(ad).replace(/[^a-z0-9]+/g, "");
const sirala = (a, b) => a < b ? -1 : a > b ? 1 : 0;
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

function indeksEkle(m, k, v) {
  if (!k) return;
  if (!m.has(k)) m.set(k, []);
  if (!m.get(k).some((s) => s.geonameId === v.geonameId)) m.get(k).push(v);
}

export function diyanetCapalariniKoordinatla({ diyanetEyaletler, diyanetSehirler, geonamesAdmin1, geonamesSehirler }) {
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
  for (const d of [...diyanetSehirler].sort((a, b) => a.vakitIlceId - b.vakitIlceId)) {
    if (!kimlik(d.vakitIlceId) || gorulen.has(d.vakitIlceId)) throw Error("Geçersiz/tekrarlı Diyanet vakitIlceId");
    gorulen.add(d.vakitIlceId);
    const e = eyaletler.get(d.stateId), iso2 = d.iso2 ?? e?.iso2;
    if (!e || !iso2 || e.countryId !== d.countryId) throw Error("Diyanet ülke/eyalet ilişkisi bozuk");
    const adlar = [...new Set([d.ad, d.adYerel].filter(Boolean))];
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
    const adaylar = seviye < 0 ? [] : gruplar[seviye].sort(nufusSirasi);
    const s = adaylar[0];
    let dst;
    try { if (s) dst = dstImzasi(s.tz); } catch { /* Belirsiz saat dilimi çapa olamaz. */ }
    if (!s || !dst) {
      eslesmeyenler.push({ countryId: d.countryId, iso2, stateId: d.stateId, vakitIlceId: d.vakitIlceId,
        ad: nfcAd(d.ad), sebep: s ? "gecersiz-tz" : "ad-eslesmesi-yok" });
      continue;
    }
    capalar.push({ countryId: d.countryId, iso2, stateId: d.stateId, vakitIlceId: d.vakitIlceId,
      diyanetAd: nfcAd(d.ad), geonameId: s.geonameId, ad: s.ad, lat: s.lat, lon: s.lon, tz: s.tz,
      admin1: s.admin1, nufus: s.nufus, eslemeSeviyesi: seviye + 1,
      capaYontemi: ["tam-eyalet", "kompakt-eyalet", "alternatif-eyalet", "ulke-nufus"][seviye], adaySayisi: adaylar.length });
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

export function resmiKatalogUret({ faz1Ulkeler, diyanetVerisi, geonamesAdmin1, geonamesSehirler, azamiMesafeKm = 250, yil = 2026 }) {
  if (!Number.isFinite(azamiMesafeKm) || azamiMesafeKm < 0 || !Number.isInteger(yil) || yil < 1900 || yil > 9999) throw Error("Geçersiz mesafe/yıl");
  const ulkeler = [...(faz1Ulkeler.ulkeler ?? faz1Ulkeler)].sort((a, b) => a.countryId - b.countryId);
  if (new Set(ulkeler.map((u) => u.countryId)).size !== ulkeler.length || new Set(ulkeler.map((u) => u.iso2)).size !== ulkeler.length || ulkeler.some((u) => !kimlik(u.countryId) || u.countryId === 2 || !/^[A-Z]{2}$/.test(u.iso2))) throw Error("Geçersiz/tekrarlı Faz 1 ülkesi");
  const isoById = new Map(ulkeler.map((u) => [u.countryId, u.iso2]));
  const ey = diyanetVerisi.eyaletler.filter((e) => isoById.has(e.countryId)).map((e) => ({ ...e, iso2: isoById.get(e.countryId) }));
  const eyById = new Map(ey.map((e) => [e.id, e]));
  const seh = diyanetVerisi.sehirler.filter((s) => eyById.has(s.stateId)).map((s) => ({ ...s, countryId: eyById.get(s.stateId).countryId, iso2: eyById.get(s.stateId).iso2 }));
  const sonuc = diyanetCapalariniKoordinatla({ diyanetEyaletler: ey, diyanetSehirler: seh, geonamesAdmin1, geonamesSehirler });
  const capalar = sonuc.capalar.map((c) => ({ ...c, dst: dstImzasi(c.tz, yil) }));
  const eyaletler = {}, sehirler = {}, istatistikler = [];
  for (const u of ulkeler) {
    const admin = geonamesAdmin1.filter((a) => a.iso2 === u.iso2);
    const adminByCode = new Map(admin.map((a) => [a.admin1, a]));
    eyaletler[u.countryId] = admin.map((a) => ({ id: a.geonameId, kod: a.kod, ad: nfcAd(a.ad), adYerel: nfcAd(a.ad) }))
      .sort((a, b) => sirala(a.ad, b.ad) || a.id - b.id);
    const ulkeCapalari = capalar.filter((c) => c.countryId === u.countryId);
    const dogrudan = new Map();
    for (const c of [...ulkeCapalari].sort((a, b) => a.eslemeSeviyesi - b.eslemeSeviyesi || a.vakitIlceId - b.vakitIlceId)) if (!dogrudan.has(c.geonameId)) dogrudan.set(c.geonameId, c);
    const tzCapalari = new Map();
    for (const c of ulkeCapalari) { if (!tzCapalari.has(c.tz)) tzCapalari.set(c.tz, []); tzCapalari.get(c.tz).push(c); }
    sehirler[u.countryId] = geonamesSehirler.filter((s) => s.iso2 === u.iso2).map((s) => {
      const kayit = { id: s.geonameId, ad: nfcAd(s.ad), adYerel: nfcAd(s.ad), eyaletId: adminByCode.get(s.admin1)?.geonameId ?? null,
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
    const ss = sehirler[u.countryId];
    istatistikler.push({ countryId: u.countryId, iso2: u.iso2, ad: nfcAd(u.ad), resmiEyalet: admin.length, resmiSehir: ss.length,
      diyanetSehir: seh.filter((s) => s.countryId === u.countryId).length, capalananDiyanet: ulkeCapalari.length,
      dogrudan: ss.filter((s) => s.eslemeYontemi === "dogrudan").length, yakinKonum: ss.filter((s) => s.eslemeYontemi === "yakin-konum").length,
      eslesmeyen: ss.filter((s) => !s.eslesti).length, caprazTzIhlali: 0, maksMesafeKm: Math.max(0, ...ss.map((s) => s.mesafeKm ?? 0)),
      admin1Eksik: ss.filter((s) => s.eyaletId === null).length });
  }
  const katalog = { ulkeler: ulkeler.map((u) => ({ id: u.countryId, iso2: u.iso2, ad: nfcAd(u.ad), adYerel: nfcAd(u.adYerel ?? u.ad) })), eyaletler, sehirler,
    meta: { surum: 1, yil, azamiMesafeKm, caprazTzIhlali: 0, kirikIdSayisi: 0, istatistikler, capalar, eslesmeyenDiyanet: sonuc.eslesmeyenler,
      kapsam: "GeoNames cities5000 (nüfusu >5000 veya PPLA) ve admin1CodesASCII; bütün yerleşimlerin/hukuken resmî sicilin tamamı değildir.",
      adlar: "GeoNames name alanı Unicode NFC; yerel dilde tercih edilen/resmî ad iddiası yok. Admin1 adları kaynakta İngilizce olabilir.",
      eslemeSiniri: "Ad/eyalet/nüfus tabanlı çapa koordinatları aday eşlemedir; yakın konum aynı tz/DST olsa da namaz vakitlerinin birebir doğruluğunu kanıtlamaz. Vakit üretilmez; mevcut üretim katalogları değiştirilmez.",
      cyUyarisi: "CY GeoNames kapsamı Kıbrıs adasıdır; countryId=1 KKTC etiketi yalnız KKTC sınırlarının doğrulandığı anlamına gelmez. Ülke kaydı GeoNames kapsam notuyla korunmuştur; mobil üretime bağlanmamıştır." } };
  resmiKatalogDogrula(katalog, diyanetVerisi);
  return katalog;
}

export function resmiKatalogDogrula(katalog, diyanetVerisi) {
  const eyById = new Map(diyanetVerisi.eyaletler.map((e) => [e.id, e]));
  const diyanetById = new Map(diyanetVerisi.sehirler.map((s) => [s.vakitIlceId, { ...s, countryId: eyById.get(s.stateId)?.countryId }]));
  const capaById = new Map(katalog.meta.capalar.map((c) => [c.vakitIlceId, c]));
  const imzalar = new Map();
  const imza = (tz) => { if (!imzalar.has(tz)) imzalar.set(tz, dstImzasi(tz, katalog.meta.yil)); return imzalar.get(tz); };
  let caprazTzIhlali = 0, kirikIdSayisi = 0;
  for (const c of katalog.meta.capalar) {
    if (!diyanetById.has(c.vakitIlceId) || diyanetById.get(c.vakitIlceId).countryId !== c.countryId) kirikIdSayisi++;
    if (c.dst !== imza(c.tz)) caprazTzIhlali++;
  }
  for (const u of katalog.ulkeler) {
    const adminSet = new Set(katalog.eyaletler[u.id].map((e) => e.id));
    const ids = new Set();
    for (const s of katalog.sehirler[u.id]) {
      if (!kimlik(s.id) || ids.has(s.id) || s.ad !== s.ad.normalize("NFC")) throw Error("Şehir kimliği/NFC bozuk");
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
  if (kirikIdSayisi || caprazTzIhlali) throw Error(`Güvenlik kapısı: kirikIdSayisi=${kirikIdSayisi}, caprazTzIhlali=${caprazTzIhlali}`);
  return { caprazTzIhlali, kirikIdSayisi };
}
