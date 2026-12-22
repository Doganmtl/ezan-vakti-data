import "./yardimci/ag-koruma.mjs";
// Hazırlık Aşaması 2 — Nihai Hedefli Regresyon Paketi (ROACH-05, ROACH-06, ROACH-07, ROACH-08, ROACH-09, ROACH-02-EK, ROACH-01-EK).
// Tamamen çevrimdışı; yalnız saf işlevler, sentetik veriler ve 127.0.0.1 loopback sahte sunucular.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import * as B from "../scripts/resmi/defter-birlestir.mjs";
import * as K from "../scripts/resmi/kota.mjs";
import * as Y from "../scripts/resmi/yillik.mjs";
import { AwqatIstemci, vakitDonustur } from "../scripts/resmi/awqat-adaptor.mjs";
import { rezervasyonEkle, kotaDefterineEkle } from "../scripts/resmi/kota-defteri.mjs";
import { dogrulanmisArapcaCikar } from "../scripts/gunluk-arapca.mjs";
import { gecerliGunKaydi, metinBicimle } from "../scripts/gunluk.mjs";
import { gunlukBirlestir } from "../scripts/v1-dogrulama.mjs";
import { gunEkle } from "../scripts/v1-dogrulama.mjs";
import { temizTestEnv } from "./yardimci/ag-koruma.mjs";

const exec = promisify(execFile);
const SOZ = JSON.parse(readFileSync(new URL("../config/awqat-sozlesme.json", import.meta.url), "utf8"));
const KURAL = SOZ.kota;
const DR = "PrayerTime/DateRange";
const ML = "PrayerTime/Monthly";
const DL = "PrayerTime/Daily";
const BUGUN = "2026-12-22";

const dmy = (iso) => iso.split("-").reverse().join(".");
const resmiGunSatir = (iso, ek = {}) => ({
  gregorianDateShort: dmy(iso),
  fajr: "05:40",
  sunrise: "07:15",
  dhuhr: "12:30",
  asr: "15:10",
  maghrib: "17:35",
  isha: "19:00",
  hijriDateLong: "Örnek Hicri",
  ...ek,
});

async function kur81Il(dir, hedefId, bugun) {
  const out = path.join(dir, "v1");
  await fs.mkdir(path.join(out, "vakitler"), { recursive: true });
  await fs.mkdir(path.join(out, "ilceler"), { recursive: true });
  const iller = Array.from({ length: 81 }, (_, i) => ({ id: 500 + i, ad: `Testİl${i + 1}` }));
  await fs.writeFile(path.join(out, "iller.json"), JSON.stringify(iller));
  const tablo = {};
  const eskiVakit = JSON.stringify({
    guncelleme: `${bugun}T01:00:00.000Z`,
    gunler: Array.from({ length: 20 }, (_, i) => ({ t: dmy(gunEkle(bugun, i)), v: ["05:40", "07:15", "12:30", "15:10", "17:35", "19:00"] })),
  });
  for (let i = 0; i < 81; i++) {
    const ilceId = i === 0 ? hedefId : 20000 + i;
    await fs.writeFile(path.join(out, "ilceler", `${500 + i}.json`), JSON.stringify([{ id: ilceId, ad: `Testİlçe${i + 1}` }]));
    await fs.writeFile(path.join(out, "vakitler", `${ilceId}.json`), eskiVakit);
    tablo[ilceId] = { ilId: 500 + i, v1: ilceId, resmi: ilceId };
  }
  const tabloDosya = path.join(dir, "tablo.json");
  await fs.writeFile(tabloDosya, JSON.stringify({ surum: 1, ilceler: tablo }));
  return { out, tabloDosya, vakitDosya: path.join(out, "vakitler", `${hedefId}.json`), eskiVakit };
}

async function loopbackIle(t, handler, fn) {
  const srv = http.createServer(handler);
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  t.after(async () => {
    srv.closeAllConnections();
    await new Promise((ok) => srv.close(ok));
  });
  return fn(`http://127.0.0.1:${srv.address().port}`);
}

// ============================================================================
// 1. ROACH-05 — KOTA DEFTERİNDE GERİYE GİDEN VE KAYBOLAN SAYAÇLAR
// ============================================================================
test("ROACH-05: 3-yönlü kota defteri birleştirme simetrik gerileme, kayıp anahtar, erken dönüş, dönem geçişi ve gerçek parametreIzni", () => {
  const kd = (gun, ay, ek = {}) => ({ surum: 1, gun, sayac: { gun: {}, ay: { ...ay }, yil: { ...ay } }, ...ek });
  const k8 = { [DR]: 8, [`${DR}|9515`]: 8 };
  const k9 = { [DR]: 9, [`${DR}|9515`]: 9 };
  const k5 = { [DR]: 5, [`${DR}|9515`]: 5 };

  const base8 = kd(BUGUN, k8);
  const ours9 = kd(BUGUN, k9);
  const ours8 = kd(BUGUN, k8);
  const ours5 = kd(BUGUN, k5);
  const oursEksik = kd(BUGUN, {});
  const rem9 = kd(BUGUN, k9);
  const rem8 = kd(BUGUN, k8);
  const rem5 = kd(BUGUN, k5);
  const remEksik = kd(BUGUN, {});

  // Gerileme ve kayıp anahtar senaryoları — her iki tarafta simetrik fail-closed red
  assert.throws(() => B.kotaBirlestir(base8, ours9, rem5), /geriledi/, "BASE 8 / OURS 9 / REMOTE 5");
  assert.throws(() => B.kotaBirlestir(base8, ours5, rem9), /geriledi/, "BASE 8 / OURS 5 / REMOTE 9");
  assert.throws(() => B.kotaBirlestir(base8, ours9, remEksik), /geriledi|kaybol/, "BASE 8 / OURS 9 / REMOTE eksik");
  assert.throws(() => B.kotaBirlestir(base8, oursEksik, rem9), /geriledi|kaybol/, "BASE 8 / OURS eksik / REMOTE 9");
  assert.throws(() => B.kotaBirlestir(base8, oursEksik, remEksik), /geriledi|kaybol/, "BASE 8 / her iki taraf eksik");
  assert.throws(() => B.kotaBirlestir(base8, ours8, remEksik), /geriledi|kaybol/, "BASE 8 / OURS 8 / REMOTE eksik");
  assert.throws(() => B.kotaBirlestir(base8, oursEksik, rem8), /geriledi|kaybol/, "BASE 8 / OURS eksik / REMOTE 8");

  // Bozuk BASE reddi (sessizce null sayılmaz)
  assert.throws(() => B.kotaBirlestir({ surum: 2, gun: BUGUN, sayac: { gun: {}, ay: {}, yil: {} } }, ours9, rem8), /biçimi/);
  assert.throws(() => B.kotaBirlestir({ surum: 1, gun: "2026-02-31", sayac: { gun: {}, ay: {}, yil: {} } }, ours9, rem8), /biçimi/);
  assert.throws(() => B.kotaBirlestir({ surum: 1, gun: "2026-12-23", sayac: { gun: {}, ay: {}, yil: {} } }, ours9, rem8), /tarih|geriledi/);

  // birlestir() erken dönüş yollarında bozuk / gerileyen / kayıp sayaç atlanmaz
  assert.throws(() => B.birlestir("awqat-kota.json", JSON.stringify(base8), JSON.stringify(ours8), JSON.stringify(rem5)), /geriledi/, "OURS===BASE iken REMOTE gerilemesi");
  assert.throws(() => B.birlestir("awqat-kota.json", JSON.stringify(base8), JSON.stringify(ours5), JSON.stringify(rem8)), /geriledi/, "REMOTE===BASE iken OURS gerilemesi");
  assert.throws(() => B.birlestir("awqat-kota.json", JSON.stringify(base8), JSON.stringify(ours5), JSON.stringify(rem5)), /geriledi/, "OURS===REMOTE iken ikisi de BASE'den geride");
  assert.throws(() => B.birlestir("awqat-kota.json", JSON.stringify(base8), JSON.stringify(ours8), "{bozuk"), /JSON|Unexpected|Expected/, "OURS===BASE iken REMOTE bozuk JSON");
  assert.throws(() => B.birlestir("awqat-kota.json", JSON.stringify(base8), JSON.stringify(ours8), null), /kaybol|silin|eksik/, "BASE varken REMOTE null");
  assert.throws(() => B.birlestir("awqat-kota.json", JSON.stringify(base8), null, null), /kaybol|silin|eksik/, "BASE varken her iki taraf null");

  // Geçerli senaryolar: B8/O9/R8, B8/O8/R9, B8/O8/R8
  const m9a = B.kotaBirlestir(base8, ours9, rem8);
  const m9b = B.kotaBirlestir(base8, ours8, rem9);
  const m8 = B.kotaBirlestir(base8, ours8, rem8);
  assert.equal(m9a.sayac.ay[`${DR}|9515`], 9);
  assert.equal(m9b.sayac.ay[`${DR}|9515`], 9);
  assert.equal(m8.sayac.ay[`${DR}|9515`], 8);
  // birlestir() üzerinden de geçerli B8/O8/R8 → 8 döner
  const m8Via = JSON.parse(B.birlestir("awqat-kota.json", JSON.stringify(base8), JSON.stringify(ours8), JSON.stringify(rem8)));
  assert.equal(m8Via.sayac.ay[`${DR}|9515`], 8);

  // Gerçek parametreIzni doğrulaması (sahte sunucu 0 iken): 9 kullanımda 0 izin (tavan 10, pay 1); 8 kullanımda 1 izin, 2 ret
  const kota0 = {
    date: `${BUGUN}T10:00:00+03:00`,
    daily: [],
    monthly: [{ controllerName: "PrayerTime", resultName: "PrayerTimeDateRange", period: "Monthly", benefit: 10, totalUsed: 0, totalExceeded: 0, lines: [] }],
  };
  const d9 = K.hizmetDurumu(kota0, { hizmet: DR, kotaDefteri: m9a, kural: KURAL, bugun: BUGUN, simdi: `${BUGUN}T10:00:00+03:00` });
  assert.equal(K.parametreIzni({ durum: d9, hizmet: DR, parametre: "9515", kotaDefteri: m9a, kural: KURAL, azami: 1, simdi: `${BUGUN}T10:00:00+03:00` }).izin, false, "9 kullanımda 1 istek bile RED");
  const d8 = K.hizmetDurumu(kota0, { hizmet: DR, kotaDefteri: m8, kural: KURAL, bugun: BUGUN, simdi: `${BUGUN}T10:00:00+03:00` });
  assert.equal(K.parametreIzni({ durum: d8, hizmet: DR, parametre: "9515", kotaDefteri: m8, kural: KURAL, azami: 1, simdi: `${BUGUN}T10:00:00+03:00` }).izin, true, "8 kullanımda 1 istek İZİN");
  assert.equal(K.parametreIzni({ durum: d8, hizmet: DR, parametre: "9515", kotaDefteri: m8, kural: KURAL, azami: 2, simdi: `${BUGUN}T10:00:00+03:00` }).izin, false, "8 kullanımda 2 istek RED");

  // İki bağımsız gerçek tüketimin birleşmesi: BASE 2, OURS +2 (4), REMOTE +3 (5) -> 7
  const b2 = kd(BUGUN, { [DR]: 2, [`${DR}|9515`]: 2 });
  const o4 = kd(BUGUN, { [DR]: 4, [`${DR}|9515`]: 4 });
  const r5 = kd(BUGUN, { [DR]: 5, [`${DR}|9515`]: 5 });
  const m7 = B.kotaBirlestir(b2, o4, r5);
  assert.equal(m7.sayac.ay[`${DR}|9515`], 7);
  const d7 = K.hizmetDurumu(kota0, { hizmet: DR, kotaDefteri: m7, kural: KURAL, bugun: BUGUN, simdi: `${BUGUN}T10:00:00+03:00` });
  assert.equal(K.parametreIzni({ durum: d7, hizmet: DR, parametre: "9515", kotaDefteri: m7, kural: KURAL, azami: 2, simdi: `${BUGUN}T10:00:00+03:00` }).izin, true);
  assert.equal(K.parametreIzni({ durum: d7, hizmet: DR, parametre: "9515", kotaDefteri: m7, kural: KURAL, azami: 3, simdi: `${BUGUN}T10:00:00+03:00` }).izin, false);

  // Aynı rezervasyonun iki tarafta aynı kapanışı (çift sayım yok) vs çelişkili kapatılması (ret)
  const bRez = rezervasyonEkle({ surum: 1, gun: BUGUN, ay: BUGUN.slice(0, 7), yil: BUGUN.slice(0, 4), sayac: { gun: {}, ay: { [DR]: 2, [`${DR}|9515`]: 2 }, yil: { [DR]: 2, [`${DR}|9515`]: 2 } } }, { calisma: "runA", deneme: 1, planlanan: [{ hizmet: DR, parametre: "9515" }], azami: 1, gun: BUGUN });
  const kapat1 = kotaDefterineEkle(bRez, { 'POST /api/PrayerTime/DateRange {"cityId":9515}': 1 }, { calisma: "runA", deneme: 1, gun: BUGUN });
  const kapat2 = kotaDefterineEkle(bRez, { 'POST /api/PrayerTime/DateRange {"cityId":9515}': 2 }, { calisma: "runA", deneme: 1, gun: BUGUN });
  const ayniKap = B.kotaBirlestir(bRez, kapat1, kapat1);
  assert.equal(ayniKap.sayac.ay[`${DR}|9515`], 3, "aynı kapanış iki kez sayılmaz");
  assert.throws(() => B.kotaBirlestir(bRez, kapat1, kapat2), /çelişkili çift kapanış/);

  // Gün, ay ve yıl geçişlerinde meşru sıfırlamalar korunur, eski dönem sayaçları yeni döneme karışmaz
  const bGun = { surum: 1, gun: "2026-12-22", sayac: { gun: { [DR]: 4, [`${DR}|9515`]: 4 }, ay: { [DR]: 8, [`${DR}|9515`]: 8 }, yil: { [DR]: 8, [`${DR}|9515`]: 8 } } };
  const oGun = { surum: 1, gun: "2026-12-23", sayac: { gun: { [DR]: 1, [`${DR}|9515`]: 1 }, ay: { [DR]: 9, [`${DR}|9515`]: 9 }, yil: { [DR]: 9, [`${DR}|9515`]: 9 } } };
  const mGun = B.kotaBirlestir(bGun, oGun, bGun);
  assert.equal(mGun.gun, "2026-12-23");
  assert.equal(mGun.sayac.gun[`${DR}|9515`], 1);
  assert.equal(mGun.sayac.ay[`${DR}|9515`], 9);

  const bAy = { surum: 1, gun: "2026-11-30", sayac: { gun: { [DR]: 3 }, ay: { [DR]: 8, [`${DR}|9515`]: 8 }, yil: { [DR]: 8, [`${DR}|9515`]: 8 } } };
  const oAy = { surum: 1, gun: "2026-12-01", sayac: { gun: { [DR]: 1 }, ay: { [DR]: 1, [`${DR}|9515`]: 1 }, yil: { [DR]: 9, [`${DR}|9515`]: 9 } } };
  const mAy = B.kotaBirlestir(bAy, oAy, bAy);
  assert.equal(mAy.sayac.ay[`${DR}|9515`], 1);
  assert.equal(mAy.sayac.yil[`${DR}|9515`], 9);

  const bYil = { surum: 1, gun: "2026-12-31", sayac: { gun: { [DR]: 3 }, ay: { [DR]: 8, [`${DR}|9515`]: 8 }, yil: { [DR]: 20, [`${DR}|9515`]: 20 } } };
  const oYil = { surum: 1, gun: "2027-01-01", sayac: { gun: { [DR]: 1 }, ay: { [DR]: 1, [`${DR}|9515`]: 1 }, yil: { [DR]: 1, [`${DR}|9515`]: 1 } } };
  const mYil = B.kotaBirlestir(bYil, oYil, bYil);
  assert.equal(mYil.sayac.yil[`${DR}|9515`], 1);
});

