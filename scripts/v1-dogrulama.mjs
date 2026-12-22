// Pure v1 validation: no network or filesystem.
export function isoTarih(t) {
  if (typeof t !== "string" || !/^\d{2}\.\d{2}\.\d{4}$/.test(t)) throw Error("geçersiz tarih");
  const iso = t.split(".").reverse().join("-");
  const d = new Date(iso + "T00:00:00Z");
  if (!Number.isFinite(+d) || d.toISOString().slice(0,10) !== iso) throw Error("geçersiz takvim tarihi");
  return iso;
}
export function gunEkle(iso,n) {
  const d = new Date(iso+"T00:00:00Z");
  if (!Number.isFinite(+d) || d.toISOString().slice(0,10)!==iso) throw Error("geçersiz ISO tarih");
  d.setUTCDate(d.getUTCDate()+n);
  return d.toISOString().slice(0,10);
}
export function listeDogrula(liste, gorulen = new Set()) {
  if (!Array.isArray(liste) || !liste.length) throw Error("boş liste");
  for (const x of liste) {
    if (!Number.isSafeInteger(x.id) || x.id<=0 || typeof x.ad!=="string" || !x.ad.trim() || gorulen.has(x.id)) throw Error("geçersiz veya tekrarlanan kimlik");
    gorulen.add(x.id);
  }
}
export function gunlerDogrula(gunler, bugun, ileri=14) {
  if (!Array.isArray(gunler) || !gunler.length) throw Error("boş vakit listesi");
  const tarihler=new Set();
  for (const g of gunler) {
    const t=isoTarih(g.t);
    if (tarihler.has(t)) throw Error("tekrarlanan tarih");
    tarihler.add(t);
    if (!Array.isArray(g.v) || g.v.length!==6 || g.v.some(s=>typeof s!=="string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(s))) throw Error("geçersiz vakit");
    if (g.v.some((s,i)=>i>0 && s<=g.v[i-1])) throw Error("vakit sırası");
    if (g.h!==undefined && typeof g.h!=="string") throw Error("geçersiz hicri tarih");
  }
  for(let i=0;i<=ileri;i++) if(!tarihler.has(gunEkle(bugun,i))) throw Error("eksik gün: "+gunEkle(bugun,i));
}
const gecerliIsoGun = (t) => {
  if (typeof t !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(t)) return false;
  const d = new Date(t + "T00:00:00Z");
  return Number.isFinite(+d) && d.toISOString().slice(0, 10) === t;
};
const BOZUK_NESNE_METNI = /\[object [A-Za-z0-9_]+\]/;
const ARAPCA_HARF = /[\u0621-\u064A]/;
export const gunlukParcaDogrula = (p, kod, tarih = "", etiket = "günlük kayıt") => {
  const yer = tarih ? `${etiket} (${tarih}) ${kod}` : `${etiket} ${kod}`;
  if (!p || typeof p !== "object" || Array.isArray(p)) throw Error(`geçersiz ${yer} parçası`);
  if (typeof p.m !== "string" || !p.m.trim() || BOZUK_NESNE_METNI.test(p.m)) throw Error(`geçersiz veya bozuk ${yer}.m metni`);
  if (p.k !== undefined && (typeof p.k !== "string" || BOZUK_NESNE_METNI.test(p.k))) throw Error(`geçersiz veya bozuk ${yer}.k kaynağı`);
  if (p.ar !== undefined && (typeof p.ar !== "string" || !p.ar.trim() || BOZUK_NESNE_METNI.test(p.ar) || !ARAPCA_HARF.test(p.ar))) {
    throw Error(`geçersiz veya bozuk ${yer}.ar Arapça metni`);
  }
};
export function gunlukKayitDogrula(kayit, etiket = "günlük kayıt") {
  if (!kayit || typeof kayit !== "object" || Array.isArray(kayit) || !gecerliIsoGun(kayit.t)) {
    throw Error(`geçersiz ${etiket} tarihi: ${String(kayit?.t)}`);
  }
  if (kayit.g !== undefined && (!Number.isSafeInteger(kayit.g) || kayit.g < 1 || kayit.g > 366)) {
    throw Error(`geçersiz ${etiket} (${kayit.t}) gün numarası: ${String(kayit.g)}`);
  }
  const kodlar = ["ayet", "hadis", "dua"];
  const mevcutKodlar = kodlar.filter((kod) => Object.hasOwn(kayit, kod));
  if (!mevcutKodlar.length) {
    throw Error(`${etiket} (${kayit.t}): zorunlu günlük içerik (ayet/hadis/dua) eksik`);
  }
  if (kayit.g !== undefined) {
    for (const kod of kodlar) {
      if (!Object.hasOwn(kayit, kod) || kayit[kod] === undefined) {
        throw Error(`${etiket} (${kayit.t}): zorunlu "${kod}" alanı eksik`);
      }
    }
  }
  for (const kod of mevcutKodlar) {
    gunlukParcaDogrula(kayit[kod], kod, kayit.t, etiket);
  }
}
export function gunlukBirlestir(eski, gun) {
  if (!Array.isArray(eski)) throw Error("geçersiz günlük arşivi (dizi değil)");
  // ROACH-09: Eski arşivdeki tüm kayıtlar (400 sınırı nedeniyle düşecekler dahil) birleştirmeden önce tam doğrulanır.
  for (const x of eski) {
    gunlukKayitDogrula(x, "eski günlük kayıt");
  }
  if (gun !== null && gun !== undefined) {
    gunlukKayitDogrula(gun, "günlük kayıt");
  }
  const liste = gun ? eski.filter((x) => x.t !== gun.t).concat(gun) : [...eski];
  return liste.sort((a, b) => a.t.localeCompare(b.t)).slice(-400);
}
