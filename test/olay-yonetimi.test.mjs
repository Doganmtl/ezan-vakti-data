import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as O from "../scripts/resmi/olay-yonetimi.mjs";

const tohum = JSON.parse(fs.readFileSync(new URL("../config/karantina-sinif-tohumu.json", import.meta.url), "utf8"));
const meta = JSON.parse(fs.readFileSync(new URL("../docs/v1/yurtdisi/vakit-meta.json", import.meta.url), "utf8"));

test("95 karantinanın tamamı sınıflanır, BELIRSIZ yalnız kanıtsızdır", () => {
  const d = O.karantinaDagilimi(meta.karantina, tohum, { bugun: "2026-12-13" });
  assert.equal(d.toplam, meta.karantina.length);
  assert.equal(Object.values(d.sinif).reduce((a, b) => a + b, 0), d.toplam);
  assert.ok(d.liste.every((x) => O.SINIFLAR[x.sinif]));
  assert.ok(d.liste.every((x) => !x.vadesiGeldi)); // hiçbiri henüz vadesi gelmedi: davranış değişmez
});

test("tanı kuralı: gece yarısı kesin → GECE_YARISI_SOZLESMESI; tz farkı -120 → SAAT_DILIMI", () => {
  assert.equal(O.karantinaSinifla({ id: 1, kod: "DOGRULAMA", tani: { n: "kesin" } }).sinif, "GECE_YARISI_SOZLESMESI");
  assert.equal(O.karantinaSinifla({ id: 1, kod: "TABAN", tani: { n: "yok", f: { d: -120 } } }).sinif, "SAAT_DILIMI");
  assert.equal(O.karantinaSinifla({ id: 1, kod: "TABAN", tani: { n: "yok", f: { d: 45 } } }).sinif, "COGRAFI_CAPA");
  assert.equal(O.karantinaSinifla({ id: 1, kod: "?" }).sinif, "BELIRSIZ");
});

test("olay idempotent: aynı gözlem iki kez sayılmaz, farklı gözlem tekrarı artırır", () => {
  const g = { aile: "DAKIKA_SAPMASI", imza: "Öğle|+1dk", anahtar: "a", zaman: "2026-12-13T03:00:00Z", konumlar: [9318], durum: O.DURUM.KONTROL_ALTINDA };
  let d = O.gozlemIsle(O.defterBos(), [g, g]);
  d = O.gozlemIsle(d, [g]);
  const o = Object.values(d.olaylar)[0];
  assert.equal(o.tekrar, 1);
  d = O.gozlemIsle(d, [{ ...g, anahtar: "b", konumlar: [9345], zaman: "2026-12-14T03:00:00Z" }]);
  const p = Object.values(d.olaylar)[0];
  assert.deepEqual([p.tekrar, p.konumlar, p.ilkGorulme, p.sonGorulme], [2, [9318, 9345], "2026-12-13T03:00:00Z", "2026-12-14T03:00:00Z"]);
});

test("D28 tutulan olay çözülmüş sayılmaz; yalnız tüm konumlar eşit olunca kapanır", () => {
  const kayit = { surum: 1, olaylar: [], ilceler: {
    9318: { sonTespit: "2026-12-13T03:30:00Z", sayi: 1, tarih: "2027-01-11", vakit: 2, eski: "13:09", yeni: "13:10", azamiDakika: 1 },
    9345: { sonTespit: "2026-12-13T03:30:00Z", sayi: 1, tarih: "2027-01-02", vakit: 2, eski: "13:11", yeni: "13:12", azamiDakika: 1 } } };
  let d = O.gozlemIsle(O.defterBos(), O.monthlyTutulanGozlemleri(kayit));
  assert.equal(Object.values(d.olaylar)[0].durum, O.DURUM.KONTROL_ALTINDA);
  assert.deepEqual(O.esitlikKapanisi(d, kayit, [9318], "2026-12-20T00:00:00Z"), []); // yarım eşitlik kapatmaz
  const k = O.esitlikKapanisi(d, kayit, [9318, 9345], "2026-12-20T00:00:00Z");
  d = O.gozlemIsle(d, k);
  assert.equal(Object.values(d.olaylar)[0].durum, O.DURUM.COZULDU);
  assert.equal(O.cozumOner(d, "DAKIKA_SAPMASI", Object.values(d.olaylar)[0].imza).tur, "MONTHLY_ESITLIK");
  const once = JSON.stringify(d);
  d = O.gozlemIsle(d, k); // tekrar çalıştırma: değişmez
  assert.equal(JSON.stringify(d), once);
});

