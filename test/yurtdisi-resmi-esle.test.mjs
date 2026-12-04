import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { kompaktAnahtar, admin1Parse, citiesParse, diyanetCapalariniKoordinatla, yakinCapaBul, resmiKatalogUret, resmiKatalogDogrula,
  yerelDiller, yerelAdSec, alternatifAdSatiriParse, alternatifAdlarIndeksle, kktcKuzeyMi, diyanetAdVaryantlari } from "../scripts/resmi/yurtdisi-resmi-esle-motor.mjs";
import os from "node:os";
import zlib from "node:zlib";
import { dstImzasi } from "../scripts/resmi/yurtdisi-katalog.mjs";
import { argumanlar, citiesZipAc, diyanetYerelOku, zipSatirlari } from "../scripts/yurtdisi-resmi-esle.mjs";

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
  assert.deepEqual(resmiKatalogDogrula(k, diyanet()), { caprazTzIhlali: 0, kirikIdSayisi: 0, kktcGuneyIhlali: 0 });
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
  assert.deepEqual(resmiKatalogDogrula({ ulkeler, eyaletler, sehirler, meta }, diyanetVerisi), { caprazTzIhlali: 0, kirikIdSayisi: 0, kktcGuneyIhlali: 0 });
  assert.equal(meta.caprazTzIhlali, 0); assert.equal(meta.kirikIdSayisi, 0);
  for (const u of ulkeler) {
    for (const e of eyaletler[u.id]) { assert.equal(e.ad, e.ad.normalize("NFC")); assert.equal(e.adYerel, e.adYerel.normalize("NFC")); assert.ok(e.adYerel.trim()); }
    for (const s of sehirler[u.id]) { assert.equal(s.ad, s.ad.normalize("NFC")); assert.equal(s.adYerel, s.adYerel.normalize("NFC")); assert.ok(s.adYerel.trim()); }
  }
  for (const alan of ["resmiEyalet", "resmiSehir", "dogrudan", "yakinKonum", "eslesmeyen", "capalananDiyanet"]) assert.equal(meta.toplam[alan], meta.istatistikler.reduce((n, s) => n + s[alan], 0));
});

// ---- Faz 1B.2: yerel NFC adlar, cities500 çapa havuzu, KKTC sınır koruması ----
const alt = (id, geonameId, dil, ad, { tercih = "", kisa = "", argo = "", tarihi = "", bitis = "" } = {}) => [id, geonameId, dil, ad, tercih, kisa, argo, tarihi, "", bitis].join("\t");

test("alternateNamesV2 süzgeci: kimlik kümesi, dil, tarihi/argo/süresi bitmiş ad elenir; 10 sütun zorunlu", () => {
  const ids = new Set([2867714]);
  assert.equal(alternatifAdSatiriParse(alt(1, 999, "de", "X", { tercih: "1" }), ids), null);
  assert.equal(alternatifAdSatiriParse(alt(1, 2867714, "ru", "Мюнхен", { tercih: "1" }), ids), null);
  assert.equal(alternatifAdSatiriParse(alt(1, 2867714, "de", "Monaco", { tarihi: "1" }), ids), null);
  assert.equal(alternatifAdSatiriParse(alt(1, 2867714, "de", "Minga", { argo: "1" }), ids), null);
  assert.equal(alternatifAdSatiriParse(alt(1, 2867714, "de", "Alt", { bitis: "1900" }), ids), null);
  assert.deepEqual(alternatifAdSatiriParse(alt(1598916, 2867714, "de", "Mu\u0308nchen", { tercih: "1" }), ids), { id: 1598916, geonameId: 2867714, dil: "de", ad: "München", tercih: true, kisa: false });
  assert.throws(() => alternatifAdSatiriParse("1\t2\tde", ids), /10 sütun/);
});