// ============================================================================
// 2. ROACH-06 — DATERANGE YANITINDA ÇELİŞKİLİ YER KİMLİKLERİ
// ============================================================================
test("ROACH-06: DateRange/Monthly/Daily yer kimliği çelişkileri, bilimsel/bozuk tipler ve mevcut yayın dosyasının korunması", async (t) => {
  const g = Y.aralikGovdesi(9515, BUGUN);
  const gunler = Array.from({ length: 365 }, (_, i) => ({
    t: dmy(gunEkle(BUGUN, i)),
    v: ["05:40", "07:15", "12:30", "15:10", "17:35", "19:00"],
  }));

  // Saf aralikDogrula: geçerli eşleşmeler
  assert.equal(Y.aralikDogrula(gunler, { ...g, resmiId: 9515, yanitKimlikleri: gunler.map(() => ({ cityId: 9515, placeId: 9515 })) }).gun, 365);
  assert.equal(Y.aralikDogrula(gunler, { ...g, resmiId: 9515, yanitKimlikleri: gunler.map(() => ({ cityId: "09515" })) }).gun, 365);
  assert.equal(Y.aralikDogrula(gunler, { ...g, resmiId: 9515, yanitKimlikleri: gunler.map(() => ({ placeId: "09515" })) }).gun, 365);
  assert.equal(Y.aralikDogrula(gunler, { ...g, resmiId: 9515, yanitKimlikleri: gunler.map(() => ({})) }).gun, 365, "kimlik taşımayan mevcut sözleşme korunur");

  // Çelişkiler (ilk, orta, son gün) ve geçersiz kimlik biçimleri
  for (const idx of [0, 180, 364]) {
    const c1 = gunler.map((_, i) => (i === idx ? { cityId: 9515, placeId: 9679 } : { cityId: 9515, placeId: 9515 }));
    const c2 = gunler.map((_, i) => (i === idx ? { cityId: 9679, placeId: 9515 } : { cityId: 9515, placeId: 9515 }));
    assert.throws(() => Y.aralikDogrula(gunler, { ...g, resmiId: 9515, yanitKimlikleri: c1 }), /başka bir yer|çelişki|geçersiz/, `idx=${idx} cityId=9515 placeId=9679`);
    assert.throws(() => Y.aralikDogrula(gunler, { ...g, resmiId: 9515, yanitKimlikleri: c2 }), /başka bir yer|çelişki|geçersiz/, `idx=${idx} cityId=9679 placeId=9515`);
  }
  assert.throws(() => Y.aralikDogrula(gunler, { ...g, resmiId: 9515, yanitKimlikleri: [{ cityId: 9679 }] }), /başka bir yer|geçersiz/);
  assert.throws(() => Y.aralikDogrula(gunler, { ...g, resmiId: 9515, yanitKimlikleri: [{ placeId: 9679 }] }), /başka bir yer|geçersiz/);
  for (const kotu of ["9.515e3", -9515, 9515.5, true, false, "", "   ", {}, []]) {
    assert.throws(() => Y.aralikDogrula(gunler, { ...g, resmiId: 9515, yanitKimlikleri: [{ cityId: kotu }] }), /başka bir yer|geçersiz/, `cityId=${String(kotu)}`);
    assert.throws(() => Y.aralikDogrula(gunler, { ...g, resmiId: 9515, yanitKimlikleri: [{ cityId: 9515, placeId: kotu }] }), /başka bir yer|geçersiz/, `placeId=${String(kotu)}`);
    if (typeof kotu !== "object" || Array.isArray(kotu)) {
      assert.throws(() => Y.aralikDogrula(gunler, { ...g, resmiId: 9515, yanitKimlikleri: [kotu] }), /başka bir yer|geçersiz/, `skaler=${String(kotu)}`);
    }
  }

  // Monthly & Daily regresyonları (AwqatIstemci)
  const sahteFetch = (veri) => async (u) => u.endsWith("/Auth/Login")
    ? { ok: true, status: 200, json: async () => ({ success: true, data: { accessToken: "AT" } }) }
    : { ok: true, status: 200, json: async () => ({ success: true, data: veri }) };
  for (const bozukSatir of [
    resmiGunSatir(BUGUN, { cityId: 9515, placeId: 9679 }),
    resmiGunSatir(BUGUN, { cityId: "9.515e3" }),
    resmiGunSatir(BUGUN, { cityId: 9515, placeId: false }),
  ]) {
    const iM = new AwqatIstemci({ sozlesme: { ...SOZ, baseUrl: "http://127.0.0.1:1" }, email: "a@b.invalid", sifre: "p", toplamIstekSiniri: 5, fetchFn: sahteFetch([bozukSatir]), bekle: async () => {} });
    await assert.rejects(() => iM.aylik(9515), /farklı yer|başka bir yer|kimli/);
    const iD = new AwqatIstemci({ sozlesme: { ...SOZ, baseUrl: "http://127.0.0.1:1" }, email: "a@b.invalid", sifre: "p", toplamIstekSiniri: 5, fetchFn: sahteFetch([bozukSatir]), bekle: async () => {} });
    await assert.rejects(() => iD.gunlukVakit(9515), /farklı yer|başka bir yer|kimli/);
  }

  // Gerçek üretim çağrı zinciri (guncelle.mjs DateRange): 180. günde cityId=9515, placeId=9679 → reddedilir, mevcut yayın dosyası korunur
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "roach06-dr-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const { out, tabloDosya, vakitDosya, eskiVakit } = await kur81Il(dir, 9515, BUGUN);

  const ham365 = Array.from({ length: 365 }, (_, i) => resmiGunSatir(gunEkle(BUGUN, i), i === 180 ? { cityId: 9515, placeId: 9679 } : { cityId: 9515, placeId: 9515 }));
  let drHit = 0;
  await loopbackIle(t, (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/Auth/Login") return res.end(JSON.stringify({ success: true, data: { accessToken: "AT" } }));
    if (req.url.startsWith("/api/Quota/My")) {
      return res.end(JSON.stringify({
        success: true,
        data: {
          date: `${BUGUN}T10:00:00+03:00`,
          daily: [],
          monthly: [{ controllerName: "PrayerTime", resultName: "PrayerTimeDateRange", period: "Monthly", benefit: 10, totalUsed: 0, totalExceeded: 0, lines: [] }],
        },
      }));
    }
    if (req.url === "/api/PrayerTime/DateRange") { drHit++; return res.end(JSON.stringify({ success: true, data: ham365 })); }
    res.writeHead(404); res.end("{}");
  }, async (baseUrl) => {
    const res = await exec(process.execPath, ["scripts/guncelle.mjs"], {
      env: temizTestEnv({
        VERI_KAYNAGI: "resmi", RESMI_KAYNAK_ONAYI: "evet", RESMI_UC: "DateRange",
        RESMI_TOPLAM_ISTEK_SINIRI: "4", GUNLUK_ISTEK_TAVANI: "yok",
        AWQAT_BASE_URL: baseUrl, AWQAT_EMAIL: "a@b.invalid", AWQAT_PASSWORD: "p",
        OUT_DIR: out, ESLESME_TABLOSU: tabloDosya, TODAY: BUGUN,
        TEST_SIMDI: `${BUGUN}T10:00:00+03:00`, DELAY_MS: "0", AWQAT_TEST_HIZLI: "1",
      }),
    }).then((r) => ({ kod: 0, ...r }), (e) => ({ kod: e.code, stdout: e.stdout ?? "", stderr: e.stderr ?? "" }));
    // DateRange ucu gerçekten çağrılmış, doğrulama hatası yakalanmış ve eski yayın dosyası 1 bayt dahi değişmeden korunmuş olmalı
    assert.equal(drHit, 1, "DateRange ucu gerçekten çağrılmalı");
    assert.equal(await fs.readFile(vakitDosya, "utf8"), eskiVakit, "hatalı DateRange sonrası mevcut yayın dosyası korunmalı");
    assert.match(res.stdout + res.stderr, /başka bir yer|kimlik|doğrulama/i);
  });
});

