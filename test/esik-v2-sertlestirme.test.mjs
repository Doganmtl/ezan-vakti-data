import "./yardimci/ag-koruma.mjs";
// D13 sertleştirme: siniflandirV2, mobil kabul kurallarıyla (Android/iOS ResmiYillik.dogrula) uyumlu olmalı. Ağ/dosya yok.
import test from "node:test";
import assert from "node:assert/strict";
import { siniflandir, SUNUCU_MOBIL_POLITIKA, V2_TASLAK, YENILEME_ONCESI_GUN, MOBIL_YAS_GUN } from "../scripts/esik.mjs";
import { gunEkle } from "../scripts/v1-dogrulama.mjs";

const BUGUN = "2026-12-12";
const dmy = (iso) => iso.split("-").reverse().join(".");
function dosya({ ilk = "2026-12-01", gun = 365, alindi = "2026-12-01T11:47:22.240Z", guncelleme = alindi } = {}) {
  const gunler = Array.from({ length: gun }, (_, i) => ({ t: dmy(gunEkle(ilk, i)), v: ["05:00", "06:30", "12:00", "15:00", "17:30", "19:00"] }));
  return { guncelleme, sozlesme: 2, kaynak: { tur: "resmi-yillik", uc: "DateRange", alindi, resmiId: 1 }, gunler, gecerlilik: { ilk, son: gunEkle(ilk, gun - 1) } };
}
const v2 = (d, bugun = BUGUN) => siniflandir(d, bugun, { politika: "v2" });
const v1 = (d, bugun = BUGUN) => siniflandir(d, bugun, { politika: "v1" });

test("sabitler: üretim bayrağı v2 (D13 geçişi); 400 gün, 130 gün, 14 gün değişmedi", () => {
  assert.equal(SUNUCU_MOBIL_POLITIKA, "v2");
  assert.equal(V2_TASLAK.azamiKaynakYasGun, 400);
  assert.equal(YENILEME_ONCESI_GUN, 130);
  assert.equal(MOBIL_YAS_GUN, 14);
});

test("1 geçerli yıllık veri: v2 yedek; eski damgalı olsa da v1 kuralından bağımsız", () => {
  assert.equal(v2(dosya()), "yedek");
  const eskiDamga = dosya({ alindi: "2026-11-28T10:00:00.000Z" });
  assert.equal(v1(eskiDamga), "tukenmis"); // v1: damga+14g politika uyuşmazlığı (382 alarmının nedeni)
  assert.equal(v2(eskiDamga), "yedek");
});

test("2 süresi dolmuş veri kabul edilmez; yarın bitiyorsa kısa kapsam", () => {
  assert.equal(v2(dosya({ ilk: "2025-11-01" })), "tukenmis"); // son gün 2026-10-31 < bugün
  assert.equal(v2(dosya({ ilk: "2026-12-01", gun: 12 })), "tukenmis"); // son 2026-12-12: yarın yok
  assert.equal(v2(dosya({ ilk: "2026-12-01", gun: 13 })), "kisaKapsam"); // son 2026-12-13
});

test("3 gecerlilik zorunlu ve günler listesiyle birebir eşleşmeli", () => {
  let d = dosya(); delete d.gecerlilik; assert.equal(v2(d), "tukenmis");
  d = dosya(); d.gecerlilik.son = gunEkle(BUGUN, -3); assert.equal(v2(d), "tukenmis");
  d = dosya(); d.gecerlilik.ilk = gunEkle(BUGUN, 30); assert.equal(v2(d), "tukenmis");
  d = dosya({ gun: 5, ilk: gunEkle(BUGUN, -1) }); d.gecerlilik.son = gunEkle(BUGUN, 200); assert.equal(v2(d), "tukenmis");
  d = dosya(); d.gecerlilik = null; assert.equal(v2(d), "tukenmis");
});

test("3b günler kesintisiz ve tekil olmalı", () => {
  let d = dosya(); d.gunler.splice(100, 1); assert.equal(v2(d), "tukenmis"); // boşluk
  d = dosya(); d.gunler.push(structuredClone(d.gunler[0])); assert.equal(v2(d), "tukenmis"); // tekrar
});

