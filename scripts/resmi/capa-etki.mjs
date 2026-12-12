// Çapa değişikliğinin ÜRETİM KATALOĞU üzerindeki etkisi (çevrimdışı, saf; dosya yazmaz, ağ yok).
// Üretimdeki eşleme motorunun GERÇEK fonksiyonları (yakinCapaBul, komsuIhlalleri) kullanılır; havuz, yayınlı katalogdan
// (docs/v1/yurtdisi/resmi) kurulur. Doğruluk kapısı "baseline": çapalar değişmeden bütün ülkelerde yayınlı katalog birebir
// yeniden üretilmelidir; üretilemezse sonuç GEÇERSİZ sayılır (kanıt yok).
// Kapı: her değişiklik için yeni çapa katalogda yerleşim olarak bulunmalı; `kayip` (eşleşmesi olan yerleşimin eşleşmesiz kalması) 0 olmalı.
import { yakinCapaBul, komsuIhlalleri } from "./yurtdisi-resmi-esle-motor.mjs";

const sj = (x) => JSON.stringify(x);

/** katalog: { meta, ulkeler, sehirler: {ulkeId: [...]}, eyaletler }. degisiklikler: [{ vakitIlceId, yeniGeonameId }]. */
export function capaEtkisi(katalog, degisiklikler, { cikti = false } = {}) {
  const { meta, ulkeler, sehirler } = katalog;
  const yil = meta.yil;
  const uretimdeDusen = new Set(Object.values(sehirler).flat().filter((s) => s.sebep === "kendi-diyanet-kaydi-capasiz").map((s) => s.id));
  const iso2De = new Map(ulkeler.map((u) => [u.id, u.iso2]));

  function esleHesapla(capalar, uid) {
    const iso2 = iso2De.get(uid);
    const ulkeCapa = capalar.filter((c) => c.countryId === uid);
    const dogrudan = new Map();
    for (const c of [...ulkeCapa].sort((a, b) => a.eslemeSeviyesi - b.eslemeSeviyesi || a.vakitIlceId - b.vakitIlceId)) if (!dogrudan.has(c.geonameId)) dogrudan.set(c.geonameId, c);
    const tzc = new Map();
    for (const c of ulkeCapa) { if (!tzc.has(c.tz)) tzc.set(c.tz, []); tzc.get(c.tz).push(c); }
    const sonuc = sehirler[uid].map((s) => {
      const { vakitIlceId, eslemeYontemi, capaGeonameId, mesafeKm, eslesti, sebep, ...kayit } = s;
      let e = null;
      if (kayit.eyaletId !== null) { const c = dogrudan.get(s.id); e = c ? { capa: c, mesafe: 0 } : yakinCapaBul({ ...s, geonameId: s.id, iso2 }, tzc.get(s.tz) ?? [], { azamiMesafeKm: meta.azamiMesafeKm, yil }); }
      return e ? { ...kayit, eslesti: true, vakitIlceId: e.capa.vakitIlceId, eslemeYontemi: dogrudan.has(s.id) ? "dogrudan" : "yakin-konum", capaGeonameId: e.capa.geonameId, mesafeKm: Math.round(e.mesafe * 1000) / 1000 }
        : { ...kayit, eslesti: false, sebep: kayit.eyaletId === null ? "admin1-yok" : "ayni-tz-dst-mesafede-capa-yok" };
    });
    const komsu = komsuIhlalleri(sonuc.map((s) => ({ ...s, countryId: uid })), meta.eslesmeyenDiyanet, (s) => [s.ad, s.adYerel]);
    // Üretimde komşu kapısı GeoNames alternatif adlarını da kullandı (yayınlı katalogda yok): üretimde düşürülmüş yerleşim yakın-konumla eşleşiyorsa düşmüş sayılır.
    const ids = new Set(komsu.map((k) => k.sehirId));
    for (const s of sonuc) if (uretimdeDusen.has(s.id) && s.eslesti && s.eslemeYontemi === "yakin-konum") ids.add(s.id);
    const out = sonuc.map((s) => { if (!ids.has(s.id)) return s; const { vakitIlceId, eslemeYontemi, capaGeonameId, mesafeKm, ...k } = s; return { ...k, eslesti: false, sebep: "kendi-diyanet-kaydi-capasiz" }; });
    return out;
  }

  // 1) Baseline kapısı
  const capalar0 = meta.capalar.map((c) => ({ ...c }));
  const baseFark = [];
  for (const u of ulkeler) {
    const out = esleHesapla(capalar0, u.id), prod = sehirler[u.id];
    if (out.length !== prod.length) { baseFark.push({ ulke: u.id, sebep: "uzunluk" }); continue; }
    out.forEach((s, i) => { if (sj(s) !== sj(prod[i])) baseFark.push({ ulke: u.id, id: s.id }); });
  }
  const sonuc = { baseline: { ulkeSayisi: ulkeler.length, fark: baseFark.length }, gecerli: baseFark.length === 0, degisiklikler: [] };
  if (!sonuc.gecerli) return { ...sonuc, kapi: false, neden: "baseline katalogu yeniden üretemedi; kanıt geçersiz" };

  // 2) Her değişiklik TEK TEK (ve hepsi birlikte) uygulanır
  const uygula = (liste) => {
    const yeni = capalar0.map((c) => ({ ...c }));
    const eksik = [];
    for (const d of liste) {
      const i = yeni.findIndex((c) => c.vakitIlceId === d.vakitIlceId);
      let yer = null;
      for (const u of ulkeler) { const s = sehirler[u.id].find((x) => x.id === d.yeniGeonameId); if (s) { yer = s; break; } }
      if (i < 0 || !yer || yer.eyaletId === null) { eksik.push({ ...d, neden: i < 0 ? "hedef-yok" : !yer ? "yeni-capa-katalogda-yok" : "yeni-capa-admin1-yok" }); continue; }
      yeni[i] = { ...yeni[i], geonameId: yer.id, ad: yer.ad, lat: yer.lat, lon: yer.lon, tz: yer.tz, admin1: yer.admin1Kodu.slice(3), nufus: yer.nufus, eslemeSeviyesi: 0, capaYontemi: "sozluk-ayni-ad", adaySayisi: 1, capaKaynagi: "cities5000" };
    }
    const degisen = [], yeniSehirler = {};
    for (const u of ulkeler) {
      const out = esleHesapla(yeni, u.id), prod = sehirler[u.id];
      yeniSehirler[u.id] = out;
      out.forEach((s, i) => { if (sj(s) !== sj(prod[i])) degisen.push({ ulke: u.id, id: s.id, ad: s.ad, nufus: s.nufus, once: prod[i].eslesti ? { vakitIlceId: prod[i].vakitIlceId, yontem: prod[i].eslemeYontemi } : null, sonra: s.eslesti ? { vakitIlceId: s.vakitIlceId, yontem: s.eslemeYontemi } : null }); });
    }
    const hedefler = new Set(liste.map((d) => d.vakitIlceId));
    const hedefSonraSayi = (h) => Object.values(yeniSehirler).flat().filter((x) => x.vakitIlceId === h).length;
    return {
      ...(cikti ? { _yeniCapalar: yeni, _yeniSehirler: yeniSehirler } : {}),
      eksik, toplamDegisen: degisen.length,
      kayip: degisen.filter((d) => d.once && !d.sonra).length, yeniEslesen: degisen.filter((d) => !d.once && d.sonra).length, yonDegisen: degisen.filter((d) => d.once && d.sonra).length,
      kayipOrnek: degisen.filter((d) => d.once && !d.sonra).slice(0, 5).map((d) => `${d.id} ${d.ad}`),
      hedefOnce: Object.fromEntries([...hedefler].map((h) => [h, Object.values(sehirler).flat().filter((s) => s.vakitIlceId === h).length])),
      hedefSonra: Object.fromEntries([...hedefler].map((h) => [h, hedefSonraSayi(h)])),
    };
  };
  for (const d of degisiklikler) sonuc.degisiklikler.push({ ...d, ...uygula([d]) });
  sonuc.toplu = uygula(degisiklikler);
  if (cikti) { sonuc.yeniCapalar = sonuc.toplu._yeniCapalar; sonuc.yeniSehirler = sonuc.toplu._yeniSehirler; delete sonuc.toplu._yeniCapalar; delete sonuc.toplu._yeniSehirler; }
  sonuc.kapi = sonuc.toplu.kayip === 0 && sonuc.toplu.eksik.length === 0 && sonuc.degisiklikler.every((x) => x.kayip === 0 && x.eksik.length === 0);
  return sonuc;
}