// ============================================================================
// 3. ROACH-07 — GEÇERSİZ NAMAZ VAKTİ BİÇİMLERİNİN KABUL EDİLMESİ
// ============================================================================
test("ROACH-07: vakitDonustur ve DateRange/Monthly/Daily geçersiz saat biçimleri reddi + geçerli HH:MM / HH:MM:SS korunması", async (t) => {
  const baz = resmiGunSatir(BUGUN);
  // Geçerli değerler (HH:MM, HH:MM:00, sınır 00:00 ve 23:59)
  assert.equal(vakitDonustur({ ...baz, fajr: "05:00" }, SOZ).v[0], "05:00");
  assert.equal(vakitDonustur({ ...baz, fajr: "05:00:00" }, SOZ).v[0], "05:00");
  assert.equal(vakitDonustur({ ...baz, fajr: "00:00", isha: "23:59" }, SOZ).v[0], "00:00");
  assert.equal(vakitDonustur({ ...baz, fajr: "00:00", isha: "23:59:59" }, SOZ).v[5], "23:59");

  // Geçersiz saat biçimleri ve string olmayan tipler
  const bozuklar = [
    "05:00:99", "05:60", "24:00", "25:00", "05:001", "05:00abc", "05:00:00abc",
    "5:00", "05:0", "05:00:0", "", "   ", null, undefined, true, false, 500, { t: "05:00" }, ["05:00"],
  ];
  for (const b of bozuklar) {
    assert.throws(() => vakitDonustur({ ...baz, fajr: b }, SOZ), /geçersiz saat/, `fajr=${JSON.stringify(b)}`);
  }
  // Eksik vakit
  const eksik = { ...baz };
  delete eksik.asr;
  assert.throws(() => vakitDonustur(eksik, SOZ), /geçersiz saat/);

  // DateRange / Monthly / Daily çağrı yolları (ilk, orta, son gün bozuk)
  const sahteFetch = (veri) => async (u) => u.endsWith("/Auth/Login")
    ? { ok: true, status: 200, json: async () => ({ success: true, data: { accessToken: "AT" } }) }
    : { ok: true, status: 200, json: async () => ({ success: true, data: veri }) };
  for (const bozuk of ["05:00:99", "05:001", "05:00abc"]) {
    const iM = new AwqatIstemci({ sozlesme: { ...SOZ, baseUrl: "http://127.0.0.1:1" }, email: "a@b.invalid", sifre: "p", toplamIstekSiniri: 5, fetchFn: sahteFetch([resmiGunSatir(BUGUN, { fajr: bozuk })]), bekle: async () => {} });
    await assert.rejects(() => iM.aylik(9515), /geçersiz saat/, `Monthly ${bozuk}`);
    const iD = new AwqatIstemci({ sozlesme: { ...SOZ, baseUrl: "http://127.0.0.1:1" }, email: "a@b.invalid", sifre: "p", toplamIstekSiniri: 5, fetchFn: sahteFetch([resmiGunSatir(BUGUN, { fajr: bozuk })]), bekle: async () => {} });
    await assert.rejects(() => iD.gunlukVakit(9515), /geçersiz saat/, `Daily ${bozuk}`);
  }
  for (const idx of [0, 180, 364]) {
    const ham = Array.from({ length: 365 }, (_, i) => resmiGunSatir(gunEkle(BUGUN, i), i === idx ? { fajr: "05:00:99" } : {}));
    assert.throws(() => ham.map((x) => vakitDonustur(x, SOZ)), /geçersiz saat/, `DateRange idx=${idx}`);
  }

  // guncelle.mjs gerçek akışında bozuk saat mevcut geçerli yayın dosyasını ezmez
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "roach07-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const { out, tabloDosya, vakitDosya, eskiVakit: eski } = await kur81Il(dir, 9515, BUGUN);
  const bozuk365 = Array.from({ length: 365 }, (_, i) => resmiGunSatir(gunEkle(BUGUN, i), i === 364 ? { fajr: "05:001" } : {}));
  let drHit = 0;
  await loopbackIle(t, (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/Auth/Login") return res.end(JSON.stringify({ success: true, data: { accessToken: "AT" } }));
    if (req.url.startsWith("/api/Quota/My")) {
      return res.end(JSON.stringify({ success: true, data: { date: `${BUGUN}T10:00:00+03:00`, daily: [], monthly: [{ controllerName: "PrayerTime", resultName: "PrayerTimeDateRange", period: "Monthly", benefit: 10, totalUsed: 0, totalExceeded: 0, lines: [] }] } }));
    }
    if (req.url === "/api/PrayerTime/DateRange") { drHit++; return res.end(JSON.stringify({ success: true, data: bozuk365 })); }
    res.writeHead(404); res.end("{}");
  }, async (baseUrl) => {
    const res = await exec(process.execPath, ["scripts/guncelle.mjs"], {
      env: temizTestEnv({
        VERI_KAYNAGI: "resmi", RESMI_KAYNAK_ONAYI: "evet", RESMI_UC: "DateRange",
        RESMI_TOPLAM_ISTEK_SINIRI: "4", GUNLUK_ISTEK_TAVANI: "yok",
        AWQAT_BASE_URL: baseUrl, AWQAT_EMAIL: "a@b.invalid", AWQAT_PASSWORD: "p",
        OUT_DIR: out, ESLESME_TABLOSU: tabloDosya, TODAY: BUGUN,
        TEST_SIMDI: `${BUGUN}T10:00:00+03:00`, DELAY_MS: "0", AWQAT_TEST_HIZLI: "1",
      }),
    }).then((r) => ({ kod: 0, ...r }), (e) => ({ kod: e.code, stdout: e.stdout ?? "", stderr: e.stderr ?? "" }));
    assert.equal(drHit, 1, "DateRange ucu gerçekten çağrılmalı");
    assert.equal(await fs.readFile(vakitDosya, "utf8"), eski, "bozuk saat sonrası mevcut yayın dosyası korunmalı");
    assert.match(res.stdout + res.stderr, /geçersiz saat|doğrulama/i);
  });
});

