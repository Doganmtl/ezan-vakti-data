import "./yardimci/ag-koruma.mjs";
// D24 değişmez kota kuralı regresyon test paketi (Q01–Q70 + V3 + ROACH-01..04; tamamen çevrimdışı/mock).
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import * as K from "../scripts/resmi/kota.mjs";
import { kotaDefteriOku, kotaDefteriYaz, kotaDefterineEkle, rezervasyonEkle } from "../scripts/resmi/kota-defteri.mjs";
import { defterOku, calismaSiniri, tavanOku, defterYaz, rezervYaz, denemeOku } from "../scripts/resmi/defter.mjs";
import { birlestir, kotaBirlestir, awqatBirlestir } from "../scripts/resmi/defter-birlestir.mjs";
import { kotaTablosu, kotaDurumuYaz } from "../scripts/resmi/kota-tablo.mjs";
import { AwqatIstemci } from "../scripts/resmi/awqat-adaptor.mjs";
import { calistir as kotaOkuCalistir } from "../scripts/resmi/kota-oku.mjs";
import { resmiGunlukIcerikGetir } from "../scripts/gunluk.mjs";
import { resmiKaynagi } from "../scripts/guncelle.mjs";
import { temizTestEnv } from "./yardimci/ag-koruma.mjs";

const SOZ = JSON.parse(await fs.readFile("config/awqat-sozlesme.json", "utf8"));
const KURAL = SOZ.kota;
const DR = K.DATERANGE;
const ML = "PrayerTime/Monthly";
const DC = "DailyContent";
const BUGUN = "2026-12-21";
const YER1 = "9515";
const YER2 = "9679";
const [drCtrl, drRes] = K.kotaAdi(KURAL, DR).split("/");
const [mlCtrl, mlRes] = K.kotaAdi(KURAL, ML).split("/");
const [dcCtrl, dcRes] = K.kotaAdi(KURAL, DC).split("/");

const tamamlaSayac = (s) => {
  const o = { ...s };
  for (const [k, n] of Object.entries(s)) {
    const i = k.indexOf("|");
    if (i > 0) {
      const h = k.slice(0, i);
      if (!Object.hasOwn(s, h)) o[h] = (o[h] ?? 0) + n;
    }
  }
  return o;
};
const kdYap = ({ gun = {}, ay = {}, yil = {}, acik = { gun: {}, ay: {}, yil: {} } } = {}) => ({
  sayac: { gun: tamamlaSayac(gun), ay: tamamlaSayac(ay), yil: tamamlaSayac(yil) },
  acik: { gun: { ...(acik.gun ?? {}) }, ay: { ...(acik.ay ?? {}) }, yil: { ...(acik.yil ?? {}) } },
});
const drGrup = ({ period = "Monthly", benefit = 10, totalUsed = 0, totalExceeded = 0, lines = [{ parameter: `cityId:${YER1}`, used: totalUsed, remainingUse: Math.max(0, benefit - totalUsed), exceededCount: 0 }], periodStart, periodEnd } = {}) => ({
  controllerName: drCtrl, resultName: drRes, period, benefit, totalUsed, totalExceeded, lines,
  ...(periodStart ? { periodStart } : {}), ...(periodEnd ? { periodEnd } : {}),
});
const kotaYap = ({ date = `${BUGUN}T10:00:00+03:00`, daily = [], weekly = [], monthly = [drGrup()], yearly = [], ek = {} } = {}) => ({
  date, daily, weekly, monthly, yearly, ...ek,
});
const kararAl = (kota, { hizmet = DR, parametre = YER1, kd = kdYap(), bugun = BUGUN, calisma = {}, azami = KURAL.calismaBasinaUcParametreAzami, kural = KURAL, simdi } = {}) => {
  const etkinSimdi = simdi !== undefined ? simdi : (K.takvimGunuDogrula(bugun) ? `${bugun}T10:00:00+03:00` : `${BUGUN}T10:00:00+03:00`);
  const durum = K.hizmetDurumu(kota, { hizmet, kotaDefteri: kd, kural, bugun, simdi: etkinSimdi });
  const sonuc = K.parametreIzni({ durum, hizmet, parametre, kotaDefteri: kd, calisma, kural, azami, simdi: etkinSimdi });
  return { durum, sonuc };
};

// 22 Aralık DateRange #84: 4 Aralık'taki iki toplu sorgu aylık ve yıllık geçmişte kaldı.
function katalogDefteri() {
  const eski = { "Place/States|": 2, "Place/Cities|": 2, "Place/States|2": 1, "Place/Cities|6": 1 };
  return { surum: 1, gun: BUGUN, sayac: kdYap({ ay: { ...eski, [DR + "|9515"]: 7 }, yil: eski }).sayac };
}

test("Katalog geçmişi aktif kota hesabından ayrılır, diskte kaybolmaz, yeni kullanım tek sayılır", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "d24-arsiv-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const f = path.join(dir, "awqat-kota.json"), ham = katalogDefteri();
  await fs.writeFile(f, JSON.stringify(ham));
  const oku = gun => kotaDefteriOku(f, gun, { zorunlu: true });
  const kd = await oku(BUGUN);
  assert.equal(kd.bozuk, false);
  for (const donem of ["ay", "yil"]) {
    const s = kd.sayac[donem];
    assert.equal(s["Place/States|"], undefined);
    assert.equal(s["Place/Cities|"], undefined);
    assert.equal(s["Place/States"], 1);
    assert.equal(s["Place/Cities"], 1);
    assert.equal(s["Place/States|2"], 1);
    assert.equal(s["Place/Cities|6"], 1);
  }
  assert.equal(kararAl(kotaYap(), { kd, azami: 2 }).sonuc.izin, true);
  const yazilan = await kotaDefteriYaz(f, kd);
  assert.deepEqual(yazilan.sayac, kd.sayac);
  assert.deepEqual(JSON.parse(await fs.readFile(f, "utf8")), ham);
  const rez = rezervasyonEkle(kd, { calisma: "r", planlanan: [{ hizmet: DR, parametre: YER1 }] });
  await kotaDefteriYaz(f, rez);
  assert.deepEqual(JSON.parse(await fs.readFile(f, "utf8")).sayac, ham.sayac);
  const biten = kotaDefterineEkle(rez, { 'POST /api/PrayerTime/DateRange {"cityId":9515}': 1 }, { calisma: "r" });
  await kotaDefteriYaz(f, biten);
  const ertesi = await oku("2026-12-22");
  assert.equal(ertesi.sayac.ay[DR + "|9515"], 8);
  assert.equal(kararAl(kotaYap(), { kd: await oku(BUGUN), azami: 2 }).sonuc.izin, false);
  await kotaDefteriYaz(f, ertesi);
  assert.equal(JSON.parse(await fs.readFile(f, "utf8")).sayac.ay["Place/States|"], 2);
  const yeniYil = await oku("2027-01-01");
  assert.equal(yeniYil.bozuk, false);
  assert.deepEqual((await kotaDefteriYaz(f, yeniYil)).sayac, kdYap().sayac);
});

test("Katalog arşivi eşzamanlı yazımda, tek kopyada ve yıl devrinde çoğalmaz", () => {
  const b = katalogDefteri(), o = structuredClone(b), r = structuredClone(b);
  o.sayac.ay[DR]++; o.sayac.ay[DR + "|9515"]++;
  r.sayac.ay[ML] = 1; r.sayac.ay[ML + "|9515"] = 1;
  const sonuc = kotaBirlestir(b, o, r);
  assert.deepEqual(sonuc.sayac.ay, { ...o.sayac.ay, [ML]: 1, [ML + "|9515"]: 1 });
  assert.deepEqual(sonuc.sayac.yil, b.sayac.yil);
  const s = JSON.stringify(b);
  for (const [a, c] of [[s, null], [null, s], [s, s]]) {
    assert.deepEqual(JSON.parse(birlestir("awqat-kota.json", null, a, c)), b);
  }
  const yeni = { surum: 1, gun: "2027-01-01", sayac: kdYap().sayac };
  assert.deepEqual(kotaBirlestir(b, yeni, r), yeni);
  delete o.sayac.ay["Place/States|"];
  assert.throws(() => kotaBirlestir(b, o, r), /katalog|kayboldu/);
});

test("Eski katalog biçimi aktif istek, rezervasyon, kapanış veya hatalı vakit anahtarına izin vermez", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "d24-ret-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const f = path.join(dir, "awqat-kota.json");
  for (const hizmet of ["Place/States", "Place/Cities", DR, ML]) {
    assert.equal(K.kanonikParametre(hizmet, ""), null);
    assert.throws(() => rezervasyonEkle(katalogDefteri(), { calisma: "r", planlanan: [{ hizmet, parametre: "" }] }), /geçersiz parametre/);
  }
  const kayit = { calisma: "r", gun: BUGUN, kota: { "Place/States|": 1 } };
  for (const boz of [
    d => d.rezervasyonlar = [kayit], d => d.kapananCalismalar = { r: kayit },
    d => d.sayac.ay[DR + "|"] = 1, d => d.sayac.yil[ML + "|"] = 1,
    d => d.sayac.ay["Place/States| "] = 1, d => d.sayac.gun["Place/Cities|"] = 1,
    d => d.sayac.yil["Place/States|"] = -1, d => d.sayac.ay["Place/Cities"] = 1,
    d => d.gun = "2027-01-01",
  ]) {
    const d = katalogDefteri();
    boz(d);
    await fs.writeFile(f, JSON.stringify(d));
    assert.equal((await kotaDefteriOku(f, d.gun, { zorunlu: true })).bozuk, true, String(boz));
    assert.throws(() => kotaBirlestir(d, d, d), undefined, String(boz));
  }
});

test("Q01–Q10: normal sınır, kullanım 0/1/7/8/9/10/>10, başka yer ve başka hizmet bağımsızlığı", () => {
  // Q01 & Q02: normal geçerli kota, kullanım 0
  assert.equal(kararAl(kotaYap()).sonuc.izin, true);
  // Q03: kullanım 1
  assert.equal(kararAl(kotaYap({ monthly: [drGrup({ totalUsed: 1 })] }), { kd: kdYap({ ay: { [`${DR}|${YER1}`]: 1 } }) }).sonuc.izin, true);
  // Q04: kullanım 7 + açık rez 0 + yeni çağrı bütçesi azami=2 = 9 ≤ 9 (10 - 1 D14 pay) → izin
  assert.equal(kararAl(kotaYap({ monthly: [drGrup({ totalUsed: 7 })] }), { kd: kdYap({ ay: { [`${DR}|${YER1}`]: 7 } }) }).sonuc.izin, true);
  // Q05: kullanım 8 + 2 > 9 → ret
  assert.equal(kararAl(kotaYap({ monthly: [drGrup({ totalUsed: 8 })] }), { kd: kdYap({ ay: { [`${DR}|${YER1}`]: 8 } }) }).sonuc.izin, false);
  // Q06, Q07, Q08: kullanım 9, 10, 12 → ret
  for (const n of [9, 10, 12]) {
    const k = kotaYap({ monthly: [drGrup({ totalUsed: n, lines: [{ parameter: `cityId:${YER1}`, used: n, remainingUse: 0, exceededCount: n > 10 ? 1 : 0 }] })] });
    assert.equal(kararAl(k, { kd: kdYap({ ay: { [`${DR}|${YER1}`]: n } }) }).sonuc.izin, false, `used=${n}`);
  }
  // Q09: başka yerin (9679) kotası dolu → 9515 etkilenmez
  const kBaska = kotaYap({ monthly: [drGrup({ totalUsed: 10, lines: [{ parameter: `cityId:${YER2}`, used: 10, remainingUse: 0, exceededCount: 0 }] })] });
  assert.equal(kararAl(kBaska, { kd: kdYap({ ay: { [`${DR}|${YER2}`]: 10 } }), parametre: YER1 }).sonuc.izin, true);
  // Q10: aynı yerin başka hizmetteki (Monthly) kotası dolu → DateRange etkilenmez
  const kBaskaHizmet = kotaYap({
    daily: [{ controllerName: mlCtrl, resultName: mlRes, period: "Daily", benefit: 10, totalUsed: 10, totalExceeded: 1, lines: [{ parameter: `cityId:${YER1}`, used: 10, remainingUse: 0, exceededCount: 1 }] }],
    monthly: [drGrup({ totalUsed: 0 })],
  });
  assert.equal(kararAl(kBaskaHizmet, { kd: kdYap({ gun: { [ML]: 10, [`${ML}|${YER1}`]: 10 } }) }).sonuc.izin, true);
});

