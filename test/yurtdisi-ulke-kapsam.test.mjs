import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { admin1Parse, citiesParse, resmiKatalogUret, resmiKatalogDogrula } from "../scripts/resmi/yurtdisi-resmi-esle-motor.mjs";
import { ulkeKapsamiUygula, kapsamIsoKumesi } from "../scripts/resmi/yurtdisi-ulke-kapsam.mjs";

function satir({ id, ad, iso2, admin1, lat = 45, lon = 34, nufus = 20000, tz = "Europe/Simferopol", kod = "PPL" }) {
  return [id, ad, ad, "", lat, lon, "P", kod, iso2, "", admin1, "", "", "", nufus, "", 0, tz, "2026-12-05"].join("\t");
}
const u = (countryId, iso2, geonames, ad = `Ülke ${countryId}`) => ({ countryId, iso2, ad, adYerel: ad, geonames });
const ESLEME = { ulkeler: [
  u(29, "UA", { iso2: "UA", admin1: ["11", "20"] }, "Kırım"), u(40, "UA", { iso2: "UA", admin1Haric: ["11", "20"] }, "Ukrayna"),
  u(204, "PS", { iso2: "PS", ekAdmin1: ["IL.WE"] }, "Filistin"), u(205, "IL", { iso2: "IL", admin1Haric: ["WE"], geonameHaric: [281184] }, "İsrail"),
  u(206, null, { geonameIdler: [281184] }, "Kudüs"),
] };
const ADMIN = admin1Parse(["UA.11\tCrimea\tCrimea\t703883", "UA.20\tSevastopol City\tSevastopol City\t694422", "UA.12\tKyiv City\tKyiv City\t703447",
  "PS.WE\tWest Bank\tWest Bank\t285153", "PS.GZ\tGaza Strip\tGaza Strip\t281132", "IL.WE\tJudea and Samaria Area\tJudea and Samaria Area\t11821181",
  "IL.06\tJerusalem\tJerusalem\t293198", "IL.05\tTel Aviv\tTel Aviv\t293396"].join("\n"));
const SEHIR = citiesParse([
  satir({ id: 693805, ad: "Simferopol", iso2: "UA", admin1: "11" }), satir({ id: 694423, ad: "Sevastopol", iso2: "UA", admin1: "20" }),
  satir({ id: 703448, ad: "Kyiv", iso2: "UA", admin1: "12", tz: "Europe/Kyiv" }),
  satir({ id: 282239, ad: "Ramallah", iso2: "PS", admin1: "WE", tz: "Asia/Hebron" }), satir({ id: 294117, ad: "Ariel", iso2: "IL", admin1: "WE", tz: "Asia/Jerusalem" }),
  satir({ id: 281184, ad: "Jerusalem", iso2: "IL", admin1: "06", tz: "Asia/Jerusalem", kod: "PPLA" }),
  satir({ id: 293397, ad: "Tel Aviv", iso2: "IL", admin1: "05", tz: "Asia/Jerusalem" }),
].join("\n"));