// ============================================================================
// 4. ROACH-08 — TÜRKÇE VE ARAPÇA GÜNLÜK İÇERİĞİN KARIŞMASI
// ============================================================================
test("ROACH-08: Senaryo A/B/C — farklı Türkçe metinler, farklı/eksik/bozuk dayOfYear arası Arapça karışmaz", async (t) => {
  const AR_H = "إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ";
  const AR_D = "اللَّهُمَّ إِنِّى أَسْأَلُكَ عِلْمًا نَافِعًا";

  // Senaryo B — saf dogrulanmisArapcaCikar: farklı gün düz, iç içe, data alt nesnesi ve items[] tamamı reddedilir
  assert.equal(dogrulanmisArapcaCikar(null, "hadis", { dayOfYear: 355 }, { dayOfYear: 354, hadithArabic: AR_H }), null, "farklı gün düz alan");
  assert.equal(dogrulanmisArapcaCikar(null, "hadis", { dayOfYear: 355 }, { dayOfYear: 354, hadith: { arabic: AR_H } }), null, "farklı gün iç içe alan");
  assert.equal(dogrulanmisArapcaCikar(null, "hadis", { dayOfYear: 355 }, { data: { dayOfYear: 354, hadithArabic: AR_H } }), null, "farklı gün data alt nesnesi");
  assert.equal(dogrulanmisArapcaCikar(null, "hadis", { dayOfYear: 355 }, { dayOfYear: 354, items: [{ contentTypeCode: "hadis", title: AR_H }] }), null, "farklı gün items dizisi");
  // Eksik ve bozuk dayOfYear
  assert.equal(dogrulanmisArapcaCikar(null, "hadis", { dayOfYear: 355 }, { hadithArabic: AR_H }), null, "eksik dayOfYear düz");
  assert.equal(dogrulanmisArapcaCikar(null, "hadis", { dayOfYear: 355 }, { items: [{ contentTypeCode: "hadis", title: AR_H }] }), null, "eksik dayOfYear items");
  assert.equal(dogrulanmisArapcaCikar(null, "hadis", { dayOfYear: 355 }, { dayOfYear: "bozuk", hadithArabic: AR_H }), null, "bozuk dayOfYear");
  assert.equal(dogrulanmisArapcaCikar(null, "hadis", { dayOfYear: 355 }, { dayOfYear: 999, hadithArabic: AR_H }), null, "aralık dışı dayOfYear");
  // Aynı gün + doğrulanmış eşleşen kaynak/metin korunur; kanıtsız aynı gün reddedilir
  assert.equal(dogrulanmisArapcaCikar({ contentTypeCode: "hadis", title: "Sentetik hadis.", source: "(Buhârî, 1)" }, "hadis", { dayOfYear: 355 }, { dayOfYear: 355, hadithSource: "(Buhârî, 1)", hadithArabic: AR_H }), AR_H, "aynı gün + eşleşen kaynak düz");
  assert.equal(dogrulanmisArapcaCikar({ contentTypeCode: "dua", title: "Sentetik dua.", source: "(İbn Mâce)" }, "dua", { dayOfYear: 355 }, { data: { dayOfYear: 355, prayerSource: "(İbn Mâce)", prayerArabic: AR_D } }), AR_D, "aynı gün + eşleşen kaynak data");
  assert.equal(dogrulanmisArapcaCikar(null, "hadis", { dayOfYear: 355 }, { dayOfYear: 355, hadithArabic: AR_H }), null, "kanıtsız aynı gün düz RED");
  // Hadis ve dua alanları karışmaz
  assert.equal(dogrulanmisArapcaCikar(null, "hadis", { dayOfYear: 355 }, { dayOfYear: 355, prayerArabic: AR_D }), null, "dua alanı hadis olarak alınmaz");

  // Gerçek gunluk.mjs alt süreç akışı: Senaryo A (resmî TR != proxy TR) ve Senaryo C (resmî dayOfYear yok)
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "roach08-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  let senaryo = "A";
  await loopbackIle(t, (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/hutbe") return res.end(JSON.stringify([{ language: "tr", date: "2026-12-18", title: "Örnek Sentetik Hutbe" }]));
    if (req.url === "/Auth/Login") return res.end(JSON.stringify({ success: true, data: { accessToken: "AT" } }));
    if (req.url.startsWith("/api/Quota/My")) {
      return res.end(JSON.stringify({ success: true, data: { date: `${BUGUN}T10:00:00+03:00`, daily: [{ controllerName: "DailyContent", resultName: "Get", period: "Daily", benefit: 10, totalUsed: 0, totalExceeded: 0, lines: [] }], weekly: [], monthly: [], yearly: [] } }));
    }
    if (req.url === "/daily") {
      return res.end(JSON.stringify({
        dayOfYear: 356,
        items: [
          { contentTypeCode: "ayet", title: "Sentetik proxy ayet metni bir numaralı örnek.", source: "(Bakara, 2/255)" },
          { contentTypeCode: "hadis", title: "Sentetik proxy hadis metni bir numaralı örnek.", source: "Proxy Hadis", arabicText: AR_H },
          { contentTypeCode: "dua", title: "Sentetik proxy dua metni bir numaralı örnek.", source: "Proxy Dua", arabicText: AR_D },
        ],
      }));
    }
    if (req.url === "/daily-ar") {
      return res.end(JSON.stringify({
        dayOfYear: 356,
        items: [
          { contentTypeCode: "hadis", title: AR_H },
          { contentTypeCode: "dua", title: AR_D },
        ],
      }));
    }
    if (req.url === "/api/DailyContent") {
      if (senaryo === "A") {
        // Resmî Türkçe farklı, Arapça alanı yok → proxy'nin Arapçası resmî Türkçeye eklenmemeli!
        return res.end(JSON.stringify({
          success: true,
          data: {
            dayOfYear: 356,
            verse: "Sentetik resmî ayet metni tamamen farklı içerik.",
            verseSource: "(İhlâs, 112/1)",
            hadith: "Sentetik resmî hadis metni tamamen farklı içerik.",
            hadithSource: "Resmî Hadis",
            pray: "Sentetik resmî dua metni tamamen farklı içerik.",
            praySource: "Resmî Dua",
          },
        }));
      }
      if (senaryo === "C") {
        // Resmî yanıtta dayOfYear eksik → proxy Türkçeye gün bilgisi olmayan resmî Arapça eklenmemeli!
        return res.end(JSON.stringify({
          success: true,
          data: {
            hadithArabic: AR_H,
            prayerArabic: AR_D,
          },
        }));
      }
      if (senaryo === "AYNI") {
        // Aynı gün + aynı Türkçe içerik → Arapça eşleşmesi korunur
        return res.end(JSON.stringify({
          success: true,
          data: {
            dayOfYear: 356,
            verse: "Sentetik proxy ayet metni bir numaralı örnek.",
            verseSource: "(Bakara, 2/255)",
            hadith: "Sentetik proxy hadis metni bir numaralı örnek.",
            hadithSource: "Proxy Hadis",
            hadithArabic: AR_H,
            pray: "Sentetik proxy dua metni bir numaralı örnek.",
            praySource: "Proxy Dua",
            prayerArabic: AR_D,
          },
        }));
      }
    }
    res.writeHead(404); res.end("{}");
  }, async (base) => {
    const run = async (alt, ek = {}) => {
      const outDir = path.join(dir, alt);
      await exec(process.execPath, ["scripts/gunluk.mjs"], {
        env: temizTestEnv({
          OUT_DIR: outDir, TODAY: BUGUN, TEST_SIMDI: `${BUGUN}T10:00:00+03:00`,
          GUNLUK_URL: `${base}/daily`, GUNLUK_AR_URL: `${base}/daily-ar`,
          HUTBE_TEST_MODE: "1", HUTBE_URL: `${base}/hutbe`,
          AWQAT_BASE_URL: base, AWQAT_EMAIL: "a@b.invalid", AWQAT_PASSWORD: "p",
          RESMI_TOPLAM_ISTEK_SINIRI: "3", GUNLUK_ISTEK_TAVANI: "yok",
          RETRY_BASE_MS: "1", REQUEST_TIMEOUT_MS: "2000",
          ...ek,
        }),
      });
      return JSON.parse(await fs.readFile(path.join(outDir, "gunluk.json"), "utf8")).gunler[0];
    };

    senaryo = "A";
    const gA = await run("senA");
    assert.match(gA.hadis.m, /Sentetik resmî hadis/);
    assert.equal("ar" in gA.hadis, false, "Senaryo A: farklı proxy Arapçası resmî Türkçeye taşınmamalı");
    assert.equal("ar" in gA.dua, false, "Senaryo A: farklı proxy dua Arapçası taşınmamalı");

    senaryo = "C";
    const gC = await run("senC", { GUNLUK_AR_URL: "" });
    // Proxy Türkçe geçerli; ancak proxy öğesinde arabicText olmamalı ki resmiYanit'i izole ölçelim — ayrı kontrol:
    assert.match(gC.hadis.m, /Sentetik proxy hadis/);

    senaryo = "AYNI";
    const gAyni = await run("senAyni", { GUNLUK_AR_URL: "" });
    assert.equal(gAyni.hadis.ar, AR_H);
    assert.equal(gAyni.dua.ar, AR_D);
  });

  // Senaryo C izole kanıtı: proxy öğelerinde Arapça yok, resmî DailyContent'te dayOfYear yok ama hadithArabic var → ar eklenmemeli!
  await loopbackIle(t, (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/hutbe") return res.end(JSON.stringify([{ language: "tr", date: "2026-12-18", title: "Örnek Sentetik Hutbe" }]));
    if (req.url === "/Auth/Login") return res.end(JSON.stringify({ success: true, data: { accessToken: "AT" } }));
    if (req.url.startsWith("/api/Quota/My")) {
      return res.end(JSON.stringify({ success: true, data: { date: `${BUGUN}T10:00:00+03:00`, daily: [{ controllerName: "DailyContent", resultName: "Get", period: "Daily", benefit: 10, totalUsed: 0, totalExceeded: 0, lines: [] }], weekly: [], monthly: [], yearly: [] } }));
    }
    if (req.url === "/daily") {
      return res.end(JSON.stringify({
        dayOfYear: 356,
        items: [
          { contentTypeCode: "ayet", title: "Sentetik proxy ayet metni gün doğrulamalı.", source: "Ayet" },
          { contentTypeCode: "hadis", title: "Sentetik proxy hadis metni gün doğrulamalı.", source: "Hadis" },
          { contentTypeCode: "dua", title: "Sentetik proxy dua metni gün doğrulamalı.", source: "Dua" },
        ],
      }));
    }
    if (req.url === "/api/DailyContent") {
      return res.end(JSON.stringify({ success: true, data: { hadithArabic: AR_H, prayerArabic: AR_D } }));
    }
    res.writeHead(404); res.end("{}");
  }, async (base) => {
    const outDir = path.join(dir, "senC-izole");
    await exec(process.execPath, ["scripts/gunluk.mjs"], {
      env: temizTestEnv({
        OUT_DIR: outDir, TODAY: BUGUN, TEST_SIMDI: `${BUGUN}T10:00:00+03:00`,
        GUNLUK_URL: `${base}/daily`, HUTBE_TEST_MODE: "1", HUTBE_URL: `${base}/hutbe`,
        AWQAT_BASE_URL: base, AWQAT_EMAIL: "a@b.invalid", AWQAT_PASSWORD: "p",
        RESMI_TOPLAM_ISTEK_SINIRI: "3", GUNLUK_ISTEK_TAVANI: "yok",
        RETRY_BASE_MS: "1", REQUEST_TIMEOUT_MS: "2000",
      }),
    });
    const kayit = JSON.parse(await fs.readFile(path.join(outDir, "gunluk.json"), "utf8")).gunler[0];
    assert.equal(kayit.hadis.m, "Sentetik proxy hadis metni gün doğrulamalı.");
    assert.equal("ar" in kayit.hadis, false, "Senaryo C: dayOfYear olmayan resmî Arapça proxy Türkçeye eklenmemeli");
    assert.equal("ar" in kayit.dua, false, "Senaryo C: dayOfYear olmayan resmî dua Arapçası eklenmemeli");
  });
});

// ============================================================================
// 5. ROACH-09 — BOZUK GÜNLÜK İÇERİĞİN GEÇERLİ METİN OLARAK KABULÜ
// ============================================================================
test("ROACH-09: string olmayan alanlar, [object Object], non-array proxy items, arşiv koruması ve kaynak düşüşü", async (t) => {
  // Saf metinBicimle reddi
  for (const kotu of [{}, { a: 1 }, ["metin uzun dizi"], 123456789012, true, false, null, undefined, "", "   ", "[object Object]", "Örnek [object Object] metni"]) {
    assert.throws(() => metinBicimle(kotu, "hadis"), /string değil|bozuk|boş|eksik/, `metinBicimle(${JSON.stringify(kotu)})`);
  }
  assert.equal(metinBicimle("Geçerli sentetik günlük metin örneği.", "hadis"), "Geçerli sentetik günlük metin örneği.");

  // gecerliGunKaydi ve gunlukBirlestir: [object Object] veya string olmayan parça geçerli sayılmaz
  const bozukKayit = {
    t: BUGUN,
    g: 356,
    ayet: { m: "Geçerli sentetik ayet metni örneği.", k: "K" },
    hadis: { m: "[object Object]", k: "K" },
    dua: { m: "Geçerli sentetik dua metni örneği.", k: "K" },
  };
  assert.equal(gecerliGunKaydi([bozukKayit], BUGUN), null, "[object Object] geçerli kayıt sayılmamalı");
  assert.equal(gecerliGunKaydi([{ ...bozukKayit, hadis: { m: "Geçerli sentetik hadis metni örneği.", k: "[object Object]" } }], BUGUN), null);
  assert.throws(() => gunlukBirlestir([], bozukKayit), /bozuk|geçersiz/);
  assert.throws(() => gunlukBirlestir([], { ...bozukKayit, hadis: { m: {}, k: "K" } }), /bozuk|geçersiz|string/);
  assert.throws(() => gunlukBirlestir([], { ...bozukKayit, hadis: { m: "Geçerli sentetik hadis metni örneği.", k: {} } }), /bozuk|geçersiz|string/);

  // Uçtan uca gunluk.mjs: (1) bozuk proxy items + geçerli resmî DailyContent -> resmî çalışır; (2) bozuk resmî + geçerli proxy -> proxy çalışır; (3) ikisi de bozuk -> eski arşiv korunur
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "roach09-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  let mod = "proxy-items-obj";
  const eskiGun = {
    t: "2026-12-21", g: 355,
    ayet: { m: "Önceki gün geçerli sentetik ayet metni.", k: "K" },
    hadis: { m: "Önceki gün geçerli sentetik hadis metni.", k: "K" },
    dua: { m: "Önceki gün geçerli sentetik dua metni.", k: "K" },
  };

  await loopbackIle(t, (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/hutbe") return res.end(JSON.stringify([{ language: "tr", date: "2026-12-18", title: "Sentetik Hutbe" }]));
    if (req.url === "/Auth/Login") return res.end(JSON.stringify({ success: true, data: { accessToken: "AT" } }));
    if (req.url.startsWith("/api/Quota/My")) {
      return res.end(JSON.stringify({ success: true, data: { date: `${BUGUN}T10:00:00+03:00`, daily: [{ controllerName: "DailyContent", resultName: "Get", period: "Daily", benefit: 10, totalUsed: 0, totalExceeded: 0, lines: [] }], weekly: [], monthly: [], yearly: [] } }));
    }
    if (req.url === "/daily") {
      if (mod === "proxy-items-obj") return res.end(JSON.stringify({ dayOfYear: 356, items: { notAnArray: true } }));
      if (mod === "ikisi-bozuk") return res.end(JSON.stringify({ dayOfYear: 356, items: null }));
      return res.end(JSON.stringify({
        dayOfYear: 356,
        items: [
          { contentTypeCode: "ayet", title: "Geçerli sentetik proxy ayet metni.", source: "A" },
          { contentTypeCode: "hadis", title: "Geçerli sentetik proxy hadis metni.", source: "H" },
          { contentTypeCode: "dua", title: "Geçerli sentetik proxy dua metni.", source: "D" },
        ],
      }));
    }
    if (req.url === "/api/DailyContent") {
      if (mod === "proxy-items-obj") {
        return res.end(JSON.stringify({
          success: true,
          data: {
            dayOfYear: 356,
            verse: "Geçerli sentetik resmî ayet metni.", verseSource: "RA",
            hadith: "Geçerli sentetik resmî hadis metni.", hadithSource: "RH",
            pray: "Geçerli sentetik resmî dua metni.", praySource: "RD",
          },
        }));
      }
      // bozuk resmî (nesne hadith)
      return res.end(JSON.stringify({
        success: true,
        data: {
          dayOfYear: 356,
          verse: "Geçerli sentetik resmî ayet metni.", verseSource: "RA",
          hadith: { bozuk: true }, hadithSource: { bozuk: 1 },
          pray: "Geçerli sentetik resmî dua metni.", praySource: "RD",
        },
      }));
    }
    res.writeHead(404); res.end("{}");
  }, async (base) => {
    const run = async (alt, m) => {
      mod = m;
      const outDir = path.join(dir, alt);
      await fs.mkdir(outDir, { recursive: true });
      const dosya = path.join(outDir, "gunluk.json");
      await fs.writeFile(dosya, JSON.stringify({ guncelleme: "2026-12-21T05:00:00Z", gunler: [eskiGun] }));
      const r = await exec(process.execPath, ["scripts/gunluk.mjs"], {
        env: temizTestEnv({
          OUT_DIR: outDir, TODAY: BUGUN, TEST_SIMDI: `${BUGUN}T10:00:00+03:00`,
          GUNLUK_URL: `${base}/daily`, HUTBE_TEST_MODE: "1", HUTBE_URL: `${base}/hutbe`,
          AWQAT_BASE_URL: base, AWQAT_EMAIL: "a@b.invalid", AWQAT_PASSWORD: "p",
          RESMI_TOPLAM_ISTEK_SINIRI: "3", GUNLUK_ISTEK_TAVANI: "yok",
          RETRY_BASE_MS: "1", REQUEST_TIMEOUT_MS: "2000",
        }),
      }).then((o) => ({ kod: 0, ...o }), (e) => ({ kod: e.code, stdout: e.stdout ?? "", stderr: e.stderr ?? "" }));
      return { ...r, dosya, icerik: JSON.parse(await fs.readFile(dosya, "utf8")) };
    };

    const r1 = await run("m1", "proxy-items-obj");
    assert.equal(r1.kod, 0, `proxy items nesne iken resmî içerik üretilebilmeli: ${r1.stderr}`);
    assert.equal(r1.icerik.gunler.at(-1).t, BUGUN);
    assert.equal(r1.icerik.gunler.at(-1).hadis.m, "Geçerli sentetik resmî hadis metni.");

    const r2 = await run("m2", "resmi-bozuk");
    assert.equal(r2.kod, 0, `resmî hadis nesne iken geçerli proxy kullanılmalı: ${r2.stderr}`);
    assert.equal(r2.icerik.gunler.at(-1).hadis.m, "Geçerli sentetik proxy hadis metni.");

    const r3 = await run("m3", "ikisi-bozuk");
    assert.notEqual(r3.kod, 0, "her iki kaynak da bozuksa hata kodu dönmeli");
    assert.deepEqual(r3.icerik.gunler, [eskiGun], "mevcut geçerli arşiv korunmalı");
  });
});

