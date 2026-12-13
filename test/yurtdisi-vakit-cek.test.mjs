// Faz 1C: yurt dışı yıllık ofsetli vakit çekici. Ağ yok: sahte kapı (bellek içi) ya da yalnız 127.0.0.1 sahte HTTP sunucusu.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import * as M from "../scripts/resmi/yurtdisi-vakit-motor.mjs";
import { argumanlariCoz, vakitCekCalistir, resmiKapiKur, cikisKodu } from "../scripts/yurtdisi-vakit-cek.mjs";
import { sozlesme2Dogrula, gunlerKesintisiz, surumHesapla } from "../scripts/resmi/sozlesme2.mjs";
import { gunEkle, isoTarih } from "../scripts/v1-dogrulama.mjs";
import * as O from "../scripts/resmi/yurtdisi-ofset.mjs";

const calistir = promisify(execFile);
const SOZ = JSON.parse(await fs.readFile("config/awqat-sozlesme.json", "utf8"));
const BUGUN = "2027-01-10"; // aralık Mart ve Ekim/Kasım DST geçişlerini içerir
/** Test hedeflerinin konumları (resmi/meta.json çapalarıyla aynı). 8573/8574 Alabama: America/Chicago. */
const KONUM = {
  11002: { lat: 52.52437, lon: 13.41053, tz: "Europe/Berlin" }, 11003: { lat: 52.39886, lon: 13.06566, tz: "Europe/Berlin" },
  8573: { lat: 32.60986, lon: -85.48078, tz: "America/Chicago" }, 8574: { lat: 33.52066, lon: -86.80249, tz: "America/Chicago" },
};
const kisa = (iso) => iso.split("-").reverse().join(".");
/** Şehrin o yılki kış (15 Ocak) ofseti: DST uygulamayan Diyanet'in sabit taban ofseti. */
const kisOfseti = (tz, iso) => O.ianaOfsetDk(tz, iso.slice(0, 4) + "-01-15");

/**
 * Sahte DateRange yanıtı (Awqat alan adlarıyla; gregorianDateLongIso8601 canlıdaki gibi İstanbul +03:00). Vakitler güneş öğlesinden
 * üretilir: öğle = UTC güneş öğlesi + 5 dk + taban(iso). Varsayılan taban: kış ofseti sabit (Diyanet'in DST'siz davranışı).
 * bozuk: { isoYok, isoBozuk, sira, ogleKaydir: { iso, dk }, taban: (iso) => dk, yatsi: { iso, saat }, imsak: { iso, saat } }
 */
function hamYanit(g, konum, bozuk = {}) {
  const taban = bozuk.taban ?? ((d) => kisOfseti(konum.tz, d));
  const gunler = [];
  for (let i = 0; i < 365; i++) {
    const d = gunEkle(g.ilk, i);
    let ogle = Math.round(O.gunesOglesiUtcDk(d, konum.lon) + 5 + taban(d));
    if (bozuk.ogleKaydir?.iso === d) ogle += bozuk.ogleKaydir.dk;
    const s = (dk) => O.saatDk(dk);
    const x = { cityId: g.cityId, gregorianDateShort: kisa(d), gregorianDateLongIso8601: `${d}T00:00:00.0000000+03:00`,
      hijriDateLong: "1 Recep 1448", fajr: s(ogle - 390), sunrise: s(ogle - 300), dhuhr: s(ogle), asr: s(ogle + 180), maghrib: s(ogle + 330), isha: s(ogle + 420) };
    if (bozuk.isoYok === d) delete x.gregorianDateLongIso8601;
    if (bozuk.isoBozuk === d) x.gregorianDateLongIso8601 = `${d}T00:00:00+01:07`;
    if (bozuk.sira === d) x.asr = x.sunrise;
    if (bozuk.yatsi?.iso === d) x.isha = bozuk.yatsi.saat;
    if (bozuk.imsak?.iso === d) x.fajr = bozuk.imsak.saat;
    gunler.push(x);
  }
  return gunler;
}

async function katalogKur(dir) {
  const k = path.join(dir, "katalog");
  const yaz = async (p, d) => { await fs.mkdir(path.dirname(path.join(k, p)), { recursive: true }); await fs.writeFile(path.join(k, p), JSON.stringify(d)); };
  await yaz("ulkeler.json", [{ id: 13, ad: "Almanya", adYerel: "ALMANYA", iso2: "DE" }, { id: 33, ad: "ABD", adYerel: "ABD", iso2: "US" }]);
  await yaz("eyaletler/13.json", [{ id: 850, ad: "BERLIN", adYerel: "BERLIN" }]);
  await yaz("eyaletler/33.json", [{ id: 581, ad: "ALABAMA", adYerel: "ALABAMA" }]);
  // 11004 çapasız, 11005 geçersiz tz'li çapa: ikisi de hedef değildir (kapsam dışı).
  await yaz("sehirler/850.json", [{ ad: "BERLIN", adYerel: "BERLIN", vakitIlceId: 11002 }, { ad: "POTSDAM", adYerel: "POTSDAM", vakitIlceId: 11003 },
    { ad: "ORANIENBURG", adYerel: "ORANIENBURG", vakitIlceId: 11004 }, { ad: "BOZUKTZ", adYerel: "BOZUKTZ", vakitIlceId: 11005 }]);
  await yaz("sehirler/581.json", [{ ad: "AUBURN", adYerel: "AUBURN", vakitIlceId: 8573 }, { ad: "BIRMINGHAM", adYerel: "BIRMINGHAM", vakitIlceId: 8574 }]);
  // Çapalar: 8574 üç yerleşime, 11002 iki yerleşime hizmet eder; 8573 ve 11003 çapa değil. ABD resmî kataloğu daha büyük.
  await yaz("resmi/sehirler/13.json", [{ id: 1, vakitIlceId: 11002, nufus: 100 }, { id: 2, vakitIlceId: 11002, nufus: 50 }]);
  await yaz("resmi/sehirler/33.json", [{ id: 3, vakitIlceId: 8574, nufus: 10 }, { id: 4, vakitIlceId: 8574, nufus: 10 }, { id: 5, vakitIlceId: 8574, nufus: 10 }, { id: 6, vakitIlceId: null }]);
  await yaz("resmi/meta.json", { surum: 1, capalar: [...Object.entries(KONUM).map(([id, k]) => ({ vakitIlceId: Number(id), ...k })),
    { vakitIlceId: 11005, lat: 52.5, lon: 13.4, tz: "Mars/Olympus" }] });
  return k;
}
const geciciDizin = async (t, ad) => { const d = await fs.mkdtemp(path.join(os.tmpdir(), ad)); t.after(() => fs.rm(d, { recursive: true, force: true })); return d; };
const zamanSayaci = () => { let n = Date.parse("2026-12-04T10:00:00Z"); return () => new Date((n += 1000)).toISOString(); };
/** Bellek içi sahte kapı: istek yok; çağrıları kaydeder. */
function sahteKapi(kayit, uret = (g) => hamYanit(g, KONUM[g.cityId])) {
  return async () => { kayit.kur++; return { istemci: { toplamIstek: 0 }, async kotaIzni() { kayit.kota++; return kayit.izin ?? 100; },
    parametreIzni: () => ({ izin: true }), async oncedenYaz(ids) { kayit.rezerv.push(...ids); },
    async aralik(g) { kayit.aralik.push(g.cityId); return uret(g); }, async kaydet() { kayit.kaydet++; } }; };
}
const yeniKayit = () => ({ kur: 0, kota: 0, aralik: [], rezerv: [], kaydet: 0 });
const oku = async (f) => JSON.parse(await fs.readFile(f, "utf8"));
const secenek = (k, c, ek = {}) => ({ limit: 50, ulke: null, kuruCalis: false, katalogDizini: k, ciktiDizini: c, ...ek });

test("argümanlar: varsayılanlar, bayraklar, ortam yedekleri ve hatalı değerler", () => {
  assert.deepEqual(argumanlariCoz([], {}), { limit: 50, ulke: null, kuruCalis: false, ciktiDizini: "docs/v1/yurtdisi", katalogDizini: "docs/v1/yurtdisi" });
  const a = argumanlariCoz(["--limit", "7", "--ulke=DE", "--kuru-calis", "--cikti-dizini", "x"], {});
  assert.deepEqual([a.limit, a.ulke, a.kuruCalis, a.ciktiDizini], [7, "DE", true, "x"]);
  const e = argumanlariCoz([], { LIMIT: "12", ULKE: "13", KURU_CALIS: "true" });
  assert.deepEqual([e.limit, e.ulke, e.kuruCalis], [12, "13", true]);
  assert.equal(argumanlariCoz([], { KURU_CALIS: "false", ULKE: "" }).kuruCalis, false);
  assert.throws(() => argumanlariCoz(["--limit", "0"], {}), /geçersiz --limit/);
  assert.throws(() => argumanlariCoz(["--limit", "501"], {}), /geçersiz --limit/);
  assert.throws(() => argumanlariCoz(["--ulke", "DEU"], {}), /geçersiz --ulke/);
  assert.throws(() => argumanlariCoz(["--zorla"], {}), /bilinmeyen argüman/);
});

test("hedef listesi: yalnız lat/lon/tz çapalı tekil vakitIlceId, aktif çapa önceliği ve deterministik sıra; --ulke süzgeci", async (t) => {
  const k = await katalogKur(await geciciDizin(t, "yd-vakit-hedef-"));
  const h = await M.hedefleriOku(k);
  assert.deepEqual(h.map((x) => x.vakitIlceId), [8574, 11002, 8573, 11003]);
  assert.equal(h.kapsamDisi, 2); // 11004 çapasız, 11005 geçersiz tz
  assert.deepEqual(h.map((x) => x.tz), ["America/Chicago", "Europe/Berlin", "America/Chicago", "Europe/Berlin"]);
  assert.deepEqual([h[1].lat, h[1].lon], [KONUM[11002].lat, KONUM[11002].lon]);
  assert.deepEqual(h.map((x) => x.aktif), [true, true, false, false]);
  assert.deepEqual((await M.hedefleriOku(k)).map((x) => x.vakitIlceId), h.map((x) => x.vakitIlceId));
  assert.deepEqual(M.ulkeSuz(h, "de").map((x) => x.vakitIlceId), [11002, 11003]);
  assert.deepEqual(M.ulkeSuz(h, "33").map((x) => x.vakitIlceId), [8574, 8573]);
  assert.throws(() => M.ulkeSuz(h, "FR"), /hedef yok/);
  await fs.writeFile(path.join(k, "sehirler/581.json"), JSON.stringify([{ ad: "X", vakitIlceId: 11002 }]));
  await assert.rejects(M.hedefleriOku(k), /tekrarlanan vakitIlceId/);
  // resmi/meta.json yoksa fail-closed (konumsuz hedef listesi üretilmez).
  await fs.rm(path.join(k, "resmi", "meta.json"));
  await assert.rejects(M.hedefleriOku(k), /ENOENT|meta\.json/);
  assert.throws(() => M.capaKonumlari({}), /capalar/);
  assert.throws(() => M.capaKonumlari({ capalar: [{ vakitIlceId: 1, lat: 1, lon: 1, tz: "UTC" }, { vakitIlceId: 1, lat: 1, lon: 1, tz: "UTC" }] }), /tekrarlanan/);
});