test("yerel resmî ad: Munich → München, Bavaria → Bayern, Vienna → Wien (NFC); exonym ve tarihi ad seçilmez", () => {
  const m = alternatifAdlarIndeksle([
    [1263626, 2867714, "de", "Muenchen"], [1598916, 2867714, "de", "Mu\u0308nchen", { tercih: "1" }], [1598917, 2867714, "en", "Munich"],
    [2426266, 2951839, "en", "Free State of Bavaria"], [1894550, 2951839, "de", "Bayern", { tercih: "1", kisa: "1" }], [1894551, 2951839, "en", "Bavaria", { tercih: "1", kisa: "1" }],
    [1248615, 2761369, "de", "Wien", { tercih: "1" }], [1649373, 2761369, "en", "Vienna"],
    [2080494, 2861876, "de", "Nordrhein-Westfalen", { tercih: "1", kisa: "1" }],
    [1, 2792482, "de", "Löwen", { tercih: "1" }], [2, 2792482, "nl", "Leuven"],
  ].map(([id, g, dil, ad, b]) => alternatifAdSatiriParse(alt(id, g, dil, ad, b))));
  const sec = (id, ad, iso2, admin1) => yerelAdSec({ ad, adlar: m.get(id), diller: yerelDiller(iso2, admin1) });
  assert.deepEqual(sec(2867714, "Munich", "DE", "02"), { ad: "München", kaynak: "tercihli" });
  assert.equal(sec(2867714, "Munich", "DE").ad.normalize("NFC"), "München");
  assert.deepEqual(sec(2951839, "Bavaria", "DE", "02"), { ad: "Bayern", kaynak: "tercihli" });
  assert.deepEqual(sec(2761369, "Vienna", "AT", "09"), { ad: "Wien", kaynak: "tercihli" });
  assert.equal(sec(2861876, "North Rhine-Westphalia", "DE", "07").ad, "Nordrhein-Westfalen");
  assert.equal(sec(2792482, "Leuven", "BE", "VLG").ad, "Leuven");
  assert.deepEqual(yerelDiller("CH", "TI"), ["it"]); assert.deepEqual(yerelDiller("CH", "GE"), ["fr"]); assert.deepEqual(yerelDiller("CA", "10"), ["fr"]);
  assert.deepEqual(yerelAdSec({ ad: "Nowhere", adlar: [], diller: ["de"] }), { ad: "Nowhere", kaynak: "geonames-ad" });
});

test("Diyanet ad varyantı: parantez/eğik çizgi temizliği, ST. açılımı; varyant ülke düzeyinde yalnız tekil aday", () => {
  assert.deepEqual(diyanetAdVaryantlari("FRANKENBERG /EDER"), [["parantezsiz", ["FRANKENBERG"]]]);
  assert.deepEqual(diyanetAdVaryantlari("UERDING (KREFELD)"), [["parantezsiz", ["UERDING"]]]);
  assert.ok(diyanetAdVaryantlari("ST. TRUIDEN")[0][1].includes("Sint TRUIDEN"));
  assert.deepEqual(diyanetAdVaryantlari("MUNICH"), []);
  const k = uret(citiesParse(satir()), diyanet("MARKET HARBOROUGH (Leicester)"));
  assert.equal(k.meta.capalar[0].adVaryanti, "parantezsiz");
  const iki = citiesParse([satir({ id: 1, ad: "Twin", admin1: "SCT" }), satir({ id: 2, ad: "Twin", admin1: "SCT", lat: 55 })].join("\n"));
  assert.equal(uret(iki, diyanet("TWIN (X)")).meta.capalar.length, 0);
});

test("cities500 yalnız çapa havuzu: cities5000'de eşleşmeyen Diyanet kaydı ikincil havuzdan çapalanır, kullanıcı listesine girmez", () => {
  const birincil = citiesParse(satir({ id: 1, ad: "Big Town", lat: 52.4, nufus: 50000 }));
  const ikincil = citiesParse([satir({ id: 1, ad: "Big Town", lat: 52.4, nufus: 50000 }), satir({ id: 7, ad: "Small Village", lat: 52.5, nufus: 800 })].join("\n"));
  const k = resmiKatalogUret({ faz1Ulkeler: [ulke], diyanetVerisi: diyanet("SMALL VILLAGE"), geonamesAdmin1: adm(), geonamesSehirler: birincil, geonamesSehirlerIkincil: ikincil });
  assert.equal(k.meta.capalar[0].geonameId, 7);
  assert.equal(k.meta.capalar[0].capaKaynagi, "cities500");
  assert.deepEqual(k.sehirler[15].map((s) => s.id), [1]);
  assert.equal(k.sehirler[15][0].eslemeYontemi, "yakin-konum");
  assert.equal(k.meta.istatistikler[0].capalananIkincil, 1);
  const belirsiz = citiesParse([satir({ id: 8, ad: "Dup", admin1: "SCT" }), satir({ id: 9, ad: "Dup", admin1: "SCT", lat: 55 })].join("\n"));
  const b = resmiKatalogUret({ faz1Ulkeler: [ulke], diyanetVerisi: diyanet("DUP"), geonamesAdmin1: adm(), geonamesSehirler: birincil, geonamesSehirlerIkincil: belirsiz });
  assert.equal(b.meta.eslesmeyenDiyanet[0].sebep, "belirsiz-ulke-adayi");
});