test("Q11–Q23: sunucu sınır tavanları (>10 / <10), remainingUse=0, eksik/çelişkili/negatif/kesirli/NaN/Infinity/JSON null", () => {
  // Q11: sunucu 100 bildirse bile DateRange aylık 10 tavanı geçerli (used=9, defter=0 → ret)
  const k100 = kotaYap({ monthly: [drGrup({ benefit: 100, totalUsed: 9, lines: [{ parameter: `cityId:${YER1}`, used: 9, remainingUse: 91, exceededCount: 0 }] })] });
  assert.equal(kararAl(k100).sonuc.izin, false);
  // Q12: sunucu 10'dan düşük (limit=3, used=1, rem=2) → 1+2 > 3-1 → ret
  const k3 = kotaYap({ monthly: [drGrup({ benefit: 3, totalUsed: 1, lines: [{ parameter: `cityId:${YER1}`, used: 1, remainingUse: 2, exceededCount: 0 }] })] });
  assert.equal(kararAl(k3).sonuc.izin, false);
  // Q13 & Q15: remainingUse = 0 ve used eksik → kesin ret
  const kEksik = kotaYap({ monthly: [drGrup({ benefit: 10, totalUsed: 0, lines: [{ parameter: `cityId:${YER1}`, remainingUse: 0, exceededCount: 0 }] })] });
  assert.equal(kararAl(kEksik).sonuc.izin, false);
  // Q14: remainingUse eksik ama used=8 geçerli → 8+2 > 9 → ret; hem used hem remainingUse eksik → fail-closed
  const kRemEksik = kotaYap({ monthly: [drGrup({ benefit: 10, totalUsed: 8, lines: [{ parameter: `cityId:${YER1}`, used: 8, exceededCount: 0 }] })] });
  assert.equal(kararAl(kRemEksik).sonuc.izin, false);
  const kIkisiEksik = kotaYap({ monthly: [drGrup({ benefit: 10, totalUsed: 0, lines: [{ parameter: `cityId:${YER1}`, exceededCount: 0 }] })] });
  assert.equal(K.kotaOku(kIkisiEksik), null);
  // Q16: kullanım ve kalan hak çelişkili (benefit=10, used=0, rem=0) → fail-closed
  const kCeliski = kotaYap({ monthly: [drGrup({ benefit: 10, totalUsed: 0, lines: [{ parameter: `cityId:${YER1}`, used: 0, remainingUse: 0, exceededCount: 0 }] })] });
  assert.equal(K.kotaOku(kCeliski), null);
  assert.equal(kararAl(kCeliski).sonuc.izin, false);
  // Q17–Q22: negatif, kesirli, string, Infinity, NaN → tamamı fail-closed
  for (const bozukSatir of [
    { parameter: `cityId:${YER1}`, used: -1, remainingUse: 10 },
    { parameter: `cityId:${YER1}`, used: 0, remainingUse: -1 },
    { parameter: `cityId:${YER1}`, used: 1.5, remainingUse: 8.5 },
    { parameter: `cityId:${YER1}`, used: "2", remainingUse: 8 },
    { parameter: `cityId:${YER1}`, used: Infinity, remainingUse: 0 },
    { parameter: `cityId:${YER1}`, used: NaN, remainingUse: 10 },
  ]) {
    assert.equal(K.kotaOku(kotaYap({ monthly: [drGrup({ lines: [bozukSatir] })] })), null, JSON.stringify(bozukSatir));
  }
  // Q23: kotaDurumJson Infinity değerini JSON null'a düşürmez
  const { durum } = kararAl(kotaYap());
  assert.equal(durum.kalan, Infinity);
  const ser = JSON.parse(JSON.stringify(K.kotaDurumJson(durum)));
  assert.equal(ser.kalan, "parametre-basina");
});

test("Q24–Q34: geçersiz/eksik/geçmiş/gelecek tarih, geçersiz takvim günü, İstanbul gece yarısı, UTC farkı, ay/yıl/artık yıl geçişi", () => {
  // Q24, Q25, Q28: geçersiz, eksik, 31 Şubat, artık olmayan 29 Şubat
  for (const d of ["invalid", "", null, "2026-02-31", "2026-02-29", "2026-13-01", "2026-02-31T10:00:00+03:00"]) {
    assert.equal(kararAl(kotaYap({ date: d })).sonuc.izin, false, `date=${d}`);
  }
  // Q26: geçmiş tarih
  assert.equal(kararAl(kotaYap({ date: "2026-11-01" })).durum.izin, false);
  assert.match(kararAl(kotaYap({ date: "2026-11-01" })).durum.sebep, /geçmiş tarihli/);
  // Q27: gelecek tarih
  assert.equal(kararAl(kotaYap({ date: "2027-01-10" })).durum.izin, false);
  assert.match(kararAl(kotaYap({ date: "2027-01-10" })).durum.sebep, /gelecek tarihli/);
  // Q29 & Q30: İstanbul gece yarısı ve UTC tarih farkı (2026-12-20T21:05:00Z = 2026-12-21 00:05 İstanbul)
  assert.equal(K.kotaTarihGunu("2026-12-20T21:05:00Z"), "2026-12-21");
  assert.equal(kararAl(kotaYap({ date: "2026-12-20T21:05:00Z" }), { bugun: "2026-12-21" }).sonuc.izin, true);
  assert.equal(kararAl(kotaYap({ date: "2026-12-20T20:59:59Z" }), { bugun: "2026-12-21" }).sonuc.izin, false);
  // Q31–Q34: ay sonu, yeni ay, 31 Aralık–1 Ocak, artık yıl 29 Şubat 2028
  for (const gun of ["2026-11-30", "2026-12-01", "2026-12-31", "2027-01-01", "2028-02-29"]) {
    assert.equal(kararAl(kotaYap({ date: `${gun}T00:01:00+03:00` }), { bugun: gun }).sonuc.izin, true, gun);
  }
});

test("Q35–Q47: mükerrer kayıtlar, sıra bağımsızlığı, parametresiz hizmet, boş liste, çoklu dönem, haftalık ve tanınmayan dönem", () => {
  // Q35: tam eş kayıtlar tekilleştirilir, çift sayılmaz
  const gTek = drGrup({ totalUsed: 3, lines: [{ parameter: `cityId:${YER1}`, used: 3, remainingUse: 7, exceededCount: 0 }, { parameter: `cityId:${YER1}`, used: 3, remainingUse: 7, exceededCount: 0 }] });
  const kEs = kotaYap({ monthly: [gTek, structuredClone(gTek)] });
  assert.equal(K.kotaOku(kEs).gruplar.length, 1);
  assert.equal(kararAl(kEs, { kd: kdYap({ ay: { [`${DR}|${YER1}`]: 3 } }) }).sonuc.izin, true);
  // Q36 & Q37: çelişkili kayıtlar her iki sırada da (A ve B) aynı şekilde reddedilir
  const gDolu = drGrup({ totalUsed: 10, lines: [{ parameter: `cityId:${YER1}`, used: 10, remainingUse: 0, exceededCount: 0 }] });
  const gBos = drGrup({ totalUsed: 0, lines: [{ parameter: `cityId:${YER1}`, used: 0, remainingUse: 10, exceededCount: 0 }] });
  assert.equal(kararAl(kotaYap({ monthly: [gDolu, gBos] })).sonuc.izin, false);
  assert.equal(kararAl(kotaYap({ monthly: [gBos, gDolu] })).sonuc.izin, false);
  // Q38: aynı hizmette farklı parametreler
  const gIki = drGrup({ totalUsed: 10, lines: [{ parameter: `cityId:${YER1}`, used: 9, remainingUse: 1, exceededCount: 0 }, { parameter: `cityId:${YER2}`, used: 1, remainingUse: 9, exceededCount: 0 }] });
  const kdIki = kdYap({ ay: { [DR]: 10, [`${DR}|${YER1}`]: 9, [`${DR}|${YER2}`]: 1 } });
  assert.equal(kararAl(kotaYap({ monthly: [gIki] }), { parametre: YER1, kd: kdIki }).sonuc.izin, false);
  assert.equal(kararAl(kotaYap({ monthly: [gIki] }), { parametre: YER2, kd: kdIki }).sonuc.izin, true);
  // Q39: parametresiz hizmet (DailyContent, lines: []) — sunucu totalUsed dikkate alınır
  const kDcDolu = kotaYap({ daily: [{ controllerName: dcCtrl, resultName: dcRes, period: "Daily", benefit: 10, totalUsed: 9, totalExceeded: 0, lines: [] }], monthly: [] });
  assert.equal(kararAl(kDcDolu, { hizmet: DC, parametre: "", azami: 1, kd: kdYap({ gun: { [DC]: 9 } }) }).sonuc.izin, false);
  const kDcBos = kotaYap({ daily: [{ controllerName: dcCtrl, resultName: dcRes, period: "Daily", benefit: 10, totalUsed: 0, totalExceeded: 0, lines: [] }], monthly: [] });
  assert.equal(kararAl(kDcBos, { hizmet: DC, parametre: "", azami: 1 }).sonuc.izin, true);
  // Q40 & Q41 & Q69: tamamen boş liste (hizmet yok) fail-closed; gerçek kullanılmamış hizmet grubu (totalUsed:0, lines:[]) izinli
  assert.equal(kararAl(kotaYap({ daily: [], monthly: [] })).sonuc.izin, false);
  assert.equal(kararAl(kotaYap({ daily: [{ controllerName: drCtrl, resultName: drRes, period: "Daily", benefit: 10, totalUsed: 0, totalExceeded: 0, lines: [] }], monthly: [] })).sonuc.izin, true);
  // Q42–Q45: yalnız aylık, günlük+aylık, günlük+aylık+yıllık, bir dönem dolu diğerinde hak var → ret
  const kCoklu = kotaYap({
    daily: [{ controllerName: mlCtrl, resultName: mlRes, period: "Daily", benefit: 10, totalUsed: 1, totalExceeded: 0, lines: [{ parameter: `cityId:${YER1}`, used: 1, remainingUse: 9, exceededCount: 0 }] }],
    monthly: [{ controllerName: mlCtrl, resultName: mlRes, period: "Monthly", benefit: 30, totalUsed: 28, totalExceeded: 0, lines: [{ parameter: `cityId:${YER1}`, used: 28, remainingUse: 2, exceededCount: 0 }] }],
    yearly: [{ controllerName: mlCtrl, resultName: mlRes, period: "Yearly", benefit: 200, totalUsed: 28, totalExceeded: 0, lines: [{ parameter: `cityId:${YER1}`, used: 28, remainingUse: 172, exceededCount: 0 }] }],
  });
  assert.equal(kararAl(kCoklu, { hizmet: ML, kd: kdYap({ gun: { [ML]: 1, [`${ML}|${YER1}`]: 1 }, ay: { [ML]: 28, [`${ML}|${YER1}`]: 28 }, yil: { [ML]: 28, [`${ML}|${YER1}`]: 28 } }) }).sonuc.izin, false);
  // Q46 (Bölüm 15): kanıtsız weekly dönemi yalnız ilgili hizmeti (DR) fail-closed durdurur; bağımsız hizmet (ML) etkilenmez
  const kHafta = kotaYap({
    daily: [{ controllerName: mlCtrl, resultName: mlRes, period: "Daily", benefit: 10, totalUsed: 0, totalExceeded: 0, lines: [] }],
    weekly: [drGrup({ period: "Weekly", benefit: 10, totalUsed: 0, lines: [] })],
    monthly: [],
  });
  const drHafta = kararAl(kHafta, { hizmet: DR });
  assert.equal(drHafta.durum.izin, false);
  assert.match(drHafta.durum.sebep, /weekly/);
  assert.equal(kararAl(kHafta, { hizmet: ML }).sonuc.izin, true);
  // Q47: tanınmayan dönem (hourly) → fail-closed
  assert.equal(K.kotaOku(kotaYap({ ek: { hourly: [{ benefit: 1, totalUsed: 1, totalExceeded: 1 }] } })), null);
});

test("Q48–Q58: rezervasyonlar, yarıda kesilme, eşzamanlı 3-yönlü birleştirme, defter bozulması, gelecek tarihli rezervasyon, eksik gün", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "d24-q48-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const f = path.join(dir, "awqat-kota.json");
  const op = path.join(dir, "awqat.json");

  // Q48, Q50, Q51: açık rezervasyon hem sayaçlara hem ayrı acik haritasına devralınır (kanıtsız hafta sayacı yok)
  const d0 = await kotaDefteriOku(f, BUGUN);
  const dRez = rezervasyonEkle(d0, { calisma: "r1", planlanan: [{ hizmet: DR, parametre: YER1 }], azami: 2, gun: BUGUN });
  // Q52: aynı (calisma, gun) için ikinci rezervasyon ezilmez, birleşir
  const dRez2 = rezervasyonEkle(dRez, { calisma: "r1", planlanan: [{ hizmet: DR, parametre: YER2 }], azami: 2, gun: BUGUN });
  assert.equal(dRez2.rezervasyonlar.length, 1);
  assert.equal(dRez2.rezervasyonlar[0].kota[`${DR}|${YER1}`], 2);
  assert.equal(dRez2.rezervasyonlar[0].kota[`${DR}|${YER2}`], 2);
  await kotaDefteriYaz(f, dRez2);
  const okunan = await kotaDefteriOku(f, BUGUN);
  assert.equal(okunan.sayac.gun[`${DR}|${YER1}`], 2);
  assert.equal(okunan.sayac.ay[`${DR}|${YER1}`], 2);
  assert.equal(okunan.acik.ay[`${DR}|${YER1}`], 2);
  assert.equal(okunan.sayac.hafta, undefined);

  // Q49: kapanmış rezervasyon 3-yönlü birleştirmede geri dirilmez
  const base = { surum: 1, gun: BUGUN, sayac: { gun: {}, ay: {}, yil: {} }, rezervasyonlar: [{ calisma: "r1", gun: BUGUN, kota: { [ML]: 2, [`${ML}|${YER1}`]: 2 } }] };
  const ours = kotaDefterineEkle(base, { [`GET /api/PrayerTime/Monthly/${YER1}`]: 1 }, { calisma: "r1" });
  const remote = rezervasyonEkle(base, { calisma: "r2", planlanan: [{ hizmet: DR, parametre: YER2 }], azami: 2, gun: BUGUN });
  const merged = kotaBirlestir(base, ours, remote);
  assert.deepEqual(merged.rezervasyonlar.map((r) => r.calisma), ["r2"], "kapanmış r1 geri dirilmedi");
  assert.equal(merged.sayac.gun[`${ML}|${YER1}`], 1);

  // Q53–Q57: zorunlu defter okunamama, bozuk JSON, gelecek tarihli rezervasyon, eksik gün bilgisi
  assert.equal((await kotaDefteriOku(path.join(dir, "yok.json"), BUGUN, { zorunlu: true })).bozuk, true);
  await fs.writeFile(f, "{bozuk json");
  assert.equal((await kotaDefteriOku(f, BUGUN, { zorunlu: true })).bozuk, true);
  assert.equal(await kotaDefteriYaz(f, { bozuk: true }), null);
  await fs.writeFile(f, JSON.stringify({ surum: 1, gun: BUGUN, sayac: { gun: {}, ay: {}, yil: {} }, rezervasyonlar: [{ calisma: "r9", gun: "2026-12-25", kota: { [DR]: 2 } }] }));
  assert.equal((await kotaDefteriOku(f, BUGUN)).bozuk, true, "gelecek tarihli rezervasyon bozuk sayılır");
  await fs.writeFile(f, JSON.stringify({ surum: 1, gun: BUGUN, sayac: { gun: {}, ay: {}, yil: {} }, rezervasyonlar: [{ calisma: "r9", kota: { [DR]: 2 } }] }));
  assert.equal((await kotaDefteriOku(f, BUGUN)).bozuk, true, "eksik gün bilgili rezervasyon bozuk sayılır");
  // Operasyonel defter gelecek tarihli → bozuk (sıfırlanmaz)
  await fs.writeFile(op, JSON.stringify({ surum: 1, gun: "2026-12-25", toplam: 0, calismalar: [] }));
  assert.equal((await defterOku(op, BUGUN)).bozuk, true);
  assert.equal(calismaSiniri({ envSinir: 110, tavan: tavanOku("yok"), defter: await defterOku(op, BUGUN) }), 0);

  // Q58: kayıtlı kullanım ile sunucu kullanımı farklı (yabancı kullanım) → ret
  const kYabanci = kotaYap({ daily: [{ controllerName: mlCtrl, resultName: mlRes, period: "Daily", benefit: 10, totalUsed: 3, totalExceeded: 0, lines: [] }], monthly: [] });
  assert.equal(kararAl(kYabanci, { hizmet: ML, kd: kdYap({ gun: { [ML]: 1 } }) }).durum.yabanci, true);
});