test("DST geçişli 365 günlük ofsetli dosyalar (Avrupa +60↔+120, ABD −360↔−300) sözleşme 2 ile üretilir; DST'siz ham veri kaydırılır", async (t) => {
  const dir = await geciciDizin(t, "yd-vakit-dst-");
  const k = await katalogKur(dir), c = path.join(dir, "cikti"), kayit = yeniKayit();
  const r = await vakitCekCalistir({ secenekler: secenek(k, c), sozlesme: SOZ, bugun: BUGUN, simdi: zamanSayaci(), kapiKur: sahteKapi(kayit), log: () => {} });
  assert.equal(r.yazilan, 4); assert.equal(r.reddedilen.length, 0); assert.equal(r.durdu, null); assert.equal(cikisKodu(r), 0);
  assert.deepEqual(kayit.aralik, [8574, 11002, 8573, 11003]); // öncelik sırası
  for (const [id, beklenen] of [[11002, [60, 120]], [8573, [-360, -300]]]) {
    const d = await oku(path.join(c, "vakitler", `${id}.json`));
    const s = sozlesme2Dogrula(d, { simdi: new Date().toISOString(), ofsetZorunlu: true });
    assert.equal(s.gun, 365); assert.equal(s.ofsetli, true); assert.equal(s.dstGecis, 2);
    assert.deepEqual(s.ilk, gunEkle(BUGUN, -1)); assert.deepEqual(s.son, gunEkle(BUGUN, 363));
    assert.deepEqual([...new Set(d.gunler.map((g) => g.o))].sort((a, b) => a - b), beklenen);
    assert.equal(d.kaynak.tur, "resmi-yillik"); assert.equal(d.kaynak.uc, "DateRange"); assert.equal(d.kaynak.resmiId, id);
    assert.match(d.surum, /^sha256:[0-9a-f]{64}$/);
    assert.equal(d.gunler.find((g) => g.t === "01.07.2027").o, beklenen[1]); // yaz saati
    assert.equal(d.gunler.find((g) => g.t === "10.01.2027").o, beklenen[0]); // kış saati
    // Düzeltme izi: ham taban sabit kış ofseti; yaz günleri +60 kaydırıldı, kış günleri 0.
    assert.equal(d.kaynak.ofset.yontem, O.OFSET_YONTEMI); assert.equal(d.kaynak.ofset.tz, KONUM[id].tz);
    assert.deepEqual(Object.keys(d.kaynak.ofset.hamOfset), [String(beklenen[0])]);
    assert.deepEqual(Object.keys(d.kaynak.ofset.kaydirma).sort(), ["0", "60"]);
    assert.equal(d.kaynak.ofset.kaydirma["0"] + d.kaynak.ofset.kaydirma["60"], 365);
    // Yazın öğle yerel güneş öğlesine (+5 dk) oturur: UTC güneş öğlesi + o + 5.
    for (const t of ["10.01.2027", "01.07.2027"]) {
      const g = d.gunler.find((x) => x.t === t);
      assert.ok(Math.abs(O.dkSaat(g.v[2]) - (O.gunesOglesiUtcDk(isoTarih(t), KONUM[id].lon) + g.o + 5)) <= 1, `${id} ${t}`);
    }
  }
  const meta = M.vakitMetaDogrula(await oku(path.join(c, "vakit-meta.json")));
  assert.deepEqual([meta.toplamHedef, meta.hazir, meta.taze, meta.bekleyen, meta.hataSayisi], [4, 4, 4, 0, 0]);
  assert.equal(meta.enErkenBitis, gunEkle(BUGUN, 363));
  assert.equal(kayit.kaydet, 1);
});

test("kaldığı yerden devam: taze dosyalar atlanır, yalnız eksik/eski/geçersiz olanlar çekilir; limit dilimi", async (t) => {
  const dir = await geciciDizin(t, "yd-vakit-devam-");
  const k = await katalogKur(dir), c = path.join(dir, "cikti"), simdi = zamanSayaci();
  const k1 = yeniKayit();
  const r1 = await vakitCekCalistir({ secenekler: secenek(k, c, { limit: 2 }), sozlesme: SOZ, bugun: BUGUN, simdi, kapiKur: sahteKapi(k1), log: () => {} });
  assert.deepEqual(k1.aralik, [8574, 11002]); assert.deepEqual(k1.rezerv, [8574, 11002]); assert.equal(r1.aday, 4);
  let meta = await oku(path.join(c, "vakit-meta.json"));
  assert.deepEqual([meta.hazir, meta.bekleyen], [2, 2]);
  // Geçersiz dosya (bozuk JSON) aday olur.
  await fs.writeFile(path.join(c, "vakitler", "11002.json"), "{bozuk");
  const k2 = yeniKayit();
  const r2 = await vakitCekCalistir({ secenekler: secenek(k, c), sozlesme: SOZ, bugun: BUGUN, simdi, kapiKur: sahteKapi(k2), log: () => {} });
  assert.deepEqual(k2.aralik, [11002, 8573, 11003]); assert.equal(r2.durumlar.taze, 1); assert.equal(r2.durumlar.gecersiz, 1);
  meta = await oku(path.join(c, "vakit-meta.json"));
  assert.deepEqual([meta.hazir, meta.taze, meta.bekleyen], [4, 4, 0]);
  // 240 gün sonra: son gün bugün+130 içinde kalan dosyalar "eski" → hepsi yeniden çekilir (yenilendi, guncelleme ilerler).
  const ileri = gunEkle(BUGUN, 240), once = await oku(path.join(c, "vakitler", "8574.json")), k3 = yeniKayit();
  const r3 = await vakitCekCalistir({ secenekler: secenek(k, c), sozlesme: SOZ, bugun: ileri, simdi, kapiKur: sahteKapi(k3), log: () => {} });
  assert.equal(r3.durumlar.eski, 4); assert.equal(k3.aralik.length, 4);
  const sonra = await oku(path.join(c, "vakitler", "8574.json"));
  assert.equal(sonra.gecerlilik.ilk, gunEkle(ileri, -1)); assert.ok(Date.parse(sonra.guncelleme) > Date.parse(once.guncelleme));
});

test("0 aday: kota kapısından önce erken çıkış (0 kapı kurulumu / 0 Quota / 0 DateRange), dosyaya dokunulmaz", async (t) => {
  const dir = await geciciDizin(t, "yd-vakit-erken-");
  const k = await katalogKur(dir), c = path.join(dir, "cikti"), simdi = zamanSayaci();
  await vakitCekCalistir({ secenekler: secenek(k, c), sozlesme: SOZ, bugun: BUGUN, simdi, kapiKur: sahteKapi(yeniKayit()), log: () => {} });
  const metaOnce = await fs.readFile(path.join(c, "vakit-meta.json"), "utf8");
  const kayit = yeniKayit();
  const r = await vakitCekCalistir({ secenekler: secenek(k, c), sozlesme: SOZ, bugun: BUGUN, simdi, kapiKur: sahteKapi(kayit), log: () => {} });
  assert.equal(r.erkenCikis, true); assert.equal(r.aday, 0); assert.equal(r.http, 0);
  assert.deepEqual([kayit.kur, kayit.kota, kayit.aralik.length], [0, 0, 0]);
  assert.equal(await fs.readFile(path.join(c, "vakit-meta.json"), "utf8"), metaOnce);
});

test("fail-closed: eksik/bozuk ISO alanı, bozuk vakit sırası ve kısa aralık reddedilir; dosya yazılmaz", async (t) => {
  const dir = await geciciDizin(t, "yd-vakit-red-");
  const k = await katalogKur(dir), c = path.join(dir, "cikti"), kayit = yeniKayit();
  const orta = gunEkle(BUGUN, 100);
  const uret = (g) => {
    const kn = KONUM[g.cityId];
    if (g.cityId === 8574) return hamYanit(g, kn, { isoYok: orta });
    if (g.cityId === 11002) return hamYanit(g, kn, { isoBozuk: orta });
    if (g.cityId === 8573) return hamYanit(g, kn, { sira: orta });
    return hamYanit(g, kn).slice(0, 364);
  };
  const r = await vakitCekCalistir({ secenekler: secenek(k, c), sozlesme: SOZ, bugun: BUGUN, simdi: zamanSayaci(), kapiKur: sahteKapi(kayit, uret), log: () => {} });
  assert.equal(r.yazilan, 0); assert.equal(r.reddedilen.length, 4); assert.equal(cikisKodu(r), 2);
  const sebep = Object.fromEntries(r.reddedilen.map((x) => [x.vakitIlceId, x.sebep]));
  assert.match(sebep[8574], /ISO ofseti|ofset/); assert.match(sebep[11002], /ofset dakikası/);
  assert.match(sebep[8573], /sıralı değil/); assert.match(sebep[11003], /365 gün değil/);
  await assert.rejects(fs.access(path.join(c, "vakitler")));
  const meta = M.vakitMetaDogrula(await oku(path.join(c, "vakit-meta.json")));
  assert.deepEqual([meta.hazir, meta.hataSayisi, meta.enErkenBitis], [0, 4, null]);
  // Motor düzeyi: ofsetsiz gün listesi reddedilir; yanıt başka bir yere aitse reddedilir; konum yoksa reddedilir.
  assert.throws(() => gunlerKesintisiz([{ t: "01.01.2027", v: ["05:00", "06:00", "12:00", "15:00", "17:00", "19:00"] }], { ofsetZorunlu: true }), /ofset/);
  const g = M.aralikIstegi(11002, BUGUN), kn = KONUM[11002], ayr = (h, konum = kn) => M.aralikAyristir(h, SOZ, { ilk: g.ilk, son: g.son, resmiId: 11002, konum });
  const h2 = hamYanit(g, kn); h2[3].cityId = 999;
  assert.throws(() => ayr(h2), /başka bir yer/);
  assert.throws(() => ayr(hamYanit(g, kn), null), /lat\/lon\/tz/);
  assert.throws(() => ayr(hamYanit(g, kn), { ...kn, tz: "Yok/Boyle" }), /lat\/lon\/tz/);
});

