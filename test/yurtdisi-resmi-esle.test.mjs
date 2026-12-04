import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { kompaktAnahtar, admin1Parse, citiesParse, diyanetCapalariniKoordinatla, yakinCapaBul, resmiKatalogUret, resmiKatalogDogrula } from "../scripts/resmi/yurtdisi-resmi-esle-motor.mjs";
import { dstImzasi } from "../scripts/resmi/yurtdisi-katalog.mjs";
import { argumanlar, citiesZipAc, diyanetYerelOku } from "../scripts/yurtdisi-resmi-esle.mjs";

function satir({ id = 1, ad = "Market Harborough", ascii = ad, alt = "", lat = 52.48, lon = -0.92, iso2 = "GB", admin1 = "ENG", nufus = 25000, tz = "Europe/London", sinif = "P" } = {}) {
  return [id, ad, ascii, alt, lat, lon, sinif, "PPL", iso2, "", admin1, "", "", "", nufus, "", 0, tz, "2026-12-04"].join("\t");
}
const ulke = { countryId: 15, iso2: "GB", ad: "Birleşik Krallık", adYerel: "United Kingdom" };
const adm = () => admin1Parse("GB.ENG\tEngland\tEngland\t100\nGB.SCT\tScotland\tScotland\t101\n");
const diyanet = (ad = "MARKETHARBOROUGH", eyalet = "ENGLAND") => ({ eyaletler: [{ id: 20, ad: eyalet, countryId: 15, iso2: "GB" }], sehirler: [{ ad, stateId: 20, countryId: 15, iso2: "GB", vakitIlceId: 999 }] });
function uret(sehirler = citiesParse(satir()), d = diyanet()) {
  return resmiKatalogUret({ faz1Ulkeler: [ulke], diyanetVerisi: d, geonamesAdmin1: adm(), geonamesSehirler: sehirler });
}

test("kompakt ad: MARKETHARBOROUGH / Market Harborough ve Baden-Württemberg", () => {
  assert.equal(kompaktAnahtar("MARKETHARBOROUGH"), kompaktAnahtar("Market Harborough"));
  assert.equal(kompaktAnahtar("BADEN WURTTEMBERG"), kompaktAnahtar("Baden-Württemberg"));
  const k = uret();
  assert.equal(k.sehirler[15][0].vakitIlceId, 999);
  assert.equal(k.meta.capalar[0].capaYontemi, "kompakt-eyalet");
  assert.equal(k.sehirler[15][0].mesafeKm, 0);
});

test("Unicode NFC: München, Köln, Zürich harfleri korunur; ayrışmış girdi NFC olur", () => {
  const metin = [satir({ id: 1, ad: "Mu\u0308nchen", iso2: "DE" }), satir({ id: 2, ad: "Köln", iso2: "DE" }), satir({ id: 3, ad: "Zu\u0308rich", iso2: "CH" })].join("\n");
  assert.deepEqual(citiesParse(metin, new Set(["DE", "CH"])).map((s) => s.ad), ["München", "Köln", "Zürich"]);
  assert.equal(admin1Parse("DE.01\tBaden-Wu\u0308rttemberg\tBaden-Wurttemberg\t12")[0].ad, "Baden-Württemberg");
});

test("parse: ülke filtresi, P sınıfı ve TSV sütun/koordinat/tekrar doğrulaması", () => {
  assert.equal(citiesParse(satir({ iso2: "US" }), new Set(["GB"])).length, 0);
  assert.equal(citiesParse(satir({ sinif: "A" })).length, 0);
  assert.throws(() => citiesParse("1\tşehir"), /19 sütun/);
  assert.throws(() => citiesParse(satir({ lat: 91 })), /koordinat/);
  assert.throws(() => citiesParse(satir() + "\n" + satir()), /tekrarlı/);
  assert.throws(() => admin1Parse("GB.ENG\tEngland\tEngland\t0"));
});