test("Q59–Q70: HTTP 429, farklı tarih aralığıyla DateRange, rapor/izin tutarlılığı, D14 tek düşüm, parametre yazım farkı ve normal akış", async (t) => {
  // Q59, Q60 & Q62: AwqatIstemci DateRange aynı cityId farklı startDate/endDate tek anahtarda (azami 2) + 429 sınırı
  let cagri = 0;
  const sahteFetch = async (url) => {
    if (url.endsWith("/Auth/Login")) return { ok: true, status: 200, json: async () => ({ success: true, data: { accessToken: "AT", refreshToken: "RT" } }) };
    cagri++;
    return { ok: true, status: 200, json: async () => ({ success: true, data: [] }) };
  };
  const sozIzole = { ...SOZ, baseUrl: "http://127.0.0.1:1" };
  const istemci = new AwqatIstemci({ sozlesme: sozIzole, email: "a@b.invalid", sifre: "p", toplamIstekSiniri: 10, fetchFn: sahteFetch, bekle: async () => {} });
  await istemci.getir("aralik", {}, { cityId: 9515, startDate: "2026-12-21T00:00:00", endDate: "2027-12-20T00:00:00" });
  await istemci.getir("aralik", {}, { cityId: 9515, startDate: "2027-01-01T00:00:00", endDate: "2027-12-31T00:00:00" });
  await assert.rejects(() => istemci.getir("aralik", {}, { cityId: 9515, startDate: "2027-02-01T00:00:00", endDate: "2028-01-31T00:00:00" }), /kota koruması/);
  assert.equal(cagri, 2, "farklı tarih aralığı 3. DateRange çağrısına izin vermez");

  // Q59/Q60: 429 yeniden deneme sınırı dolunca durur (azami 2)
  let c429 = 0;
  const istemci429 = new AwqatIstemci({
    sozlesme: sozIzole, email: "a@b.invalid", sifre: "p", toplamIstekSiniri: 10, bekle: async () => {},
    fetchFn: async (url) => url.endsWith("/Auth/Login")
      ? { ok: true, status: 200, json: async () => ({ success: true, data: { accessToken: "AT", refreshToken: "RT" } }) }
      : (c429++, { ok: false, status: 429, headers: new Headers({ "retry-after": "0" }), json: async () => ({}) }),
  });
  await assert.rejects(() => istemci429.getir("aylik", { cityId: 9515 }), /HTTP 429|kota koruması/);
  assert.ok(c429 <= 2);

  // Q61 & Q68: aynı kimliği kullanan farklı yerel ilçeler ve farklı parametre yazım biçimleri (9515 vs " 9515 ")
  const kd8 = kdYap({ ay: { [`${DR}|9515`]: 8 } });
  assert.equal(kararAl(kotaYap(), { parametre: 9515, kd: kd8 }).sonuc.izin, false);
  assert.equal(kararAl(kotaYap(), { parametre: " 9515 ", kd: kd8 }).sonuc.izin, false);

  // Q63: bozuk kota yanıtı mevcut sağlıklı kota-durum.json dosyasını ezmez ve tablo tarih uyuşmazlığını raporlar
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "d24-q63-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await kotaDurumuYaz(dir, { kota: kotaYap(), okumaZamani: "2026-12-21T10:00:00Z", kotaDefteri: kdYap(), kural: KURAL, bugun: BUGUN, kaynak: "test" });
  const saglikli = await fs.readFile(path.join(dir, "kota-durum.json"), "utf8");
  assert.equal(await kotaDurumuYaz(dir, { kota: { date: "invalid", daily: [] }, okumaZamani: "2026-12-21T11:00:00Z", kotaDefteri: kdYap(), kural: KURAL, bugun: BUGUN, kaynak: "test" }), null);
  assert.equal(await fs.readFile(path.join(dir, "kota-durum.json"), "utf8"), saglikli);
  const tabloEski = kotaTablosu(kotaYap({ date: "2026-11-01" }), { kural: KURAL, bugun: BUGUN });
  assert.ok(tabloEski.some((r) => /tarih uyuşmazlığı/.test(r.not ?? "")));

  // Q64 & Q65: hizmetToplamSiniri: false doğrulanmamış toplamı uygulamaz; true geçerli ek kısıt ise uygular (tutarlı satırlarla)
  const kd10 = kdYap({ gun: { [ML]: 10, [`${ML}|${YER1}`]: 2, [`${ML}|${YER2}`]: 8 } });
  const kMl = kotaYap({ daily: [{ controllerName: mlCtrl, resultName: mlRes, period: "Daily", benefit: 10, totalUsed: 10, totalExceeded: 0, lines: [{ parameter: `cityId:${YER1}`, used: 2, remainingUse: 8, exceededCount: 0 }, { parameter: `cityId:${YER2}`, used: 8, remainingUse: 2, exceededCount: 0 }] }], monthly: [] });
  assert.equal(kararAl(kMl, { hizmet: ML, kd: kd10, kural: { ...KURAL, hizmetToplamSiniri: false } }).sonuc.izin, true);
  assert.equal(kararAl(kMl, { hizmet: ML, kd: kd10, kural: { ...KURAL, hizmetToplamSiniri: true } }).sonuc.izin, false);

  // Q66 & Q67 & Q70: D14 tek düşüm + gerçek açık rezervasyon (used=7, acik=2, azami=1 → 10>9 ret!) + hizmet izolasyonu
  assert.equal(K.guvenlikPayi(10), 1);
  // used=7, acik=0, azami=2 → 7+2=9 ≤ 9 (izin)
  assert.equal(kararAl(kotaYap({ monthly: [drGrup({ totalUsed: 7 })] }), { kd: kdYap({ gun: { [ML]: 10, [`${ML}|${YER1}`]: 10 }, ay: { [`${DR}|${YER1}`]: 7 } }) }).sonuc.izin, true);
  // Bölüm 16 kesin senaryo: yer 9515, aylık tavan 10, doğrulanmış kullanım 7, açık rezervasyon 2, pay 1 → yeni 1 istek (7+2+1=10 > 9) RET!
  assert.equal(kararAl(kotaYap({ monthly: [drGrup({ totalUsed: 7 })] }), {
    azami: 1,
    kd: kdYap({ ay: { [DR]: 9, [`${DR}|${YER1}`]: 9 }, acik: { ay: { [DR]: 2, [`${DR}|${YER1}`]: 2 } } }),
  }).sonuc.izin, false, "7 kullanım + 2 açık rez + 1 yeni istek = 10 > 9 (D14 payı ihlal edilemez)");
  // Defter geride kalsa dahi acik rezervasyon api.kalan'dan düşülüp reddedilir (F02)
  assert.equal(kararAl(kotaYap({ monthly: [drGrup({ totalUsed: 7 })] }), {
    azami: 1,
    kd: kdYap({ ay: { [DR]: 7, [`${DR}|${YER1}`]: 2 }, acik: { ay: { [DR]: 2, [`${DR}|${YER1}`]: 2 } } }),
  }).sonuc.izin, false, "defter.ay gerideyken açık rez Math.max içinde kaybolmaz");
  // F02: Aylık yabancı kullanım (sunucu monthly 7 > yerel defter.ay 0) → yabanci: true
  assert.equal(kararAl(kotaYap({ monthly: [drGrup({ totalUsed: 7 })] }), { kd: kdYap({ ay: { [DR]: 0 } }) }).durum.yabanci, true);
  // F03: l.used yok, benefit=100, remainingUse=91 → gerçek used=9 → 10 tavanında ret; remainingUse > benefit → kotaOku null
  const kBen100 = kotaYap({ monthly: [drGrup({ benefit: 100, totalUsed: 9, lines: [{ parameter: `cityId:${YER1}`, remainingUse: 91, exceededCount: 0 }] })] });
  assert.equal(kararAl(kBen100, { kd: kdYap({ ay: { [DR]: 9, [`${DR}|${YER1}`]: 9 } }) }).sonuc.izin, false);
  assert.equal(K.kotaOku(kotaYap({ monthly: [drGrup({ benefit: 10, totalUsed: 0, lines: [{ parameter: `cityId:${YER1}`, remainingUse: 15 }] })] })), null);
  // F04 & F06: l.parameter eksik → kotaOku null; boş controllerName/resultName → hizmet null
  assert.equal(K.kotaOku(kotaYap({ monthly: [drGrup({ lines: [{ used: 1, remainingUse: 9, exceededCount: 1 }] })] })), null);
  const kBosAd = K.kotaOku({ date: `${BUGUN}T10:00:00+03:00`, daily: [{ controllerName: "", resultName: "", period: "Daily", benefit: 10, totalUsed: 1, totalExceeded: 1, lines: [] }] });
  assert.equal(kBosAd.gruplar[0].hizmet, null);
  // F07 & R12: awqatBirlestir geçersiz tarihi reddeder ve aynı run_id altında birden çok gerçek denemeyi korur
  assert.throws(() => awqatBirlestir(null, { surum: 1, gun: "invalid", toplam: 0, calismalar: [] }, { surum: 1, gun: BUGUN, toplam: 0, calismalar: [] }));
  const awM = awqatBirlestir(
    null,
    { surum: 1, gun: BUGUN, toplam: 1, calismalar: [{ calisma: "run1", uc: "DailyContent", istek: 1, zaman: "2026-12-21T01:00:00Z" }] },
    { surum: 1, gun: BUGUN, toplam: 3, calismalar: [{ calisma: "run1", uc: "DailyContent", istek: 3, zaman: "2026-12-21T02:00:00Z" }] },
  );
  assert.equal(awM.toplam, 4, "aynı runId iki farklı gerçek denemesi ezilmeden toplanır");
  // F09a: AwqatIstemci DateRange cityId sayı (9515) ve metin ("9515") tek anahtarda sayılır
  let cStrNum = 0;
  const iStrNum = new AwqatIstemci({ sozlesme: sozIzole, email: "a@b.invalid", sifre: "p", toplamIstekSiniri: 10, fetchFn: async (u) => u.endsWith("/Auth/Login") ? { ok: true, status: 200, json: async () => ({ success: true, data: { accessToken: "AT" } }) } : (cStrNum++, { ok: true, status: 200, json: async () => ({ success: true, data: [] }) }), bekle: async () => {} });
  await iStrNum.getir("aralik", {}, { cityId: 9515 });
  await iStrNum.getir("aralik", {}, { cityId: "9515" });
  await assert.rejects(() => iStrNum.getir("aralik", {}, { cityId: " 9515 " }), /kota koruması/);
  assert.equal(cStrNum, 2);
  // F09b: parametreli hizmette totalUsed > sum(lines) (lines boş) → fail-closed
  assert.equal(kararAl(kotaYap({ monthly: [drGrup({ totalUsed: 3, lines: [] })] }), { kd: kdYap({ ay: { [DR]: 3 } }) }).sonuc.izin, false);
  // F09c: kotaDurumuYaz geçmiş tarihli kota yanıtıyla sağlıklı anlık görüntüyü ezmez
  assert.equal(await kotaDurumuYaz(dir, { kota: kotaYap({ date: "2026-11-01" }), okumaZamani: "2026-12-21T12:00:00Z", kotaDefteri: kdYap(), kural: KURAL, bugun: BUGUN, kaynak: "test" }), null);
  assert.equal(await fs.readFile(path.join(dir, "kota-durum.json"), "utf8"), saglikli);
});