test("ofset kapıları: güneş öğlesinden >10 dk sapan öğle ve tz ile uyumsuz taban fail-closed reddedilir; ISO +03:00 ofseti kullanılmaz", () => {
  const g = M.aralikIstegi(11002, BUGUN), kn = KONUM[11002], orta = gunEkle(BUGUN, 100);
  const ayr = (h) => M.aralikAyristir(h, SOZ, { ilk: g.ilk, son: g.son, resmiId: 11002, konum: kn });
  // Tek günde öğle 20 / 11 / 40 dk kaymış: 15 dk ızgarasına göre hamOfset tz ile ±60/0 dışına düşer → red.
  for (const dk of [20, -20, 11, 40]) assert.throws(() => ayr(hamYanit(g, kn, { ogleKaydir: { iso: orta, dk } })), /izinli değil|sapıyor/, `kayma ${dk}`);
  // Bütün yıl 2 saat kaymış veri (ör. İstanbul ofsetiyle üretilmiş) → red.
  assert.throws(() => ayr(hamYanit(g, kn, { taban: () => 180 })), /fark -60|fark 60|izinli değil/);
  assert.throws(() => ayr(hamYanit(g, kn, { taban: (d) => kisOfseti(kn.tz, d) + 120 })), /izinli değil/);
  // ±5 dk temkin oynaması kabul edilir (sapma ≤ 10 dk eşiği içinde ve aynı 15 dk ızgarasında).
  const tamam = ayr(hamYanit(g, kn, { ogleKaydir: { iso: orta, dk: 4 } }));
  assert.equal(tamam.length, 365);
  // Doğrudan birim: kapı 1 (sapma) ve kapı 2 (taban).
  assert.throws(() => O.gunOfseti({ iso: "2027-01-10", ogle: "15:00", konum: kn }), (e) => e.kod === "TABAN");
  assert.doesNotThrow(() => O.gunOfseti({ iso: "2027-01-10", ogle: O.saatDk(Math.round(O.gunesOglesiUtcDk("2027-01-10", kn.lon) + 65)), konum: kn }));
  // ISO alanındaki +03:00 hiçbir günde `o` olmaz.
  assert.ok(tamam.every((x) => x.o === O.ianaOfsetDk(kn.tz, isoTarih(x.t))));
});

test("çift kaydırma yok: Diyanet DST'yi zaten uyguluyorsa (ham = IANA) vakitler aynen kalır, o = IANA ofseti", () => {
  for (const id of [11002, 8573]) {
    const g = M.aralikIstegi(id, BUGUN), kn = KONUM[id];
    const ham = hamYanit(g, kn, { taban: (d) => O.ianaOfsetDk(kn.tz, d) });
    const gunler = M.aralikAyristir(ham, SOZ, { ilk: g.ilk, son: g.son, resmiId: id, konum: kn });
    assert.deepEqual(Object.keys(gunler.ofsetIzi.kaydirma), ["0"]);
    for (const [i, x] of gunler.entries()) {
      const h = ham.find((y) => y.gregorianDateShort === x.t);
      assert.deepEqual(x.v, [h.fajr, h.sunrise, h.dhuhr, h.asr, h.maghrib, h.isha], `${id} ${x.t}`);
    }
    const yaz = gunler.find((x) => x.t === "01.07.2027"), kis = gunler.find((x) => x.t === "10.01.2027");
    assert.equal(yaz.o - kis.o, 60); // +120 değil
    assert.ok(Math.abs(O.dkSaat(yaz.v[2]) - (O.gunesOglesiUtcDk("2027-07-01", kn.lon) + yaz.o + 5)) <= 1);
  }
});

test("gece yarısı kuralı: kaydırma yatsıyı ≥24:00'e ya da imsakı <00:00'a taşırsa dosya reddedilir; sınırda kabul", () => {
  // Yüksek enlem (Stockholm 59,33°K) yaz: Diyanet kış tabanında (+60) yatsı 23:30 → +60 kaydırma 00:30 olur → red.
  const st = { lat: 59.32938, lon: 18.06871, tz: "Europe/Stockholm" };
  const g = M.aralikIstegi(1, BUGUN), ayr = (h, konum) => M.aralikAyristir(h, SOZ, { ilk: g.ilk, son: g.son, resmiId: 1, konum });
  const yazGunu = "2027-06-21";
  const eskiEnv = process.env.YATSI_GECE_GECISI; process.env.YATSI_GECE_GECISI = "0"; // şalter açık olsa da kapalı davranış korunur
  try {
  assert.throws(() => ayr(hamYanit(g, st, { yatsi: { iso: yazGunu, saat: "23:30" } }), st), (e) => e.kod === "GECE_YARISI" && /yatsı \+60/.test(e.message) && !/23:30/.test(e.message)); // D11: ham saat mesaja girmez
  // Sınır: 22:59 + 60 = 23:59 kabul edilir.
  const sinir = ayr(hamYanit(g, st, { yatsi: { iso: yazGunu, saat: "22:59" } }), st);
  assert.equal(sinir.find((x) => x.t === "21.06.2027").v[5], "23:59");
  // Negatif kaydırma (Diyanet tabanı tz'den 60 dk ileri): kışın imsak 00:30 → −60 → −00:30 → red.
  const ch = KONUM[8573], kisGunu = "2027-01-20";
  assert.throws(() => ayr(hamYanit(g, ch, { taban: (d) => kisOfseti(ch.tz, d) + 60, imsak: { iso: kisGunu, saat: "00:30" } }), ch), (e) => e.kod === "GECE_YARISI" && /imsak/.test(e.message));
  // Kural birim düzeyinde: ofsetDuzelt hiçbir zaman 24:00 ya da negatif saat üretmez.
  assert.throws(() => O.ofsetDuzelt([{ t: "21.06.2027", v: ["01:00", "02:00", O.saatDk(Math.round(O.gunesOglesiUtcDk(yazGunu, st.lon) + 65)), "16:00", "22:00", "23:59"] }], st, isoTarih), /gece yarısını aşıyor/);
  } finally { if (eskiEnv === undefined) delete process.env.YATSI_GECE_GECISI; else process.env.YATSI_GECE_GECISI = eskiEnv; }
});

test("güneş öğlesi ve IANA ofset yardımcıları; eski tz veritabanı fail-closed", () => {
  // Londra 21.06.2027 güneş öğlesi ≈ 12:02 UTC; St. Louis 04.12.2026 ≈ 17:51 UTC (±1 dk).
  assert.ok(Math.abs(O.gunesOglesiUtcDk("2027-06-21", -0.12574) - (12 * 60 + 2)) <= 1);
  assert.ok(Math.abs(O.gunesOglesiUtcDk("2026-12-04", -90.19789) - (17 * 60 + 51)) <= 1);
  assert.throws(() => O.gunesOglesiUtcDk("2027-02-30", 0), /ISO gün/);
  assert.equal(O.ianaOfsetDk("Europe/London", "2027-03-27"), 0); assert.equal(O.ianaOfsetDk("Europe/London", "2027-03-28"), 60);
  assert.equal(O.ianaOfsetDk("America/Chicago", "2027-03-13"), -360); assert.equal(O.ianaOfsetDk("America/Chicago", "2027-03-14"), -300);
  assert.equal(O.ianaOfsetDk("America/Chicago", "2027-11-06"), -300); assert.equal(O.ianaOfsetDk("America/Chicago", "2027-11-07"), -360);
  assert.equal(O.ianaOfsetDk("Asia/Kolkata", "2027-01-01"), 330); assert.equal(O.ianaOfsetDk("Pacific/Auckland", "2027-01-01"), 780);
  // Alberta 2026'dan beri kalıcı UTC−6 (tzdata 2026c+).
  assert.equal(O.ianaOfsetDk("America/Edmonton", "2026-12-04"), -360); assert.equal(O.ianaOfsetDk("America/Edmonton", "2027-07-01"), -360);
  assert.throws(() => O.ianaOfsetDk("Yok/Boyle", "2027-01-01"), /IANA/);
  assert.equal(O.tzVerisiDogrula("2026c"), "2026c"); assert.equal(O.tzVerisiDogrula("2027a"), "2027a");
  for (const x of ["2026b", "2025c", null, "x"]) assert.throws(() => O.tzVerisiDogrula(x), (e) => e.kod === "TZ_VERI");
  assert.doesNotThrow(() => O.tzVerisiDogrula()); // bu çalışma ortamı
});

test("gerçek pilot verisi (run 47398015110): Londra/St. Louis yazın +60 kaydırılır, Calgary yıl boyu −360; o=IANA", async () => {
  const ham = JSON.parse(await fs.readFile("test/vektorler/yurtdisi-pilot-ham.json", "utf8"));
  const capalar = new Map(JSON.parse(await fs.readFile("docs/v1/yurtdisi/resmi/meta.json", "utf8")).capalar.map((c) => [c.vakitIlceId, c]));
  const ilk = "2026-12-03", son = "2027-12-02";
  const cikti = {};
  for (const id of [14096, 8856, 9060]) {
    const c = capalar.get(id), konum = { lat: c.lat, lon: c.lon, tz: c.tz };
    const yanit = ham[id].map((satir) => {
      const [t, ...v] = satir.split(" "), iso = isoTarih(t);
      return { cityId: id, gregorianDateShort: t, gregorianDateLongIso8601: `${iso}T00:00:00.0000000+03:00`, hijriDateLong: "x",
        fajr: v[0], sunrise: v[1], dhuhr: v[2], asr: v[3], maghrib: v[4], isha: v[5] };
    });
    const gunler = M.aralikAyristir(yanit, SOZ, { ilk, son, resmiId: id, konum });
    assert.equal(gunler.length, 365);
    cikti[id] = { gunler, iz: gunler.ofsetIzi, k: gunlerKesintisiz(gunler, { ofsetZorunlu: true }) };
    const g = (t) => gunler.find((x) => x.t === t);
    for (const x of gunler) assert.equal(x.o, O.ianaOfsetDk(konum.tz, isoTarih(x.t)));
    cikti[id].g = g;
  }
  const L = cikti[14096], S = cikti[8856], C = cikti[9060];
  assert.equal(L.k.dstGecis, 2); assert.equal(S.k.dstGecis, 2); assert.equal(C.k.dstGecis, 0);
  assert.deepEqual(L.iz.hamOfset, { 0: 365 }); assert.deepEqual(S.iz.hamOfset, { "-360": 365 }); assert.deepEqual(C.iz.hamOfset, { "-360": 365 });
  assert.deepEqual(C.iz.kaydirma, { 0: 365 });
  // [tarih, öğle, o] — kış / DST geçişleri / yaz.
  const beklenen = {
    14096: [["04.12.2026", "11:55", 0], ["27.03.2027", "12:11", 0], ["29.03.2027", "13:10", 60], ["21.06.2027", "13:07", 60], ["30.10.2027", "12:49", 60], ["01.11.2027", "11:49", 0]],
    8856: [["04.12.2026", "11:56", -360], ["13.03.2027", "12:16", -360], ["15.03.2027", "13:15", -300], ["21.06.2027", "13:08", -300], ["06.11.2027", "12:49", -300], ["08.11.2027", "11:50", -360]],
    9060: [["04.12.2026", "13:31", -360], ["13.03.2027", "13:51", -360], ["15.03.2027", "13:50", -360], ["21.06.2027", "13:43", -360], ["08.11.2027", "13:25", -360]],
  };
  for (const id in beklenen) for (const [t, ogle, o] of beklenen[id]) {
    const x = cikti[id].g(t);
    assert.deepEqual([x.v[2], x.o], [ogle, o], `${id} ${t}`);
  }
  // Bütün vakitler aynı farkla kaydırılır (St. Louis 21.06.2027: ham 02:38 04:30 12:08 16:02 19:36 21:10).
  assert.deepEqual(S.g("21.06.2027").v, ["03:38", "05:30", "13:08", "17:02", "20:36", "22:10"]);
  assert.deepEqual(L.g("21.06.2027").v, ["03:08", "04:36", "13:07", "17:29", "21:28", "22:47"]);
  assert.deepEqual(C.g("04.12.2026").v, ["07:20", "09:14", "13:31", "15:18", "17:39", "19:19"]);
});