test("4 eksik/geçersiz kaynak tarihi reddedilir ve istisna fırlatmaz", () => {
  for (const alindi of [undefined, null, "", "yarın", "2026-13-45T00:00:00.000Z", "2026-12-01", 123, {}]) {
    const d = dosya(); if (alindi === undefined) delete d.kaynak.alindi; else d.kaynak.alindi = alindi;
    assert.doesNotThrow(() => v2(d));
    assert.equal(v2(d), "tukenmis", String(alindi));
  }
  const d = dosya(); delete d.kaynak; assert.equal(v2(d), v1(d)); // kaynak yok → yıllık sayılmaz, mobilde de 14 gün kuralı (v1 yolu)
  const e = dosya(); e.guncelleme = "bozuk"; assert.equal(v2(e), "tukenmis");
});

test("5 gelecek tarihli kaynak ve güncelleme reddedilir; guncelleme < alindi reddedilir", () => {
  assert.equal(v2(dosya({ alindi: gunEkle(BUGUN, 30) + "T00:00:00.000Z" })), "tukenmis");
  assert.equal(v2(dosya({ alindi: "2026-12-01T00:00:00.000Z", guncelleme: gunEkle(BUGUN, 2) + "T00:00:00.000Z" })), "tukenmis");
  assert.equal(v2(dosya({ alindi: "2026-12-05T00:00:00.000Z", guncelleme: "2026-12-01T00:00:00.000Z" })), "tukenmis");
  assert.equal(v2(dosya({ alindi: BUGUN + "T23:00:00.000Z" })), "yedek"); // bugün alındı: kabul
});

test("5b bozuk şema/girdi: kontrolsüz istisna yok, güvenli ret", () => {
  const girdiler = [{}, [], "x", 5, { gunler: "x" }, { gunler: [] }, { gunler: [null] }, { gunler: [{}] }, { gunler: [{ t: 5, v: [] }] },
    { ...dosya(), gunler: [{ t: "32.13.2026", v: ["05:00", "06:30", "12:00", "15:00", "17:30", "19:00"] }] }];
  for (const g of girdiler) { assert.doesNotThrow(() => v2(g)); assert.equal(v2(g), "tukenmis"); }
  let d = dosya(); d.gunler[0].v[0] = "99:99"; assert.equal(v2(d), "tukenmis");
  d = dosya(); d.gunler[3].v = [...d.gunler[3].v].reverse(); assert.equal(v2(d), "tukenmis");
  assert.equal(v2(null), "eksik"); // dosya yok
});

test("6 400 günlük kaynak yaşı sınırı: 399 kabul, 400+ red (eşik değişmedi)", () => {
  const al = (n) => gunEkle(BUGUN, -n) + "T00:00:00.000Z";
  assert.notEqual(v2(dosya({ alindi: al(100) })), "tukenmis");
  assert.notEqual(v2(dosya({ alindi: al(392) })), "tukenmis"); // yedek için +7 gün payı: 400-392 ≥ 7
  assert.equal(v2(dosya({ alindi: al(401) })), "tukenmis");
});

test("7 aylık/eski sözleşme/ayna: 14 günlük kural v2'de de korunur", () => {
  const eski = (gunOnce) => { const d = dosya({ alindi: "2026-12-01T00:00:00.000Z" }); d.sozlesme = 1; delete d.kaynak; d.guncelleme = gunEkle(BUGUN, -gunOnce) + "T06:00:00.000Z"; return d; };
  assert.equal(v2(eski(5)), v1(eski(5)));
  assert.equal(v2(eski(20)), "tukenmis");
  const ayna = dosya(); ayna.kaynak.tur = "ayna"; ayna.guncelleme = gunEkle(BUGUN, -20) + "T00:00:00.000Z"; assert.equal(v2(ayna), "tukenmis");
});

test("8 varsayılan = v2; açık v1 hâlâ eski 14 gün kuralıdır (geri dönüş yolu)", () => {
  assert.equal(siniflandir(dosya(), BUGUN), v2(dosya()));
  assert.equal(siniflandir(dosya({ alindi: "2026-11-28T10:00:00.000Z" }), BUGUN), "yedek");
  assert.equal(v1(dosya({ alindi: "2026-11-28T10:00:00.000Z" })), "tukenmis");
  assert.equal(siniflandir(null, BUGUN), "eksik");
});