test("V3-B06 (K01–K20): tüm geçerli dönemlerde (daily, monthly, yearly — Eid/Ramadan dahil) proje tavanı 10 ve sunucu alt sınırı korunur", () => {
  const EID = "PrayerTime/Eid", RAM = "PrayerTime/Ramadan";
  const grp = (c, r, per, ben, used, lines) => ({
    controllerName: c, resultName: r, period: per, benefit: ben,
    periodStart: per === "Yearly" ? "2026-01-01T00:00:00" : per === "Monthly" ? "2026-12-01T00:00:00" : `${BUGUN}T00:00:00`,
    periodEnd: per === "Yearly" ? "2026-12-31T23:59:59.999" : per === "Monthly" ? "2026-12-31T23:59:59.9999999" : `${BUGUN}T23:59:59.999`,
    totalUsed: used, totalExceeded: 0, lines: lines ?? (used > 0 ? [{ parameter: `cityId:${YER1}`, used, remainingUse: Math.max(0, ben - used), exceededCount: 0 }] : []),
  });
  // K01: Günlük limit 15, kullanım 10 → ret
  assert.equal(kararAl(kotaYap({ daily: [grp(mlCtrl, mlRes, "Daily", 15, 10)], monthly: [] }), { hizmet: ML, azami: 1, kd: kdYap({ gun: { [ML]: 10, [`${ML}|${YER1}`]: 10 } }) }).sonuc.izin, false);
  // K02: Aylık limit 30, kullanım 10 → ret
  assert.equal(kararAl(kotaYap({ monthly: [grp(mlCtrl, mlRes, "Monthly", 30, 10)] }), { hizmet: ML, azami: 1, kd: kdYap({ ay: { [ML]: 10, [`${ML}|${YER1}`]: 10 } }) }).sonuc.izin, false);
  // K03: Yıllık limit 365 (Eid), kullanım 10 → ret, sinir=10, pay=1
  const rEid = kararAl(kotaYap({ monthly: [], yearly: [grp("PrayerTime", "PrayerTimeEid", "Yearly", 365, 10)] }), { hizmet: EID, azami: 1, kd: kdYap({ yil: { [EID]: 10, [`${EID}|${YER1}`]: 10 } }) });
  assert.equal(rEid.durum.donemler.yearly.sinir, 10); assert.equal(rEid.durum.donemler.yearly.pay, 1); assert.equal(rEid.sonuc.izin, false);
  // K04: Yıllık limit 300 (Ramadan), kullanım 10 → ret
  const rRam = kararAl(kotaYap({ monthly: [], yearly: [grp("PrayerTime", "PrayerTimeRamadan", "Yearly", 300, 10)] }), { hizmet: RAM, azami: 1, kd: kdYap({ yil: { [RAM]: 10, [`${RAM}|${YER1}`]: 10 } }) });
  assert.equal(rRam.durum.donemler.yearly.sinir, 10); assert.equal(rRam.sonuc.izin, false);
  // K05: Yıllık limit 100, kullanım 9 → D14 payı nedeniyle ret
  assert.equal(kararAl(kotaYap({ monthly: [], yearly: [grp("PrayerTime", "PrayerTimeEid", "Yearly", 100, 9)] }), { hizmet: EID, azami: 1, kd: kdYap({ yil: { [EID]: 9, [`${EID}|${YER1}`]: 9 } }) }).sonuc.izin, false);
  // K06 & K07: Yıllık 365, kullanım 7 azami 2 → izin (7+2<=9); kullanım 8 azami 2 → ret (8+2>9)
  assert.equal(kararAl(kotaYap({ monthly: [], yearly: [grp("PrayerTime", "PrayerTimeEid", "Yearly", 365, 7)] }), { hizmet: EID, azami: 2, kd: kdYap({ yil: { [EID]: 7, [`${EID}|${YER1}`]: 7 } }) }).sonuc.izin, true);
  assert.equal(kararAl(kotaYap({ monthly: [], yearly: [grp("PrayerTime", "PrayerTimeEid", "Yearly", 365, 8)] }), { hizmet: EID, azami: 2, kd: kdYap({ yil: { [EID]: 8, [`${EID}|${YER1}`]: 8 } }) }).sonuc.izin, false);
  // K08 & K09: Sunucu limiti 5 (< 10), kullanım 4 azami 1 → ret; kullanım 3 azami 1 → izin
  assert.equal(kararAl(kotaYap({ monthly: [], yearly: [grp("PrayerTime", "PrayerTimeEid", "Yearly", 5, 4)] }), { hizmet: EID, azami: 1, kd: kdYap({ yil: { [EID]: 4, [`${EID}|${YER1}`]: 4 } }) }).sonuc.izin, false);
  assert.equal(kararAl(kotaYap({ monthly: [], yearly: [grp("PrayerTime", "PrayerTimeEid", "Yearly", 5, 3)] }), { hizmet: EID, azami: 1, kd: kdYap({ yil: { [EID]: 3, [`${EID}|${YER1}`]: 3 } }) }).sonuc.izin, true);
  // K10: DateRange monthly limit 100, kullanım 10 → ret
  assert.equal(kararAl(kotaYap({ monthly: [grp(drCtrl, drRes, "Monthly", 100, 10)] }), { hizmet: DR, azami: 1, kd: kdYap({ ay: { [DR]: 10, [`${DR}|${YER1}`]: 10 } }) }).sonuc.izin, false);
  // K11–K13: Günlük ve yıllık birlikte (ikisi boş → izin; günlük dolu/yıllık boş → ret; günlük boş/yıllık dolu → ret)
  const kDual = (gU, yU) => kotaYap({ daily: [grp("PrayerTime", "PrayerTimeEid", "Daily", 15, gU)], monthly: [], yearly: [grp("PrayerTime", "PrayerTimeEid", "Yearly", 365, yU)] });
  assert.equal(kararAl(kDual(2, 2), { hizmet: EID, azami: 1, kd: kdYap({ gun: { [EID]: 2, [`${EID}|${YER1}`]: 2 }, yil: { [EID]: 2, [`${EID}|${YER1}`]: 2 } }) }).sonuc.izin, true);
  assert.equal(kararAl(kDual(9, 2), { hizmet: EID, azami: 1, kd: kdYap({ gun: { [EID]: 9, [`${EID}|${YER1}`]: 9 }, yil: { [EID]: 9, [`${EID}|${YER1}`]: 9 } }) }).sonuc.izin, false);
  assert.equal(kararAl(kDual(0, 9), { hizmet: EID, azami: 1, kd: kdYap({ yil: { [EID]: 9, [`${EID}|${YER1}`]: 9 } }) }).sonuc.izin, false);
  // K14–K16: Yalnız yıllık veya yalnız aylık mevcut → yapay daily oluşturulmaz
  const dYil = K.hizmetDurumu(kotaYap({ monthly: [], yearly: [grp("PrayerTime", "PrayerTimeEid", "Yearly", 365, 0)] }), { hizmet: EID, kotaDefteri: kdYap(), kural: KURAL, bugun: BUGUN, simdi: `${BUGUN}T10:00:00+03:00` });
  assert.deepEqual(Object.keys(dYil.donemler), ["yearly"]);
  const dAy = K.hizmetDurumu(kotaYap({ monthly: [grp(drCtrl, drRes, "Monthly", 10, 0)] }), { hizmet: DR, kotaDefteri: kdYap(), kural: KURAL, bugun: BUGUN, simdi: `${BUGUN}T10:00:00+03:00` });
  assert.deepEqual(Object.keys(dAy.donemler), ["monthly"]);
  // K17: Parametresiz yıllık hizmet (totalUsed=9 → ret, 8 → izin azami=1)
  assert.equal(kararAl(kotaYap({ monthly: [], yearly: [grp("DailyContent", "Get", "Yearly", 365, 9, [])] }), { hizmet: "DailyContent", parametre: "", azami: 1, kd: kdYap({ yil: { DailyContent: 9 } }) }).sonuc.izin, false);
  assert.equal(kararAl(kotaYap({ monthly: [], yearly: [grp("DailyContent", "Get", "Yearly", 365, 8, [])] }), { hizmet: "DailyContent", parametre: "", azami: 1, kd: kdYap({ yil: { DailyContent: 8 } }) }).sonuc.izin, true);
  // K18: Birden fazla gerçek parametre bağımsız (9515 dolu, 9679 boş)
  const kMulti = kotaYap({ monthly: [], yearly: [grp("PrayerTime", "PrayerTimeEid", "Yearly", 365, 10, [{ parameter: `cityId:${YER1}`, used: 10, remainingUse: 355, exceededCount: 0 }])] });
  const kdMulti = kdYap({ yil: { [EID]: 10, [`${EID}|${YER1}`]: 10 } });
  assert.equal(kararAl(kMulti, { hizmet: EID, parametre: YER1, azami: 1, kd: kdMulti }).sonuc.izin, false);
  assert.equal(kararAl(kMulti, { hizmet: EID, parametre: YER2, azami: 1, kd: kdMulti }).sonuc.izin, true);
  // K19 & K20: used eksik, benefit=100 remainingUse=90 ve benefit=365 remainingUse=355 → özgün benefit'ten used=10 çıkarılıp 10 tavanında ret!
  const k19 = kotaYap({ monthly: [grp(drCtrl, drRes, "Monthly", 100, 10, [{ parameter: `cityId:${YER1}`, remainingUse: 90, exceededCount: 0 }])] });
  assert.equal(kararAl(k19, { hizmet: DR, azami: 1, kd: kdYap({ ay: { [DR]: 10, [`${DR}|${YER1}`]: 10 } }) }).sonuc.izin, false);
  const k20 = kotaYap({ monthly: [], yearly: [grp("PrayerTime", "PrayerTimeEid", "Yearly", 365, 10, [{ parameter: `cityId:${YER1}`, remainingUse: 355, exceededCount: 0 }])] });
  assert.equal(kararAl(k20, { hizmet: EID, azami: 1, kd: kdYap({ yil: { [EID]: 10, [`${EID}|${YER1}`]: 10 } }) }).sonuc.izin, false);
  // EK-03: 5, 10, 20, 30, 50, 100, 300, 365 sentetik sınır matrisi (daily, monthly, yearly ayrı ayrı)
  for (const [lim, beklenen] of [[5, 5], [10, 10], [20, 10], [30, 10], [50, 10], [100, 10], [300, 10], [365, 10]]) {
    assert.equal(K.hizmetDurumu(kotaYap({ daily: [grp(mlCtrl, mlRes, "Daily", lim, 0)], monthly: [] }), { hizmet: ML, kotaDefteri: kdYap(), kural: KURAL, bugun: BUGUN, simdi: `${BUGUN}T10:00:00+03:00` }).donemler.daily.sinir, beklenen, `daily:${lim}`);
    assert.equal(K.hizmetDurumu(kotaYap({ monthly: [grp(mlCtrl, mlRes, "Monthly", lim, 0)] }), { hizmet: ML, kotaDefteri: kdYap(), kural: KURAL, bugun: BUGUN, simdi: `${BUGUN}T10:00:00+03:00` }).donemler.monthly.sinir, beklenen, `monthly:${lim}`);
    assert.equal(K.hizmetDurumu(kotaYap({ monthly: [], yearly: [grp("PrayerTime", "PrayerTimeEid", "Yearly", lim, 0)] }), { hizmet: EID, kotaDefteri: kdYap(), kural: KURAL, bugun: BUGUN, simdi: `${BUGUN}T10:00:00+03:00` }).donemler.yearly.sinir, beklenen, `yearly:${lim}`);
  }
});