/** Yerel sahte Awqat sunucusu (127.0.0.1). Hiçbir canlı adrese gitmez. */
async function sahteSunucu(t, { dateRange429Sonra = Infinity } = {}) {
  const hits = []; let dr = 0;
  const server = http.createServer((req, res) => {
    let govde = "";
    req.on("data", (x) => (govde += x));
    req.on("end", () => {
      hits.push(`${req.method} ${req.url}`);
      const ok = (d) => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ success: true, data: d })); };
      if (req.url === "/Auth/Login") return ok({ accessToken: "erisim-xyz", refreshToken: "yenileme-xyz" });
      if (req.url.startsWith("/api/Quota/My")) return ok({ date: "2027-01-10T08:00:00", role: "User", daily: [], weekly: [], monthly: [], yearly: [] });
      if (req.url === "/api/PrayerTime/DateRange") {
        if (++dr > dateRange429Sonra) { res.statusCode = 429; return res.end("{}"); }
        const b = JSON.parse(govde), ilk = b.startDate.slice(0, 10);
        return ok(hamYanit({ cityId: b.cityId, ilk }, KONUM[b.cityId] ?? KONUM[11002]));
      }
      res.statusCode = 404; res.end("{}");
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => new Promise((r) => server.close(r)));
  return { url: "http://127.0.0.1:" + server.address().port, hits };
}

test("kota kapısı: parametre (yer/ay) dolu olan atlanır, 429'da güvenli duruş; kısmi ilerleme ve defterler tutarlı kaydedilir", async (t) => {
  const dir = await geciciDizin(t, "yd-vakit-kota-");
  const k = await katalogKur(dir), c = path.join(dir, "cikti");
  const { url, hits } = await sahteSunucu(t, { dateRange429Sonra: 1 });
  const defter = path.join(dir, "defter", "awqat.json"), kotaDefteri = path.join(dir, "defter", "awqat-kota.json");
  await fs.mkdir(path.dirname(defter), { recursive: true });
  // 8574 bu ay 8 DateRange kullanmış: 8 + 2 > 10 − 1 → yalnız bu yer atlanır.
  await fs.writeFile(kotaDefteri, JSON.stringify({ surum: 1, gun: BUGUN, sayac: { gun: {}, ay: { "PrayerTime/DateRange|8574": 8 }, yil: {} } }));
  const sozlesme = { ...SOZ, baseUrl: url };
  const env = { AWQAT_EMAIL: "k@example.invalid", AWQAT_PASSWORD: "pw-gizli", RESMI_TOPLAM_ISTEK_SINIRI: "40", GUNLUK_ISTEK_TAVANI: "yok",
    AWQAT_DEFTER: defter, AWQAT_KOTA_DEFTERI: kotaDefteri, AWQAT_TEST_HIZLI: "1", GITHUB_RUN_ID: "555" };
  const r = await vakitCekCalistir({ secenekler: secenek(k, c), sozlesme, bugun: BUGUN, calisma: { runId: "555", commit: null },
    kapiKur: () => resmiKapiKur({ env, sozlesme, bugun: BUGUN, log: () => {} }), log: () => {} });
  assert.deepEqual(r.kotaAtlanan.map((x) => x.vakitIlceId), [8574]);
  assert.equal(r.durdu?.kod, "KOTA"); assert.equal(cikisKodu(r), 0);
  assert.equal(r.yazilan, 1); // 11002 yazıldı, 8573'te 429 → duruş, 11003 istenmedi
  assert.deepEqual(hits.filter((h) => h.includes("DateRange")).length, 2);
  assert.equal(hits.filter((h) => h.includes("Login")).length, 1); assert.equal(hits.filter((h) => h.includes("Quota")).length, 1);
  const d = await oku(path.join(c, "vakitler", "11002.json"));
  assert.equal(d.kaynak.calisma.runId, "555"); sozlesme2Dogrula(d, { simdi: new Date().toISOString(), ofsetZorunlu: true });
  await assert.rejects(fs.access(path.join(c, "vakitler", "8573.json")));
  const meta = M.vakitMetaDogrula(await oku(path.join(c, "vakit-meta.json")));
  assert.deepEqual([meta.hazir, meta.bekleyen, meta.sonCalisma.durdu, meta.sonCalisma.kotaAtlanan], [1, 3, "KOTA", 1]);
  const kd = await oku(kotaDefteri), od = await oku(defter);
  assert.equal(kd.sayac.ay["PrayerTime/DateRange|11002"], 1); assert.equal(kd.sayac.ay["PrayerTime/DateRange|8573"], 1);
  assert.equal(kd.sayac.ay["PrayerTime/DateRange|8574"], 8); assert.equal(kd.rezervasyonlar, undefined);
  assert.equal(od.toplam, 4); assert.equal(od.calismalar.at(-1).istek, 4); assert.equal(r.http, 4);
  for (const f of [kotaDefteri, defter, path.join(c, "vakit-meta.json")]) assert.doesNotMatch(await fs.readFile(f, "utf8"), /pw-gizli|erisim-xyz|example\.invalid/);
});

test("CLI --kuru-calis gerçek yerel katalogda 0 HTTP isteğiyle bütün çapalı hedefleri raporlar; 0 adayda CLI erken çıkar", async (t) => {
  const dir = await geciciDizin(t, "yd-vakit-cli-");
  const { url, hits } = await sahteSunucu(t);
  const env = { ...process.env, AWQAT_BASE_URL: url, AWQAT_EMAIL: "", AWQAT_PASSWORD: "", TODAY: BUGUN };
  const { stdout } = await calistir(process.execPath, ["scripts/yurtdisi-vakit-cek.mjs", "--kuru-calis", "--cikti-dizini", path.join(dir, "bos")], { env });
  // Çapalı hedef = resmî katalog çapaları (207 ülke, Aralık 2026: 7.065); boş çıktı dizininde hepsi aday.
  const capaSayisi = JSON.parse(await fs.readFile("docs/v1/yurtdisi/resmi/meta.json", "utf8")).capalar.length;
  assert.match(stdout, new RegExp(`toplam hedef ${capaSayisi}, aday ${capaSayisi}, bu çalışmada seçilecek 50`));
  assert.match(stdout, /HTTP isteği: 0/);
  // Kapsam dışı = yerel katalogdaki toplam şehir − çapalı hedef; katalog turları şehir ekledikçe değişir, sabit yazılmaz.
  const kat = "docs/v1/yurtdisi";
  let toplamSehir = 0;
  for (const u of await oku(path.join(kat, "ulkeler.json"))) {
    let eyaletler;
    try { eyaletler = await oku(path.join(kat, "eyaletler", `${u.id}.json`)); } catch { continue; }
    for (const e of eyaletler) { try { toplamSehir += (await oku(path.join(kat, "sehirler", `${e.id}.json`))).length; } catch { /* şehir dosyası yok */ } }
  }
  const capaliHedef = Number(stdout.match(/toplam hedef (\d+)/)[1]);
  assert.ok(toplamSehir >= capaliHedef);
  assert.match(stdout, new RegExp(`Kapsam dışı \\(lat/lon/tz çapası yok, çekilmez\\): ${toplamSehir - capaliHedef}\\n`));
  assert.match(stdout, /Aktif karantinada \(bu çalışmada istenmez\): 0/);
  assert.equal((stdout.match(/^\s+\d+\. \d+ /gm) ?? []).length, 10);
  await assert.rejects(fs.access(path.join(dir, "bos")));
  // 0 aday: küçük katalog, önce sahte kapıyla doldurulur; sonra CLI kimlik bilgisi olmadan bile istek göndermeden çıkar.
  const k = await katalogKur(dir), c = path.join(dir, "cikti");
  await vakitCekCalistir({ secenekler: secenek(k, c), sozlesme: SOZ, bugun: BUGUN, simdi: zamanSayaci(), kapiKur: sahteKapi(yeniKayit()), log: () => {} });
  const r2 = await calistir(process.execPath, ["scripts/yurtdisi-vakit-cek.mjs", "--katalog-dizini", k, "--cikti-dizini", c], { env });
  assert.match(r2.stdout, /istek gönderilmedi \(0 giriş \/ 0 Quota \/ 0 DateRange\)/);
  assert.deepEqual(hits, []);
});

test("vakit-meta doğrulayıcısı tutarsız sayıları reddeder", () => {
  const iyi = { surum: 1, sozlesme: 2, guncelleme: "2026-12-04T10:00:00.000Z", toplamHedef: 4, hazir: 2, taze: 1, bekleyen: 3, enErkenBitis: "2027-05-01", sonVakitGuncelleme: null, hataSayisi: 0, sonCalisma: null };
  M.vakitMetaDogrula(iyi);
  assert.throws(() => M.vakitMetaDogrula({ ...iyi, bekleyen: 2 }), /tutarsız/);
  assert.throws(() => M.vakitMetaDogrula({ ...iyi, hazir: 5 }), /tutarsız/);
  assert.throws(() => M.vakitMetaDogrula({ ...iyi, enErkenBitis: null }), /enErkenBitis/);
  assert.throws(() => M.vakitMetaDogrula({ ...iyi, guncelleme: "2026-12-04 10:00" }), /UTC/);
  // Karantinalı (yeni) biçim: kesişimsiz bölüm taze + karantinaSayisi + bekleyen = toplamHedef.
  const kr = { id: 8574, kod: "GECE_YARISI", ilkRed: "2026-12-04", sonRed: "2026-12-04", deneme: 1, sonrakiDeneme: "2027-01-03" };
  const yeni = { ...iyi, gun: "2026-12-04", karantinaSayisi: 1, bekleyen: 2, karantina: [kr] };
  M.vakitMetaDogrula(yeni);
  assert.throws(() => M.vakitMetaDogrula({ ...yeni, bekleyen: 3 }), /tutarsız/); // çift sayım
  assert.throws(() => M.vakitMetaDogrula({ ...yeni, karantinaSayisi: 2, bekleyen: 1 }), /aktif kayıt/);
  assert.throws(() => M.vakitMetaDogrula({ ...yeni, gun: "2027-01-03" }), /aktif kayıt/); // süresi dolmuş kayıt sayılmaz
  assert.throws(() => M.vakitMetaDogrula({ ...yeni, gun: undefined }), /vakit-meta\.gun/);
  assert.throws(() => M.vakitMetaDogrula({ ...yeni, karantina: [kr, kr] }), /tekrarlanan/);
  assert.throws(() => M.vakitMetaDogrula({ ...yeni, karantina: [{ ...kr, kod: "BILINMEZ" }] }), /bilinmeyen kod/);
  assert.throws(() => M.vakitMetaDogrula({ ...yeni, karantina: [{ ...kr, sonrakiDeneme: "2026-12-04" }] }), /tutarsız/);
  assert.throws(() => M.vakitMetaDogrula({ ...yeni, karantina: [{ ...kr, deneme: 0 }] }), /deneme/);
  assert.throws(() => M.vakitMetaDogrula({ ...yeni, karantina: "yok" }), /liste değil/);
});