const CY = (id, ad, lat, lon, admin1, nufus = 6000) => satir({ id, ad, lat, lon, iso2: "CY", admin1, nufus, tz: "Asia/Nicosia" });
const cyAdm = () => admin1Parse(["CY.01\tAmmochostos\tAmmochostos\t146615", "CY.02\tKeryneia\tKeryneia\t146411", "CY.03\tLarnaka\tLarnaka\t146398",
  "CY.04\tNicosia\tNicosia\t146267", "CY.05\tLimassol\tLimassol\t146383", "CY.06\tPafos\tPafos\t146213"].join("\n"));
const cyUlke = { countryId: 1, iso2: "CY", ad: "Kuzey Kıbrıs Türk Cumhuriyeti" };
const cyDiyanet = () => ({ eyaletler: [{ id: 751, ad: "KUZEY KIBRIS", countryId: 1 }], sehirler: ["GIRNE", "LIMASOL", "LARNAKA", "BAF", "GAZI MAGOSA", "ISKELE"]
  .map((ad, i) => ({ ad, stateId: 751, vakitIlceId: 15150 + i })) });
const cySehirler = () => citiesParse([CY(146412, "Kyrenia", 35.33634, 33.31729, "02"), CY(146384, "Limassol", 34.68406, 33.03794, "05", 154000),
  CY(146400, "Larnaca", 34.9221, 33.62794, "03", 72000), CY(146214, "Paphos", 34.77679, 32.42451, "06"), CY(146209, "Paralímni", 35.03945, 33.98181, "01"),
  CY(146617, "Famagusta", 35.12489, 33.94135, "01"), CY(146661, "Derýneia", 35.06484, 33.96083, "01"), CY(146189, "Pérgamos", 35.04167, 33.70833, "03")].join("\n"));