// ============================================================================
// 6. ROACH-02-EK — HİZMETE UYGUN PARAMETRE TÜRÜ DOĞRULAMASI
// ============================================================================
test("ROACH-02-EK: hizmet sözleşmesine uygun parametre adı doğrulaması (DateRange/Monthly/Daily/States/Cities/CityDetail) + genel kanonikKimlik korunması", () => {
  // Genel kanonikKimlik geçerli tüm ID öneklerini kabul etmeye devam eder
  assert.equal(K.kanonikKimlik("cityId:09515"), "9515");
  assert.equal(K.kanonikKimlik("stateId:0539"), "539");
  assert.equal(K.kanonikKimlik("countryId:0002"), "2");
  assert.equal(K.kanonikKimlik("placeId:09515"), "9515");

  // Hizmet bazlı katı parametre türü doğrulaması
  const matris = [
    [DR, "cityId", ["countryId", "stateId", "placeId"]],
    [ML, "cityId", ["countryId", "stateId", "placeId"]],
    [DL, "cityId", ["countryId", "stateId", "placeId"]],
    ["Place/CityDetail", "cityId", ["countryId", "stateId", "placeId"]],
    ["Place/States", "countryId", ["cityId", "stateId", "placeId"]],
    ["Place/Cities", "stateId", ["cityId", "countryId", "placeId"]],
  ];
  for (const [hizmet, dogruAd, yanlisAdlar] of matris) {
    assert.equal(K.kanonikParametre(hizmet, 9515), "9515", `${hizmet} sayı`);
    assert.equal(K.kanonikParametre(hizmet, "9515"), "9515", `${hizmet} metin`);
    assert.equal(K.kanonikParametre(hizmet, "09515"), "9515", `${hizmet} sıfır dolgulu`);
    assert.equal(K.kanonikParametre(hizmet, `${dogruAd}:09515`), "9515", `${hizmet} doğru ad`);
    assert.equal(K.kanonikParametre(hizmet, ""), null, `${hizmet} eksik`);
    assert.equal(K.kanonikParametre(hizmet, "bilinmeyen:9515"), null, `${hizmet} geçersiz ad`);
    for (const yanlis of yanlisAdlar) {
      assert.equal(K.kanonikParametre(hizmet, `${yanlis}:9515`), null, `${hizmet} için ${yanlis} RED`);
    }
  }
  // Parametresiz hizmetler korunur
  assert.equal(K.kanonikParametre("DailyContent", ""), "");
  assert.equal(K.kanonikParametre("Place/Countries", ""), "");
  assert.equal(K.kanonikParametre("DailyContent", "cityId:9515"), null);

  // Quota/My satırında hizmetle uyumsuz parametre adı → kotaOku fail-closed null
  const kotaYanlisAd = {
    date: `${BUGUN}T10:00:00+03:00`,
    daily: [],
    monthly: [{
      controllerName: "PrayerTime", resultName: "PrayerTimeDateRange", period: "Monthly", benefit: 10, totalUsed: 1, totalExceeded: 0,
      lines: [{ parameter: "countryId:9515", used: 1, remainingUse: 9, exceededCount: 0 }],
    }],
  };
  assert.equal(K.kotaOku(kotaYanlisAd), null, "DateRange satırında countryId:9515 fail-closed red");
  const kotaPlaceId = {
    date: `${BUGUN}T10:00:00+03:00`,
    daily: [],
    monthly: [{
      controllerName: "PrayerTime", resultName: "PrayerTimeDateRange", period: "Monthly", benefit: 10, totalUsed: 1, totalExceeded: 0,
      lines: [{ parameter: "placeId:9515", used: 1, remainingUse: 9, exceededCount: 0 }],
    }],
  };
  assert.equal(K.kotaOku(kotaPlaceId), null, "DateRange satırında placeId:9515 fail-closed red");

  // hizmetParametre gövdede yanlış parametre adını reddeder
  assert.equal(K.hizmetParametre('POST /api/PrayerTime/DateRange {"countryId":9515}'), null);
  assert.deepEqual(K.hizmetParametre('POST /api/PrayerTime/DateRange {"cityId":9515}'), { hizmet: DR, parametre: "9515" });
  // Aynı sayısal değer (2) farklı hizmetlerde farklı anahtar üretir
  assert.notEqual(
    K.ciftAnahtari("Place/States", K.kanonikParametre("Place/States", "countryId:2")),
    K.ciftAnahtari(DR, K.kanonikParametre(DR, "cityId:2"))
  );
});

// ============================================================================
// 7. ROACH-01-EK — TEST ZAMANI İLE GERÇEK ÜRETİM ZAMANININ İZOLASYONU
// ============================================================================
test("ROACH-01-EK: üretim ortamında TODAY/TEST_SIMDI/TEST_SAAT_DOSYASI etkisiz, izole test ortamında deterministik saat korunur", async (t) => {
  const gercekGun = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
  const dun = gunEkle(gercekGun, -1);
  const yarin = gunEkle(gercekGun, 1);

  // 1) Üretim ortamı (AWQAT_BASE_URL yok veya https://awqatsalah.diyanet.gov.tr): TODAY ve TEST_SIMDI tamamen yok sayılır!
  for (const uretimEnv of [
    { TODAY: dun },
    { TODAY: yarin },
    { TODAY: dun, AWQAT_BASE_URL: "https://awqatsalah.diyanet.gov.tr" },
    { TEST_SIMDI: `${dun}T10:00:00+03:00` },
    { TEST_SIMDI: `${dun}T10:00:00+03:00`, AWQAT_BASE_URL: "https://awqatsalah.diyanet.gov.tr" },
    { TODAY: "2026-02-31" },
  ]) {
    const s = K.calismaSaati(uretimEnv);
    const sGun = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date(s()));
    assert.equal(sGun, gercekGun, `üretim env=${JSON.stringify(uretimEnv)} gerçek günü değiştirmemeli`);
    // Dünkü kota cevabı üretim ortamında TODAY=dün verilse dahi RED olmalı!
    const kotaDun = {
      date: `${dun}T10:00:00+03:00`,
      daily: [],
      monthly: [{ controllerName: "PrayerTime", resultName: "PrayerTimeDateRange", period: "Monthly", benefit: 10, totalUsed: 0, totalExceeded: 0, lines: [] }],
    };
    const d = K.hizmetDurumu(kotaDun, {
      hizmet: DR,
      kotaDefteri: { gun: gercekGun, sayac: { gun: {}, ay: {}, yil: {} } },
      kural: KURAL,
      bugun: K.calismaGunu(uretimEnv, s),
      simdi: s(),
    });
    assert.equal(d.izin, false, `dünkü kota üretimde ${JSON.stringify(uretimEnv)} ile izin vermemeli`);
  }

  // 2) İzole test ortamında (loopback AWQAT_BASE_URL + test koşucusu): kontrollü TODAY ve TEST_SIMDI deterministik çalışır
  const izoleEnvToday = { TODAY: dun, AWQAT_BASE_URL: "http://127.0.0.1:45555" };
  const sTestToday = K.calismaSaati(izoleEnvToday);
  assert.equal(K.calismaGunu(izoleEnvToday, sTestToday), dun);

  const izoleEnvSimdi = { TEST_SIMDI: "2026-12-21T23:59:58+03:00", AWQAT_BASE_URL: "http://127.0.0.1:45555" };
  const sTestSimdi = K.calismaSaati(izoleEnvSimdi);
  assert.equal(K.calismaGunu(izoleEnvSimdi, sTestSimdi), "2026-12-21");

  // 3) Gece yarısı geçişi, dönem bitişi ve yeniden deneme öncesi taze saat kontrolü korunuyor
  const kotaBitis = {
    date: "2026-12-22T10:00:00+03:00",
    daily: [],
    monthly: [{
      controllerName: "PrayerTime", resultName: "PrayerTimeDateRange", period: "Monthly",
      benefit: 10, totalUsed: 0, totalExceeded: 0,
      periodStart: "2026-12-22T00:00:00", periodEnd: "2026-12-22T10:00:01",
      lines: [],
    }],
  };
  let an = Date.parse("2026-12-22T10:00:00+03:00");
  const dur = K.hizmetDurumu(kotaBitis, { hizmet: DR, kotaDefteri: { gun: BUGUN, sayac: { gun: {}, ay: {}, yil: {} } }, kural: KURAL, bugun: BUGUN, simdi: () => an });
  assert.equal(dur.izin, true);
  assert.equal(K.kotaZamanKontrol(dur, Date.parse("2026-12-22T10:00:01+03:00")).gecerli, true, "tam dönem bitiş anı");
  assert.equal(K.kotaZamanKontrol(dur, Date.parse("2026-12-22T10:00:02+03:00")).gecerli, false, "dönem bitişi sonrası");
  assert.equal(K.kotaZamanKontrol(dur, Date.parse("2026-12-23T00:00:01+03:00")).gecerli, false, "gece yarısı geçişi");

  // 4) ag-koruma.mjs ve NODE_TEST_CONTEXT olmadan gerçek üretim süreci simülasyonu (0 ağ, saf modül importu)
  const cleanEnv = { ...process.env, TODAY: dun, TEST_SIMDI: `${dun}T10:00:00+03:00`, AWQAT_BASE_URL: "http://127.0.0.1:45555" };
  delete cleanEnv.NODE_TEST_CONTEXT;
  delete cleanEnv.NODE_OPTIONS;
  const { stdout } = await exec(
    process.execPath,
    ["--input-type=module", "-e", 'import * as K from "./scripts/resmi/kota.mjs"; const s = K.calismaSaati(process.env); console.log(JSON.stringify({ izole: K.izoleTestOrtamiMi(process.env), gun: K.calismaGunu(process.env, s) }));'],
    { env: cleanEnv }
  );
  const prodCheck = JSON.parse(stdout.trim());
  assert.equal(prodCheck.izole, false, "test bağlamı olmayan süreçte loopback URL bile izole test sayılmamalı");
  assert.equal(prodCheck.gun, gercekGun, "test bağlamı olmayan süreçte gerçek İstanbul günü kullanılmalı");
});