test("yurtdisi-vakitler.yml: 4/gün D24 cron (canlı, 100 yer), elle varsayılan kuru, timeout 30, awqat-uretim, ortak concurrency", async () => {
  const s = await fs.readFile(".github/workflows/yurtdisi-vakitler.yml", "utf8");
  assert.match(s, /on:\n  schedule:\n(    - cron: "[^"]+".*\n){5}  workflow_dispatch:\n    inputs:\n      limit:/);
  assert.deepEqual([...s.matchAll(/- cron: "([^"]+)"/g)].map((m) => m[1]), ["47 1 * * 0-4,6", "0 9 * * 5", "7 12 * * *", "53 14 * * *", "29 20 * * *"]);
  assert.doesNotMatch(s, /\n  (push|pull_request):/);
  assert.match(s, /\n    timeout-minutes: 30\n/);
  assert.match(s, /kuru_calis:\n        description: [^\n]+\n        required: true\n        type: boolean\n        default: true/);
  assert.match(s, /LIMIT: \$\{\{ github\.event_name == 'schedule' && '100' \|\| inputs\.limit \|\| '50' \}\}/);
  assert.match(s, /KURU_CALIS: \$\{\{ github\.event_name == 'schedule' && 'false' \|\| inputs\.kuru_calis \}\}/);
  assert.match(s, /ULKE: \$\{\{ github\.event_name != 'schedule' && inputs\.ulke \|\| '' \}\}/);
  assert.match(s, /RESMI_TOPLAM_ISTEK_SINIRI: "110"/);
  for (const g of ["limit:", "ulke:", "kuru_calis:"]) assert.ok(s.includes("      " + g), g);
  assert.match(s, /\n    environment: awqat-uretim\n/); assert.doesNotMatch(s, /actions\/cache/);
  assert.match(s, /group: veri-guncelleme\n\s+cancel-in-progress: false/);
  for (const bad of ["git push", "git pull", "-X theirs", "--force", "git commit", "ALLOW_LIVE_API", "[skip ci]"]) assert.ok(!s.includes(bad), bad);
  assert.match(s, /KOTA_DEFTERI_ZORUNLU: evet/); assert.match(s, /AWQAT_DEFTER: \.defter\/awqat\.json/); assert.match(s, /AWQAT_KOTA_DEFTERI: \.defter\/awqat-kota\.json/);
  const adimlar = s.split(/\n      - /);
  const gizli = adimlar.filter((a) => /secrets\./.test(a));
  assert.equal(gizli.length, 1); assert.ok(gizli[0].includes("\n          node scripts/yurtdisi-vakit-cek.mjs\n"));
  // Çıkış 2 (kısmi başarı: geçerliler yazıldı, redler karantinada) uyarıyla başarılı; diğer kodlar aynen geçer.
  assert.match(gizli[0], /set \+e\n\s+node scripts\/yurtdisi-vakit-cek\.mjs\n\s+kod=\$\?\n/);
  assert.match(gizli[0], /if \[ "\$kod" -eq 2 \]; then\n\s+echo "::warning [^\n]+\n\s+exit 0\n\s+fi\n\s+exit "\$kod"/);
  const pos = (x) => { const i = s.indexOf(x); assert.ok(i >= 0, x); return i; };
  assert.ok(pos("node --test test/*.test.mjs") < pos("defter-dali.sh al") && pos("defter-dali.sh al") < pos("node scripts/yurtdisi-vakit-cek.mjs")
    && pos("node scripts/yurtdisi-vakit-cek.mjs") < pos("defter-dali.sh kaydet") && pos("defter-dali.sh kaydet") < pos("publish-data.sh yurtdisi-vakit"));
  assert.match(s, /name: Defteri kaydet\n        if: always\(\)/);
  const al = adimlar.find((a) => a.includes("defter-dali.sh al")), yayin = adimlar.find((a) => a.includes("publish-data.sh yurtdisi-vakit"));
  assert.match(al, /if: \$\{\{ inputs\.kuru_calis != true \}\}/);
  assert.match(yayin, /inputs\.kuru_calis != true/);
  const pub = await fs.readFile("scripts/publish-data.sh", "utf8");
  assert.match(pub, /yurtdisi-vakit\) scope=\(docs\/v1\/yurtdisi\/vakitler docs\/v1\/yurtdisi\/vakitler-anlam docs\/v1\/yurtdisi\/vakitler-ya docs\/v1\/yurtdisi\/vakit-meta\.json\);;/);
});

test("yayin-dogrula.mjs yurtdisi-vakit: geçerli kısmi yayını kabul eder; katalog dışı, kimliği bozuk ya da metasız yayını reddeder", async (t) => {
  const dir = await geciciDizin(t, "yd-vakit-yayin-");
  const g = (...a) => execFileSync("git", a, { cwd: dir, stdio: "pipe", encoding: "utf8" });
  g("init", "-q", "--initial-branch=main"); g("config", "user.name", "Test"); g("config", "user.email", "test@example.invalid"); g("config", "core.autocrlf", "false");
  await fs.cp("scripts", path.join(dir, "scripts"), { recursive: true });
  const yd = path.join(dir, "docs/v1/yurtdisi");
  await fs.cp(await katalogKur(dir), yd, { recursive: true });
  await fs.rm(path.join(dir, "katalog"), { recursive: true });
  g("add", "-A"); g("commit", "-q", "-m", "taban");
  const bugun = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
  const r = await vakitCekCalistir({ secenekler: secenek(yd, yd, { limit: 2 }), sozlesme: SOZ, bugun, kapiKur: sahteKapi(yeniKayit()), log: () => {} });
  assert.equal(r.yazilan, 2);
  const dogrula = () => execFileSync(process.execPath, ["scripts/yayin-dogrula.mjs", "yurtdisi-vakit"], { cwd: dir, stdio: "pipe", encoding: "utf8" });
  g("add", "docs/v1/yurtdisi/vakitler", "docs/v1/yurtdisi/vakit-meta.json");
  assert.match(dogrula(), /staged snapshot validated/);
  // Metasız yayın reddedilir.
  g("reset", "-q", "docs/v1/yurtdisi/vakit-meta.json");
  assert.throws(dogrula, /vakit-meta\.json must be staged/);
  g("add", "docs/v1/yurtdisi/vakit-meta.json");
  // Kimliği bozuk dosya (resmiId ≠ dosya adı) reddedilir.
  const f = path.join(yd, "vakitler", "8574.json"), asil = await fs.readFile(f, "utf8"), d = JSON.parse(asil);
  d.kaynak.resmiId = 11002; await fs.writeFile(f, JSON.stringify(d)); g("add", f);
  assert.throws(dogrula, /surum|source\/id mismatch/);
  await fs.writeFile(f, asil); g("add", f);
  // o ≠ IANA ofseti olan dosya (surum içerikle tutarlı olsa bile) reddedilir: pilotun o=180 hatası ve tek günlük sapma.
  for (const boz of [(x) => x.gunler.forEach((y) => (y.o = 180)), (x) => { x.gunler[40].o += 60; }]) {
    const b = JSON.parse(asil); boz(b); b.surum = surumHesapla(b.gunler);
    await fs.writeFile(f, JSON.stringify(b)); g("add", f);
    assert.throws(dogrula, /offset != IANA tz offset: 8574/);
    assert.equal(M.dosyaDurumu(b, { bugun, simdi: new Date().toISOString(), tz: "America/Chicago" }).durum, "gecersiz");
  }
  await fs.writeFile(f, asil); g("add", f);
  assert.match(dogrula(), /staged snapshot validated/);
  // Çapasız katalog kaydı (11004) hedef değildir: dosyası katalog dışı sayılır.
  await fs.copyFile(f, path.join(yd, "vakitler", "11004.json")); g("add", "-A", "docs/v1/yurtdisi/vakitler");
  assert.throws(dogrula, /outside catalog: 11004/);
  g("rm", "-q", "-f", path.join(yd, "vakitler", "11004.json"));
  // Katalog dışı kimlik reddedilir.
  await fs.copyFile(f, path.join(yd, "vakitler", "99999.json")); g("add", "-A", "docs/v1/yurtdisi/vakitler");
  assert.throws(dogrula, /outside catalog/);
});

test("yayin-dogrula.mjs yurtdisi-vakit: anlamı değişen kimlik eski adrese yazılamaz (eski adreste dosya olmasa da); yalnız en yeni anlam adresi kabul; vakitler-ya adresi şalter açıkken 'kapalı' gerekçesiyle reddedilmez", async (t) => {
  const dir = await geciciDizin(t, "yd-vakit-anlam-");
  const g = (...a) => execFileSync("git", a, { cwd: dir, stdio: "pipe", encoding: "utf8" });
  g("init", "-q", "--initial-branch=main"); g("config", "user.name", "Test"); g("config", "user.email", "test@example.invalid"); g("config", "core.autocrlf", "false");
  await fs.cp("scripts", path.join(dir, "scripts"), { recursive: true });
  const yd = path.join(dir, "docs/v1/yurtdisi");
  await fs.cp(await katalogKur(dir), yd, { recursive: true });
  await fs.rm(path.join(dir, "katalog"), { recursive: true });
  const adres = "yurtdisi/vakitler-anlam/8574-0123456789ab.json";
  await fs.mkdir(path.join(yd, "resmi"), { recursive: true });
  await fs.writeFile(path.join(yd, "resmi/tasima.json"), JSON.stringify({ surum: 2, katalogImza: "imza-1", gecisler: [{ id: "g1", tur: "capa", onceki: "imza-0", sonraki: "imza-1", yayinTarihi: null }], kayitlar: [],
    anlamlar: [{ gecis: "g1", vakitIlceId: 8574, sira: 1, anlam: "0123456789ab", adres, eskiAdres: "yurtdisi/vakitler/8574.json", eskiDurum: "yok", eskiDosyaImza: null }] }));
  g("add", "-A"); g("commit", "-q", "-m", "taban");
  const bugun = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
  const r = await vakitCekCalistir({ secenekler: secenek(yd, yd, { limit: 2 }), sozlesme: SOZ, bugun, kapiKur: sahteKapi(yeniKayit()), log: () => {} });
  assert.ok(r.yazilan >= 1);
  const dogrula = () => execFileSync(process.execPath, ["scripts/yayin-dogrula.mjs", "yurtdisi-vakit"], { cwd: dir, stdio: "pipe", encoding: "utf8" });
  for (const d of ["vakitler-anlam", "vakitler-ya"]) await fs.mkdir(path.join(yd, d), { recursive: true });
  const stage = () => g("add", "-A", "--ignore-errors", "docs/v1/yurtdisi/vakitler", "docs/v1/yurtdisi/vakitler-anlam", "docs/v1/yurtdisi/vakitler-ya", "docs/v1/yurtdisi/vakit-meta.json");
  // Motor 8574'ü anlam adresine yazar (eski adrese değil).
  const yeniYol = path.join(dir, "docs/v1", adres), eskiYol = path.join(yd, "vakitler/8574.json");
  const anlamdaVar = await fs.stat(yeniYol).then(() => true, () => false);
  if (anlamdaVar) { assert.equal(await fs.stat(eskiYol).then(() => true, () => false), false, "anlamlı kimlik eski adrese yazılmadı"); stage(); assert.match(dogrula(), /staged snapshot validated/); }
  // Dosyayı eski adrese koy (eski adreste önceden dosya yoktu): reddedilir.
  const kaynak = anlamdaVar ? yeniYol : eskiYol;
  const icerik = await fs.readFile(kaynak, "utf8");
  await fs.mkdir(path.dirname(eskiYol), { recursive: true }); await fs.writeFile(eskiYol, icerik);
  if (anlamdaVar) await fs.rm(yeniYol); else await fs.mkdir(path.dirname(yeniYol), { recursive: true });
  g("rm", "-q", "-f", "--cached", "--ignore-unmatch", "docs/v1/" + adres); stage();
  assert.throws(dogrula, /old address of a re-meaning id: 8574/);
  // Yanlış anlam adresi (en yeni adresle eşleşmeyen) reddedilir.
  await fs.rm(eskiYol); const yanlis = path.join(yd, "vakitler-anlam/8574-ffffffffffff.json"); await fs.mkdir(path.dirname(yanlis), { recursive: true }); await fs.writeFile(yanlis, icerik);
  g("rm", "-q", "-f", "--cached", "--ignore-unmatch", "docs/v1/yurtdisi/vakitler/8574.json"); stage();
  assert.throws(dogrula, /does not match latest meaning address/);
  // vakitler-ya: Yol A şalteri AÇIK (13 Ara 2026) → 'kapalı' gerekçesiyle reddedilmez (fikstürün meta sayısı farklı olduğundan başka kontrole takılabilir).
  await fs.rm(yanlis); const ya = path.join(yd, "vakitler-ya/8574.json"); await fs.mkdir(path.dirname(ya), { recursive: true }); await fs.writeFile(ya, icerik);
  g("rm", "-q", "-f", "--cached", "--ignore-unmatch", "docs/v1/yurtdisi/vakitler-anlam/8574-ffffffffffff.json"); stage();
  assert.throws(dogrula, (e) => !/vakitler-ya publishing is closed/.test(String(e)));
});

test("O6 güvenliği: Yol A günü içeren dosya eski adrese yazılamaz (şalter durumundan bağımsız); motor onu vakitler-ya'ya yönlendirir ve okur; eski adres dosyası korunur", async (t) => {
  const dir = await geciciDizin(t, "yd-vakit-ya-");
  const g = (...a) => execFileSync("git", a, { cwd: dir, stdio: "pipe", encoding: "utf8" });
  g("init", "-q", "--initial-branch=main"); g("config", "user.name", "Test"); g("config", "user.email", "test@example.invalid"); g("config", "core.autocrlf", "false");
  await fs.cp("scripts", path.join(dir, "scripts"), { recursive: true });
  const yd = path.join(dir, "docs/v1/yurtdisi");
  await fs.cp(await katalogKur(dir), yd, { recursive: true });
  await fs.rm(path.join(dir, "katalog"), { recursive: true });
  g("add", "-A"); g("commit", "-q", "-m", "taban");
  const bugun = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
  await vakitCekCalistir({ secenekler: secenek(yd, yd, { limit: 2 }), sozlesme: SOZ, bugun, kapiKur: sahteKapi(yeniKayit()), log: () => {} });
  const dogrula = () => execFileSync(process.execPath, ["scripts/yayin-dogrula.mjs", "yurtdisi-vakit"], { cwd: dir, stdio: "pipe", encoding: "utf8" });
  g("add", "docs/v1/yurtdisi/vakitler", "docs/v1/yurtdisi/vakit-meta.json");
  assert.match(dogrula(), /staged snapshot validated/);
  const f = path.join(yd, "vakitler", "8574.json"), asil = await fs.readFile(f, "utf8"), d = JSON.parse(asil);
  d.gunler[0].v[5] = "00:20"; // akşam 15:00 sonrası, yatsı gece yarısını aşıyor
  await fs.writeFile(f, JSON.stringify(d)); g("add", f);
  assert.throws(dogrula, /Yol A day in old-address file/);
  // Motor yönlendirmesi: Yol A günü olan dosya vakitler-ya'ya gider; okuma önce ya'yı dener.
  const { dosyaYolAGunuVar } = await import("../scripts/resmi/sozlesme2.mjs");
  assert.equal(dosyaYolAGunuVar(d.gunler), true); assert.equal(dosyaYolAGunuVar(JSON.parse(asil).gunler), false);
  assert.equal(M.vakitDosyaYolu("D", null, 8574, { yaGecisli: true }), path.join("D", "vakitler-ya/8574.json"));
  assert.equal(M.vakitDosyaYolu("D", null, 8574, { yaGecisli: false }), path.join("D", "vakitler/8574.json"));
  const ya = path.join(yd, "vakitler-ya"); await fs.mkdir(ya, { recursive: true }); await fs.writeFile(path.join(ya, "8574.json"), asil);
  await fs.writeFile(f, asil + " "); // eski adres dosyası ayrı kalır
  const dur = await M.durumlariOku(yd, [{ vakitIlceId: 8574, tz: "America/Chicago" }], { bugun, simdi: new Date().toISOString() });
  assert.ok(dur.get(8574).dosya, "ya dosyası okundu");
  assert.equal(JSON.stringify(dur.get(8574).dosya), JSON.stringify(JSON.parse(asil)));
  // Yapışkan Yol A serisi: vakitler-ya'da serisi olan kimlik için eski adrese yazım (yıllık veride geçiş kalmasa bile) reddedilir; eski adres dondurulur.
  g("reset", "-q"); await fs.writeFile(f, asil); g("add", "-A"); g("commit", "-q", "-m", "ya serisi");
  const mf = path.join(yd, "vakit-meta.json"), meta = JSON.parse(await fs.readFile(mf, "utf8"));
  meta.guncelleme = new Date(Date.parse(meta.guncelleme) + 1000).toISOString(); await fs.writeFile(mf, JSON.stringify(meta));
  await fs.writeFile(f, asil + " ");
  g("add", f, mf);
  assert.throws(dogrula, /old address frozen/);
});

// ---- D24 kademeli çekim: karantina / geri çekilme, bakım modu, zamanlama ----

/** Haftalık cron dakikaları (UTC); gün kısıtları ve hafta sınırı hesaba katılır. */
const cronDakikalari = (s) => [...s.matchAll(/- cron: "(\d+) (\d+) \* \* ([^"]+)"/g)].flatMap((m) => {
  const gunler = m[3] === "*" ? [0,1,2,3,4,5,6] : m[3].split(",").flatMap(part => {
    const [a,b=a] = part.split("-").map(Number);
    assert.ok(Number.isInteger(a) && Number.isInteger(b) && a >= 0 && a <= b && b <= 6, part);
    return Array.from({length:b-a+1}, (_,i)=>a+i);
  });
  return gunler.map(g => g*1440+Number(m[2])*60+Number(m[1]));
});