test("çapa sırası: eyalet uyumlu tam ad büyük nüfuslu başka eyaletten önce gelir", () => {
  const sehirler = citiesParse([satir({ ad: "Same Town", id: 1, admin1: "ENG", nufus: 10 }), satir({ ad: "Same Town", id: 2, admin1: "SCT", nufus: 10000 })].join("\n"));
  const k = uret(sehirler, diyanet("SAME TOWN"));
  assert.equal(k.meta.capalar[0].geonameId, 1);
  assert.equal(k.meta.capalar[0].capaYontemi, "tam-eyalet");
});

test("alternatif ad + eyalet; eyalet bulunmazsa ülke içinde nüfus, eşitlikte kimlik", () => {
  const ss = citiesParse([satir({ id: 4, ad: "New Name", alt: "Old Name", nufus: 100 }), satir({ id: 2, ad: "Other Name", alt: "Old Name", admin1: "SCT", nufus: 200 })].join("\n"));
  assert.equal(uret(ss, diyanet("OLD NAME")).meta.capalar[0].geonameId, 4);
  const k = uret(ss, diyanet("OLD NAME", "UNKNOWN"));
  assert.equal(k.meta.capalar[0].geonameId, 2);
  assert.equal(k.meta.capalar[0].capaYontemi, "ulke-nufus");
  assert.equal(k.meta.capalar[0].adaySayisi, 2);
});

test("Latin dışı boş kompakt anahtar farklı Arapça/Cyrillic adları eşleştiremez", () => {
  const ss = citiesParse(satir({ ad: "مدينة", ascii: "City", alt: "Город" }));
  assert.equal(uret(ss, diyanet("بلدة")).meta.capalar.length, 0);
  assert.equal(uret(ss, diyanet("Другое")).meta.capalar.length, 0);
  assert.equal(uret(ss, diyanet("مدينة")).meta.capalar.length, 1);
});

test("çapraz IANA tz reddi: aynı UTC/DST imzası bile yeterli değildir", () => {
  const hedef = { iso2: "GB", lat: 51, lon: 0, tz: "Europe/London" };
  const c = { ...hedef, vakitIlceId: 999, tz: "Europe/Lisbon", dst: dstImzasi("Europe/Lisbon") };
  assert.equal(c.dst, dstImzasi(hedef.tz));
  assert.equal(yakinCapaBul(hedef, [c]), null);
  c.tz = hedef.tz; c.dst = "farkli-dst";
  assert.equal(yakinCapaBul(hedef, [c]), null);
  c.dst = dstImzasi(hedef.tz);
  assert.ok(yakinCapaBul(hedef, [c]));
});

test("yakın konum ülke/mesafe sınırı; geçersiz tz ve ad eşleşmeyeni koruma", () => {
  const s = { iso2: "GB", lat: 0, lon: 0, tz: "Europe/London" };
  const c = { ...s, vakitIlceId: 1, lon: 3, dst: dstImzasi(s.tz) };
  assert.equal(yakinCapaBul(s, [c]), null);
  assert.ok(yakinCapaBul(s, [c], { azamiMesafeKm: 400 }));
  assert.equal(yakinCapaBul(s, [{ ...c, iso2: "FR" }], { azamiMesafeKm: 400 }), null);
  assert.equal(yakinCapaBul({ ...s, tz: "Not/AZone" }, [c]), null);
  const k = uret(citiesParse(satir({ ad: "No Anchor" })));
  assert.equal(k.sehirler[15][0].eslesti, false);
  assert.ok(!("vakitIlceId" in k.sehirler[15][0]));
});

test("aynı tz/DST içindeki yakın şehir bağlanır; eşleşmeyen admin1 uydurulmaz", () => {
  const ss = citiesParse([satir(), satir({ id: 2, ad: "Near Village", lat: 52.49 }), satir({ id: 3, ad: "Missing Region", admin1: "ZZ" })].join("\n"));
  const k = uret(ss);
  assert.equal(k.sehirler[15].find((s) => s.id === 2).eslemeYontemi, "yakin-konum");
  assert.equal(k.sehirler[15].find((s) => s.id === 3).sebep, "admin1-yok");
  assert.deepEqual(resmiKatalogDogrula(k, diyanet()), { caprazTzIhlali: 0, kirikIdSayisi: 0 });
});

