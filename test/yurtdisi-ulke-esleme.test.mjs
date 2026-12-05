import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { ulkeEslemeUret, ulkeEslemeDogrula, ISO_TABLOSU } from "../scripts/resmi/yurtdisi-ulke-esleme.mjs";
import { ulkelerTumuDogrula } from "../scripts/yurtdisi-katalog-cek.mjs";

const oku = async (p) => JSON.parse(await fs.readFile(p, "utf8"));
const TUMU = await oku("docs/v1/yurtdisi/ulkeler-tumu.json");
const TABLO = await oku("config/yurtdisi-ulke-esleme.json");
const FAZ1 = (await oku("scripts/yurtdisi-faz1-ulkeler.json")).ulkeler;

test("ulkeler-tumu.json: Diyanet'in 207 ülkesi (Türkiye hariç), tekil kimlik, ham ad", () => {
  const ulkeler = ulkelerTumuDogrula(TUMU);
  assert.equal(ulkeler.length, 207);
  assert.equal(TUMU.ulkeSayisi, 207);
  assert.equal(new Set(ulkeler.map((u) => u.id)).size, 207);
  assert.ok(!ulkeler.some((u) => u.id === 2));
  for (const id of [1, 13, 18, 29, 204, 205, 206]) assert.ok(ulkeler.some((u) => u.id === id), String(id));
});

test("207 ülke eşleme tablosu: depodaki dosya üreticinin çıktısıyla aynı ve doğrulamadan geçer", () => {
  const uretilen = ulkeEslemeUret(TUMU.ulkeler, { faz1: FAZ1 });
  assert.deepEqual(uretilen.ulkeler, TABLO.ulkeler);
  assert.deepEqual(ulkeEslemeDogrula(TABLO, TUMU.ulkeler), { ulkeSayisi: 207 });
  const say = {};
  for (const u of TABLO.ulkeler) say[u.tur] = (say[u.tur] ?? 0) + 1;
  assert.deepEqual(say, { kktc: 1, ulke: 184, "alt-bolge": 2, "bagimli-bolge": 19, "ozel-sehir": 1 });
  // Yalnız Kudüs'ün ISO 3166-1 kodu yoktur; KKTC GeoNames CY kuzey süzgeciyle temsil edilir.
  assert.deepEqual(TABLO.ulkeler.filter((u) => !u.iso2).map((u) => u.countryId), [206]);
  assert.ok(Object.keys(ISO_TABLOSU).length >= 207);
});

test("CLDR Türkçe ve yerel adlar: Faz 1 adları korunur, kısa biçim ve özel kayıtlar doğru", () => {
  const u = new Map(TABLO.ulkeler.map((x) => [x.countryId, x]));
  assert.equal(u.get(13).ad, "Almanya"); assert.equal(u.get(13).adYerel, "Deutschland"); assert.equal(u.get(13).adKaynagi, "faz1");
  assert.equal(u.get(1).ad, "Kuzey Kıbrıs Türk Cumhuriyeti"); assert.equal(u.get(1).yerelDil, "tr"); assert.equal(u.get(1).geonames.suzgec, "kktc-kuzey");
  assert.match(u.get(1).not, /Lefkoşa.*Gazimağusa.*Girne.*Güzelyurt.*İskele.*Lefke/);
  assert.equal(u.get(29).iso3166_2, "UA-43"); assert.equal(u.get(29).tur, "alt-bolge");
  assert.deepEqual(u.get(40).geonames.admin1Haric, ["11", "20"]);
  assert.equal(u.get(204).iso2, "PS"); assert.equal(u.get(204).ad, "Filistin");
  assert.deepEqual(u.get(206).geonames.geonameIdler, [281184]);
  assert.deepEqual(u.get(205).geonames.geonameHaric, [281184]);
  assert.equal(u.get(213).iso3166_2, "SH-AC"); assert.equal(u.get(213).ad, "Ascension Adası");
  assert.equal(u.get(154).ad, "Myanmar");
  assert.equal(u.get(18).iso2, "XK");
  for (const x of TABLO.ulkeler) {
    for (const ad of [x.ad, x.adYerel]) { assert.equal(ad, ad.normalize("NFC")); assert.doesNotMatch(ad, /ǝ/); assert.ok(!/\(/.test(ad), `${x.countryId} ${ad}`); }
  }
  assert.deepEqual(TABLO.ulkeler.filter((x) => x.onayGerekli).map((x) => x.countryId), []); // 6 siyasi sınır kaydı kullanıcı onaylı (Aralık 2026)
});

test("eşleme doğrulaması fail-closed: tekrar, eksik ülke, bozuk ISO, büyük harf ad ve GeoNames çakışması", () => {
  const kopya = () => structuredClone(TABLO);
  const t1 = kopya(); t1.ulkeler.push({ ...t1.ulkeler[0] }); t1.ulkeSayisi++;
  assert.throws(() => ulkeEslemeDogrula(t1), /tekrarlı/);
  const t2 = kopya(); t2.ulkeler.pop(); t2.ulkeSayisi--;
  assert.throws(() => ulkeEslemeDogrula(t2, TUMU.ulkeler), /birebir/);
  const t3 = kopya(); t3.ulkeler[5].iso2 = "xx";
  assert.throws(() => ulkeEslemeDogrula(t3), /iso2/);
  const t4 = kopya(); t4.ulkeler[5].ad = "ALMANYA";
  assert.throws(() => ulkeEslemeDogrula(t4), /büyük harf/);
  const t5 = kopya(); t5.ulkeler.find((x) => x.countryId === 40).geonames = { iso2: "UA" };
  assert.throws(() => ulkeEslemeDogrula(t5), /UA\.11 iki ülkede|UA\.\d+ iki ülkede/);
  assert.throws(() => ulkeEslemeUret([...TUMU.ulkeler, { id: 999, ad: "YOK" }], { faz1: FAZ1 }), /ISO tablosunda olmayan/);
});