test("zamanlama: yurt dışı slotları Türkiye iş akışlarından ≥75 dk uzak; tüm veri iş akışları tek veri-guncelleme grubunda", async () => {
  const oku2 = async (f) => (await fs.readFile(path.join(".github/workflows", f), "utf8")).replace(/\r\n/g, "\n");
  const yd = cronDakikalari(await oku2("yurtdisi-vakitler.yml"));
  assert.equal(new Set(yd).size, 28);
  for(let g=0;g<7;g++) assert.equal(yd.filter(t=>Math.floor(t/1440)===g).length,4);
  const tr = [];
  for (const f of ["guncelle.yml", "guncelle-aylik.yml", "gunluk.yml"]) tr.push(...cronDakikalari(await oku2(f)));
  assert.ok(tr.length >= 42, "Türkiye cron satırları okunamadı");
  for (const a of yd) for (const b of tr) {
    const fark = Math.min(Math.abs(a - b), 10080 - Math.abs(a - b));
    assert.ok(fark >= 75, "yurt dışı " + a + " dk ile Türkiye " + b + " dk arası " + fark + " dk");
  }
  for (const f of ["guncelle.yml", "guncelle-aylik.yml", "gunluk.yml", "kota-oku.yml", "yurtdisi-katalog.yml", "yurtdisi-vakitler.yml"])
    assert.match(await oku2(f), /concurrency:\n  group: veri-guncelleme\n  cancel-in-progress: false/, f);
});

test("karantina birimleri: red kodu, 30/90/180 ve HTTP 7 gün geri çekilme, aktiflik ve aday süzgeci", () => {
  assert.equal(M.redKodu(new O.OfsetHatasi("GECE_YARISI", "x"), "dogrulama"), "GECE_YARISI");
  assert.equal(M.redKodu(new O.OfsetHatasi("SAPMA", "x"), "dogrulama"), "SAPMA");
  assert.equal(M.redKodu(new O.OfsetHatasi("TABAN", "x"), "dogrulama"), "TABAN");
  assert.equal(M.redKodu(Error("vakitler sıralı değil"), "dogrulama"), "DOGRULAMA");
  assert.equal(M.redKodu(Object.assign(Error("x"), { kod: "HTTP" }), "dogrulama"), "DOGRULAMA");
  assert.equal(M.redKodu(Error("500"), "http"), "HTTP");
  let k = M.karantinayaAl(undefined, { id: 5, kod: "GECE_YARISI", bugun: "2027-01-10" });
  assert.deepEqual(k, { id: 5, kod: "GECE_YARISI", ilkRed: "2027-01-10", sonRed: "2027-01-10", deneme: 1, sonrakiDeneme: "2027-02-09" });
  k = M.karantinayaAl(k, { id: 5, kod: "GECE_YARISI", bugun: "2027-02-09" });
  assert.deepEqual([k.ilkRed, k.deneme, k.sonrakiDeneme], ["2027-01-10", 2, gunEkle("2027-02-09", 90)]);
  k = M.karantinayaAl(k, { id: 5, kod: "SAPMA", bugun: "2027-05-10" });
  assert.deepEqual([k.kod, k.deneme, k.sonrakiDeneme], ["SAPMA", 3, gunEkle("2027-05-10", 180)]);
  k = M.karantinayaAl(k, { id: 5, kod: "TABAN", bugun: "2027-11-06" });
  assert.deepEqual([k.deneme, k.sonrakiDeneme], [4, gunEkle("2027-11-06", 180)]);
  assert.equal(M.karantinayaAl(k, { id: 5, kod: "HTTP", bugun: "2028-06-01" }).sonrakiDeneme, "2028-06-08");
  assert.deepEqual([M.geriCekilmeGun("HTTP", 9), M.geriCekilmeGun("DOGRULAMA", 1), M.geriCekilmeGun("DOGRULAMA", 2), M.geriCekilmeGun("DOGRULAMA", 3)], [7, 30, 90, 180]);
  const kr = { id: 2, kod: "TABAN", ilkRed: "2027-01-01", sonRed: "2027-01-01", deneme: 1, sonrakiDeneme: "2027-01-31" };
  assert.equal(M.karantinaAktif(kr, "2027-01-30"), true); assert.equal(M.karantinaAktif(kr, "2027-01-31"), false);
  const h = [1, 2, 3].map((vakitIlceId) => ({ vakitIlceId })), d = new Map([[1, { durum: "taze" }], [2, { durum: "eski" }], [3, { durum: "yok" }]]);
  assert.deepEqual(M.adaylariSec(h, d).map((x) => x.vakitIlceId), [2, 3]);
  assert.deepEqual(M.adaylariSec(h, d, [kr], "2027-01-30").map((x) => x.vakitIlceId), [3]);
  assert.deepEqual(M.adaylariSec(h, d, [kr], "2027-01-31").map((x) => x.vakitIlceId), [2, 3]);
  assert.throws(() => M.adaylariSec(h, d, [kr]), /bugun zorunlu/);
  assert.throws(() => M.karantinayaAl(undefined, { id: 1, kod: "HTTP", bugun: "10.01.2027" }), /geçersiz gün/);
});