test("ülke kapsamı: Kırım/Ukrayna admin1 ile ayrık, IL.WE Filistin'e, Kudüs (281184) yalnız 206'ya; çıktı gerçek ISO koduna döner", () => {
  assert.deepEqual([...kapsamIsoKumesi(ESLEME)].sort(), ["IL", "PS", "UA"]);
  const k = ulkeKapsamiUygula(ESLEME, { admin1: ADMIN, sehirler: SEHIR });
  const kod = Object.fromEntries(k.motorUlkeleri.map((x) => [x.countryId, x.iso2]));
  assert.equal(kod[40], "UA"); assert.equal(kod[204], "PS"); assert.equal(kod[205], "IL");
  assert.match(kod[29], /^Q[M-Z]$/); assert.match(kod[206], /^Q[M-Z]$/); assert.notEqual(kod[29], kod[206]);
  const ulkesi = (id) => k.motorUlkeleri.find((x) => x.iso2 === k.geonamesSehirler.find((s) => s.geonameId === id).iso2).countryId;
  assert.deepEqual([693805, 694423, 703448, 282239, 294117, 281184, 293397].map(ulkesi), [29, 29, 40, 204, 204, 206, 205]);
  assert.equal(k.geonamesSehirler.find((s) => s.geonameId === 294117).admin1, "WE");
  // IL.WE ayrı eyalet olmaz (PS.WE'ye katılır); Kudüs'ün tek eyaleti şehrin kendisi.
  const adminKodlari = k.geonamesAdmin1.map((a) => a.kod);
  assert.ok(!adminKodlari.includes("IL.WE")); assert.ok(adminKodlari.includes("PS.WE")); assert.ok(adminKodlari.includes("IL.06"));
  assert.deepEqual(k.geonamesAdmin1.filter((a) => a.iso2 === kod[206]).map((a) => a.geonameId), [281184]);
  assert.deepEqual(k.geonamesAdmin1.filter((a) => a.iso2 === kod[29]).map((a) => a.admin1).sort(), ["11", "20"]);
  // Uçtan uca: motor + geri çeviri; Kudüs iso2 null, Kırım UA ve admin1 kodları GeoNames'teki gerçek kod.
  const diyanetVerisi = { eyaletler: [{ id: 833, ad: "UKRAYNA-KIRIM", countryId: 29 }, { id: 749, ad: "KUDUS", countryId: 206 }, { id: 730, ad: "ISRAIL", countryId: 205 }],
    sehirler: [{ ad: "AKMESCIT (Simferopol)", stateId: 833, vakitIlceId: 16518 }, { ad: "KUDUS", adYerel: "JERUSALEM", stateId: 749, vakitIlceId: 15148 },
      { ad: "TEL AVIV", stateId: 730, vakitIlceId: 14269 }] };
  const katalog = k.geriCevir(resmiKatalogUret({ faz1Ulkeler: k.motorUlkeleri, diyanetVerisi, geonamesAdmin1: k.geonamesAdmin1, geonamesSehirler: k.geonamesSehirler }));
  assert.deepEqual(Object.fromEntries(katalog.ulkeler.map((x) => [x.id, x.iso2])), { 29: "UA", 40: "UA", 204: "PS", 205: "IL", 206: null });
  assert.deepEqual(katalog.eyaletler[206], [{ id: 281184, kod: "IL.06", ad: "Jerusalem", adYerel: "Jerusalem" }]);
  assert.deepEqual(katalog.sehirler[29].map((s) => s.admin1Kodu).sort(), ["UA.11", "UA.20"]);
  assert.equal(katalog.sehirler[206][0].vakitIlceId, 15148);
  assert.ok(katalog.meta.capalar.every((c) => c.iso2 === katalog.ulkeler.find((x) => x.id === c.countryId).iso2));
  assert.equal(katalog.sehirler[205].some((s) => s.id === 281184 || s.admin1Kodu === "IL.WE"), false);
  assert.deepEqual(resmiKatalogDogrula(katalog, diyanetVerisi), { caprazTzIhlali: 0, kirikIdSayisi: 0, kktcGuneyIhlali: 0, bozukAdSayisi: 0, komsuIhlali: 0 });
});

test("ülke kapsamı fail-closed: aynı GeoNames şehri iki ülkeye düşerse ve geonameIdler kimliği yoksa hata", () => {
  const cakisan = { ulkeler: [u(29, "UA", { iso2: "UA", admin1: ["11"] }), u(40, "UA", { iso2: "UA" })] };
  assert.throws(() => ulkeKapsamiUygula(cakisan, { admin1: ADMIN, sehirler: SEHIR }), /birden çok ülkeye/);
  assert.throws(() => ulkeKapsamiUygula({ ulkeler: [u(206, null, { geonameIdler: [1] })] }, { admin1: ADMIN, sehirler: SEHIR }), /geonameIdler/);
});