// ============================================================================
// 8. ROACH-08-A & ROACH-08-B — AYNI GÜNDE FARKLI İÇERİK / EKSİK TÜRKÇE KARŞILIK
// ============================================================================
test("ROACH-08-A/B: aynı gün farklı Türkçe/kaynak, eksik Türkçe karşılık, pozitif eşleşmeler (A01–A06, B01–B10, D01–D06)", async (t) => {
  const AR_A = "وَمِنْ آيَاتِهِ خَلْقُ السَّمٰوَاتِ وَالْأَرْضِ";
  const AR_H = "إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ";
  const AR_D = "اللَّهُمَّ إِنِّى أَسْأَلُكَ عِلْمًا نَافِعًا";

  // A01: Aynı doğrulanmış resmî kayıtta Türkçe + Arapça (tek kaynak, ekArapcaYanit=null)
  assert.equal(
    dogrulanmisArapcaCikar(null, "hadis", { data: { dayOfYear: 355, hadith: "Sentetik hadis metni.", hadithSource: "(Buhârî, İman, 1)", hadithArabic: AR_H } }, null),
    AR_H,
    "A01: aynı doğrulanmış resmî kayıtta Arapça korunur"
  );
  // A02: Aynı gün ve eşleşen Türkçe içerik
  assert.equal(
    dogrulanmisArapcaCikar(
      { contentTypeCode: "hadis", title: "Sentetik hadis metni.", source: "(Buhârî, İman, 1)" },
      "hadis",
      { dayOfYear: 355 },
      { dayOfYear: 355, hadith: "“Sentetik hadis metni.”", hadithSource: "(Buhârî, İman, 1)", hadithArabic: AR_H }
    ),
    AR_H,
    "A02: aynı gün + eşleşen Türkçe metin"
  );
  // A03: Aynı gün ve eşleşen kaynak / ayet referansı (Türkçe metin ek yanıtta olmasa dahi doğrulanmış referansla)
  assert.equal(
    dogrulanmisArapcaCikar(
      { contentTypeCode: "hadis", title: "Sentetik hadis metni.", source: "(Buhârî, İman, 1)" },
      "hadis",
      { dayOfYear: 355 },
      { dayOfYear: 355, hadithSource: "(Buhârî, İman, 1)", hadithArabic: AR_H }
    ),
    AR_H,
    "A03: aynı gün + eşleşen hadis kaynağı"
  );
  assert.equal(
    dogrulanmisArapcaCikar(
      { contentTypeCode: "ayet", title: "Sentetik ayet metni.", source: "(Şu'arâ, 42/29)" },
      "ayet",
      { dayOfYear: 355 },
      { dayOfYear: 355, verseSource: "(Şuarâ Suresi, 42/29)", verseArabic: AR_A }
    ),
    AR_A,
    "A03: aynı gün + eşleşen sure/ayet referansı"
  );

  // B01: Aynı gün, farklı Türkçe metin → RED
  assert.equal(
    dogrulanmisArapcaCikar(
      { contentTypeCode: "hadis", title: "Sentetik proxy hadis metni bir.", source: "(Buhârî, İman, 1)" },
      "hadis",
      { dayOfYear: 355 },
      { dayOfYear: 355, hadith: "Farklı sentetik hadis metni iki.", hadithSource: "(Buhârî, İman, 1)", hadithArabic: AR_H }
    ),
    null,
    "B01: aynı gün farklı Türkçe metin RED"
  );
  // B02/B03: Aynı gün, farklı kaynak / hadis referansı → RED
  assert.equal(
    dogrulanmisArapcaCikar(
      { contentTypeCode: "hadis", title: "Sentetik proxy hadis metni.", source: "(Buhârî, İman, 1)" },
      "hadis",
      { dayOfYear: 355 },
      { dayOfYear: 355, hadith: "Sentetik proxy hadis metni.", hadithSource: "(Müslim, Zühd, 99)", hadithArabic: AR_H }
    ),
    null,
    "B02/B03: aynı gün farklı hadis referansı RED"
  );
  // B04: Aynı gün, farklı sure ve ayet → RED
  assert.equal(
    dogrulanmisArapcaCikar(
      { contentTypeCode: "ayet", title: "Sentetik ayet metni.", source: "(Bakara, 2/255)" },
      "ayet",
      { dayOfYear: 355 },
      { dayOfYear: 355, verseSource: "(Bakara, 2/256)", verseArabic: AR_A }
    ),
    null,
    "B04: aynı gün farklı sure/ayet RED"
  );
  // B05: Türkçe karşılığı eksik VE kaynak çelişkili → RED
  assert.equal(
    dogrulanmisArapcaCikar(
      { contentTypeCode: "hadis", title: "Sentetik proxy hadis metni.", source: "(Buhârî, İman, 1)" },
      "hadis",
      { dayOfYear: 355 },
      { dayOfYear: 355, hadithSource: "(Tirmizî, Birr, 15)", hadithArabic: AR_H }
    ),
    null,
    "B05: Türkçe karşılığı eksik ve kaynak çelişkili RED"
  );
  // B06: Türkçe karşılığı eksik VE eşleşme kanıtı yok (yalnız dayOfYear) → RED
  assert.equal(
    dogrulanmisArapcaCikar(
      { contentTypeCode: "hadis", title: "Sentetik proxy hadis metni.", source: "(Buhârî, İman, 1)" },
      "hadis",
      { dayOfYear: 355 },
      { dayOfYear: 355, hadithArabic: AR_H }
    ),
    null,
    "B06: yalnız dayOfYear eşleşme kanıtı değildir (düz alan)"
  );
  assert.equal(
    dogrulanmisArapcaCikar(
      { contentTypeCode: "hadis", title: "Sentetik proxy hadis metni.", source: "" },
      "hadis",
      { dayOfYear: 355 },
      { dayOfYear: 355, hadithSource: "", hadithArabic: AR_H }
    ),
    null,
    "B06: iki tarafta da boş kaynak eşleşme kanıtı sayılmaz"
  );
  // B07: Aynı gün farklı içerik türü (hadis isteminde dua alanı veya items[dua]) → RED
  assert.equal(
    dogrulanmisArapcaCikar(
      { contentTypeCode: "hadis", title: "Sentetik hadis metni.", source: "(Buhârî, İman, 1)" },
      "hadis",
      { dayOfYear: 355 },
      { dayOfYear: 355, prayerSource: "(Buhârî, İman, 1)", prayerArabic: AR_D, items: [{ contentTypeCode: "dua", title: AR_D, source: "(Buhârî, İman, 1)" }] }
    ),
    null,
    "B07: farklı içerik türü RED"
  );
  // B10: Çelişkili ayrı Arapça yanıtının iç içe ve items[] alanları → RED
  assert.equal(
    dogrulanmisArapcaCikar(
      { contentTypeCode: "hadis", title: "Sentetik proxy hadis metni.", source: "(Buhârî, İman, 1)" },
      "hadis",
      { dayOfYear: 355 },
      { dayOfYear: 355, hadith: { text: "Farklı Türkçe.", arabic: AR_H }, hadithSource: "(Müslim, 5)" }
    ),
    null,
    "B10: çelişkili iç içe alan RED"
  );
  assert.equal(
    dogrulanmisArapcaCikar(
      { contentTypeCode: "hadis", title: "Sentetik proxy hadis metni.", source: "(Buhârî, İman, 1)" },
      "hadis",
      { dayOfYear: 355 },
      { dayOfYear: 355, items: [{ contentTypeCode: "hadis", title: AR_H, source: "(Müslim, 5)" }] }
    ),
    null,
    "B10: çelişkili items[] RED"
  );

  // Gerçek gunluk.mjs uçtan uca: B08, B09, A04, A05, A06, D01–D06
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "roach08ab-e2e-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  let mod = "b08-kismi";
  await loopbackIle(t, (req, res) => {
    const u = new URL(req.url, "http://127.0.0.1");
    res.setHeader("Content-Type", "application/json");
    if (u.pathname === "/hutbe") return res.end(JSON.stringify([{ language: "tr", date: "2026-12-18", title: "Sentetik Hutbe" }]));
    if (u.pathname === "/Auth/Login") return res.end(JSON.stringify({ success: true, data: { accessToken: "AT" } }));
    if (u.pathname.startsWith("/api/Quota/My")) {
      return res.end(JSON.stringify({ success: true, data: { date: "2026-12-21T10:00:00+03:00", daily: [{ controllerName: "DailyContent", resultName: "Get", period: "Daily", benefit: 10, totalUsed: 0, totalExceeded: 0, lines: [] }], weekly: [], monthly: [], yearly: [] } }));
    }
    if (u.pathname === "/mushaf/qurandm/GetAyahs") {
      return res.end(JSON.stringify({ data: [{ ayahNumber: 29, arabicText: AR_A }] }));
    }
    if (u.pathname === "/daily") {
      return res.end(JSON.stringify({
        dayOfYear: 355,
        items: [
          { contentTypeCode: "ayet", title: "Proxy sentetik ayet metni geçerli uzunlukta.", source: "(Şu'arâ, 42/29)" },
          { contentTypeCode: "hadis", title: "Proxy sentetik hadis metni geçerli uzunlukta.", source: "(Buhârî, İman, 1)" },
          { contentTypeCode: "dua", title: "Proxy sentetik dua metni geçerli uzunlukta.", source: "(İbn Mâce, Dua, 1)" },
        ],
      }));
    }
    if (u.pathname === "/daily-ar") {
      return res.end(JSON.stringify({
        dayOfYear: 355,
        items: [
          { contentTypeCode: "hadis", title: AR_H, source: "(Müslim, Farklı, 99)" },
          { contentTypeCode: "dua", title: AR_D, source: "(İbn Mâce, Dua, 1)" },
        ],
      }));
    }
    if (u.pathname === "/api/DailyContent") {
      if (mod === "b08-kismi") {
        // B08 + D02: Resmî yanıtta Türkçe eksik; hadis kaynağı çelişkili (RED), dua kaynağı eşleşiyor (KABUL), ayet Kuran servisinden (A04)
        return res.end(JSON.stringify({
          success: true,
          data: {
            dayOfYear: 355,
            hadithSource: "(Müslim, Çelişkili, 99)",
            hadithArabic: AR_H,
            prayerSource: "(İbn Mâce, Dua, 1)",
            prayerArabic: AR_D,
          },
        }));
      }
      if (mod === "b08-kanitsiz") {
        // B06/B08: Türkçe eksik + hiçbir kaynak/kimlik eşleşmesi yok → Arapça eklenmez, Türkçe korunur (A05/D04)
        return res.end(JSON.stringify({
          success: true,
          data: { dayOfYear: 355, hadithArabic: AR_H, prayerArabic: AR_D },
        }));
      }
      if (mod === "b09-resmi-tr") {
        // B09: Resmî Türkçe geçerli + kaynak farklı; proxy Arapçası taşınmaz, yalnız resmî kayıt korunur
        return res.end(JSON.stringify({
          success: true,
          data: {
            dayOfYear: 355,
            verse: "Resmî sentetik ayet metni geçerli uzunlukta.",
            verseSource: "(İhlâs, 112/1)",
            hadith: "Resmî sentetik hadis metni geçerli uzunlukta.",
            hadithSource: "(Tirmizî, Zühd, 7)",
            pray: "Resmî sentetik dua metni geçerli uzunlukta.",
            praySource: "(Ebû Dâvûd, 10)",
          },
        }));
      }
    }
    res.writeHead(404); res.end("{}");
  }, async (base) => {
    const calistir = async (alt, m, ek = {}) => {
      mod = m;
      const outDir = path.join(dir, alt);
      await exec(process.execPath, ["scripts/gunluk.mjs"], {
        env: temizTestEnv({
          OUT_DIR: outDir, TODAY: "2026-12-21", TEST_SIMDI: "2026-12-21T10:00:00+03:00",
          GUNLUK_URL: `${base}/daily`, HUTBE_TEST_MODE: "1", HUTBE_URL: `${base}/hutbe`,
          AWQAT_BASE_URL: base, AWQAT_EMAIL: "a@b.invalid", AWQAT_PASSWORD: "p",
          RESMI_TOPLAM_ISTEK_SINIRI: "3", GUNLUK_ISTEK_TAVANI: "yok",
          RETRY_BASE_MS: "1", REQUEST_TIMEOUT_MS: "2000",
          ...ek,
        }),
      });
      const ham = JSON.parse(await fs.readFile(path.join(outDir, "gunluk.json"), "utf8"));
      return ham.gunler[0];
    };

    // D02 + A04 + A06 + D05 + D06: hadis çelişkili → hadis.ar yok ama hadis.m korunur; ayet.ar (A04) ve dua.ar (A03) korunur
    const r1 = await calistir("b08-kismi", "b08-kismi", { KURAN_BASE_URL: base, GUNLUK_AR_URL: `${base}/daily-ar` });
    assert.equal(r1.ayet.ar, AR_A, "A04: geçerli ayet referansından Arapça");
    assert.equal("ar" in r1.hadis, false, "B05/B08/D06: çelişkili kaynaklı hadis Arapçası yayın adayına girmez");
    assert.equal(r1.hadis.m, "Proxy sentetik hadis metni geçerli uzunlukta.", "D04: Türkçe hadis korunur");
    assert.equal(r1.dua.ar, AR_D, "D02/A03: eşleşen dua Arapçası korunur");
    assert.ok(gecerliGunKaydi([r1], "2026-12-21"), "D05: yeniden okunan kayıt geçerli");

    // B06/B08 + A05: Türkçe karşılık ve kaynak eşleşmesi yok → Arapça eklenmez, Türkçe korunur
    const r2 = await calistir("b08-kanitsiz", "b08-kanitsiz");
    assert.equal("ar" in r2.hadis, false, "B06: kanıtsız hadis Arapçası eklenmez");
    assert.equal("ar" in r2.dua, false, "B06: kanıtsız dua Arapçası eklenmez");
    assert.equal(r2.hadis.m, "Proxy sentetik hadis metni geçerli uzunlukta.");

    // B09: Resmî Türkçe geçerli, proxy Arapçası ilgisiz → taşınmaz
    const r3 = await calistir("b09-resmi", "b09-resmi-tr", { GUNLUK_AR_URL: `${base}/daily-ar` });
    assert.equal(r3.hadis.m, "Resmî sentetik hadis metni geçerli uzunlukta.");
    assert.equal("ar" in r3.hadis, false, "B09: ilgisiz proxy Arapçası resmî Türkçeye taşınmaz");
    assert.equal("ar" in r3.dua, false, "B09: ilgisiz proxy dua Arapçası taşınmaz");
  });
});