test("fail-closed: kırık vakitIlceId, çapraz tz ve bozulmuş DST imzası reddedilir", () => {
  const k = uret();
  k.sehirler[15][0].vakitIlceId = 123456;
  assert.throws(() => resmiKatalogDogrula(k, diyanet()), /kirikIdSayisi=1/);
  const t = uret(); t.sehirler[15][0].tz = "Europe/Lisbon";
  assert.throws(() => resmiKatalogDogrula(t, diyanet()), /caprazTzIhlali=1/);
  const d = uret(); d.meta.capalar[0].dst = "yanlış";
  assert.throws(() => resmiKatalogDogrula(d, diyanet()), /caprazTzIhlali/);
});

test("üretim deterministik: girdi sırası değişince JSON değişmez", () => {
  const ss = citiesParse([satir(), satir({ id: 2, ad: "Other", lat: 52.49 })].join("\n"));
  assert.equal(JSON.stringify(uret(ss)), JSON.stringify(uret([...ss].reverse())));
});

test("CLI yerel önbellek parametresi ve bozuk ZIP fail-closed", () => {
  assert.equal(argumanlar(["--geonames-dizini", "."]).cevrimdisi, true);
  assert.equal(argumanlar(["--geonames-dizini=."]).dizin, path.resolve("."));
  assert.throws(() => argumanlar(["--geonames-dizini"]));
  assert.throws(() => argumanlar(["--bilinmeyen"]));
  assert.throws(() => citiesZipAc(Buffer.from("not a zip")), /ZIP/);
});

test("üretilen 21 ülke kataloğu: gerçek yerel kimlik, NFC, çapa, tz/DST, mesafe ve sayaç bütünlüğü", async () => {
  const out = "docs/v1/yurtdisi/resmi";
  const oku = async (rel) => JSON.parse(await fs.readFile(path.join(out, rel), "utf8"));
  const ulkeler = await oku("ulkeler.json"), meta = await oku("meta.json");
  const eyaletler = {}, sehirler = {};
  for (const u of ulkeler) { eyaletler[u.id] = await oku(`eyaletler/${u.id}.json`); sehirler[u.id] = await oku(`sehirler/${u.id}.json`); }
  const { faz1, diyanetVerisi } = await diyanetYerelOku();
  assert.equal(ulkeler.length, 21);
  assert.deepEqual(ulkeler.map((u) => u.id).sort((a, b) => a - b), faz1.ulkeler.map((u) => u.countryId).sort((a, b) => a - b));
  assert.equal(diyanetVerisi.sehirler.length, 4164);
  assert.equal(meta.toplam.diyanetSehir, 4164);
  assert.equal(meta.capalar.length + meta.eslesmeyenDiyanet.length, 4164);
  assert.equal(meta.kaynaklar.geonames.lisans, "CC-BY-4.0");
  assert.equal(meta.kaynaklar.diyanet.canliIstek, 0);
  assert.deepEqual(resmiKatalogDogrula({ ulkeler, eyaletler, sehirler, meta }, diyanetVerisi), { caprazTzIhlali: 0, kirikIdSayisi: 0 });
  assert.equal(meta.caprazTzIhlali, 0); assert.equal(meta.kirikIdSayisi, 0);
  for (const u of ulkeler) {
    for (const e of eyaletler[u.id]) { assert.equal(e.ad, e.ad.normalize("NFC")); assert.equal(e.adYerel, e.ad); }
    for (const s of sehirler[u.id]) { assert.equal(s.ad, s.ad.normalize("NFC")); assert.equal(s.adYerel, s.ad); }
  }
  for (const alan of ["resmiEyalet", "resmiSehir", "dogrudan", "yakinKonum", "eslesmeyen", "capalananDiyanet"]) assert.equal(meta.toplam[alan], meta.istatistikler.reduce((n, s) => n + s[alan], 0));
});
