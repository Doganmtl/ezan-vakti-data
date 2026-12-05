import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { kompaktAnahtar, admin1Parse, citiesParse, diyanetCapalariniKoordinatla, yakinCapaBul, resmiKatalogUret, resmiKatalogDogrula,
  yerelDiller, yerelAdSec, alternatifAdSatiriParse, alternatifAdlarIndeksle, kktcKuzeyMi, diyanetAdVaryantlari, KKTC_ILCELER, azYazim, bozukAdMi, copAdMi,
  kisaltmaAc, damerauLevenshtein, adSozluguDogrula, BOS_SOZLUK, toleransliCapalar, komsuIhlalleri, adAnahtari, arapcaSade } from "../scripts/resmi/yurtdisi-resmi-esle-motor.mjs";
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

test("gerçek eyalet (US/CA/DE): eyalet dışı adaş şehre ülke-nüfus çapası yok; ikincil havuz eyaletiyle bulur (8671/8693/8798)", () => {
  const usAdm = admin1Parse(["US.CO\tColorado\tColorado\t201", "US.MO\tMissouri\tMissouri\t202", "US.CT\tConnecticut\tConnecticut\t203",
    "US.NJ\tNew Jersey\tNew Jersey\t204", "US.ME\tMaine\tMaine\t205", "DE.06\tLower Saxony\tLower Saxony\t206", "DE.05\tHesse\tHesse\t207"].join("\n"));
  const ey = [{ id: 587, ad: "COLORADO" }, { id: 588, ad: "CONNECTICUT" }, { id: 601, ad: "MAINE" }].map((e) => ({ ...e, countryId: 33, iso2: "US" }));
  const ds = [[8671, "SPRINGFIELD", 587], [8693, "VERNON", 588], [8798, "CAMDEN", 601]].map(([vakitIlceId, ad, stateId]) => ({ ad, stateId, countryId: 33, iso2: "US", vakitIlceId }));
  const us = (o) => satir({ iso2: "US", ...o });
  // cities5000: yalnız başka eyaletteki adaşlar (eski yanlış çapalar: Springfield MO, Verona NJ ~ "Vernon" alt adı, Camden NJ).
  const birincil = citiesParse([us({ id: 4409896, ad: "Springfield", admin1: "MO", lat: 37.21533, lon: -93.29824, nufus: 170188, tz: "America/Chicago" }),
    us({ id: 5105809, ad: "Verona", alt: "Vernon", admin1: "NJ", lat: 40.82982, lon: -74.24015, nufus: 13545, tz: "America/New_York" }),
    us({ id: 4501018, ad: "Camden", admin1: "NJ", lat: 39.92595, lon: -75.11962, nufus: 76119, tz: "America/New_York" })].join("\n"));
  const ilk = diyanetCapalariniKoordinatla({ diyanetEyaletler: ey, diyanetSehirler: ds, geonamesAdmin1: usAdm, geonamesSehirler: birincil });
  assert.deepEqual(ilk.capalar, []);
  assert.deepEqual(ilk.eslesmeyenler.map((e) => [e.vakitIlceId, e.sebep, e.admin1Kodu]),
    [[8671, "eyalet-uyumsuz-aday", "US.CO"], [8693, "eyalet-uyumsuz-aday", "US.CT"], [8798, "eyalet-uyumsuz-aday", "US.ME"]]);
  // cities500: kendi eyaletindeki yerleşim eyalet doğrulamalı (tam-eyalet) çapa olur; VERNON için CT'de ad yoksa çapasız kalır.
  const ikincil = citiesParse([us({ id: 5440032, ad: "Springfield", admin1: "CO", lat: 37.40835, lon: -102.61436, nufus: 1396, tz: "America/Denver" }),
    us({ id: 4959908, ad: "Camden", admin1: "ME", lat: 44.2098, lon: -69.06476, nufus: 3570, tz: "America/New_York" })].join("\n"));
  const ikinci = diyanetCapalariniKoordinatla({ diyanetEyaletler: ey, diyanetSehirler: ds, geonamesAdmin1: usAdm, geonamesSehirler: ikincil, ulkeSeviyesiTekil: true, kaynak: "cities500" });
  assert.deepEqual(ikinci.capalar.map((c) => [c.vakitIlceId, c.geonameId, c.admin1, c.capaYontemi, c.tz]),
    [[8671, 5440032, "CO", "tam-eyalet", "America/Denver"], [8798, 4959908, "ME", "tam-eyalet", "America/New_York"]]);
  assert.deepEqual(ikinci.eslesmeyenler.map((e) => [e.vakitIlceId, e.sebep]), [[8693, "ad-eslesmesi-yok"]]);
  // Ad karşılaştırmasıyla çözülmeyen DE eyaleti (NIEDERSACHSEN ↔ Lower Saxony) sabit tabloyla çözülür: HESSEN'deki adaş reddedilir.
  const deEy = [{ id: 857, ad: "NIEDERSACHSEN", countryId: 13, iso2: "DE" }];
  const deS = citiesParse(satir({ id: 1, ad: "Kirchdorf", iso2: "DE", admin1: "05", tz: "Europe/Berlin", lat: 50.5, lon: 9.5 }));
  const de = diyanetCapalariniKoordinatla({ diyanetEyaletler: deEy, diyanetSehirler: [{ ad: "KIRCHDORF", stateId: 857, countryId: 13, iso2: "DE", vakitIlceId: 10033 }], geonamesAdmin1: usAdm, geonamesSehirler: deS });
  assert.deepEqual(de.eslesmeyenler.map((e) => [e.sebep, e.admin1Kodu]), [["eyalet-uyumsuz-aday", "DE.06"]]);
  // Eyaleti bilinen kayıt komşu kapısında yalnız kendi eyaletindeki büyük şehirle karşılaştırılır.
  const buyuk = (admin1Kodu) => ({ id: 2, ad: "Springfield", adYerel: "Springfield", countryId: 33, admin1Kodu, eslemeYontemi: "yakin-konum", nufus: 170188, vakitIlceId: 1 });
  const e = { countryId: 33, ad: "SPRINGFIELD", vakitIlceId: 8671, sebep: "eyalet-uyumsuz-aday", admin1Kodu: "US.CO" };
  assert.equal(komsuIhlalleri([buyuk("US.MO")], [e], (x) => [x.ad]).length, 0);
  assert.equal(komsuIhlalleri([buyuk("US.CO")], [e], (x) => [x.ad]).length, 1);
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
  assert.deepEqual(resmiKatalogDogrula(k, diyanet()), { caprazTzIhlali: 0, kirikIdSayisi: 0, kktcGuneyIhlali: 0, bozukAdSayisi: 0, komsuIhlali: 0 });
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

test("üretilen 207 ülke kataloğu: gerçek yerel kimlik, NFC, çapa, tz/DST, mesafe ve sayaç bütünlüğü", async () => {
  const out = "docs/v1/yurtdisi/resmi";
  const oku = async (rel) => JSON.parse(await fs.readFile(path.join(out, rel), "utf8"));
  const ulkeler = await oku("ulkeler.json"), meta = await oku("meta.json");
  const eyaletler = {}, sehirler = {};
  for (const u of ulkeler) { eyaletler[u.id] = await oku(`eyaletler/${u.id}.json`); sehirler[u.id] = await oku(`sehirler/${u.id}.json`); }
  const { esleme, diyanetVerisi } = await diyanetYerelOku();
  assert.equal(ulkeler.length, 207);
  assert.deepEqual(ulkeler.map((u) => u.id).sort((a, b) => a - b), esleme.ulkeler.map((u) => u.countryId).sort((a, b) => a - b));
  // Diyanet ham kataloğu tamam (aad816e: 207 ülke, 7.739 şehir); her kayıt ya çapalı ya gerekçeli eşleşmesiz.
  assert.equal(diyanetVerisi.sehirler.length, 7739);
  assert.equal(meta.toplam.diyanetSehir, 7739);
  assert.equal(meta.capalar.length + meta.eslesmeyenDiyanet.length, 7739);
  for (const u of ulkeler) assert.equal(u.iso2, esleme.ulkeler.find((x) => x.countryId === u.id).iso2);
  assert.ok(meta.istatistikler.every((i) => i.capalananDiyanet > 0), "her ülkede en az bir çapa");
  assert.equal(meta.kaynaklar.geonames.lisans, "CC-BY-4.0");
  assert.equal(meta.kaynaklar.diyanet.canliIstek, 0);
  assert.deepEqual(resmiKatalogDogrula({ ulkeler, eyaletler, sehirler, meta }, diyanetVerisi), { caprazTzIhlali: 0, kirikIdSayisi: 0, kktcGuneyIhlali: 0, bozukAdSayisi: 0, komsuIhlali: 0 });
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
  // Diyanet eyaleti (ENGLAND) çözülür ve adaylar başka eyalette (SCT): belirsiz değil, eyalet uyumsuz.
  assert.equal(b.meta.eslesmeyenDiyanet[0].sebep, "eyalet-uyumsuz-aday");
  const b2 = resmiKatalogUret({ faz1Ulkeler: [ulke], diyanetVerisi: diyanet("DUP", "UNKNOWN"), geonamesAdmin1: adm(), geonamesSehirler: birincil, geonamesSehirlerIkincil: belirsiz });
  assert.equal(b2.meta.eslesmeyenDiyanet[0].sebep, "belirsiz-ulke-adayi");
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
  // Eyaletler KKTC'nin 6 resmî ilçesidir; yerleşimler ilçeye GeoNames kimliğiyle atanır (Pérgamos/Beyarmudu → Gazimağusa).
  assert.deepEqual(k.eyaletler[1].map((e) => e.adYerel).sort(), ["Gazimağusa", "Girne", "Güzelyurt", "Lefke", "Lefkoşa", "İskele"].sort());
  assert.ok(k.eyaletler[1].every((e) => /^KKTC\.[A-Z]+$/.test(e.kod)));
  const pergamos = k.sehirler[1].find((s) => s.ad === "Pérgamos");
  assert.equal(pergamos.eyaletId, 146617); assert.equal(pergamos.admin1Kodu, "CY.03"); assert.ok(!("admin1Kaynak" in pergamos));
  assert.equal(k.sehirler[1].find((s) => s.ad === "Kyrenia").eyaletId, 146412);
  assert.ok(k.meta.capalar.every((c) => !["LIMASOL", "LARNAKA", "BAF"].includes(c.diyanetAd)));
  assert.deepEqual(k.meta.eslesmeyenDiyanet.filter((e) => e.sebep === "kktc-guney-dislandi").map((e) => e.ad).sort(), ["BAF", "LARNAKA", "LIMASOL"]);
  assert.deepEqual(resmiKatalogDogrula(k, cyDiyanet()), { caprazTzIhlali: 0, kirikIdSayisi: 0, kktcGuneyIhlali: 0, bozukAdSayisi: 0, komsuIhlali: 0 });
  const ilceDisi = structuredClone(k); ilceDisi.sehirler[1].find((s) => s.ad === "Kyrenia").eyaletId = 146617;
  assert.throws(() => resmiKatalogDogrula(ilceDisi, cyDiyanet()), /kktcGuneyIhlali=1/);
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
  assert.equal(cyE.length, 6);
  assert.ok(cyS.every((s) => kktcKuzeyMi({ geonameId: s.id, ad: s.ad, adAscii: s.adYerel, lat: s.lat, lon: s.lon, admin1: s.admin1Kodu.slice(3) })));
  assert.deepEqual(cyE.map((e) => e.adYerel).sort(), KKTC_ILCELER.map((e) => e.ad).sort());
  for (const ad of ["Girne", "Gazimağusa", "Güzelyurt", "İskele", "Lefke", "Lefkoşa"]) assert.ok(cyS.some((s) => s.adYerel === ad), ad);
  assert.ok(meta.capalar.filter((c) => c.countryId === 1).every((c) => !["LIMASOL", "LARNAKA", "BAF", "PILE"].includes(c.diyanetAd)));
  assert.equal(meta.caprazTzIhlali, 0); assert.equal(meta.kirikIdSayisi, 0); assert.equal(meta.kktcGuneyIhlali, 0);
  assert.ok(meta.toplam.capalananDiyanet > 3210);
});

// ---- Tüm dünya temizliği: çöp/semt filtresi, ad sözlüğü, yazım toleransı, yayın kapıları ----
const satirKod = (o, kod) => satir(o).split("\t").map((x, i) => i === 7 ? kod : x).join("\t");

test("çöp/semt filtresi: PPLX/PPLH/PPLQ/PPLW, düzeltme notu, Ct/Highway/WMATA, arrondissement/Kreis ve ülke dışı kayıt dışlanır", () => {
  const metin = [satirKod({ id: 1, ad: "Altstadt" }, "PPLX"), satirKod({ id: 2, ad: "Old Fort" }, "PPLH"), satirKod({ id: 3, ad: "Ruin" }, "PPLQ"), satirKod({ id: 4, ad: "Lost" }, "PPLW"),
    satir({ id: 5, ad: "Leeds DUPLICATE OF 2644688" }), satir({ id: 6, ad: "Ct 0003" }), satir({ id: 7, ad: "Highway 17" }), satir({ id: 8, ad: "Metro WMATA Station" }),
    satir({ id: 9, ad: "Dhekelia" }), satir({ id: 10, ad: "Vaduz", iso2: "CH" }), satir({ id: 11, ad: "Paris 05 Panthéon", iso2: "FR" }), satir({ id: 12, ad: "Seen (Kreis 3)", iso2: "CH" }),
    satir({ id: 13, ad: "City of Milford (balance)", iso2: "US" }), satir({ id: 14, ad: "Townsville (historical)", iso2: "US" }), satir({ id: 15, ad: "Leeds" })].join("\n");
  assert.deepEqual(citiesParse(metin, new Set(["GB", "CH", "FR", "US"])).map((s) => s.geonameId), [15]);
  // Çapa havuzu: yalnız PPLX (Diyanet semt kaydının koordinatı) tutulur; kullanıcı listesine girmez.
  assert.deepEqual(citiesParse(metin, new Set(["GB", "CH", "FR", "US"]), { semtDahil: true }).map((s) => s.geonameId), [1, 15]);
  const semtli = citiesParse([satir({ id: 1, ad: "Big Town", nufus: 50000 }), satirKod({ id: 2, ad: "Old Quarter", lat: 52.481, nufus: 9000 }, "PPLX")].join("\n"), null, { semtDahil: true });
  const k = resmiKatalogUret({ faz1Ulkeler: [ulke], diyanetVerisi: diyanet("OLD QUARTER"), geonamesAdmin1: adm(), geonamesSehirler: semtli });
  assert.equal(k.meta.capalar[0].geonameId, 2);
  assert.deepEqual(k.sehirler[15].map((s) => [s.id, s.eslemeYontemi]), [[1, "yakin-konum"]]);
  assert.equal(copAdMi("Street"), false); // Somerset'teki Street kasabası çöp değildir
  assert.equal(copAdMi("Marseille 13eme"), true);
});

test("ad karakter kapısı: AZ ǝ→ə, NFC, tamamı büyük harf, görünmez yön karakteri ve çöp kalıbı bozuk sayılır", () => {
  assert.equal(azYazim("Lǝnkǝran"), "Lənkəran");
  assert.equal(citiesParse(satir({ ad: "Yevlǝx", iso2: "AZ", tz: "Asia/Baku" }), new Set(["AZ"]))[0].ad, "Yevləx");
  for (const ad of ["Lǝnkǝran", "MUNCHEN", "Mu\u0308nchen", "منطقة الرياض\u200E", "", "Ct 12"]) assert.equal(bozukAdMi(ad), true, JSON.stringify(ad));
  for (const ad of ["München", "Lənkəran", "UK", "NY City", "منطقة الرياض", "Sofia"]) assert.equal(bozukAdMi(ad), false, ad);
  assert.equal(alternatifAdSatiriParse(alt(1, 108411, "ar", "منطقة الرياض\u200E", { tercih: "1" })).ad, "منطقة الرياض");
});

test("Diyanet kısaltmaları ve Damerau-Levenshtein", () => {
  assert.equal(kisaltmaAc("LAUF A.D.PEGNITZ"), "LAUF an der PEGNITZ");
  assert.equal(kisaltmaAc("ROTHENBURG O.D.TAUBER"), "ROTHENBURG ob der TAUBER");
  assert.equal(kisaltmaAc("ALTDORF B. NURNBERG"), "ALTDORF bei NURNBERG");
  assert.equal(kisaltmaAc("HORB-NECKAR"), "HORB am NECKAR");
  assert.equal(kisaltmaAc("CLICHY S/BOIS"), "CLICHY sous BOIS");
  assert.equal(kisaltmaAc("POTSDAM"), null);
  assert.equal(damerauLevenshtein("postdam", "potsdam"), 1); // komşu harf yer değiştirmesi tek işlem
  assert.equal(damerauLevenshtein("jacksonvillee", "jacksonville"), 1);
  assert.equal(damerauLevenshtein("abcdef", "uvwxyz", 2), 3); // erken çıkış: azami + 1
});

test("ad sözlüğü yapı doğrulaması: tür, gerekçe, tekrar ve bozuk yerel ad reddedilir", () => {
  assert.equal(adSozluguDogrula(BOS_SOZLUK), BOS_SOZLUK);
  const capa = (o = {}) => ({ surum: 1, capa: [{ iso2: "AE", diyanet: "DUBAYI", geonameId: 292223, tur: "ekzonim", ...o }], reddet: [], yerelAd: [] });
  assert.ok(adSozluguDogrula(capa()));
  assert.throws(() => adSozluguDogrula(capa({ tur: "tahmin" })), /çapası/);
  assert.throws(() => adSozluguDogrula(capa({ iso2: "ARE" })), /kaydı/);
  assert.throws(() => adSozluguDogrula({ ...capa(), reddet: [{ iso2: "AE", diyanet: "DUBAYI", sebep: "x" }] }), /tekrarlı/);
  assert.throws(() => adSozluguDogrula({ ...BOS_SOZLUK, reddet: [{ iso2: "DK", diyanet: "HORSENS (Aalborg)", sebep: " " }] }), /gerekçesiz/);
  assert.throws(() => adSozluguDogrula({ ...BOS_SOZLUK, yerelAd: [{ geonameId: 584649, adYerel: "YEVLAX", gerekce: "x" }] }), /yerel ad/);
  assert.throws(() => adSozluguDogrula({ ...BOS_SOZLUK, yerelAd: [{ geonameId: 584649, adYerel: "Yevlax", gerekce: "" }] }), /yerel ad/);
  assert.throws(() => adSozluguDogrula({ surum: 2, capa: [], reddet: [], yerelAd: [] }), /geçersiz ad sözlüğü/);
});

test("ad sözlüğü üretimde: ekzonim çapası kimliğe sabitlenir, red komşu kapısından muaftır, bilinmeyen anahtar ve kimlik fail-closed", () => {
  const ss = citiesParse([satir({ id: 11, ad: "Plymouth", lat: 50.37, lon: -4.14, nufus: 260000 }), satir({ id: 12, ad: "Plympton", lat: 50.39, lon: -4.05, nufus: 30000 })].join("\n"));
  const d = { eyaletler: [{ id: 20, ad: "ENGLAND", countryId: 15, iso2: "GB" }], sehirler: [
    { ad: "PLYMMOUTH", stateId: 20, countryId: 15, iso2: "GB", vakitIlceId: 501 }, { ad: "PLYMPTON ST MAURICE", stateId: 20, countryId: 15, iso2: "GB", vakitIlceId: 502 }] };
  const sozluk = { surum: 1, capa: [{ iso2: "GB", diyanet: "PLYMMOUTH", geonameId: 11, tur: "yazim" }], reddet: [{ iso2: "GB", diyanet: "PLYMPTON ST MAURICE", sebep: "semt" }], yerelAd: [{ geonameId: 12, adYerel: "Plympton", gerekce: "test" }] };
  const k = resmiKatalogUret({ faz1Ulkeler: [ulke], diyanetVerisi: d, geonamesAdmin1: adm(), geonamesSehirler: ss, adSozlugu: sozluk });
  const c = k.meta.capalar.find((x) => x.vakitIlceId === 501);
  assert.equal(c.geonameId, 11); assert.equal(c.capaYontemi, "sozluk-yazim"); assert.equal(c.eslemeSeviyesi, 0);
  assert.equal(k.meta.eslesmeyenDiyanet[0].sebep, "sozluk-red");
  assert.equal(k.sehirler[15].find((s) => s.id === 12).adYerel, "Plympton");
  assert.equal(k.meta.istatistikler[0].capalananSozluk, 1);
  assert.throws(() => resmiKatalogUret({ faz1Ulkeler: [ulke], diyanetVerisi: d, geonamesAdmin1: adm(), geonamesSehirler: ss,
    adSozlugu: { ...sozluk, capa: [{ iso2: "GB", diyanet: "PLYMMOUTH", geonameId: 999, tur: "yazim" }] } }), /havuzunda yok/);
  assert.throws(() => resmiKatalogUret({ faz1Ulkeler: [ulke], diyanetVerisi: d, geonamesAdmin1: adm(), geonamesSehirler: ss,
    adSozlugu: { ...sozluk, capa: [...sozluk.capa, { iso2: "GB", diyanet: "NOWHERE", geonameId: 11, tur: "yazim" }] } }), /NOWHERE|eşleşmeyen sözlük|kullanılmayan/i);
  assert.throws(() => resmiKatalogUret({ faz1Ulkeler: [ulke], diyanetVerisi: d, geonamesAdmin1: adm(), geonamesSehirler: ss,
    adSozlugu: { ...sozluk, yerelAd: [{ geonameId: 77, adYerel: "Yok", gerekce: "test" }] } }), /katalogda olmayan/);
});

test("yazım toleransı (DL ≤ 2): aynı eyalet admin1 + aynı tz + tek aday; farklı tz, çoklu aday ve kısa adda çapa yok", () => {
  const capa = (id, admin1 = "07", tz = "Europe/Berlin") => ({ stateId: 7, geonameId: id, admin1, tz, vakitIlceId: id });
  const capalar = [capa(1), capa(2), capa(3)];
  const havuz = (satirlar) => citiesParse(satirlar.join("\n"), new Set(["DE"]));
  const e = (ad, vakitIlceId = 900) => ({ countryId: 13, iso2: "DE", stateId: 7, vakitIlceId, ad, sebep: "ad-eslesmesi-yok" });
  const de = (o) => satir({ iso2: "DE", admin1: "07", tz: "Europe/Berlin", ...o });
  const tek = toleransliCapalar({ eslesmeyenler: [e("CLOPENBURG")], capalar, havuzlar: [["cities5000", havuz([de({ id: 50, ad: "Cloppenburg" })])]] });
  assert.equal(tek.capalar.length, 1); assert.equal(tek.capalar[0].geonameId, 50); assert.equal(tek.capalar[0].eslemeSeviyesi, 6);
  // Başka admin1 (eyalet çoğunluğu 07) ve başka tz reddedilir
  assert.equal(toleransliCapalar({ eslesmeyenler: [e("CLOPENBURG")], capalar, havuzlar: [["cities5000", havuz([de({ id: 50, ad: "Cloppenburg", admin1: "06" })])]] }).capalar.length, 0);
  assert.equal(toleransliCapalar({ eslesmeyenler: [e("CLOPENBURG")], capalar, havuzlar: [["cities5000", havuz([de({ id: 50, ad: "Cloppenburg", tz: "Europe/Busingen" })])]] }).capalar.length, 0);
  // Eşit mesafede iki aday: belirsiz
  const iki = toleransliCapalar({ eslesmeyenler: [e("WAYNESBRO")], capalar, havuzlar: [["cities5000", havuz([de({ id: 51, ad: "Waynesboro" }), de({ id: 52, ad: "Waynesbrou" })])]] });
  assert.equal(iki.capalar.length, 0); assert.equal(iki.eslesmeyenler[0].sebep, "tolerans-belirsiz");
  // Kısa ad (<6) ve 8 harften kısa adda 2 düzenleme: çapa yok
  assert.equal(toleransliCapalar({ eslesmeyenler: [e("HOVEL")], capalar, havuzlar: [["cities5000", havuz([de({ id: 53, ad: "Hövel" })])]] }).capalar.length, 0);
  assert.equal(toleransliCapalar({ eslesmeyenler: [e("FINDORF")], capalar, havuzlar: [["cities5000", havuz([de({ id: 54, ad: "Fitdorph" })])]] }).capalar.length, 0);
  // Kesik kısaltma öneki: GARMISCH-PART. → Garmisch-Partenkirchen
  const kesik = toleransliCapalar({ eslesmeyenler: [e("GARMISCH-PART.")], capalar, havuzlar: [["cities5000", havuz([de({ id: 55, ad: "Garmisch-Partenkirchen" })])]] });
  assert.equal(kesik.capalar[0]?.geonameId, 55);
  // Zaten çapalı kimlik tekrar çapalanmaz
  assert.equal(toleransliCapalar({ eslesmeyenler: [e("CLOPENBURG")], capalar: [...capalar, capa(50)], havuzlar: [["cities5000", havuz([de({ id: 50, ad: "Cloppenburg" })])]] }).capalar.length, 0);
});

test("komşu kapısı: kendi Diyanet kaydı olan büyük şehir komşuya bağlanırsa ihlal; küçük yer ve muaf sebepler sayılmaz", () => {
  const s = (o) => ({ id: 1, ad: "Potsdam", adYerel: "Potsdam", countryId: 13, eslemeYontemi: "yakin-konum", nufus: 180000, vakitIlceId: 5, ...o });
  const e = (o) => ({ countryId: 13, ad: "POSTDAM", vakitIlceId: 9, sebep: "ad-eslesmesi-yok", ...o });
  const adlar = (x) => [x.ad, x.adYerel];
  assert.equal(komsuIhlalleri([s()], [e()], adlar).length, 1);
  assert.equal(komsuIhlalleri([s({ nufus: 9000 })], [e()], adlar).length, 0);
  assert.equal(komsuIhlalleri([s({ eslemeYontemi: "dogrudan" })], [e()], adlar).length, 0);
  assert.equal(komsuIhlalleri([s()], [e({ sebep: "sozluk-red" })], adlar).length, 0);
  assert.equal(komsuIhlalleri([s()], [e({ countryId: 21 })], adlar).length, 0);
});

test("yerel ad: Latin dışı (Arapça) aday boş kompakt anahtarla elenmez; hareke sadeleşir; BG/MK Kiril aday Latin listede seçilmez", () => {
  assert.equal(adAnahtari("Jeddah"), "jeddah"); assert.ok(adAnahtari("جدة")); assert.ok(adAnahtari("София"));
  const ar = [{ id: 1, dil: "ar", ad: "جدة", tercih: false, kisa: false }, { id: 2, dil: "ar", ad: "جدّة", tercih: false, kisa: false }];
  assert.deepEqual(yerelAdSec({ ad: "Jeddah", adlar: ar, diller: ["ar"], iso2: "SA", geonameId: 105343, digerAdlar: new Map() }), { ad: "جدة", kaynak: "yerel-dil" });
  assert.equal(yerelAdSec({ ad: "Ras Al Khaimah", adlar: [{ id: 3, dil: "ar", ad: "رَأْس ٱلْخَيْمَة", tercih: true, kisa: false }], diller: ["ar"], iso2: "AE" }).ad, "رأس الخيمة");
  assert.equal(arapcaSade("إِمَـارَة ٱلْفُجَيْرَة"), "إمارة الفجيرة");
  assert.equal(arapcaSade("ٲبو عريش"), "أبو عريش");
  const bg = [{ id: 4, dil: "bg", ad: "София", tercih: true, kisa: false }];
  assert.deepEqual(yerelAdSec({ ad: "Sofia", adlar: bg, diller: ["bg"], iso2: "BG" }), { ad: "Sofia", kaynak: "geonames-ad" });
  assert.equal(citiesParse(satir({ ad: "Арачиново", ascii: "Arachinovo", iso2: "MK", tz: "Europe/Skopje" }), new Set(["MK"]))[0].ad, "Arachinovo");
  // Başka yerleşimin adı yerel ad olamaz (Yevlax için hatalı "Gəncə")
  const diger = new Map([[adAnahtari("Gəncə"), new Set([587084])]]);
  assert.equal(yerelAdSec({ ad: "Yevlakh", adlar: [{ id: 5, dil: "az", ad: "Gəncə", tercih: true, kisa: false }], diller: ["az"], iso2: "AZ", geonameId: 584649, digerAdlar: diger }).ad, "Yevlakh");
  assert.deepEqual(yerelAdSec({ ad: "Yevlakh", adlar: [], diller: ["az"], iso2: "AZ", ozel: "Yevlax" }), { ad: "Yevlax", kaynak: "duzeltme" });
});

test("üretilen katalog: kullanıcı listesindeki ekzonim/yazım/tarihî ad kayıtları doğru şehre çapalı, yerel adlar düzgün, çöp satır 0", async () => {
  const out = "docs/v1/yurtdisi/resmi";
  const oku = async (rel) => JSON.parse(await fs.readFile(path.join(out, rel), "utf8"));
  const meta = await oku("meta.json"), ulkeler = await oku("ulkeler.json");
  const capa = (ad) => meta.capalar.find((c) => c.diyanetAd === ad);
  for (const [ad, geonameId] of [["DUBAYI", 292223], ["JACKSONVILLEE", 4160021], ["QUEBECK", 6325494], ["POSTDAM", 2852458], ["PLYMMOUTH", 2640194],
    ["İPEK", 787157], ["YAKOVA", 791646], ["ISLIMYELI(Sliven)", 727079], ["DOBRUCA (Tolbukhin)", 726418], ["ESKIZAGRA", 726848], ["FREDRICKSTAD", 3156529]]) {
    assert.equal(capa(ad)?.geonameId, geonameId, ad);
  }
  assert.equal(meta.toplam.capalananSozluk >= 100, true);
  // TABAN reddi alan 3 ABD kaydı kendi Diyanet eyaletinde: SPRINGFIELD/CO, VERNON/CT (Vernon kasabası merkezi Rockville), CAMDEN/ME.
  const id = (n) => meta.capalar.find((c) => c.vakitIlceId === n);
  for (const [n, geonameId, admin1, tz, lon] of [[8671, 5440032, "CO", "America/Denver", -102.61436], [8693, 4841628, "CT", "America/New_York", -72.44953],
    [8798, 4959908, "ME", "America/New_York", -69.06476]]) {
    assert.deepEqual([id(n)?.geonameId, id(n)?.admin1, id(n)?.tz, id(n)?.lon], [geonameId, admin1, tz, lon], String(n));
  }
  // Eyaleti çözülen Diyanet kaydı (US/CA/DE) artık hiçbir zaman başka eyaletteki adaşa ülke-nüfus çapası almaz.
  assert.deepEqual(meta.capalar.filter((c) => c.capaYontemi === "ulke-nufus" && ["US", "CA", "DE"].includes(c.iso2)), []);
  const sehir = async (cid, id) => (await oku(`sehirler/${cid}.json`)).find((s) => s.id === id);
  const eyalet = async (cid, id) => (await oku(`eyaletler/${cid}.json`)).find((e) => e.id === id);
  assert.equal((await sehir(93, 292223)).adYerel, "دبي");
  assert.equal((await sehir(18, 787157)).adYerel, "Pejë"); assert.equal((await sehir(18, 791646)).adYerel, "Gjakovë");
  assert.equal((await sehir(18, 786714)).adYerel, "Prishtinë"); assert.equal((await sehir(18, 784759)).adYerel, "Ferizaj");
  assert.equal((await sehir(44, 727079)).adYerel, "Sliven"); assert.equal((await sehir(5, 584649)).adYerel, "Yevlax");
  assert.equal((await eyalet(13, 2862926)).adYerel, "Niedersachsen");
  assert.equal((await sehir(33, 5373492)).adYerel, "Jurupa Valley");
  assert.equal((await sehir(64, 105343)).adYerel, "جدة");
  assert.deepEqual((await oku("eyaletler/1.json")).map((e) => e.adYerel).sort(), ["Gazimağusa", "Girne", "Güzelyurt", "Lefke", "Lefkoşa", "İskele"].sort());
  let cop = 0, kiril = 0;
  for (const u of ulkeler) for (const x of [...await oku(`eyaletler/${u.id}.json`), ...await oku(`sehirler/${u.id}.json`)]) {
    if (bozukAdMi(x.ad) || bozukAdMi(x.adYerel)) cop++;
    if (["BG", "MK"].includes(u.iso2) && /\p{Script=Cyrillic}/u.test(x.ad + x.adYerel)) kiril++;
  }
  assert.equal(cop, 0); assert.equal(kiril, 0);
  assert.equal(meta.bozukAdSayisi, 0); assert.equal(meta.komsuIhlali, 0);
  assert.ok(meta.eslesmeyenDiyanet.some((e) => e.ad === "VADUZ" && e.sebep === "ulke-disi"));
});