/** Yaz ortasında yatsıyı 23:30'a çeken ham veri: +60 DST kaydırmasıyla gece yarısını aşar → GECE_YARISI. */
const geceYarisiUret = (redId) => (g) => hamYanit(g, KONUM[g.cityId], g.cityId === redId ? { yatsi: { iso: "2027-07-01", saat: "23:30" } } : {});

test("kalıcı red karantinaya girer, sonraki çalışmalarda istenmez (0 HTTP bakım); süre dolunca yeniden denenir, başarı kaydı siler", async (t) => {
  const dir = await geciciDizin(t, "yd-vakit-karantina-");
  const k = await katalogKur(dir), c = path.join(dir, "cikti"), simdi = zamanSayaci();
  const calis = async (bugun, uret, kayit = yeniKayit()) => ({ kayit,
    r: await vakitCekCalistir({ secenekler: secenek(k, c), sozlesme: SOZ, bugun, simdi, kapiKur: sahteKapi(kayit, uret), log: () => {} }) });
  // 1) 11002 gece yarısı kuralıyla reddedilir → karantina (30 gün); diğer 3 yer yazılır.
  let { r, kayit } = await calis(BUGUN, geceYarisiUret(11002));
  assert.deepEqual(kayit.aralik, [8574, 11002, 8573, 11003]); assert.equal(r.reddedilen.length, 1); assert.equal(cikisKodu(r), 2);
  let meta = M.vakitMetaDogrula(await oku(path.join(c, "vakit-meta.json")));
  // Katman 0 tanısı isteğe bağlı ek alandır; karantina çekirdeği (kod/süre/deneme) değişmez.
  assert.deepEqual(meta.karantina.map(({ tani, girdi, ...k }) => k), [{ id: 11002, kod: "GECE_YARISI", ilkRed: BUGUN, sonRed: BUGUN, deneme: 1, sonrakiDeneme: gunEkle(BUGUN, 30) }]);
  assert.equal(meta.karantina[0].tani.n, "kesin"); assert.equal(meta.karantina[0].tani.e, 1);
  assert.ok(!/\d{1,2}:\d{2}/.test(JSON.stringify(meta.karantina)), "tanıda saat deseni yok");
  assert.deepEqual([meta.toplamHedef, meta.hazir, meta.taze, meta.karantinaSayisi, meta.bekleyen, meta.gun], [4, 3, 3, 1, 0, BUGUN]);
  await assert.rejects(fs.access(path.join(c, "vakitler", "11002.json")));
  // 2) Aynı gün ve 29 gün sonra: aday 0 → kapı kurulmaz, 0 giriş / 0 Quota / 0 DateRange; meta değişmez.
  const metaMetin = await fs.readFile(path.join(c, "vakit-meta.json"), "utf8");
  for (const gun of [BUGUN, gunEkle(BUGUN, 29)]) {
    ({ r, kayit } = await calis(gun, geceYarisiUret(11002)));
    assert.equal(r.erkenCikis, true, gun); assert.equal(r.aday, 0); assert.equal(r.karantina, 1); assert.equal(r.http, 0);
    assert.deepEqual([kayit.kur, kayit.kota, kayit.aralik.length, kayit.rezerv.length], [0, 0, 0, 0]);
    assert.equal(await fs.readFile(path.join(c, "vakit-meta.json"), "utf8"), metaMetin);
  }
  // 3) 30. gün: süre doldu → yalnız 11002 yeniden istenir; yine red → deneme 2, 90 gün, ilkRed korunur.
  const g30 = gunEkle(BUGUN, 30);
  ({ r, kayit } = await calis(g30, geceYarisiUret(11002)));
  assert.deepEqual(kayit.aralik, [11002]);
  meta = M.vakitMetaDogrula(await oku(path.join(c, "vakit-meta.json")));
  assert.deepEqual(meta.karantina.map(({ tani, girdi, ...k }) => k), [{ id: 11002, kod: "GECE_YARISI", ilkRed: BUGUN, sonRed: g30, deneme: 2, sonrakiDeneme: gunEkle(g30, 90) }]);
  // 4) 120. gün: süre doldu, kaynak artık geçerli → yazılır, karantina kaydı silinir.
  const g120 = gunEkle(g30, 90);
  ({ r, kayit } = await calis(g120, (g) => hamYanit(g, KONUM[g.cityId])));
  assert.deepEqual(kayit.aralik, [11002]); assert.equal(r.yazilan, 1); assert.equal(cikisKodu(r), 0);
  meta = M.vakitMetaDogrula(await oku(path.join(c, "vakit-meta.json")));
  assert.deepEqual([meta.karantina, meta.karantinaSayisi, meta.hazir, meta.taze, meta.bekleyen], [[], 0, 4, 4, 0]);
});

test("geçici HTTP redi 7 gün karantinada kalır; durduran (kota/yetki) hatalar karantinaya yazılmaz; bozuk karantina → istek yok", async (t) => {
  const dir = await geciciDizin(t, "yd-vakit-http-");
  const k = await katalogKur(dir), c = path.join(dir, "cikti"), simdi = zamanSayaci();
  const uret = (g) => { if (g.cityId === 8573) throw Object.assign(Error("HTTP 500"), { kod: "HTTP" }); return hamYanit(g, KONUM[g.cityId]); };
  let kayit = yeniKayit();
  let r = await vakitCekCalistir({ secenekler: secenek(k, c), sozlesme: SOZ, bugun: BUGUN, simdi, kapiKur: sahteKapi(kayit, uret), log: () => {} });
  assert.equal(r.yazilan, 3);
  let meta = M.vakitMetaDogrula(await oku(path.join(c, "vakit-meta.json")));
  assert.deepEqual(meta.karantina.map((x) => [x.id, x.kod, x.sonrakiDeneme]), [[8573, "HTTP", gunEkle(BUGUN, 7)]]);
  kayit = yeniKayit();
  r = await vakitCekCalistir({ secenekler: secenek(k, c), sozlesme: SOZ, bugun: gunEkle(BUGUN, 7), simdi, kapiKur: sahteKapi(kayit), log: () => {} });
  assert.deepEqual(kayit.aralik, [8573]); assert.equal(r.yazilan, 1);
  meta = M.vakitMetaDogrula(await oku(path.join(c, "vakit-meta.json")));
  assert.deepEqual(meta.karantina, []);
  // Durduran hata (yetki) karantinaya girmez: çalışma durur, yer bir sonraki çalışmada yine adaydır.
  const dir2 = await geciciDizin(t, "yd-vakit-dur-"), k2 = await katalogKur(dir2), c2 = path.join(dir2, "cikti");
  const yetki = (g) => { throw Object.assign(Error("401"), { kod: "YETKI" }); };
  r = await vakitCekCalistir({ secenekler: secenek(k2, c2), sozlesme: SOZ, bugun: BUGUN, simdi, kapiKur: sahteKapi(yeniKayit(), yetki), log: () => {} });
  assert.equal(r.durdu.kod, "YETKI");
  assert.deepEqual(M.vakitMetaDogrula(await oku(path.join(c2, "vakit-meta.json"))).karantina, []);
  // Bozuk karantina listesi: kapı kurulmadan hata (fail-closed; istek yok, dosya yazılmaz).
  const bozuk = { ...meta, karantina: [{ id: 8573, kod: "BILINMEZ" }] };
  await fs.writeFile(path.join(c, "vakit-meta.json"), JSON.stringify(bozuk));
  kayit = yeniKayit();
  await assert.rejects(vakitCekCalistir({ secenekler: secenek(k, c), sozlesme: SOZ, bugun: gunEkle(BUGUN, 240), simdi, kapiKur: sahteKapi(kayit), log: () => {} }), /bilinmeyen kod.*istek gönderilmedi/);
  assert.equal(kayit.kur, 0);
  // Karantina öncesi (eski biçim) meta: karantina boş sayılır.
  const { karantina: _k, karantinaSayisi: _s, gun: _g, ...eskiBicim } = meta;
  await fs.writeFile(path.join(c, "vakit-meta.json"), JSON.stringify(eskiBicim));
  M.vakitMetaDogrula(eskiBicim);
  kayit = yeniKayit();
  r = await vakitCekCalistir({ secenekler: secenek(k, c), sozlesme: SOZ, bugun: BUGUN, simdi, kapiKur: sahteKapi(kayit), log: () => {} });
  assert.equal(r.erkenCikis, true); assert.equal(kayit.kur, 0);
});

test("sayaçlar kesişimsiz: taze dosyası eskiyip yenilemede reddedilen yer hazır kalır, karantinada sayılır, bekleyende çift sayılmaz", async (t) => {
  const dir = await geciciDizin(t, "yd-vakit-sayac-");
  const k = await katalogKur(dir), c = path.join(dir, "cikti"), simdi = zamanSayaci();
  await vakitCekCalistir({ secenekler: secenek(k, c), sozlesme: SOZ, bugun: BUGUN, simdi, kapiKur: sahteKapi(yeniKayit()), log: () => {} });
  const ileri = gunEkle(BUGUN, 240), once = await fs.readFile(path.join(c, "vakitler", "8574.json"), "utf8");
  const uret = (g) => hamYanit(g, KONUM[g.cityId], g.cityId === 8574 ? { ogleKaydir: { iso: gunEkle(ileri, 50), dk: 40 } } : {});
  const r = await vakitCekCalistir({ secenekler: secenek(k, c), sozlesme: SOZ, bugun: ileri, simdi, kapiKur: sahteKapi(yeniKayit(), uret), log: () => {} });
  assert.equal(r.yazilan, 3); assert.equal(r.reddedilen.length, 1);
  assert.equal(await fs.readFile(path.join(c, "vakitler", "8574.json"), "utf8"), once); // eski dosya yayında kalır
  const meta = M.vakitMetaDogrula(await oku(path.join(c, "vakit-meta.json")));
  assert.deepEqual([meta.toplamHedef, meta.hazir, meta.taze, meta.karantinaSayisi, meta.bekleyen], [4, 4, 3, 1, 0]);
  assert.equal(meta.taze + meta.karantinaSayisi + meta.bekleyen, meta.toplamHedef);
  assert.ok(["SAPMA", "TABAN"].includes(meta.karantina[0].kod));
  // Tümü taze + karantina → bakım modu: 0 HTTP.
  const kayit = yeniKayit();
  const r2 = await vakitCekCalistir({ secenekler: secenek(k, c), sozlesme: SOZ, bugun: ileri, simdi, kapiKur: sahteKapi(kayit), log: () => {} });
  assert.equal(r2.erkenCikis, true); assert.deepEqual([kayit.kur, kayit.kota, kayit.aralik.length], [0, 0, 0]);
});