test("KKTC sınırı (fail-closed): Limassol/Larnaca/Paphos/Paralimni/Ayia Napa dışlanır, kuzey yerleşimleri kalır", () => {
  const n = (geonameId, ad, lat, lon, admin1) => kktcKuzeyMi({ geonameId, ad, lat, lon, admin1 });
  for (const [ad, lat, lon, a1] of [["Limassol", 34.684, 33.038, "05"], ["Larnaca", 34.922, 33.628, "03"], ["Paphos", 34.777, 32.425, "06"], ["Paralímni", 35.039, 33.982, "01"],
    ["Ayia Napa", 34.988, 34.0, "01"], ["Protaras", 35.0125, 34.058, "01"], ["Derýneia", 35.065, 33.961, "01"], ["Pýla", 35.005, 33.689, "03"], ["Stróvolos", 35.149, 33.334, "04"],
    ["Ágios Dométios", 35.173, 33.340, "04"], ["Káto Pýrgos", 35.179, 32.686, "04"]]) assert.equal(n(1, ad, lat, lon, a1), false, ad);
  // Ad filtresi çokgenden bağımsız: kuzey koordinatı verilse bile güney adı reddedilir.
  assert.equal(n(1, "Limassol", 35.3, 33.3, "02"), false);
  for (const [ad, lat, lon, a1] of [["Kyrenia", 35.336, 33.317, "02"], ["Famagusta", 35.125, 33.941, "01"], ["Tríkomo", 35.286, 33.892, "01"], ["Mórfou", 35.199, 32.993, "04"],
    ["Léfka", 35.112, 32.850, "04"], ["Rizokárpaso", 35.597, 34.379, "01"], ["Pérgamos", 35.042, 33.708, "03"]]) assert.equal(n(2, ad, lat, lon, a1), true, ad);
  assert.equal(n(146268, "Nicosia", 35.17284, 33.35397, "04"), true);
  assert.equal(n(999, "Nicosia", 35.17284, 33.35397, "04"), false);

  const k = resmiKatalogUret({ faz1Ulkeler: [cyUlke], diyanetVerisi: cyDiyanet(), geonamesAdmin1: cyAdm(), geonamesSehirler: cySehirler() });
  const adlar = k.sehirler[1].map((s) => s.ad);
  for (const guney of ["Limassol", "Larnaca", "Paphos", "Paralímni", "Derýneia"]) assert.ok(!adlar.includes(guney), guney);
  assert.deepEqual(adlar.sort(), ["Famagusta", "Kyrenia", "Pérgamos"]);
  assert.deepEqual(k.eyaletler[1].map((e) => e.kod).sort(), ["CY.01", "CY.02"].concat(k.eyaletler[1].some((e) => e.kod === "CY.04") ? ["CY.04"] : []).sort());
  assert.ok(k.eyaletler[1].every((e) => !["CY.03", "CY.05", "CY.06"].includes(e.kod)));
  const pergamos = k.sehirler[1].find((s) => s.ad === "Pérgamos");
  assert.equal(pergamos.admin1Kodu, "CY.01"); assert.equal(pergamos.admin1Kaynak, "CY.03");
  assert.ok(k.meta.capalar.every((c) => !["LIMASOL", "LARNAKA", "BAF"].includes(c.diyanetAd)));
  assert.deepEqual(k.meta.eslesmeyenDiyanet.filter((e) => e.sebep === "kktc-guney-dislandi").map((e) => e.ad).sort(), ["BAF", "LARNAKA", "LIMASOL"]);
  assert.deepEqual(resmiKatalogDogrula(k, cyDiyanet()), { caprazTzIhlali: 0, kirikIdSayisi: 0, kktcGuneyIhlali: 0 });
  // Dışarıdan enjekte edilen güney yerleşimi doğrulama kapısında reddedilir.
  const bozuk = structuredClone(k);
  bozuk.sehirler[1].push({ id: 146384, ad: "Limassol", adYerel: "Limasol", eyaletId: 146615, admin1Kodu: "CY.05", lat: 34.684, lon: 33.038, tz: "Asia/Nicosia", nufus: 1, eslesti: false, sebep: "x" });
  bozuk.meta.istatistikler[0].resmiSehir++; bozuk.meta.istatistikler[0].eslesmeyen++;
  assert.throws(() => resmiKatalogDogrula(bozuk, cyDiyanet()), /kktcGuneyIhlali=1/);
  assert.throws(() => resmiKatalogUret({ faz1Ulkeler: [{ ...cyUlke, countryId: 3 }], diyanetVerisi: cyDiyanet(), geonamesAdmin1: cyAdm(), geonamesSehirler: cySehirler() }), /countryId=1/);
});