test("V3-B07/B08/B09/B10: hizmet kimliği belirsiz gruplar, 9515/09515 kanonik 4-katman, totalUsed/lines uyuşmazlığı ve aynı gün saat-ofset dönemleri", async (t) => {
  // B07 (12 durum): eksik/boş/boşluklu controllerName/resultName, biçimsiz yol, çelişkili yollar, isim-yol çelişkisi, bağımsız hatalı hizmet izolasyonu
  for (const g of [
    { resultName: drRes, period: "Monthly", benefit: 10, totalUsed: 0, totalExceeded: 0, lines: [] },
    { controllerName: drCtrl, period: "Monthly", benefit: 10, totalUsed: 0, totalExceeded: 0, lines: [] },
    { period: "Monthly", benefit: 10, totalUsed: 0, totalExceeded: 0, lines: [] },
    { controllerName: "", resultName: "", period: "Monthly", benefit: 10, totalUsed: 0, totalExceeded: 0, lines: [] },
    { controllerName: "   ", resultName: "   ", period: "Monthly", benefit: 10, totalUsed: 0, totalExceeded: 0, lines: [] },
    { period: "Monthly", benefit: 10, totalUsed: 0, totalExceeded: 0, lines: [{ endpoint: "/api/bozuk" }] },
    { period: "Monthly", benefit: 10, totalUsed: 0, totalExceeded: 0, lines: [{ endpoint: "/api/PrayerTime/DateRange" }, { endpoint: "/api/PrayerTime/Monthly" }] },
    { controllerName: drCtrl, resultName: drRes, period: "Monthly", benefit: 10, totalUsed: 0, totalExceeded: 0, lines: [{ endpoint: "/api/PrayerTime/Monthly" }] },
    { period: "Monthly", benefit: 10, totalUsed: 1, totalExceeded: 1, lines: [] },
  ]) {
    assert.equal(K.hizmetDurumu(kotaYap({ monthly: [g] }), { hizmet: DR, kotaDefteri: kdYap({ ay: { [DR]: 1 } }), kural: KURAL, bugun: BUGUN, simdi: `${BUGUN}T10:00:00+03:00` }).izin, false, JSON.stringify(g));
  }
  // Doğrulanabilir tek yol kabul edilir; bağımsız isimli başka hizmetin aşımı hedefi engellemez
  assert.equal(K.hizmetDurumu(kotaYap({ monthly: [{ period: "Monthly", benefit: 10, totalUsed: 0, totalExceeded: 0, lines: [{ endpoint: "/api/PrayerTime/DateRange" }] }] }), { hizmet: DR, kotaDefteri: kdYap(), kural: KURAL, bugun: BUGUN, simdi: `${BUGUN}T10:00:00+03:00` }).izin, true);
  assert.equal(K.hizmetDurumu(kotaYap({ daily: [{ controllerName: mlCtrl, resultName: mlRes, period: "Daily", benefit: 10, totalUsed: 10, totalExceeded: 2, lines: [] }], monthly: [drGrup({ totalUsed: 0 })] }), { hizmet: DR, kotaDefteri: kdYap(), kural: KURAL, bugun: BUGUN, simdi: `${BUGUN}T10:00:00+03:00` }).izin, true);

  // B08 (4 katmanlı kanonik kimlik): 9515 ≡ "9515" ≡ " 9515 " ≡ "09515" ≡ "009515" ≡ "cityId:09515" ≡ "cityId: 9515 "
  for (const x of [9515, "9515", " 9515 ", "09515", "009515", "cityId:9515", "cityId:09515", "cityId: 9515", "cityId:9515 ", "stateId:09515", "countryId:0002", "placeId:09515"]) {
    assert.equal(K.kanonikKimlik(x), x.toString().includes("2") ? "2" : "9515", String(x));
  }
  for (const bad of ["", " ", null, undefined, true, false, 0, "0", "000", -5, "-5", 95.5, "95.5", "1e4", "9007199254740993", ":9515", "bilinmeyen:9515", "cityId:9515:1", "cityId:abc"]) {
    assert.equal(K.kanonikKimlik(bad), null, String(bad));
  }
  // Katman 1 & 2: Quota/My cityId:09515 used=10 rem=0 → hedef 9515 RET; geçersiz parametre → RET
  const k09515 = kotaYap({ monthly: [drGrup({ totalUsed: 10, lines: [{ parameter: "cityId:09515", used: 10, remainingUse: 0, exceededCount: 0 }] })] });
  assert.equal(kararAl(k09515, { parametre: "9515", azami: 1, kd: kdYap({ ay: { [DR]: 10 } }) }).sonuc.izin, false);
  assert.equal(kararAl(kotaYap({ monthly: [drGrup({ totalUsed: 0 })] }), { parametre: "cityId:abc", azami: 1 }).sonuc.izin, false);
  assert.equal(kararAl(kotaYap({ monthly: [drGrup({ totalUsed: 0 })] }), { parametre: "", azami: 1 }).sonuc.izin, false, "parametreli DateRange boş parametre kabul etmez");
  // Katman 3: Kota defteri 09515 ile 9515'i tek anahtarda birleştirir, geçersiz anahtarda bozuk=true
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "v3-norm-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const kdF = path.join(dir, "kota.json");
  await fs.writeFile(kdF, JSON.stringify({ surum: 1, gun: BUGUN, sayac: { gun: {}, ay: { [DR]: 8, [`${DR}|09515`]: 4, [`${DR}|9515`]: 4 }, yil: {} } }));
  const okKd = await kotaDefteriOku(kdF, BUGUN, { zorunlu: true });
  assert.equal(okKd.bozuk, false); assert.equal(okKd.sayac.ay[`${DR}|9515`], 8);
  await fs.writeFile(kdF, JSON.stringify({ surum: 1, gun: BUGUN, sayac: { gun: { [`${DR}|abc`]: 1 }, ay: {}, yil: {} } }));
  assert.equal((await kotaDefteriOku(kdF, BUGUN, { zorunlu: true })).bozuk, true);
  assert.throws(() => rezervasyonEkle({ gun: BUGUN, sayac: { gun: {}, ay: {}, yil: {} } }, { calisma: "r1", planlanan: [{ hizmet: DR, parametre: "abc" }] }));
  // Katman 4: AwqatIstemci 9515, "09515" tek sayaçta sayar; çelişkili cityId/placeId ve geçersiz ID reddedilir
  let hit4 = 0;
  const iNorm = new AwqatIstemci({ sozlesme: { ...SOZ, baseUrl: "http://127.0.0.1:1" }, email: "a@b.invalid", sifre: "p", toplamIstekSiniri: 10, fetchFn: async (u) => u.endsWith("/Auth/Login") ? { ok: true, status: 200, json: async () => ({ success: true, data: { accessToken: "AT" } }) } : (hit4++, { ok: true, status: 200, json: async () => ({ success: true, data: [] }) }), bekle: async () => {} });
  await iNorm.getir("aralik", {}, { cityId: "09515" });
  await iNorm.getir("aralik", {}, { cityId: 9515 });
  await assert.rejects(() => iNorm.getir("aralik", {}, { cityId: "009515" }), /kota koruması/);
  await assert.rejects(() => iNorm.getir("aralik", {}, { cityId: 9515, placeId: 9679 }), /çelişkili/);
  await assert.rejects(() => iNorm.aylik("abc"), /geçersiz cityId/);
  assert.equal(hit4, 2);

  // B09 (A–I): totalUsed vs sum(lines) — hedef satır varken de uyuşmazlık reddedilir; sum > totalUsed ret; aynı param 9515 vs 09515 çelişkisi ret
  const kC = kotaYap({ monthly: [drGrup({ totalUsed: 10, lines: [{ parameter: `cityId:${YER1}`, used: 1, remainingUse: 9, exceededCount: 0 }] })] });
  assert.equal(kararAl(kC, { kd: kdYap({ ay: { [DR]: 10, [`${DR}|${YER1}`]: 1 } }) }).durum.izin, false, "C: totalUsed 10 vs sum 1");
  const kD = kotaYap({ monthly: [drGrup({ totalUsed: 1, lines: [{ parameter: `cityId:${YER1}`, used: 10, remainingUse: 0, exceededCount: 0 }] })] });
  assert.equal(kararAl(kD, { kd: kdYap({ ay: { [DR]: 10 } }) }).durum.izin, false, "D: totalUsed 1 vs sum 10");
  assert.equal(K.kotaOku(kotaYap({ monthly: [drGrup({ totalUsed: 3, lines: [{ parameter: "cityId:9515", used: 1, remainingUse: 9 }, { parameter: "cityId:09515", used: 2, remainingUse: 8 }] })] })), null, "G: 9515 vs 09515 çelişki");
  // H: birden fazla geçerli parametre toplamı uyuşuyor → izin; I: parametresiz DailyContent lines:[] → izin
  const kH = kotaYap({ monthly: [drGrup({ totalUsed: 3, lines: [{ parameter: `cityId:${YER1}`, used: 1, remainingUse: 9 }, { parameter: `cityId:${YER2}`, used: 2, remainingUse: 8 }] })] });
  assert.equal(kararAl(kH, { kd: kdYap({ ay: { [DR]: 3, [`${DR}|${YER1}`]: 1, [`${DR}|${YER2}`]: 2 } }) }).sonuc.izin, true);
  assert.equal(kararAl(kotaYap({ daily: [{ controllerName: "DailyContent", resultName: "Get", period: "Daily", benefit: 15, totalUsed: 3, totalExceeded: 0, lines: [] }], monthly: [] }), { hizmet: "DailyContent", parametre: "", azami: 1, kd: kdYap({ gun: { DailyContent: 3 } }) }).sonuc.izin, true);

  // B10: aynı gün saat/dakika/saniye/kesir/ofset dönem başlangıç-bitiş + çalışma sırasında eskime
  assert.equal(K.hizmetDurumu(kotaYap({ date: `${BUGUN}T12:00:00+03:00`, monthly: [drGrup({ periodStart: "2026-12-20T00:00:00+03:00", periodEnd: `${BUGUN}T00:00:00+03:00`, totalUsed: 0 })] }), { hizmet: DR, kotaDefteri: kdYap(), kural: KURAL, bugun: BUGUN, simdi: `${BUGUN}T12:00:00+03:00` }).izin, false, "aynı gün geçmiş bitiş");
  assert.equal(K.hizmetDurumu(kotaYap({ date: `${BUGUN}T08:00:00+03:00`, monthly: [drGrup({ periodStart: `${BUGUN}T12:00:00+03:00`, periodEnd: `${BUGUN}T23:59:59+03:00`, totalUsed: 0 })] }), { hizmet: DR, kotaDefteri: kdYap(), kural: KURAL, bugun: BUGUN, simdi: `${BUGUN}T08:00:00+03:00` }).izin, false, "aynı gün henüz başlamamış");
  assert.equal(K.hizmetDurumu(kotaYap({ date: `${BUGUN}T23:59:59.9999999+03:00`, monthly: [drGrup({ periodStart: "2026-12-01T00:00:00", periodEnd: `${BUGUN}T23:59:59.9999999`, totalUsed: 0 })] }), { hizmet: DR, kotaDefteri: kdYap(), kural: KURAL, bugun: BUGUN, simdi: `${BUGUN}T23:59:59.9999999+03:00` }).izin, true, "dönem sonuna tam eşit + 7 basamak kesir");
  assert.equal(K.hizmetDurumu(kotaYap({ date: `${BUGUN}T20:59:59Z`, monthly: [drGrup({ periodStart: "2026-12-01T00:00:00", periodEnd: `${BUGUN}T23:59:59.999`, totalUsed: 0 })] }), { hizmet: DR, kotaDefteri: kdYap(), kural: KURAL, bugun: BUGUN, simdi: `${BUGUN}T20:59:59Z` }).izin, true, "UTC Z dönüşümü (+03:00 23:59:59)");
  assert.equal(K.hizmetDurumu(kotaYap({ date: `${BUGUN}T10:00:00+03:00`, monthly: [drGrup({ periodStart: "2026-12-01T00:00:00", periodEnd: `${BUGUN}T11:00:00+03:00`, totalUsed: 0 })] }), { hizmet: DR, kotaDefteri: kdYap(), kural: KURAL, bugun: BUGUN, simdi: `${BUGUN}T11:00:01+03:00` }).izin, false, "uzun işlemde dönem sonu geçti");
  assert.equal(K.kotaOku(kotaYap({ date: `${BUGUN}T25:00:00+03:00` })), null);
  assert.equal(K.kotaOku(kotaYap({ date: `${BUGUN}T12:00:00+15:00` })), null);
  assert.equal(K.kotaOku(kotaYap({ monthly: [drGrup({ periodStart: `${BUGUN}T15:00:00`, periodEnd: `${BUGUN}T10:00:00`, totalUsed: 0 })] })), null);
});

