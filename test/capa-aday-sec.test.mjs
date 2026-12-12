import test from "node:test";
import assert from "node:assert/strict";
import { adaylariDene, katla } from "../scripts/resmi/capa-aday-sec.mjs";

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
