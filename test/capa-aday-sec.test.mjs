import test from "node:test";
import assert from "node:assert/strict";
import { adaylariDene, katla, topluHazirla, tanidanGirdi, TANI_EK_TOLERANS_DK } from "../scripts/resmi/capa-aday-sec.mjs";
import * as O from "../scripts/resmi/yurtdisi-ofset.mjs";

const baoshan = { iso2: "CN", ad: "BAOSHAN", imaBoylam: 98.99, varsayilanOfsetDk: 480 };
const SH = { geonameId: 1816917, iso2: "CN", ad: "Baoshan", lat: 31.4, lon: 121.49, tz: "Asia/Shanghai", nufus: 1900000 };
const YN = { geonameId: 1281673, iso2: "CN", ad: "Baoshan", adlar: ["保山"], lat: 25.12, lon: 99.17, tz: "Asia/Shanghai", nufus: 249000 };

test("katla: aksan/büyük-küçük/boşluk katlanır", () => { assert.equal(katla("Kraków"), "KRAKOW"); assert.equal(katla("San Carlos del Zulia"), "SANCARLOSDELZULIA"); });

test("adaş adaylardan yalnız boylam ve IANA ofseti Diyanet verisine uyan TEK aday net seçilir; Şanghay çapası elenir", () => {
  const JX = { ...YN, geonameId: 7472715, lat: 26.35, lon: 115.0 }; // Jiangxi Baoshan: yalnız sahte ±60 dk kaymasıyla uyardı; Çin'de DST yok
  const r = adaylariDene(baoshan, [SH, YN, JX, { ...YN, geonameId: 1, iso2: "TR" }]);
  assert.equal(r.durum, "net");
  assert.equal(r.secilen.geonameId, 1281673);
  assert.deepEqual(r.elenen.map((x) => [x.geonameId, x.neden]), [[1816917, "boylam/ofset"], [7472715, "boylam/ofset"]]);
});

test("iki aday da uyarsa belirsiz (zorla eşleştirme yok); uyan yoksa aday-yok; ofset farkı −60/0/+60 dışı elenir", () => {
  assert.equal(adaylariDene(baoshan, [YN, { ...YN, geonameId: 2, lon: 99.3 }]).durum, "belirsiz");
  assert.equal(adaylariDene(baoshan, [SH]).durum, "aday-yok");
  // Elista tipi: ima edilen boylam 14,26°D, gerçek 44,3°D (fark 30° = 120 dk); Moskova tz ile −60/0/+60 içinde açıklanamaz.
  const el = adaylariDene({ iso2: "RU", ad: "ELISTA", imaBoylam: 14.26, varsayilanOfsetDk: 180 }, [{ geonameId: 5, iso2: "RU", ad: "Elista", lat: 46.3, lon: 44.26, tz: "Europe/Moscow" }]);
  assert.equal(el.durum, "aday-yok");
  // Farklı taban ofsetli aday: ima boylam (b'−b)/4 kayar. Suzhou/Anhui: ana çapa +480, aday da +480 → kayma yok.
  assert.equal(adaylariDene({ iso2: "CN", ad: "SUZHOU", imaBoylam: 116.85, varsayilanOfsetDk: 480 }, [{ geonameId: 1793743, iso2: "CN", ad: "Suzhou", lat: 33.6, lon: 116.98, tz: "Asia/Shanghai" }, { geonameId: 1886760, iso2: "CN", ad: "Suzhou", lat: 31.3, lon: 120.6, tz: "Asia/Shanghai" }]).secilen.geonameId, 1793743);
});

test("toplu hazırlık: aynı kural tüm hedeflere uygulanır; katalogda olmayan net aday kayıp riskli sayılır; hiçbir şey uygulanmaz", () => {
  const hedefler = [baoshan, { id: 2, iso2: "CN", ad: "SUZHOU", imaBoylam: 116.85, varsayilanOfsetDk: 480 }, { id: 3, iso2: "RU", ad: "ELISTA", imaBoylam: 14.26, varsayilanOfsetDk: 180 }, { id: 4, iso2: "CN", ad: "BAOSHAN", imaBoylam: 99.0, varsayilanOfsetDk: 480 }];
  baoshan.id = 1;
  const SZ = { geonameId: 1793743, iso2: "CN", ad: "Suzhou", lat: 33.6, lon: 116.98, tz: "Asia/Shanghai" };
  const r = topluHazirla(hedefler, [SH, YN, SZ], { katalogYerlesimIds: new Set([1281673]) });
  assert.deepEqual(r.ozet, { net: 2, kayipRiskli: 1, belirsiz: 0, adayYok: 1 });
  assert.equal(r.kayipRiskli[0].id, 2); assert.equal(r.uygulandi, false);
});