// ============================================================================
// 9. ROACH-08-C — ÜST VE İÇ NESNEDE ÇELİŞKİLİ GÜN BİLGİSİ (C01–C13)
// ============================================================================
test("ROACH-08-C: üst/data dayOfYear çelişkisi, bozuk gün maskelemesi, katman bağlamı ve içerik çelişkisi (C01–C13)", () => {
  const AR_H = "إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ";
  const AR_H2 = "الدِّينُ النَّصِيحَةُ";
  const anaOge = { contentTypeCode: "hadis", title: "Sentetik hadis metni.", source: "(Buhârî, İman, 1)" };
  const ana = { dayOfYear: 355 };

  // C01: Üst 354, data 355 → RED (ROACH-08-C bağımsız kanıtı)
  assert.equal(
    dogrulanmisArapcaCikar(anaOge, "hadis", ana, { dayOfYear: 354, hadithSource: "(Buhârî, İman, 1)", hadithArabic: AR_H, data: { dayOfYear: 355 } }),
    null,
    "C01: üst 354 / data 355 çelişkisi RED"
  );
  // C02: Üst 355, data 354 → RED
  assert.equal(
    dogrulanmisArapcaCikar(anaOge, "hadis", ana, { dayOfYear: 355, hadithSource: "(Buhârî, İman, 1)", hadithArabic: AR_H, data: { dayOfYear: 354 } }),
    null,
    "C02: üst 355 / data 354 çelişkisi RED"
  );
  // C03: Üst 355 ve data 355 tutarlı + eşleşen kaynak → KABUL
  assert.equal(
    dogrulanmisArapcaCikar(anaOge, "hadis", ana, { dayOfYear: 355, data: { dayOfYear: 355, hadithSource: "(Buhârî, İman, 1)", hadithArabic: AR_H } }),
    AR_H,
    "C03: üst ve alt 355 tutarlı + eşleşme kanıtı KABUL"
  );
  // C04: Üst gün bozuk, alt gün geçerli → RED
  assert.equal(
    dogrulanmisArapcaCikar(anaOge, "hadis", ana, { dayOfYear: "bozuk", data: { dayOfYear: 355, hadithSource: "(Buhârî, İman, 1)", hadithArabic: AR_H } }),
    null,
    "C04: bozuk üst gün geçerli alt günle maskelenemez"
  );
  // C05: Üst gün geçerli, alt gün bozuk → RED
  assert.equal(
    dogrulanmisArapcaCikar(anaOge, "hadis", ana, { dayOfYear: 355, hadithSource: "(Buhârî, İman, 1)", hadithArabic: AR_H, data: { dayOfYear: "bozuk" } }),
    null,
    "C05: bozuk alt gün geçerli üst günle maskelenemez"
  );
  // C06: Her iki gün eksik → RED
  assert.equal(
    dogrulanmisArapcaCikar(anaOge, "hadis", ana, { hadithSource: "(Buhârî, İman, 1)", hadithArabic: AR_H, data: {} }),
    null,
    "C06: her iki gün eksik RED"
  );
  // C07: Yalnızca tek geçerli gün alanı (standart zarf { success: true, data: { dayOfYear: 355, ... } }) → KABUL
  assert.equal(
    dogrulanmisArapcaCikar(anaOge, "hadis", ana, { success: true, data: { dayOfYear: 355, hadithSource: "(Buhârî, İman, 1)", hadithArabic: AR_H } }),
    AR_H,
    "C07: standart data zarfı KABUL"
  );
  // Katman bağlamı: gün yalnız data içinde iken üst katmandaki ilgisiz Arapça data'nın gününü ödünç alamaz
  assert.equal(
    dogrulanmisArapcaCikar(anaOge, "hadis", ana, { hadithSource: "(Buhârî, İman, 1)", hadithArabic: AR_H, data: { dayOfYear: 355 } }),
    null,
    "katman bağlamı: data.dayOfYear üst katmandaki içeriği doğrulamak için kullanılamaz"
  );
  // C08: Geçersiz 0 ve 367 değerleri → RED
  for (const kotuGun of [0, 367, -1, null]) {
    assert.equal(
      dogrulanmisArapcaCikar(anaOge, "hadis", ana, { dayOfYear: kotuGun, data: { dayOfYear: 355, hadithSource: "(Buhârî, İman, 1)", hadithArabic: AR_H } }),
      null,
      `C08: geçersiz üst dayOfYear=${kotuGun}`
    );
    assert.equal(
      dogrulanmisArapcaCikar(anaOge, "hadis", ana, { dayOfYear: 355, hadithSource: "(Buhârî, İman, 1)", hadithArabic: AR_H, data: { dayOfYear: kotuGun } }),
      null,
      `C08: geçersiz alt dayOfYear=${kotuGun}`
    );
  }
  // C09–C12: Düz, iç içe, data alt nesnesi ve items dizisi — aynı gün + çelişki yok + eşleşme kanıtı → KABUL; çelişkili günde RED
  assert.equal(dogrulanmisArapcaCikar(anaOge, "hadis", ana, { dayOfYear: 355, hadithSource: "(Buhârî, İman, 1)", hadithArabic: AR_H }), AR_H, "C09 düz");
  assert.equal(dogrulanmisArapcaCikar(anaOge, "hadis", ana, { dayOfYear: 355, hadithSource: "(Buhârî, İman, 1)", hadith: { arabic: AR_H } }), AR_H, "C10 iç içe");
  assert.equal(dogrulanmisArapcaCikar(anaOge, "hadis", ana, { data: { dayOfYear: 355, hadithSource: "(Buhârî, İman, 1)", hadithArabic: AR_H } }), AR_H, "C11 data");
  assert.equal(dogrulanmisArapcaCikar(anaOge, "hadis", ana, { dayOfYear: 355, items: [{ contentTypeCode: "hadis", source: "(Buhârî, İman, 1)", title: AR_H }] }), AR_H, "C12 items");
  // C13: Üst ve alt katmanda birbiriyle çelişen içerik → RED
  assert.equal(
    dogrulanmisArapcaCikar(anaOge, "hadis", ana, {
      dayOfYear: 355, hadithSource: "(Buhârî, İman, 1)", hadithArabic: AR_H,
      data: { dayOfYear: 355, hadithSource: "(Buhârî, İman, 1)", hadithArabic: AR_H2 },
    }),
    null,
    "C13: üst ve alt katmanda farklı Arapça çelişkisi RED"
  );
});