test("COZULDU çözüm kaydı olmadan işlenmez; çözülen olay geri gelirse yeniden açılır", () => {
  const g = { aile: "X", imza: "y", anahtar: "1", zaman: "2026-12-13T00:00:00Z", konumlar: [1] };
  assert.throws(() => O.gozlemIsle(O.defterBos(), [{ ...g, durum: O.DURUM.COZULDU }]));
  let d = O.gozlemIsle(O.defterBos(), [{ ...g, durum: O.DURUM.COZULDU, cozum: { tur: "T", dogrulandi: true, zaman: g.zaman } }]);
  d = O.gozlemIsle(d, [{ ...g, anahtar: "2", zaman: "2026-12-15T00:00:00Z" }]);
  assert.equal(Object.values(d.olaylar)[0].durum, O.DURUM.ACIK);
});

test("eski D25 MANUAL_REVIEW_REQUIRED olayı KONTROL_ALTINDA (çözülmüş değil)", () => {
  const g = O.eskiUyusmazlikGozlemleri({ olaylar: [{ id: "U-1", durum: "MANUAL_REVIEW_REQUIRED", sonTespit: "2026-12-12T18:31:00Z", ilceler: [{ id: 9318 }] }] });
  assert.equal(O.gozlemIsle(O.defterBos(), g).olaylar[O.olayId("DAKIKA_SAPMASI", "eski-U-1")].durum, O.DURUM.KONTROL_ALTINDA);
});

test("yayın bütünlüğü: kayıp, farklı SHA ve temiz durum", () => {
  assert.equal(O.yayinButunlugu({ 1: "a", 2: "b" }, { 1: "a", 2: "b" }).sorunVar, false);
  const r = O.yayinButunlugu({ 1: "a", 2: "b", 3: "c" }, { 1: "a", 2: "x", 9: "z" });
  assert.deepEqual([r.sorunVar, r.kayip, r.farkli, r.fazla], [true, [3], [2], [9]]);
});

test("kurtarma sınırı ve idempotency", () => {
  let o = { durum: O.DURUM.ACIK };
  let r = O.kurtarmaDenemesi(o, "r1"); assert.equal(r.izin, true); o = r.olay;
  assert.equal(O.kurtarmaDenemesi(o, "r1").izin, false);
  r = O.kurtarmaDenemesi(o, "r2"); o = r.olay;
  r = O.kurtarmaDenemesi(o, "r3");
  assert.equal(r.izin, false); assert.equal(r.olay.durum, O.DURUM.INSAN_KARARI);
});

test("girdi parmak izi önizlemesi: her-zaman sınıfı hiç atlanmaz, değişen girdi denenir", () => {
  const kar = [{ id: 1, kod: "GECE_YARISI" }, { id: 2, kod: "DOGRULAMA" }];
  const d = O.karantinaDagilimi(kar, null);
  const onceki = {};
  for (const k of kar) onceki[k.id] = O.girdiParmakIzi(k, { sinif: O.karantinaSinifla(k).sinif });
  assert.deepEqual(O.yenidenDenemeOnizleme(d, kar, onceki), { bosOlacak: 1, denenecek: 1 }); // DIYANET_KAYNAK her zaman denenir
  assert.deepEqual(O.yenidenDenemeOnizleme(d, kar, onceki, { yolAAcik: true }), { bosOlacak: 0, denenecek: 2 });
});

test("günlük özet: insan kararı ve bütünlük sorunu işaretlenir", () => {
  const dg = O.karantinaDagilimi(meta.karantina, tohum);
  const md = O.gunlukOzet({ defter: O.defterBos(), karantina: dg, butunluk: O.yayinButunlugu({ 1: "a" }, {}), zaman: "2026-12-13T05:00:00Z" });
  assert.match(md, /insan müdahalesi gerekir: EVET/);
  assert.match(O.gunlukOzet({ defter: O.defterBos(), zaman: "2026-12-13T05:00:00Z" }), /HAYIR/);
});