test("ZIP akış okuyucu: satırlar akışla okunur, CRC bozulması fail-closed", async () => {
  const metin = Buffer.from("a\tb\nç\td\n", "utf8"), sik = zlib.deflateRawSync(metin), ad = Buffer.from("alternateNamesV2.txt");
  const crc = zlib.crc32(metin);
  const yerel = Buffer.alloc(30); yerel.writeUInt32LE(0x04034b50, 0); yerel.writeUInt16LE(8, 8); yerel.writeUInt32LE(crc, 14); yerel.writeUInt32LE(sik.length, 18); yerel.writeUInt32LE(metin.length, 22); yerel.writeUInt16LE(ad.length, 26);
  const merkez = Buffer.alloc(46); merkez.writeUInt32LE(0x02014b50, 0); merkez.writeUInt16LE(8, 10); merkez.writeUInt32LE(crc, 16); merkez.writeUInt32LE(sik.length, 20); merkez.writeUInt32LE(metin.length, 24); merkez.writeUInt16LE(ad.length, 28);
  const govde = Buffer.concat([yerel, ad, sik]), dizin = Buffer.concat([merkez, ad]);
  const son = Buffer.alloc(22); son.writeUInt32LE(0x06054b50, 0); son.writeUInt16LE(1, 8); son.writeUInt16LE(1, 10); son.writeUInt32LE(dizin.length, 12); son.writeUInt32LE(govde.length, 16);
  const klasor = await fs.mkdtemp(path.join(os.tmpdir(), "zip-test-")), dosya = path.join(klasor, "t.zip");
  try {
    await fs.writeFile(dosya, Buffer.concat([govde, dizin, son]));
    const satirlar = []; await zipSatirlari(dosya, "alternateNamesV2.txt", (s) => satirlar.push(s));
    assert.deepEqual(satirlar, ["a\tb", "ç\td"]);
    await assert.rejects(zipSatirlari(dosya, "yok.txt", () => {}), /ZIP içinde yok/);
    merkez.writeUInt32LE((crc ^ 1) >>> 0, 16);
    await fs.writeFile(dosya, Buffer.concat([govde, Buffer.concat([merkez, ad]), son]));
    await assert.rejects(zipSatirlari(dosya, "alternateNamesV2.txt", () => {}), /CRC/);
  } finally { await fs.rm(klasor, { recursive: true, force: true }); }
});

test("üretilen katalog: yerel NFC adlar (München, Bayern, Wien, Nordrhein-Westfalen, Köln, Zürich) ve KKTC güney dışlaması", async () => {
  const out = "docs/v1/yurtdisi/resmi";
  const oku = async (rel) => JSON.parse(await fs.readFile(path.join(out, rel), "utf8"));
  const bul = (liste, id) => liste.find((x) => x.id === id);
  const [de, deE, at, ch, cyE, cyS, meta] = await Promise.all(["sehirler/13.json", "eyaletler/13.json", "sehirler/35.json", "sehirler/49.json", "eyaletler/1.json", "sehirler/1.json", "meta.json"].map(oku));
  assert.equal(bul(de, 2867714).adYerel, "München");
  assert.equal(bul(deE, 2951839).adYerel, "Bayern");
  assert.equal(bul(at, 2761369).adYerel, "Wien");
  assert.equal(bul(deE, 2861876).adYerel, "Nordrhein-Westfalen");
  assert.equal(bul(de, 2886242).adYerel, "Köln");
  assert.equal(bul(ch, 2657896).adYerel, "Zürich");
  for (const [l, id] of [[de, 2867714], [deE, 2951839], [at, 2761369], [de, 2886242], [ch, 2657896]]) assert.equal(bul(l, id).adYerel, bul(l, id).adYerel.normalize("NFC"));
  const cyAdlar = cyS.flatMap((s) => [s.ad, s.adYerel]).join("|");
  for (const guney of [/Limass?ol/i, /Larna[ck]a/i, /Paphos|Pafos|\bBaf\b/i, /Paral[ií]mni/i, /Ayia Napa|Agia Napa/i, /Protaras/i]) assert.doesNotMatch(cyAdlar, guney);
  for (const id of [146384, 146400, 146214, 146209]) assert.equal(bul(cyS, id), undefined);
  assert.ok(cyE.every((e) => !["CY.03", "CY.05", "CY.06"].includes(e.kod)));
  assert.ok(cyS.every((s) => kktcKuzeyMi({ geonameId: s.id, ad: s.ad, adAscii: s.adYerel, lat: s.lat, lon: s.lon, admin1: (s.admin1Kaynak ?? s.admin1Kodu).slice(3) })));
  for (const ad of ["Girne", "Gazimağusa", "Güzelyurt", "İskele", "Lefke", "Lefkoşa"]) assert.ok(cyS.some((s) => s.adYerel === ad), ad);
  assert.ok(meta.capalar.filter((c) => c.countryId === 1).every((c) => !["LIMASOL", "LARNAKA", "BAF", "PILE"].includes(c.diyanetAd)));
  assert.equal(meta.caprazTzIhlali, 0); assert.equal(meta.kirikIdSayisi, 0); assert.equal(meta.kktcGuneyIhlali, 0);
  assert.ok(meta.toplam.capalananDiyanet > 3210);
});