test("komşu kapısı fail-closed: kendi Diyanet kaydı çapasız büyük şehir komşu vaktini almaz, eşleşmesiz kalır", () => {
  const sehirler = citiesParse([satir({ id: 1, ad: "Smallville", iso2: "GB", admin1: "ENG", lat: 52, lon: -1, nufus: 3000, tz: "Europe/London" }),
    satir({ id: 2, ad: "Bigtown", iso2: "GB", admin1: "ENG", lat: 52.1, lon: -1, nufus: 50000, tz: "Europe/London" })].join("\n"));
  const diyanetVerisi = { eyaletler: [{ id: 20, ad: "ENGLAND", countryId: 15 }],
    sehirler: [{ ad: "SMALLVILLE", stateId: 20, vakitIlceId: 999 }, { ad: "BIGTOWN (A)", stateId: 20, vakitIlceId: 1000 }, { ad: "BIGTOWN (B)", stateId: 20, vakitIlceId: 1001 }] };
  const k = resmiKatalogUret({ faz1Ulkeler: [{ countryId: 15, iso2: "GB", ad: "Birleşik Krallık" }], diyanetVerisi,
    geonamesAdmin1: admin1Parse("GB.ENG\tEngland\tEngland\t100"), geonamesSehirler: sehirler });
  const big = k.sehirler[15].find((s) => s.id === 2);
  assert.equal(big.eslesti, false); assert.equal(big.sebep, "kendi-diyanet-kaydi-capasiz"); assert.equal("vakitIlceId" in big, false);
  assert.equal(k.sehirler[15].find((s) => s.id === 1).vakitIlceId, 999);
  assert.equal(k.meta.komsuIhlali, 0); assert.equal(k.meta.komsuDusurulen, 1);
  assert.equal(k.meta.komsuDusurulenler.length, 2);
});

test("üretilen 207 ülke kataloğu: siyasi kapsam (Kırım, Ukrayna, Filistin, İsrail, Kudüs) ve vakit hedefi tutarlılığı", async () => {
  const out = "docs/v1/yurtdisi/resmi";
  const oku = async (rel) => JSON.parse(await fs.readFile(path.join(out, rel), "utf8"));
  const ulkeler = await oku("ulkeler.json"), meta = await oku("meta.json");
  const iso = Object.fromEntries(ulkeler.map((x) => [x.id, x.iso2]));
  assert.deepEqual([iso[29], iso[40], iso[204], iso[205], iso[206]], ["UA", "UA", "PS", "IL", null]);
  const sehir = Object.fromEntries(await Promise.all([29, 40, 204, 205, 206].map(async (id) => [id, await oku(`sehirler/${id}.json`)])));
  assert.ok(sehir[29].every((s) => ["UA.11", "UA.20"].includes(s.admin1Kodu)));
  assert.ok(sehir[40].every((s) => !["UA.11", "UA.20"].includes(s.admin1Kodu)));
  assert.ok(sehir[205].every((s) => s.admin1Kodu !== "IL.WE" && s.id !== 281184));
  assert.deepEqual(sehir[206].map((s) => [s.id, s.vakitIlceId]), [[281184, 15148]]);
  assert.ok(sehir[204].every((s) => ["PS.WE", "PS.GZ"].includes(s.admin1Kodu)));
  // vakit-meta toplamHedef = katalogdaki çapalı hedef; mevcut vakit dosyalarının hiçbiri yetim değil.
  const vm = JSON.parse(await fs.readFile("docs/v1/yurtdisi/vakit-meta.json", "utf8"));
  const capali = new Set(meta.capalar.map((c) => c.vakitIlceId));
  assert.equal(vm.toplamHedef, capali.size);
  assert.equal(vm.taze + vm.karantinaSayisi + vm.bekleyen, vm.toplamHedef);
  const dosyalar = (await fs.readdir("docs/v1/yurtdisi/vakitler")).filter((f) => f.endsWith(".json")).map((f) => Number(f.slice(0, -5)));
  assert.deepEqual(dosyalar.filter((id) => !capali.has(id)), []);
});