test("tanıdan girdi: ham ofset yuvarlaması için ek tolerans gerekir; tanı yoksa null", () => {
  const g = tanidanGirdi({ ad: "BAOSHAN", iso2: "CN", capaLon: 121.49, tani: { f: { h: 570, i: 480 } } });
  assert.ok(Math.abs(g.imaBoylam - 98.99) < 0.01);
  assert.equal(adaylariDene(g, [YN], { ekToleransDk: TANI_EK_TOLERANS_DK }).durum, "net");
  assert.equal(tanidanGirdi({ ad: "X", iso2: "CN", capaLon: 1, tani: null }), null);
});

import { kabeUzakligiYonu, yayindanGirdi, ENLEM_TOLERANS_DERECE } from "../scripts/resmi/capa-aday-sec.mjs";

test("Kâbe kanıtı: Devrekani referansı (resmî belge örneği 2312 km / 164°) ile uyumlu; adaylar uzaklık/yöne göre süzülür", () => {
  const k = kabeUzakligiYonu(41.603, 33.839);
  assert.ok(Math.abs(k.km - 2312) <= 2 && Math.abs(k.aci - 164) <= 1, JSON.stringify(k));
  const YN2 = { geonameId: 1281673, iso2: "CN", ad: "Baoshan", lat: 25.12, lon: 99.17, tz: "Asia/Shanghai" };
  const KT = { geonameId: 9, iso2: "CN", ad: "Baoshan", lat: 28.06, lon: 99.14, tz: "Asia/Shanghai" };
  const g = { iso2: "CN", ad: "BAOSHAN", imaBoylam: 99.0, varsayilanOfsetDk: 480 };
  assert.equal(adaylariDene(g, [YN2, KT]).durum, "belirsiz"); // yalnız boylamla ayrılamaz
  const yk = kabeUzakligiYonu(YN2.lat, YN2.lon);
  assert.equal(adaylariDene({ ...g, kabe: { km: Math.round(yk.km), aci: Math.round(yk.aci) } }, [YN2, KT]).secilen.geonameId, 1281673); // Kâbe kanıtı ayırır
});

test("enlem süzgeci: boylamla uyan ama enlemi tutmayan aday elenir; çelişki → aday yok (mevcut çapa korunur, zorla eşleştirme yok); ≥58° süzgeç yok", () => {
  const A = { geonameId: 1, iso2: "CN", ad: "Yichun", lat: 27.83, lon: 114.4, tz: "Asia/Shanghai" };
  const B = { geonameId: 2, iso2: "CN", ad: "Yichun", lat: 47.72, lon: 128.88, tz: "Asia/Shanghai" };
  const g = { iso2: "CN", ad: "YICHUN", imaBoylam: 113.9, varsayilanOfsetDk: 480 };
  assert.equal(adaylariDene(g, [A, B]).secilen.geonameId, 1);
  assert.equal(adaylariDene({ ...g, imaEnlem: 47.5 }, [A, B]).durum, "aday-yok"); // lon A'yı, enlem B'yi gösteriyor
  assert.equal(adaylariDene({ ...g, imaEnlem: 27.5 }, [A, B]).secilen.geonameId, 1);
  assert.equal(adaylariDene({ ...g, imaEnlem: 62 }, [A, B]).secilen.geonameId, 1); // yüksek enlemde süzgeç uygulanmaz
  assert.ok(ENLEM_TOLERANS_DERECE <= 0.6);
});

test("yayınlı dosyadan girdi: öğleden ima boylam ve gözlenen ofset kümesi; DST imzası eşleşmeyen aday elenir", () => {
  const lon = 2.4, gunler = [];
  for (const iso of ["2027-01-15", "2027-07-15"]) {
    const o = iso.startsWith("2027-01") ? 60 : 120;
    const ogle = Math.round(O.gunesOglesiUtcDk(iso, lon) + 5 + o);
    gunler.push({ t: iso.split("-").reverse().join("."), v: ["05:00", "07:00", O.saatDk(ogle), "15:00", "17:00", "18:30"], o });
  }
  const g = yayindanGirdi(gunler, { ad: "CLERMONT", iso2: "FR" });
  assert.ok(Math.abs(g.imaBoylam - lon) < 0.3);
  const C1 = { geonameId: 1, iso2: "FR", ad: "Clermont", lat: 49.4, lon: 2.41, tz: "Europe/Paris" };
  const C2 = { ...C1, geonameId: 2, tz: "Africa/Abidjan" }; // DST imzası farklı
  assert.equal(adaylariDene(g, [C1, C2]).secilen.geonameId, 1);
});