test("V3-B11/B12/B13/B14: rezervasyon genişletme (R01–R12), çift sayım önleme, HTTP defteri run_attempt + 16 Ara 39 HTTP ve D24 kota raporu", async (t) => {
  const s = (g, a = g, y = g) => ({ gun: g, ay: a, yil: y });
  const dObj = (gun, sayac, extra = {}) => ({ surum: 1, gun, sayac, ...extra });
  const mrg = (b, o, r) => JSON.parse(birlestir("awqat-kota.json", b ? JSON.stringify(b) : null, JSON.stringify(o), JSON.stringify(r)));

  // R01: BASE 9515=2; OURS 9515=2+9679=2; REMOTE 9515 kapalı (real=1) → 9679=2 KORUNUR, 9515 dirilmez
  const bR1 = dObj(BUGUN, s({}), { rezervasyonlar: [{ calisma: "run1", deneme: 1, gun: BUGUN, zaman: "2026-12-21T01:00:00Z", kota: { [ML]: 2, [`${ML}|9515`]: 2 } }] });
  const oR1 = dObj(BUGUN, s({}), { rezervasyonlar: [{ calisma: "run1", deneme: 1, gun: BUGUN, zaman: "2026-12-21T01:01:00Z", kota: { [ML]: 4, [`${ML}|9515`]: 2, [`${ML}|9679`]: 2 } }] });
  const rR1 = dObj(BUGUN, s({ [ML]: 1, [`${ML}|9515`]: 1 }));
  const mR1 = mrg(bR1, oR1, rR1);
  assert.equal(mR1.rezervasyonlar.length, 1);
  assert.deepEqual(mR1.rezervasyonlar[0].kota, { [`${ML}|9679`]: 2, [ML]: 2 });
  // R02: OURS/REMOTE ters
  const mR2 = mrg(bR1, rR1, oR1);
  assert.deepEqual(mR2.rezervasyonlar[0].kota, { [`${ML}|9679`]: 2, [ML]: 2 });
  // R03: Aynı parametreye ek rezervasyon (diğer taraf dokunmadı) → 4 korunur
  const oR3 = dObj(BUGUN, s({}), { rezervasyonlar: [{ calisma: "run1", deneme: 1, gun: BUGUN, zaman: "2026-12-21T01:01:00Z", kota: { [ML]: 4, [`${ML}|9515`]: 4 } }] });
  assert.equal(mrg(bR1, oR3, bR1).rezervasyonlar[0].kota[`${ML}|9515`], 4);
  // R04: Aynı çalışma içinde iki farklı hizmet
  const oR4 = dObj(BUGUN, s({}), { rezervasyonlar: [{ calisma: "run1", deneme: 1, gun: BUGUN, zaman: "2026-12-21T01:01:00Z", kota: { [ML]: 2, [`${ML}|9515`]: 2, [DR]: 2, [`${DR}|9679`]: 2 } }] });
  assert.deepEqual(mrg(bR1, oR4, rR1).rezervasyonlar[0].kota, { [`${DR}|9679`]: 2, [DR]: 2 });
  // R05: İki farklı çalışma kimliği
  const rR5 = dObj(BUGUN, s({}), { rezervasyonlar: [...bR1.rezervasyonlar, { calisma: "run2", deneme: 1, gun: BUGUN, zaman: "2026-12-21T01:02:00Z", kota: { [DR]: 2, [`${DR}|9679`]: 2 } }] });
  assert.equal(mrg(bR1, oR1, rR5).rezervasyonlar.length, 2);
  // R06: Taraflardan biri tamamen değişmemiş
  assert.deepEqual(mrg(bR1, bR1, rR1), rR1);
  // R07 & B12: İki taraf da run1'i aynı tüketimle kapatmış (kapananCalismalar ile) + remote bağımsız 9679=1 → 9515=1, 9679=1, toplam=2 (çift sayım YOK!)
  const kap1 = { "run1#1|2026-12-21": { calisma: "run1", deneme: 1, gun: BUGUN, zaman: "2026-12-21T01:02:00Z", kapatilan: ["run1"], kota: { [ML]: 1, [`${ML}|9515`]: 1 } } };
  const kap2 = { ...kap1, "run2#1|2026-12-21": { calisma: "run2", deneme: 1, gun: BUGUN, zaman: "2026-12-21T01:03:00Z", kapatilan: ["run2"], kota: { [ML]: 1, [`${ML}|9679`]: 1 } } };
  const oB12 = dObj(BUGUN, s({ [ML]: 1, [`${ML}|9515`]: 1 }), { kapananCalismalar: kap1 });
  const rB12 = dObj(BUGUN, s({ [ML]: 2, [`${ML}|9515`]: 1, [`${ML}|9679`]: 1 }), { kapananCalismalar: kap2 });
  const mB12 = mrg(bR1, oB12, rB12);
  assert.deepEqual(mB12.sayac.gun, { [ML]: 2, [`${ML}|9515`]: 1, [`${ML}|9679`]: 1 });
  assert.equal(mB12.rezervasyonlar, undefined);
  // B12 legacy/çelişki fail-closed: kapananCalismalar olmadan çift kapanış veya farklı tüketimli çift kapanış → throw
  assert.throws(() => mrg(bR1, dObj(BUGUN, s({ [ML]: 1, [`${ML}|9515`]: 1 })), dObj(BUGUN, s({ [ML]: 2, [`${ML}|9515`]: 1, [`${ML}|9679`]: 1 }))), /çifte sayım/);
  assert.throws(() => mrg(bR1, oB12, dObj(BUGUN, s({ [ML]: 2, [`${ML}|9515`]: 2 }), { kapananCalismalar: { "run1#1|2026-12-21": { ...kap1["run1#1|2026-12-21"], kota: { [ML]: 2, [`${ML}|9515`]: 2 } } } })), /çelişkili çift kapanış/);
  // R08: Bir taraf kapatmış, diğer taraf aynı parametreyi büyütmüş → fail-closed throw
  assert.throws(() => mrg(bR1, oR3, rR1), /genişletme ve kapatma çakışması/);
  // R09–R11: Gün/Ay/Yıl değişiminde açık rezervasyon korunur, yeni dönem sayacı kazanır
  const rGunYeni = dObj("2026-12-22", s({}, { [ML]: 1 }, { [ML]: 1 }));
  assert.equal(mrg(bR1, oR1, rGunYeni).gun, "2026-12-22");
  assert.equal(mrg(bR1, oR1, dObj("2027-01-01", s({}, {}, {}))).gun, "2027-01-01");
  // R12: Birleştirme sonrası tekrar birleştirme (idempotent)
  assert.deepEqual(mrg(bR1, mR1, mR1), mR1);

  // B13 (10 senaryo + 16 Aralık 39 HTTP + run_attempt):
  assert.equal(denemeOku({}), 1);
  assert.equal(denemeOku({ GITHUB_RUN_ATTEMPT: "2" }), 2);
  assert.throws(() => denemeOku({ GITHUB_RUN_ATTEMPT: "0" }));
  // 16 Aralık gerçek 39 HTTP senaryosu (32 + 1 + 3 + 3 = 39)
  const ara16R = { surum: 1, gun: "2026-12-16", toplam: 36, calismalar: [
    { calisma: "49673019239", uc: "Monthly", istek: 32, zaman: "2026-12-16T00:05:00Z" },
    { calisma: "49685821439", uc: "DailyContent", istek: 1, zaman: "2026-12-16T00:44:09.858Z" },
    { calisma: "49685821439", uc: "DailyContent", istek: 3, zaman: "2026-12-16T00:57:45.777Z" },
  ] };
  const ara16O = { surum: 1, gun: "2026-12-16", toplam: 39, calismalar: [...ara16R.calismalar, { calisma: "49690430893", uc: "DailyContent", istek: 3, zaman: "2026-12-16T04:40:00Z" }] };
  assert.equal(awqatBirlestir(ara16R, ara16O, ara16R).toplam, 39);
  // attempt=1 gerçek + attempt=2 açık rezerv (hem deneme alanlı hem legacy 6634b0f) → attempt=2 rezervi KORUNUR
  const att1 = { surum: 1, gun: BUGUN, toplam: 1, calismalar: [{ calisma: "r99", deneme: 1, uc: "DailyContent", istek: 1, zaman: "2026-12-21T01:00:00Z" }] };
  const att2Rez = { surum: 1, gun: BUGUN, toplam: 4, calismalar: [...att1.calismalar, { calisma: "r99", deneme: 2, uc: "DailyContent", istek: 3, zaman: "2026-12-21T01:05:00Z", rezerv: true }] };
  assert.equal(awqatBirlestir(att1, att2Rez, att1).toplam, 4);
  // Aynı zaman damgalı farklı denemeler korunur; farklı zamanlı aynı (calisma, deneme, istek) tekilleşir; farklı istek → throw
  const aSameT = awqatBirlestir(null,
    { surum: 1, gun: BUGUN, toplam: 1, calismalar: [{ calisma: "r99", deneme: 1, uc: "DailyContent", istek: 1, zaman: "2026-12-21T01:00:00Z" }] },
    { surum: 1, gun: BUGUN, toplam: 3, calismalar: [{ calisma: "r99", deneme: 2, uc: "DailyContent", istek: 3, zaman: "2026-12-21T01:00:00Z" }] });
  assert.equal(aSameT.toplam, 4);
  const aDup = awqatBirlestir(null,
    { surum: 1, gun: BUGUN, toplam: 3, calismalar: [{ calisma: "r99", deneme: 2, uc: "DailyContent", istek: 3, zaman: "2026-12-21T01:00:00Z" }] },
    { surum: 1, gun: BUGUN, toplam: 3, calismalar: [{ calisma: "r99", deneme: 2, uc: "DailyContent", istek: 3, zaman: "2026-12-21T01:00:05Z" }] });
  assert.equal(aDup.toplam, 3);
  assert.throws(() => awqatBirlestir(null,
    { surum: 1, gun: BUGUN, toplam: 3, calismalar: [{ calisma: "r99", deneme: 2, uc: "DailyContent", istek: 3, zaman: "2026-12-21T01:00:00Z" }] },
    { surum: 1, gun: BUGUN, toplam: 5, calismalar: [{ calisma: "r99", deneme: 2, uc: "DailyContent", istek: 5, zaman: "2026-12-21T01:00:05Z" }] }), /çelişkili gerçek kayıt/);
  // defterYaz: çökmüş attempt=1 rezervi attempt=2 yazımıyla silinmez
  const opDir = await fs.mkdtemp(path.join(os.tmpdir(), "v3-op-"));
  t.after(() => fs.rm(opDir, { recursive: true, force: true }));
  const opF = path.join(opDir, "awqat.json");
  const d0 = await rezervYaz(opF, { gun: BUGUN, calismalar: [] }, { calisma: "r99", deneme: 1, uc: "Monthly", istek: 40 });
  const d1 = await defterYaz(opF, d0, { calisma: "r99", deneme: 2, uc: "Monthly", istek: 10 });
  assert.equal(d1.toplam, 50, "çökmüş attempt=1 rezervi attempt=2 ile silinmez");

  // B14: kota-tablo D24 uyumu — geçerli yanıt + eşleşen defterde Eid 365→6, DR 2+2→5; adsız/weekly grupta fail-closed guvenliKalan=0
  const tabloTemiz = kotaTablosu(
    kotaYap({
      monthly: [drGrup({ totalUsed: 2, lines: [{ parameter: `cityId:${YER1}`, used: 2, remainingUse: 8, exceededCount: 0 }] })],
      yearly: [{ controllerName: "PrayerTime", resultName: "PrayerTimeEid", period: "Yearly", benefit: 365, totalUsed: 3, totalExceeded: 0, lines: [{ parameter: `cityId:${YER1}`, used: 3, remainingUse: 362, exceededCount: 0 }] }],
    }),
    { kotaDefteri: kdYap({ ay: { [`${DR}|${YER1}`]: 4 }, yil: { [`PrayerTime/Eid|${YER1}`]: 3 }, acik: { ay: { [`${DR}|${YER1}`]: 2 } } }), kural: KURAL, bugun: BUGUN, simdi: `${BUGUN}T10:00:00+03:00` },
  );
  assert.equal(tabloTemiz.some((r) => r.kaynak === "BELGE" && r.donem === "daily"), false, "BELGE daily genel etiketi olmamalı");
  const eidSatir = tabloTemiz.find((r) => r.kaynak === "API" && r.donem === "yearly" && r.parametre === `cityId:${YER1}`);
  assert.equal(eidSatir.sinir, 365); assert.equal(eidSatir.projeTavani, 10); assert.equal(eidSatir.etkinSinir, 10); assert.equal(eidSatir.pay, 1); assert.equal(eidSatir.guvenliKalan, 6);
  const drSatir = tabloTemiz.find((r) => r.kaynak === "API" && r.donem === "monthly" && r.parametre === `cityId:${YER1}`);
  assert.equal(drSatir.acikRezervasyon, 2); assert.equal(drSatir.guvenliKalan, 5); // 10 - 1 - 2 - 2 = 5

  const tabloBelirsiz = kotaTablosu(
    kotaYap({
      daily: [{ period: "Daily", benefit: 100, totalUsed: 1, totalExceeded: 0, lines: [{ parameter: `cityId:${YER1}`, used: 1, remainingUse: 99, exceededCount: 0 }] }],
      weekly: [{ controllerName: mlCtrl, resultName: mlRes, period: "Weekly", benefit: 20, totalUsed: 1, totalExceeded: 0, lines: [{ parameter: `cityId:${YER1}`, used: 1, remainingUse: 19, exceededCount: 0 }] }],
    }),
    { kotaDefteri: kdYap({ gun: { [ML]: 1 } }), kural: KURAL, bugun: BUGUN, simdi: `${BUGUN}T10:00:00+03:00` },
  );
  const wkGrup = tabloBelirsiz.find((r) => r.kaynak === "API" && r.donem === "weekly" && r.parametre === "(grup toplamı)");
  assert.match(wkGrup.not, /fail-closed, güvenli hak=0/);
  const wkParam = tabloBelirsiz.find((r) => r.kaynak === "API" && r.donem === "weekly" && r.parametre === `cityId:${YER1}`);
  assert.equal(wkParam.guvenliKalan, 0);
  assert.doesNotMatch(wkParam.not, /\bnull\b/);
  assert.match(wkParam.not, /weekly doğrulanmadı.*güvenli kalan 0/);
  const adsizParam = tabloBelirsiz.find((r) => r.kaynak === "API" && r.donem === "daily" && r.hizmet === "eşlenemedi" && r.parametre === `cityId:${YER1}`);
  assert.equal(adsizParam.guvenliKalan, 0);
  assert.doesNotMatch(adsizParam.not, /\bnull\b/);
  assert.match(adsizParam.not, /hizmet eşlenemedi.*güvenli kalan 0/);
});