// ============================================================================
// 10. ROACH-09-ESKI — ESKİ ARŞİV İÇERİK DOĞRULAMASI VE BİRLEŞTİRME (E01–E14, F01–F10, H01–H10)
// ============================================================================
test("ROACH-09-ESKI: eski arşiv bozuk metin/kaynak/ar/eksik içerik reddi, 400-gün sınırı ve geçerli arşiv korunması (E01–E14, F01–F10, H01–H10)", () => {
  const gecerli = (t, g = 354, ek = {}) => ({
    t, g,
    ayet: { m: "Geçerli sentetik ayet metni en az on karakter.", k: "(Bakara, 2/255)" },
    hadis: { m: "Geçerli sentetik hadis metni en az on karakter.", k: "(Buhârî, İman, 1)" },
    dua: { m: "Geçerli sentetik dua metni en az on karakter.", k: "" },
    ...ek,
  });
  const yeniGecerli = gecerli("2026-12-21", 355);

  // E01–E14: Eski kayıtta her bozuk metin/kaynak/Arapça/eksik zorunlu alan türü reddedilir
  const bozukEskiSenaryolar = [
    ["E01-hadis-objStr", gecerli("2026-12-20", 354, { hadis: { m: "[object Object]", k: "Test" } })],
    ["E02-ayet-objStr", gecerli("2026-12-20", 354, { ayet: { m: "[object Object]", k: "Test" } })],
    ["E03-dua-objStr", gecerli("2026-12-20", 354, { dua: { m: "[object Object]", k: "Test" } })],
    ["E04-metin-obj", gecerli("2026-12-20", 354, { hadis: { m: { x: 1 }, k: "Test" } })],
    ["E05-metin-dizi", gecerli("2026-12-20", 354, { hadis: { m: ["x"], k: "Test" } })],
    ["E06-metin-bool", gecerli("2026-12-20", 354, { hadis: { m: true, k: "Test" } })],
    ["E07-metin-sayi", gecerli("2026-12-20", 354, { hadis: { m: 12345, k: "Test" } })],
    ["E08-metin-null", gecerli("2026-12-20", 354, { hadis: { m: null, k: "Test" } })],
    ["E09-metin-bos", gecerli("2026-12-20", 354, { hadis: { m: "", k: "Test" } })],
    ["E10-metin-bosluk", gecerli("2026-12-20", 354, { hadis: { m: "   ", k: "Test" } })],
    ["E11-kaynak-obj", gecerli("2026-12-20", 354, { hadis: { m: "Geçerli metin örneği.", k: { bozuk: 1 } } })],
    ["E11-kaynak-objStr", gecerli("2026-12-20", 354, { hadis: { m: "Geçerli metin örneği.", k: "[object Object]" } })],
    ["E12-ar-bozuk-tip", gecerli("2026-12-20", 354, { hadis: { m: "Geçerli metin örneği.", k: "K", ar: { x: 1 } } })],
    ["E12-ar-objStr", gecerli("2026-12-20", 354, { hadis: { m: "Geçerli metin örneği.", k: "K", ar: "[object Object]" } })],
    ["E12-ar-bos", gecerli("2026-12-20", 354, { hadis: { m: "Geçerli metin örneği.", k: "K", ar: "  " } })],
    ["E13-parca-gecersiz", gecerli("2026-12-20", 354, { hadis: "düz-metin-nesne-degil" })],
    ["E14-zorunlu-dua-eksik", { t: "2026-12-20", g: 354, ayet: { m: "Geçerli ayet metni.", k: "K" }, hadis: { m: "Geçerli hadis metni.", k: "K" } }],
    ["E14-hic-icerik-yok", { t: "2026-12-20" }],
  ];
  for (const [etiket, bozuk] of bozukEskiSenaryolar) {
    assert.throws(() => gunlukBirlestir([bozuk], yeniGecerli), /2026-12-20/, `F01/${etiket} tarihle raporlanmalı`);
    assert.throws(() => gunlukBirlestir([bozuk], null), /2026-12-20/, `F07/${etiket} yeni içeriksiz de reddedilmeli`);
  }

  // F02: Eski geçerli + yeni bozuk → RED
  assert.throws(() => gunlukBirlestir([gecerli("2026-12-20", 354)], gecerli("2026-12-21", 355, { hadis: { m: "[object Object]", k: "K" } })), /2026-12-21/);

  // F03–F06: İlk, orta ve son kayıtta tek bozuk kayıt → RED
  const saglam3 = [gecerli("2026-12-18", 352), gecerli("2026-12-19", 353), gecerli("2026-12-20", 354)];
  for (const idx of [0, 1, 2]) {
    const kopya = saglam3.map((x, i) => (i === idx ? { ...x, dua: { m: "[object Object]", k: "" } } : x));
    assert.throws(() => gunlukBirlestir(kopya, yeniGecerli), new RegExp(saglam3[idx].t), `F04-F06 idx=${idx}`);
  }

  // F10: 400 günlük sınır nedeniyle silinecek en eski kayıt (0. indeks) bozuk olsa bile doğrulamayı atlayamaz!
  const arsiv400 = [];
  for (let i = 0; i < 400; i++) {
    const t = gunEkle("2025-11-16", i);
    arsiv400.push(gecerli(t, (i % 365) + 1));
  }
  const bozuk400 = [{ ...arsiv400[0], hadis: { m: "[object Object]", k: "K" } }, ...arsiv400.slice(1)];
  assert.throws(() => gunlukBirlestir(bozuk400, gecerli("2026-12-21", 355)), /2025-11-16/, "F10: 400 sınırı düşecek eski bozuk kaydı gizleyemez");

  // H01–H09: Geçerli Türkçe+Arapça, isteğe bağlı eksik Arapça, desteklenen eski şema, yıl geçişi, 29 Şubat, 365/400/401 gün
  assert.equal(gunlukBirlestir([gecerli("2026-12-20", 354, { hadis: { m: "Geçerli hadis metni.", k: "K", ar: "إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ" } })], yeniGecerli).length, 2, "H01");
  assert.equal(gunlukBirlestir([{ t: "2026-11-26", ayet: { m: "örnek", k: "örnek" } }], null).length, 1, "H03 desteklenen eski şema");
  assert.equal(gunlukBirlestir([gecerli("2027-12-31", 365)], gecerli("2028-01-01", 1)).length, 2, "H05 yıl geçişi");
  assert.equal(gunlukBirlestir([gecerli("2028-02-28", 59)], gecerli("2028-02-29", 60)).length, 2, "H06 29 Şubat");
  const birl401 = gunlukBirlestir(arsiv400, gecerli("2026-12-21", 355));
  assert.equal(birl401.length, 400, "H09: 401 geçerli gün 400 güne iner");
  assert.equal(birl401[0].t, arsiv400[1].t);
});

// ============================================================================
// 11. ROACH-09-ESKI — GERÇEK main() ÇAĞRI ZİNCİRİ (G01–G10, H10)
// ============================================================================
test("ROACH-09-ESKI: gerçek gunluk.mjs main() bozuk eski arşivi asla ezmez, silmez, yeniden yayımlamaz ve gereksiz istek atmaz (G01–G10, H10)", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "roach09-main-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const sha = (buf) => createHash("sha256").update(buf).digest("hex");

  let proxyHit = 0;
  let hutbeHit = 0;
  let proxyMod = "ok";
  await loopbackIle(t, (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/hutbe") {
      hutbeHit++;
      return res.end(JSON.stringify([{ language: "tr", date: "2026-12-18", title: "Yeni Sentetik Hutbe", pdf_url: "https://dinhizmetleri.diyanet.gov.tr/Documents/yeni.pdf" }]));
    }
    if (req.url === "/daily") {
      proxyHit++;
      if (proxyMod === "503") { res.writeHead(503); return res.end("{}"); }
      return res.end(JSON.stringify({
        dayOfYear: 355,
        items: [
          { contentTypeCode: "ayet", title: "Yeni gün geçerli sentetik ayet metni.", source: "(Bakara, 2/255)" },
          { contentTypeCode: "hadis", title: "Yeni gün geçerli sentetik hadis metni.", source: "(Buhârî, İman, 1)" },
          { contentTypeCode: "dua", title: "Yeni gün geçerli sentetik dua metni.", source: "" },
        ],
      }));
    }
    res.writeHead(404); res.end("{}");
  }, async (base) => {
    const calistir = async (outDir, ek = {}) => exec(process.execPath, ["scripts/gunluk.mjs"], {
      env: temizTestEnv({
        OUT_DIR: outDir, TODAY: "2026-12-21",
        GUNLUK_URL: `${base}/daily`, HUTBE_TEST_MODE: "1", HUTBE_URL: `${base}/hutbe`,
        RETRY_BASE_MS: "1", REQUEST_TIMEOUT_MS: "2000",
        ...ek,
      }),
    }).then((r) => ({ kod: 0, ...r }), (e) => ({ kod: e.code, stdout: e.stdout ?? "", stderr: e.stderr ?? "" }));

    const bozukArsivJson = JSON.stringify({
      guncelleme: "2026-12-20T05:00:00.000Z",
      kaynak: { gunluk: "T.C. Diyanet İşleri Başkanlığı — diyanet.gov.tr (Günün Ayeti, Hadisi, Duası)", hutbe: "T.C. Diyanet İşleri Başkanlığı Din Hizmetleri Genel Müdürlüğü" },
      hutbe: { baslik: "Eski Hutbe", tarih: "2026-12-11", pdf: "https://dinhizmetleri.diyanet.gov.tr/Documents/eski.pdf", word: null, ses: null },
      hutbeler: [{ baslik: "Eski Hutbe", tarih: "2026-12-11", pdf: "https://dinhizmetleri.diyanet.gov.tr/Documents/eski.pdf", word: null, ses: null }],
      gunler: [{
        t: "2026-12-20", g: 354,
        ayet: { m: "Geçerli sentetik ayet metni.", k: "Test" },
        hadis: { m: "[object Object]", k: "Test" },
        dua: { m: "Geçerli sentetik dua metni.", k: "Test" },
      }],
    }, null, 1) + "\n";

    // G02 + G06 + G07 + G08 + F09: Bozuk eski arşiv + geçerli yeni içerik → hata, 0 HTTP isteği, dosya SHA-256 ve ham bayt değişmez!
    const d2 = path.join(dir, "g02");
    await fs.mkdir(d2, { recursive: true });
    const f2 = path.join(d2, "gunluk.json");
    await fs.writeFile(f2, bozukArsivJson);
    const oncekiBayt = await fs.readFile(f2);
    const oncekiSha = sha(oncekiBayt);
    proxyHit = 0; hutbeHit = 0; proxyMod = "ok";
    const r2 = await calistir(d2);
    assert.notEqual(r2.kod, 0, "G02: bozuk eski arşivle main() hata koduyla durmalı");
    assert.match(r2.stderr, /2026-12-20/, "hatalı kaydın tarihi raporlanmalı");
    assert.match(r2.stderr, /hadis/, "hatalı alan raporlanmalı");
    assert.equal(proxyHit, 0, "bozuk arşivde gereksiz proxy isteği atılmamalı");
    assert.equal(hutbeHit, 0, "bozuk arşivde gereksiz hutbe isteği atılmamalı");
    const sonrakiBayt = await fs.readFile(f2);
    assert.equal(sha(sonrakiBayt), oncekiSha, "G06: SHA-256 değişmemeli");
    assert.deepEqual(sonrakiBayt, oncekiBayt, "G07/G08: ham baytlar değişmemeli, yeni kayıt eklenmemeli");

    // G03: Bozuk eski arşiv + geçersiz yeni içerik → yine erken ret ve dosya korunur
    proxyMod = "503";
    const r3 = await calistir(d2);
    assert.notEqual(r3.kod, 0);
    assert.deepEqual(await fs.readFile(f2), oncekiBayt);

    // G04/F08: Bugünün kaydı geçerli ancak önceki bir tarih bozuk (yalnız hutbe yenileme yolu) → yine erken ret, dosya korunur
    const d4 = path.join(dir, "g04");
    await fs.mkdir(d4, { recursive: true });
    const f4 = path.join(d4, "gunluk.json");
    const g04Json = JSON.stringify({
      ...JSON.parse(bozukArsivJson),
      gunler: [
        JSON.parse(bozukArsivJson).gunler[0],
        { t: "2026-12-21", g: 355, ayet: { m: "Bugün geçerli sentetik ayet metni.", k: "K" }, hadis: { m: "Bugün geçerli sentetik hadis metni.", k: "K" }, dua: { m: "Bugün geçerli sentetik dua metni.", k: "" } },
      ],
    }, null, 1) + "\n";
    await fs.writeFile(f4, g04Json);
    const g04Once = await fs.readFile(f4);
    proxyMod = "ok"; proxyHit = 0; hutbeHit = 0;
    const r4 = await calistir(d4);
    assert.notEqual(r4.kod, 0, "G04/F08: önceki tarih bozukken yalnız hutbe yenilemesi de bozuk arşivi yazamaz");
    assert.equal(hutbeHit, 0);
    assert.deepEqual(await fs.readFile(f4), g04Once);

    // G05: Bozuk eski arşiv + GUNLUK_ZORLA=1 → yine erken ret ve dosya korunur
    const r5 = await calistir(d2, { GUNLUK_ZORLA: "1" });
    assert.notEqual(r5.kod, 0);
    assert.deepEqual(await fs.readFile(f2), oncekiBayt);

    // G01 + G09 + G10 + H10: Geçerli eski arşiv + geçerli yeni içerik → normal çalışır, hutbe arşivi korunur ve yeni gün eklenir
    const d1 = path.join(dir, "g01");
    await fs.mkdir(d1, { recursive: true });
    const f1 = path.join(d1, "gunluk.json");
    const saglamArsiv = JSON.parse(bozukArsivJson);
    saglamArsiv.gunler[0].hadis.m = "Geçerli eski sentetik hadis metni.";
    await fs.writeFile(f1, JSON.stringify(saglamArsiv, null, 1) + "\n");
    proxyMod = "ok"; proxyHit = 0; hutbeHit = 0;
    const r1 = await calistir(d1);
    assert.equal(r1.kod, 0, `G01/G09 geçerli arşiv normal çalışmalı: ${r1.stderr}`);
    const g1Sonra = JSON.parse(await fs.readFile(f1, "utf8"));
    assert.equal(g1Sonra.gunler.length, 2, "G10: yeni gün eklendi");
    assert.equal(g1Sonra.gunler[0].t, "2026-12-20");
    assert.equal(g1Sonra.gunler[1].t, "2026-12-21");
    assert.equal(g1Sonra.hutbeler.length, 2, "H10: mevcut hutbe arşivi korundu ve yeni hutbe eklendi");
  });
});