test("güney yarımküre DST (Sidney +600↔+660, Adelaide +570↔+630) ve DST'siz yarım saat (Darwin +570); Adelaide'de 600 taban reddedilir", () => {
  const AU = {
    "Australia/Sydney": { lat: -33.86785, lon: 151.20732, std: 600, dst: 660 },
    "Australia/Adelaide": { lat: -34.92866, lon: 138.59863, std: 570, dst: 630 },
    "Australia/Darwin": { lat: -12.46113, lon: 130.84185, std: 570, dst: 570 },
  };
  for (const [tz, a] of Object.entries(AU)) {
    const konum = { lat: a.lat, lon: a.lon, tz }, g = M.aralikIstegi(77, BUGUN);
    // Diyanet DST uygulamaz: taban yıl boyu standart ofset.
    const gunler = M.aralikAyristir(hamYanit(g, konum, { taban: () => a.std }), SOZ, { ilk: g.ilk, son: g.son, resmiId: 77, konum });
    assert.equal(gunler.length, 365);
    const o = (t) => gunler.find((x) => x.t === t).o;
    assert.deepEqual([o("10.01.2027"), o("01.07.2027"), o("01.12.2027")], [a.dst, a.std, a.dst], tz);
    const gecis = gunler.filter((x, i) => i && x.o !== gunler[i - 1].o).map((x) => x.t);
    assert.deepEqual(gecis, a.std === a.dst ? [] : ["04.04.2027", "03.10.2027"], tz);
    for (const x of gunler) assert.equal(x.o, O.ianaOfsetDk(tz, isoTarih(x.t)));
    // Yaz (Ocak) öğlesi yerel güneş öğlesine +5 dk oturur.
    const oc = gunler.find((x) => x.t === "10.01.2027");
    assert.ok(Math.abs(O.dkSaat(oc.v[2]) - (O.gunesOglesiUtcDk("2027-01-10", a.lon) + oc.o + 5)) <= 1, tz);
    assert.deepEqual(Object.keys(gunler.ofsetIzi.hamOfset), [String(a.std)]);
  }
  // Broken Hill tipi uyumsuzluk: tz Adelaide (+570) iken veri +600 tabanlı → fark −30 dk izinli değil → TABAN.
  const ad = AU["Australia/Adelaide"], konum = { lat: ad.lat, lon: ad.lon, tz: "Australia/Adelaide" }, g = M.aralikIstegi(78, BUGUN);
  assert.throws(() => M.aralikAyristir(hamYanit(g, konum, { taban: () => 600 }), SOZ, { ilk: g.ilk, son: g.son, resmiId: 78, konum }),
    (e) => e.kod === "TABAN" && /−?-?30 dk izinli değil/.test(e.message));
});

test("yayin-dogrula.mjs yurtdisi-vakit: karantina katalog içinde olmalı, sayaçlar yayınlanan dosyalarla birebir tutmalı", async (t) => {
  const dir = await geciciDizin(t, "yd-vakit-yayin-k-");
  const g = (...a) => execFileSync("git", a, { cwd: dir, stdio: "pipe", encoding: "utf8" });
  g("init", "-q", "--initial-branch=main"); g("config", "user.name", "Test"); g("config", "user.email", "test@example.invalid"); g("config", "core.autocrlf", "false");
  await fs.cp("scripts", path.join(dir, "scripts"), { recursive: true });
  const yd = path.join(dir, "docs/v1/yurtdisi");
  await fs.cp(await katalogKur(dir), yd, { recursive: true });
  await fs.rm(path.join(dir, "katalog"), { recursive: true });
  g("add", "-A"); g("commit", "-q", "-m", "taban");
  const bugun = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
  const uret = (x) => hamYanit(x, KONUM[x.cityId], x.cityId === 11002 ? { ogleKaydir: { iso: gunEkle(bugun, 60), dk: 40 } } : {});
  const r = await vakitCekCalistir({ secenekler: secenek(yd, yd), sozlesme: SOZ, bugun, kapiKur: sahteKapi(yeniKayit(), uret), log: () => {} });
  assert.deepEqual([r.yazilan, r.reddedilen.length], [3, 1]);
  const dogrula = () => execFileSync(process.execPath, ["scripts/yayin-dogrula.mjs", "yurtdisi-vakit"], { cwd: dir, stdio: "pipe", encoding: "utf8" });
  const mf = path.join(yd, "vakit-meta.json"), asil = await fs.readFile(mf, "utf8"), m = JSON.parse(asil);
  assert.deepEqual([m.taze, m.karantinaSayisi, m.bekleyen], [3, 1, 0]);
  g("add", "docs/v1/yurtdisi/vakitler", "docs/v1/yurtdisi/vakit-meta.json");
  assert.match(dogrula(), /staged snapshot validated/);
  const boz = async (fn, beklenen) => { const b = JSON.parse(asil); fn(b); await fs.writeFile(mf, JSON.stringify(b)); g("add", mf); assert.throws(dogrula, beklenen); };
  await boz((b) => { b.karantina[0].id = 99999; }, /karantina id outside catalog: 99999/);
  await boz((b) => { b.karantina[0].id = 11004; }, /karantina id outside catalog: 11004/); // çapasız: hedef değil
  await boz((b) => { b.karantinaSayisi = 0; b.bekleyen = 1; }, /karantinaSayisi differs/); // çift sayım / bölüm hatası
  await boz((b) => { b.taze = 2; b.bekleyen = 1; }, /taze differs/);
  await boz((b) => { delete b.gun; delete b.karantina; delete b.karantinaSayisi; b.bekleyen = 1; }, /vakit-meta\.gun required/);
  await fs.writeFile(mf, asil); g("add", mf);
  assert.match(dogrula(), /staged snapshot validated/);
});

test("yurtdisi-vakit-meta-yenile: 0 HTTP, depodaki vakit-meta katalogla tutarlı (idempotent), karantina düşürme ve argümanlar", async (t) => {
  const { metaYenile, argumanlar } = await import("../scripts/yurtdisi-vakit-meta-yenile.mjs");
  assert.deepEqual(argumanlar(["--karantina-dus", "12125,12511"]), { dizin: "docs/v1/yurtdisi", karantinaDus: [12125, 12511] });
  assert.throws(() => argumanlar(["--karantina-dus", "x"]), /geçersiz/); assert.throws(() => argumanlar(["--bilinmeyen"]), /bilinmeyen/);
  const dir = await geciciDizin(t, "yd-meta-yenile-");
  await fs.cp("docs/v1/yurtdisi", dir, { recursive: true });
  const once = await fs.readFile(path.join(dir, "vakit-meta.json"), "utf8");
  const r = await metaYenile({ dizin: dir });
  assert.equal(await fs.readFile(path.join(dir, "vakit-meta.json"), "utf8"), once, "depodaki vakit-meta.json katalogla güncel değil: scripts/yurtdisi-vakit-meta-yenile.mjs çalıştır");
  assert.deepEqual(r.dusenKarantina, []);
  // Katalog dışına çıkan hedefin karantina kaydı otomatik, elle verilen kayıt --karantina-dus ile düşer; sayımlar tutarlı kalır.
  // Üretimdeki karantina kayıtları korunur (karantinaSayisi onlara dayanır); test hedefi karantinada olmayan ilk geçerli
  // hedeften dinamik seçilir ve iki test kaydı mevcut kayıtlara eklenir.
  const m = JSON.parse(once); const mevcut = m.karantina; const karantinadaki = new Set(mevcut.map((k) => k.id));
  const id = (await M.hedefleriOku(dir)).map((h) => h.vakitIlceId).find((x) => !karantinadaki.has(x));
  assert.ok(Number.isSafeInteger(id), "karantinada olmayan geçerli hedef bulunamadı");
  const kayit = (kid) => ({ id: kid, kod: "TABAN", ilkRed: m.gun, sonRed: m.gun, deneme: 1, sonrakiDeneme: gunEkle(m.gun, 30) });
  m.karantina = [...mevcut, kayit(99999999), kayit(id)].sort((x, y) => x.id - y.id);
  await fs.writeFile(path.join(dir, "vakit-meta.json"), JSON.stringify(m, null, 1) + "\n");
  const r2 = await metaYenile({ dizin: dir, karantinaDus: [id] });
  assert.deepEqual(r2.dusenKarantina, [id, 99999999].sort((a, b) => a - b));
  const y = JSON.parse(await fs.readFile(path.join(dir, "vakit-meta.json"), "utf8"));
  assert.deepEqual(y.karantina, mevcut); assert.equal(y.taze + y.karantinaSayisi + y.bekleyen, y.toplamHedef);
});

test("D11 log denetimi: reddedilen çalışmanın log/rapor/meta çıktısında ham saat yok; tanı üretimi bozulsa da karantina ve kota defteri aynı", async (t) => {
  const dir = await geciciDizin(t, "yd-vakit-d11-");
  const k = await katalogKur(dir), c = path.join(dir, "cikti"), simdi = zamanSayaci();
  const calis = async (uret) => { const kayit = yeniKayit(), satirlar = [];
    const r = await vakitCekCalistir({ secenekler: secenek(k, path.join(dir, `c${satirlar.length}${Math.random()}`)), sozlesme: SOZ, bugun: BUGUN, simdi, kapiKur: sahteKapi(kayit, uret), log: (m) => satirlar.push(String(m)) });
    return { r, kayit, satirlar }; };
  const a = await calis(geceYarisiUret(11002));
  const hepsi = [...a.satirlar, ...a.r.reddedilen.map((x) => x.sebep), JSON.stringify(a.r.meta.karantina)].join("\n");
  assert.ok(!/\b\d{1,2}:\d{2}\b/.test(hepsi), "log/rapor/meta saat içermemeli");
  assert.ok(!/23:30/.test(hepsi));
  // Sözleşme alanları bozulunca (tanı üretilemez) karantina yine yazılır; kota/aralık sayıları aynı.
  const b = await calis((g) => { const y = geceYarisiUret(11002)(g); if (g.cityId === 11002) y.forEach((x) => { x.isha = { toString() { throw Error("bomba"); } }; }); return y; });
  assert.equal(b.r.reddedilen.length, 1);
  assert.equal(b.r.meta.karantina[0].kod, "DOGRULAMA");
  assert.equal(b.r.meta.karantina[0].tani ?? null, null);
  assert.deepEqual([b.kayit.kota, b.kayit.aralik.length], [a.kayit.kota, a.kayit.aralik.length]);
});