test("ROACH-01: kota cevabının gerçek istek anında, uzun döngüde, yeniden denemede, gün devrinde ve simdi verilmeden geçerlilik denetimi", async (t) => {
  const GERCEK_BUGUN = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
  const mlGrup = (ek = {}) => ({
    controllerName: mlCtrl, resultName: mlRes, period: "Daily", benefit: 10,
    periodStart: `${BUGUN}T00:00:00`, periodEnd: `${BUGUN}T10:00:01`,
    totalUsed: 0, totalExceeded: 0, lines: [], ...ek,
  });
  const k10 = kotaYap({ date: `${BUGUN}T10:00:00+03:00`, daily: [mlGrup()], monthly: [] });
  const kd0 = kdYap();

  // 1) Süresi dolmamış dönem, tam dönem bitiş anı, hemen sonrası, farklı zaman dilimleri, gece yarısı gün devri, geçersiz/gelecek tarih
  const d100000 = K.hizmetDurumu(k10, { hizmet: ML, kotaDefteri: kd0, kural: KURAL, bugun: BUGUN, simdi: `${BUGUN}T10:00:00+03:00` });
  assert.equal(d100000.izin, true, "10:00:00 süresi dolmamış");
  assert.equal(K.parametreIzni({ durum: d100000, hizmet: ML, parametre: YER1, kotaDefteri: kd0, kural: KURAL, azami: 1, simdi: `${BUGUN}T10:00:01+03:00` }).izin, true, "10:00:01 tam dönem bitiş anı");
  assert.equal(K.parametreIzni({ durum: d100000, hizmet: ML, parametre: YER1, kotaDefteri: kd0, kural: KURAL, azami: 1, simdi: `${BUGUN}T07:00:01Z` }).izin, true, "UTC Z ile tam dönem bitiş anı");
  assert.equal(K.parametreIzni({ durum: d100000, hizmet: ML, parametre: YER1, kotaDefteri: kd0, kural: KURAL, azami: 1, simdi: `${BUGUN}T10:00:02+03:00` }).izin, false, "10:00:02 dönem bitişinden hemen sonrası RET");
  assert.equal(K.parametreIzni({ durum: d100000, hizmet: ML, parametre: YER1, kotaDefteri: kd0, kural: KURAL, azami: 1, simdi: `${BUGUN}T07:00:02Z` }).izin, false, "UTC Z dönem bitişinden hemen sonrası RET");
  // Gece yarısı gün devri (periodEnd olmasa bile gün değiştiğinde RET)
  const kNoEnd = kotaYap({ date: `${BUGUN}T23:59:58+03:00`, daily: [mlGrup({ periodStart: undefined, periodEnd: undefined })], monthly: [] });
  const dGece = K.hizmetDurumu(kNoEnd, { hizmet: ML, kotaDefteri: kd0, kural: KURAL, bugun: BUGUN, simdi: `${BUGUN}T23:59:59+03:00` });
  assert.equal(dGece.izin, true);
  assert.equal(K.parametreIzni({ durum: dGece, hizmet: ML, parametre: YER1, kotaDefteri: kd0, kural: KURAL, azami: 1, simdi: "2026-12-22T00:00:01+03:00" }).izin, false, "gece yarısını aşan değerlendirme RET");
  // Geçersiz ve gelecek tarih + null simdi
  assert.equal(K.hizmetDurumu(k10, { hizmet: ML, kotaDefteri: kd0, kural: KURAL, bugun: BUGUN, simdi: null }).izin, false);
  assert.equal(K.hizmetDurumu(k10, { hizmet: ML, kotaDefteri: kd0, kural: KURAL, bugun: BUGUN, simdi: "gecersiz" }).izin, false);
  assert.equal(K.hizmetDurumu(kotaYap({ date: "2099-01-01T10:00:00+03:00", daily: [mlGrup({ periodStart: "2099-01-01T00:00:00", periodEnd: "2099-01-01T23:59:59" })], monthly: [] }), { hizmet: ML, kotaDefteri: kd0, kural: KURAL, bugun: BUGUN, simdi: `${BUGUN}T10:00:00+03:00` }).izin, false);

  // 2) simdi parametresi verilmeden gerçek üretim çağrısı (gerçek bugünün saati Date.now() ile geçmiş periodEnd reddedilir, geçerli dönem kabul edilir)
  const kGercekBitti = kotaYap({
    date: `${GERCEK_BUGUN}T00:00:00+03:00`,
    daily: [mlGrup({ periodStart: `${GERCEK_BUGUN}T00:00:00`, periodEnd: `${GERCEK_BUGUN}T00:00:00.001` })],
    monthly: [],
  });
  assert.equal(K.hizmetDurumu(kGercekBitti, { hizmet: ML, kotaDefteri: kd0, kural: KURAL, bugun: GERCEK_BUGUN }).izin, false, "simdi verilmeden geçmiş dönem RET");
  const kGercekAcik = kotaYap({
    date: new Date().toISOString(),
    daily: [mlGrup({ periodStart: `${GERCEK_BUGUN}T00:00:00`, periodEnd: `${GERCEK_BUGUN}T23:59:59.9999999` })],
    monthly: [],
  });
  const dGercek = K.hizmetDurumu(kGercekAcik, { hizmet: ML, kotaDefteri: kd0, kural: KURAL, bugun: GERCEK_BUGUN });
  assert.equal(dGercek.izin, true, "simdi verilmeden geçerli dönem KABUL");
  assert.equal(K.parametreIzni({ durum: dGercek, hizmet: ML, parametre: YER1, kotaDefteri: kd0, kural: KURAL, azami: 1 }).izin, true);

  // 3) Gerçek çağrı zinciri — kota-oku.mjs (ek Quota/My yok; enjekte saat dönem sonunu aşınca 0 Monthly isteği)
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "roach01-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  let saatMs = Date.parse(`${BUGUN}T10:00:00+03:00`);
  const hits = { kota: 0, aylik: 0, dc: 0 };
  const gun = (i) => { const d = new Date(Date.UTC(2026, 11, 21 + i)); return { gregorianDateShort: `${String(d.getUTCDate()).padStart(2, "0")}.${String(d.getUTCMonth() + 1).padStart(2, "0")}.${d.getUTCFullYear()}`, fajr: "06:10", sunrise: "07:40", dhuhr: "12:30", asr: "15:00", maghrib: "17:15", isha: "18:40", hijriDateLong: "h" }; };
  let failOnce500 = false;
  const srv = http.createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/Auth/Login") return res.end(JSON.stringify({ success: true, data: { accessToken: "AT-r01" } }));
    if (req.url.startsWith("/api/Quota/My")) {
      hits.kota++;
      const d = {
        date: `${BUGUN}T10:00:00+03:00`,
        daily: [
          mlGrup({ periodEnd: `${BUGUN}T10:00:01` }),
          { controllerName: dcCtrl, resultName: dcRes, period: "Daily", benefit: 10, periodStart: `${BUGUN}T00:00:00`, periodEnd: `${BUGUN}T10:00:01`, totalUsed: 0, totalExceeded: 0, lines: [] },
        ],
        weekly: [], monthly: [], yearly: [],
      };
      // Yanıt döndükten hemen sonra saat 10:00:02'ye ilerler (ek Quota/My sorgusu olmadan durmalı)
      if (!failOnce500) saatMs = Date.parse(`${BUGUN}T10:00:02+03:00`);
      return res.end(JSON.stringify({ success: true, data: d }));
    }
    if (req.url.startsWith("/api/PrayerTime/Monthly/")) {
      hits.aylik++;
      if (failOnce500 && hits.aylik === 1) {
        saatMs = Date.parse(`${BUGUN}T10:00:02+03:00`); // Yeniden deneme sırasında dönem sona eriyor!
        res.writeHead(500);
        return res.end("{}");
      }
      return res.end(JSON.stringify({ success: true, data: Array.from({ length: 15 }, (_, i) => gun(i)) }));
    }
    if (req.url === "/api/DailyContent") {
      hits.dc++;
      return res.end(JSON.stringify({ success: true, data: { verse: "Ayet ornek metni", verseSource: "K", hadith: "Hadis ornek metni", hadithSource: "H", pray: "Dua ornek metni", praySource: "D" } }));
    }
    res.writeHead(404); res.end("{}");
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  t.after(() => new Promise((r) => srv.close(r)));
  const baseUrl = `http://127.0.0.1:${srv.address().port}`;

  // 3a) kota-oku.mjs: 10:00:00 alınan 10:00:01 biten kayıtla 10:00:02'de Monthly isteği durur, ek Quota/My yok
  const koKod = await kotaOkuCalistir(temizTestEnv({
    KOTA_MODU: "teshis", TODAY: BUGUN, AWQAT_BASE_URL: baseUrl,
    AWQAT_EMAIL: "r01@yerel.invalid", AWQAT_PASSWORD: "r01-secret-password",
    GUNLUK_ISTEK_TAVANI: "100", AWQAT_DEFTER: path.join(dir, "ko-op.json"), AWQAT_KOTA_DEFTERI: path.join(dir, "ko-kd.json"),
  }), () => {}, () => {}, { simdi: () => saatMs });
  assert.equal(koKod, 1);
  assert.equal(hits.aylik, 0, "kota-oku süresi dolan dönemle Monthly göndermemeli");
  assert.equal(hits.kota, 1, "ek Quota/My sorgusu yapılmamalı");

  // 3b) gunluk.mjs resmiGunlukIcerikGetir: 10:00:00 alınan kayıt 10:00:02'de DailyContent göndermeden durur
  saatMs = Date.parse(`${BUGUN}T10:00:00+03:00`);
  hits.kota = 0; hits.dc = 0;
  const dcSonuc = await resmiGunlukIcerikGetir(BUGUN, temizTestEnv({
    AWQAT_BASE_URL: baseUrl, AWQAT_EMAIL: "r01@yerel.invalid", AWQAT_PASSWORD: "r01-secret-password",
    RESMI_TOPLAM_ISTEK_SINIRI: "3", GUNLUK_ISTEK_TAVANI: "100",
    AWQAT_DEFTER: path.join(dir, "dc-op.json"), AWQAT_KOTA_DEFTERI: path.join(dir, "dc-kd.json"),
  }), { simdi: () => saatMs });
  assert.equal(dcSonuc, null);
  assert.equal(hits.dc, 0, "gunluk.mjs süresi dolan dönemle DailyContent göndermemeli");
  assert.equal(hits.kota, 1);

  // 3c) guncelle.mjs resmiKaynagi: 1. denemede 500 gelip bekleme/yeniden deneme sırasında dönem sona erdiğinde 2. deneme (retry) GÖNDERİLMEZ!
  failOnce500 = true;
  saatMs = Date.parse(`${BUGUN}T10:00:00+03:00`);
  hits.kota = 0; hits.aylik = 0;
  const tabloDosya = path.join(dir, "tablo.json");
  await fs.writeFile(tabloDosya, JSON.stringify({ surum: 1, ilceler: { 9515: { resmi: 9515 }, 9679: { resmi: 9679 } } }));
  const eskiEnv = { ...process.env };
  t.after(() => {
    for (const k of Object.keys(process.env)) if (!(k in eskiEnv)) delete process.env[k];
    Object.assign(process.env, eskiEnv);
  });
  Object.assign(process.env, {
    RESMI_KAYNAK_ONAYI: "evet", RESMI_TOPLAM_ISTEK_SINIRI: "20", GUNLUK_ISTEK_TAVANI: "100",
    AWQAT_BASE_URL: baseUrl, AWQAT_EMAIL: "r01@yerel.invalid", AWQAT_PASSWORD: "r01-secret-password",
    ESLESME_TABLOSU: tabloDosya, TODAY: BUGUN, DELAY_MS: "0", AWQAT_TEST_HIZLI: "1",
    AWQAT_DEFTER: path.join(dir, "g-op.json"), AWQAT_KOTA_DEFTERI: path.join(dir, "g-kd.json"),
  });
  const kaynak = await resmiKaynagi({ simdi: () => saatMs });
  await kaynak.kotaIzni();
  await assert.rejects(() => kaynak.vakitler(9515), (e) => e.kod === "KOTA_HIZMET" && /sona erdi/.test(e.message));
  assert.equal(hits.aylik, 1, "yeniden deneme sırasında dönem bitti: 2. deneme gönderilmemeli");
  assert.equal(hits.kota, 1, "yeniden deneme engellenirken ek Quota/My yapılmamalı");
  // Uzun döngüde 2. ilçe çağrısı da 0 yeni istek ile durur
  await assert.rejects(() => kaynak.vakitler(9679), (e) => e.kod === "KOTA_HIZMET");
  assert.equal(hits.aylik, 1);
});

test("ROACH-02: endpoint ile parameter arasındaki konum çelişkisi reddedilir; geçerli eşdeğerler ve kimliksiz normal uçlar korunur", () => {
  const simdi10 = `${BUGUN}T10:00:00+03:00`;
  const mkMl = (lines, totalUsed = 8) => kotaYap({
    date: simdi10,
    daily: [{ controllerName: mlCtrl, resultName: mlRes, period: "Daily", benefit: 10, periodStart: `${BUGUN}T00:00:00`, periodEnd: `${BUGUN}T23:59:59.999`, totalUsed, totalExceeded: 0, lines }],
    monthly: [],
  });
  const kd9515 = kdYap({ gun: { [ML]: 8, [`${ML}|9515`]: 8 } });
  const kd9679 = kdYap({ gun: { [ML]: 8, [`${ML}|9679`]: 8 } });

  // 1) 9515 ≡ 9515, 9515 ≡ 09515, 9515 ≡ cityId:09515 eşleşmeleri KABUL
  for (const param of ["9515", "09515", "cityId:09515", "cityId:9515"]) {
    const k = mkMl([{ endpoint: "/api/PrayerTime/Monthly/9515", parameter: param, used: 8, remainingUse: 2, exceededCount: 0 }], 8);
    assert.ok(K.kotaOku(k), `eşdeğer kabul edilmeli: ${param}`);
    assert.equal(kararAl(k, { hizmet: ML, parametre: YER1, kd: kd9515, azami: 1, simdi: simdi10 }).sonuc.izin, true);
    assert.equal(kararAl(k, { hizmet: ML, parametre: YER1, kd: kd9515, azami: 2, simdi: simdi10 }).sonuc.izin, false);
  }
  // 2) ROACH-02 somut senaryo: endpoint /9515 vs parameter cityId:9679 → kotaOku null, 9515 için 0 izin!
  const kCeliski = mkMl([{ endpoint: "/api/PrayerTime/Monthly/9515", parameter: "cityId:9679", used: 8, remainingUse: 2, exceededCount: 0 }], 8);
  assert.equal(K.kotaOku(kCeliski), null, "endpoint 9515 vs parameter 9679 çelişkisi reddedilmeli");
  const rCeliski = kararAl(kCeliski, { hizmet: ML, parametre: YER1, kd: kd9679, azami: 2, simdi: simdi10 });
  assert.equal(rCeliski.durum.izin, false);
  assert.equal(rCeliski.sonuc.izin, false, "çelişkili kayıt 9515 için yeni hak üretmemeli");
  // 3) Bozuk kimlik, eksik parametre, hizmet adı ve endpoint uyuşmazlığı
  assert.equal(K.kotaOku(mkMl([{ endpoint: "/api/PrayerTime/Monthly/abc", parameter: "cityId:9515", used: 1, remainingUse: 9 }], 1)), null);
  assert.equal(K.kotaOku(mkMl([{ endpoint: "/api/PrayerTime/Monthly", used: 1, remainingUse: 9 }], 1)), null);
  const kHizmetCeliski = mkMl([{ endpoint: "/api/PrayerTime/DateRange", parameter: "cityId:9515", used: 1, remainingUse: 9 }], 1);
  assert.equal(kararAl(kHizmetCeliski, { hizmet: ML, parametre: YER1, kd: kdYap({ gun: { [ML]: 1, [`${ML}|9515`]: 1 } }), simdi: simdi10 }).durum.izin, false);
  // 4) Geçerli kimliksiz normal uçlar: DateRange (tarih aralığı değişse de yer korunur), Monthly/parametresiz ipucu, DailyContent
  const kDr = kotaYap({
    date: simdi10,
    monthly: [drGrup({ totalUsed: 2, lines: [{ endpoint: "/api/PrayerTime/DateRange", parameter: "cityId:9515", used: 2, remainingUse: 8, exceededCount: 0 }] })],
  });
  assert.equal(kararAl(kDr, { hizmet: DR, parametre: "09515", kd: kdYap({ ay: { [DR]: 2, [`${DR}|9515`]: 2 } }), azami: 2, simdi: simdi10 }).sonuc.izin, true);
  const kDc = kotaYap({
    date: simdi10,
    daily: [{ controllerName: dcCtrl, resultName: dcRes, period: "Daily", benefit: 10, totalUsed: 0, totalExceeded: 0, lines: [{ endpoint: "/api/DailyContent" }] }],
    monthly: [],
  });
  assert.equal(kararAl(kDc, { hizmet: DC, parametre: "", kd: kdYap(), azami: 1, simdi: simdi10 }).sonuc.izin, true);
});

