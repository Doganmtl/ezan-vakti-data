// Yayın uyumluluğu ve coğrafi anlam parmak izi (K06'dan uyarlandı; sözleşme 3 çıkarıldı). Ağ yok.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { cografiAnlam, zamanAnlami, capaDegisimSinifi, dosyaYolu, anlamGecisPlani, istemciDosyaKabulu, yayinGuvenligiDogrula, anlamHaritasi, katalogSurumu, YayinHatasi, YOL_A_ADRES_ONEKI, yolAGunuVarMi } from "../scripts/resmi/yayin-uyumluluk.mjs";
import { yatsiErtesiGun } from "../scripts/resmi/sozlesme2.mjs";

const C = (id, lat, lon, tz = "Asia/Shanghai", dst = "480,480,480,480", geonameId = id) => ({ vakitIlceId: id, lat, lon, tz, dst, geonameId });
const ESKI = C(12558, 31.30, 120.60, "Asia/Shanghai", "480,480,480,480", 1886760), YENI = C(12558, 33.64, 116.98, "Asia/Shanghai", "480,480,480,480", 1793743);

test("sınıflar: aynı / konum-yalnız (adres aynı kalır) / zaman-anlamı (yeni adres); sıralama katalog sürümünü etkilemez", () => {
  assert.equal(capaDegisimSinifi(ESKI, ESKI), "ayni");
  assert.equal(capaDegisimSinifi(ESKI, YENI), "konum-yalniz");
  assert.equal(capaDegisimSinifi(ESKI, { ...YENI, tz: "Asia/Urumqi", dst: "360,360,360,360" }), "zaman-anlami");
  assert.notEqual(zamanAnlami(ESKI), zamanAnlami({ ...ESKI, tz: "Asia/Urumqi" }));
  assert.equal(katalogSurumu([ESKI, C(1, 1, 1)]), katalogSurumu([C(1, 1, 1), ESKI]));
});

test("adres: konum-yalnız değişim aynı adreste kalır; zaman anlamı değişirse anlama bağlı yeni adres; Yol A günü olan dosya vakitler-ya altına gider", () => {
  const e = cografiAnlam(ESKI), y = cografiAnlam(YENI);
  assert.equal(dosyaYolu({ id: 12558, anlam: y, yayindaAnlam: e, zamanDegisti: false }), "vakitler/12558.json");
  assert.match(dosyaYolu({ id: 12558, anlam: y, yayindaAnlam: e, zamanDegisti: true }), /^vakitler-anlam\/12558-[0-9a-f]{12}\.json$/);
  assert.equal(dosyaYolu({ id: 14216, anlam: y, yolA: true }), `${YOL_A_ADRES_ONEKI}/14216.json`);
  assert.equal(yolAGunuVarMi([{ v: ["03:00", "05:00", "13:00", "17:00", "21:00", "00:04"] }], yatsiErtesiGun), true);
  assert.equal(yolAGunuVarMi([{ v: ["03:00", "05:00", "13:00", "17:00", "21:00", "22:04"] }], yatsiErtesiGun), false);
});

test("geçiş planı: konum-yalnız çapa değişimi eski adrese dokunmaz; eski katalogla yeni dosya kabulü zaman anlamına bakar", () => {
  const plan = anlamGecisPlani({ eskiCapalar: [ESKI], yeniCapalar: [YENI] });
  assert.equal(plan[0].sinif, "konum-yalniz"); assert.equal(plan[0].yeniYol, "vakitler/12558.json");
  const istemci = { sozlesme: 2, katalogAnlam: anlamHaritasi([ESKI]), katalogZaman: new Map([[12558, zamanAnlami(ESKI)]]) };
  const dosya = { id: 12558, sozlesme: 2, surum: "s", anlam: cografiAnlam(YENI), zaman: zamanAnlami(YENI) };
  assert.equal(istemciDosyaKabulu({ istemci, dosya }).kabul, true); // eski katalog + aynı zaman anlamı → erişim kaybı yok
  assert.equal(istemciDosyaKabulu({ istemci, dosya: { ...dosya, zaman: "farkli" } }).neden, "FARKLI_COGRAFI_ANLAM");
});

test("yayın güvenliği: eski adresin kaldırılması ve yerleşimin erişimsiz kalması reddedilir; konum-yalnız değişim aynı adreste kabul", () => {
  const f = (c, zaman) => ({ anlam: cografiAnlam(c), zaman, sozlesme: 2, surum: "s", yol: `vakitler/${c.vakitIlceId}.json` });
  const eski = { katalog: [ESKI], dosyalar: new Map([[12558, f(ESKI, zamanAnlami(ESKI))]]), yerlesimler: new Map([[900, 12558]]) };
  assert.equal(yayinGuvenligiDogrula({ eski, yeni: { katalog: [YENI], dosyalar: new Map([[12558, f(YENI, zamanAnlami(YENI))]]), yerlesimler: new Map([[900, 12558]]) } }).tamam, true);
  assert.throws(() => yayinGuvenligiDogrula({ eski, yeni: { katalog: [YENI], dosyalar: new Map([[12558, f(YENI, zamanAnlami(YENI))]]), yerlesimler: new Map() } }), (e) => e instanceof YayinHatasi && e.kod === "ERISIM_KAYBI");
  assert.throws(() => yayinGuvenligiDogrula({ eski, yeni: { katalog: [YENI], dosyalar: new Map(), yerlesimler: new Map([[900, 12558]]) } }), (e) => e.kod === "ERISIM_KAYBI");
});