test("ROACH-03: kota-tablo güvenli kalan hesabı fiilî izin motoruyla birebir tutarlıdır; ham ve güvenli değerler ayrıdır", () => {
  const simdi10 = `${BUGUN}T10:00:00+03:00`;
  const mlKota = (ek = {}) => kotaYap({
    date: simdi10,
    daily: [{ controllerName: mlCtrl, resultName: mlRes, period: "Daily", benefit: 10, periodStart: `${BUGUN}T00:00:00`, periodEnd: `${BUGUN}T23:59:59.999`, totalUsed: 0, totalExceeded: 0, lines: [{ parameter: `cityId:${YER1}`, used: 0, remainingUse: 10, exceededCount: 0 }], ...ek }],
    monthly: [],
  });
  const kontrol = (kota, kd, simdi = simdi10) => {
    const t = kotaTablosu(kota, { kotaDefteri: kd, kural: KURAL, bugun: BUGUN, simdi });
    const satir = t.find((r) => r.kaynak === "API" && r.parametre === `cityId:${YER1}`);
    const d = K.hizmetDurumu(kota, { hizmet: ML, kotaDefteri: kd, kural: KURAL, bugun: BUGUN, simdi });
    const gk = K.parametreGuvenliKalan({ durum: d, hizmet: ML, parametre: YER1, kotaDefteri: kd, kural: KURAL, simdi });
    assert.equal(satir.guvenliKalan, gk.guvenliKalan, "rapor ile fiilî motor birebir eşit olmalı");
    if (satir.guvenliKalan > 0) {
      assert.equal(K.parametreIzni({ durum: d, hizmet: ML, parametre: YER1, kotaDefteri: kd, kural: KURAL, azami: satir.guvenliKalan, simdi }).izin, true);
      assert.equal(K.parametreIzni({ durum: d, hizmet: ML, parametre: YER1, kotaDefteri: kd, kural: KURAL, azami: satir.guvenliKalan + 1, simdi }).izin, false);
    } else {
      assert.equal(K.parametreIzni({ durum: d, hizmet: ML, parametre: YER1, kotaDefteri: kd, kural: KURAL, azami: 1, simdi }).izin, false);
    }
    return satir;
  };

  // Geçerli kullanılmamış (9), 8 kullanım + 1 pay (1), 9 kullanım + 1 pay (0 dolu), 10 kullanım (0 dolu)
  assert.equal(kontrol(mlKota(), kdYap()).guvenliKalan, 9);
  const s8 = kontrol(mlKota(), kdYap({ gun: { [ML]: 8, [`${ML}|${YER1}`]: 8 } }));
  assert.equal(s8.sinir, 10); assert.equal(s8.kullanilan, 0); assert.equal(s8.kalan, 10); // ham değerler korunur
  assert.equal(s8.guvenliKalan, 1); assert.equal(s8.guvenliDurum, "uygun");
  const s9 = kontrol(mlKota(), kdYap({ gun: { [ML]: 9, [`${ML}|${YER1}`]: 9 } }));
  assert.equal(s9.guvenliKalan, 0); assert.equal(s9.guvenliDurum, "dolu");
  assert.equal(kontrol(mlKota({ totalUsed: 10, lines: [{ parameter: `cityId:${YER1}`, used: 10, remainingUse: 0, exceededCount: 0 }] }), kdYap({ gun: { [ML]: 10, [`${ML}|${YER1}`]: 10 } })).guvenliKalan, 0);

  // A: geçmiş tarihli, gelecek tarihli, D: süresi dolmuş dönem, B: totalUsed=7/lines=0, sunucudan düşük yerel defter (yabancı) → 0 ve belirsiz
  for (const [ad, k, kd, s] of [
    ["gecmis", { ...mlKota(), date: "2026-12-20T09:00:00+03:00" }, kdYap(), simdi10],
    ["gelecek", { ...mlKota(), date: "2026-12-25T09:00:00+03:00" }, kdYap(), simdi10],
    ["donemSonu", mlKota({ periodEnd: `${BUGUN}T10:00:01` }), kdYap(), `${BUGUN}T10:00:02+03:00`],
    ["total7_line0", mlKota({ totalUsed: 7 }), kdYap({ gun: { [ML]: 7 } }), simdi10],
    ["yabanci", mlKota({ totalUsed: 5, lines: [{ parameter: `cityId:${YER1}`, used: 5, remainingUse: 5, exceededCount: 0 }] }), kdYap({ gun: { [ML]: 2 } }), simdi10],
  ]) {
    const r = kontrol(k, kd, s);
    assert.equal(r.guvenliKalan, 0, `${ad}: guvenliKalan 0 olmalı`);
    assert.equal(r.guvenliDurum, "belirsiz", `${ad}: belirsiz ayrılmalı`);
  }

  // Açık rezervasyon + çoklu dönem (en kısıtlayıcı olan: sunucu aylık sınır 6, kullanım 3, açık rez 1 → 6 - 1 - 4 = 1)
  const kCoklu = kotaYap({
    date: simdi10,
    daily: [{ controllerName: mlCtrl, resultName: mlRes, period: "Daily", benefit: 10, totalUsed: 1, totalExceeded: 0, lines: [{ parameter: `cityId:${YER1}`, used: 1, remainingUse: 9, exceededCount: 0 }] }],
    monthly: [{ controllerName: mlCtrl, resultName: mlRes, period: "Monthly", benefit: 6, totalUsed: 3, totalExceeded: 0, lines: [{ parameter: `cityId:${YER1}`, used: 3, remainingUse: 3, exceededCount: 0 }] }],
  });
  const kdCoklu = kdYap({ gun: { [ML]: 1, [`${ML}|${YER1}`]: 1 }, ay: { [ML]: 4, [`${ML}|${YER1}`]: 4 }, acik: { ay: { [ML]: 1, [`${ML}|${YER1}`]: 1 } } });
  const tCoklu = kotaTablosu(kCoklu, { kotaDefteri: kdCoklu, kural: KURAL, bugun: BUGUN, simdi: simdi10 });
  const mSatir = tCoklu.find((r) => r.kaynak === "API" && r.donem === "monthly" && r.parametre === `cityId:${YER1}`);
  const dSatir = tCoklu.find((r) => r.kaynak === "API" && r.donem === "daily" && r.parametre === `cityId:${YER1}`);
  assert.equal(mSatir.guvenliKalan, 1, "en dar dönem monthly (6-1-4=1)");
  assert.equal(dSatir.guvenliKalan, 1, "aynı parametre için günlük satır da en dar dönemden daha iyimser olamaz");
});

test("ROACH-04: DailyContent (lines: []) açık rezervasyon çift sayılmaz; yabancı kullanım ve parametreli korumalar gevşemez", async (t) => {
  const simdi10 = `${BUGUN}T10:00:00+03:00`;
  const dcKota = (used, ek = {}) => kotaYap({
    date: simdi10,
    daily: [{ controllerName: dcCtrl, resultName: dcRes, period: "Daily", benefit: 10, periodStart: `${BUGUN}T00:00:00`, periodEnd: `${BUGUN}T23:59:59.999`, totalUsed: used, totalExceeded: 0, lines: [], ...ek }],
    monthly: [],
  });
  const dcKontrol = (used, defToplam, acik, ek = {}) => {
    const kd = kdYap({ gun: { [DC]: defToplam }, ay: { [DC]: defToplam }, yil: { [DC]: defToplam }, acik: { gun: { [DC]: acik }, ay: { [DC]: acik }, yil: { [DC]: acik } } });
    const k = dcKota(used, ek);
    const d = K.hizmetDurumu(k, { hizmet: DC, kotaDefteri: kd, kural: KURAL, bugun: BUGUN, parametreli: false, simdi: simdi10 });
    return {
      d,
      p1: K.parametreIzni({ durum: d, hizmet: DC, parametre: "", kotaDefteri: kd, kural: KURAL, azami: 1, simdi: simdi10 }),
      p2: K.parametreIzni({ durum: d, hizmet: DC, parametre: "", kotaDefteri: kd, kural: KURAL, azami: 2, simdi: simdi10 }),
      tabloGrup: kotaTablosu(k, { kotaDefteri: kd, kural: KURAL, bugun: BUGUN, simdi: simdi10 }).find((r) => r.kaynak === "API" && r.hizmet.includes("DailyContent")),
    };
  };

  // 1) Somut ROACH-04 vakası: sunucu 7, defter 8 (1 açık rez), tavan 10, pay 1 → azami 1 İZİN, azami 2 RET, tablo guvenliKalan=1
  const r78 = dcKontrol(7, 8, 1);
  assert.equal(r78.d.izin, true);
  assert.equal(r78.p1.izin, true, "7+1=8, 8+1<=9 izin verilmeli");
  assert.equal(r78.p2.izin, false, "8+2=10>9 reddedilmeli");
  assert.equal(r78.tabloGrup.guvenliKalan, 1);

  // 2) Sunucu 7, yerel 7, açık 0 → azami 2 izin; sunucu 8, yerel 9, açık 1 → azami 1 ret; sunucu 9, yerel 9, açık 0 → ret
  const r77 = dcKontrol(7, 7, 0);
  assert.equal(r77.p1.izin, true); assert.equal(r77.p2.izin, true); assert.equal(r77.tabloGrup.guvenliKalan, 2);
  const r89 = dcKontrol(8, 9, 1);
  assert.equal(r89.p1.izin, false); assert.equal(r89.tabloGrup.guvenliKalan, 0);
  const r99 = dcKontrol(9, 9, 0);
  assert.equal(r99.p1.izin, false); assert.equal(r99.tabloGrup.guvenliKalan, 0);

  // 3) Birden fazla açık rezervasyon (sunucu 5, defter 8, açık 3 → azami 1 izin, azami 2 ret) & yabancı kullanım (sunucu 8 > defter 7 → ret)
  const rMulti = dcKontrol(5, 8, 3);
  assert.equal(rMulti.p1.izin, true); assert.equal(rMulti.p2.izin, false);
  const rYabanci = dcKontrol(8, 7, 0);
  assert.equal(rYabanci.d.izin, false); assert.equal(rYabanci.d.yabanci, true);

  // 4) Gerçek kota-defteri yaşam döngüsü: açık rezervasyon, yeniden okuma, eşzamanlı çalışma, başarısız işlem, kapanış & run_attempt ayrımı
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "roach04-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const kdF = path.join(dir, "awqat-kota.json");
  let kd = await kotaDefteriOku(kdF, BUGUN);
  for (let i = 0; i < 7; i++) kd = kotaDefterineEkle(kd, { "GET /api/DailyContent": 1 }, { calisma: `c${i}`, deneme: 1, gun: BUGUN });
  // Başarısız/çökmüş runA attempt=1 açık rezervasyonu (1) diske yazılır ve yeniden okunur
  kd = rezervasyonEkle(kd, { calisma: "runA", deneme: 1, planlanan: [{ hizmet: DC, parametre: "" }], azami: 1, gun: BUGUN });
  await kotaDefteriYaz(kdF, kd);
  const yenidenOkunan = await kotaDefteriOku(kdF, BUGUN, { zorunlu: true });
  assert.equal(yenidenOkunan.sayac.gun[DC], 8);
  assert.equal(yenidenOkunan.acik.gun[DC], 1);
  assert.equal(yenidenOkunan.sayac.ay[DC], 8);
  assert.equal(yenidenOkunan.sayac.yil[DC], 8);
  const dOk = K.hizmetDurumu(dcKota(7), { hizmet: DC, kotaDefteri: yenidenOkunan, kural: KURAL, bugun: BUGUN, parametreli: false, simdi: simdi10 });
  assert.equal(K.parametreIzni({ durum: dOk, hizmet: DC, parametre: "", kotaDefteri: yenidenOkunan, kural: KURAL, azami: 1, simdi: simdi10 }).izin, true, "gerçek diskten okunan açık rezle 1 istek izin");
  assert.equal(K.parametreIzni({ durum: dOk, hizmet: DC, parametre: "", kotaDefteri: yenidenOkunan, kural: KURAL, azami: 2, simdi: simdi10 }).izin, false, "gerçek diskten okunan açık rezle 2 istek ret");
  // Eşzamanlı runA deneme 2 de 1 açık rez eklediğinde toplam 9, açık 2 → 1 istek bile RET
  const kdEs = rezervasyonEkle(kd, { calisma: "runA", deneme: 2, planlanan: [{ hizmet: DC, parametre: "" }], azami: 1, gun: BUGUN });
  await kotaDefteriYaz(kdF, kdEs);
  const okEs = await kotaDefteriOku(kdF, BUGUN, { zorunlu: true });
  assert.equal(okEs.sayac.gun[DC], 9); assert.equal(okEs.acik.gun[DC], 2);
  const dEs = K.hizmetDurumu(dcKota(7), { hizmet: DC, kotaDefteri: okEs, kural: KURAL, bugun: BUGUN, parametreli: false, simdi: simdi10 });
  assert.equal(K.parametreIzni({ durum: dEs, hizmet: DC, parametre: "", kotaDefteri: okEs, kural: KURAL, azami: 1, simdi: simdi10 }).izin, false);
  // Kapanmış rezervasyon: runA attempt=1 kapanır (0 gerçek istek) ve attempt=2 korunur → toplam 8, açık 1
  const kdKap = kotaDefterineEkle(kdEs, {}, { calisma: "runA", deneme: 1, gun: BUGUN });
  await kotaDefteriYaz(kdF, kdKap);
  const okKap = await kotaDefteriOku(kdF, BUGUN, { zorunlu: true });
  assert.equal(okKap.sayac.gun[DC], 8); assert.equal(okKap.acik.gun[DC], 1);

  // 5) Gerçek gunluk.mjs çağrı zinciri: sunucu 7, diskte 8 (1 açık rez) → DailyContent 1 kez başarıyla çağrılır!
  let dcHits = 0;
  const srv = http.createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/Auth/Login") return res.end(JSON.stringify({ success: true, data: { accessToken: "AT-r04" } }));
    if (req.url.startsWith("/api/Quota/My")) return res.end(JSON.stringify({ success: true, data: dcKota(7) }));
    if (req.url === "/api/DailyContent") { dcHits++; return res.end(JSON.stringify({ success: true, data: { verse: "Ayet ornek metni", verseSource: "K", hadith: "Hadis ornek metni", hadithSource: "H", pray: "Dua ornek metni", praySource: "D" } })); }
    res.writeHead(404); res.end("{}");
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  t.after(() => new Promise((r) => srv.close(r)));
  const dcVeri = await resmiGunlukIcerikGetir(BUGUN, temizTestEnv({
    AWQAT_BASE_URL: `http://127.0.0.1:${srv.address().port}`, AWQAT_EMAIL: "r04@yerel.invalid", AWQAT_PASSWORD: "r04-secret-password",
    RESMI_TOPLAM_ISTEK_SINIRI: "3", GUNLUK_ISTEK_TAVANI: "100", GITHUB_RUN_ID: "runC",
    AWQAT_DEFTER: path.join(dir, "op4.json"), AWQAT_KOTA_DEFTERI: kdF,
  }), { simdi: () => Date.parse(simdi10) });
  assert.ok(dcVeri?.verse, "DailyContent gerçek çağrı zincirinde 1 yeni istek başarıyla alınmalı");
  assert.equal(dcHits, 1);

  // 6) Parametreli hizmette boş lines (totalUsed=7) hâlâ kesin fail-closed!
  const kParamBos = kotaYap({ date: simdi10, daily: [{ controllerName: mlCtrl, resultName: mlRes, period: "Daily", benefit: 10, totalUsed: 7, totalExceeded: 0, lines: [] }], monthly: [] });
  assert.equal(K.hizmetDurumu(kParamBos, { hizmet: ML, kotaDefteri: kdYap({ gun: { [ML]: 7 } }), kural: KURAL, bugun: BUGUN, simdi: simdi10 }).izin, false);
});
