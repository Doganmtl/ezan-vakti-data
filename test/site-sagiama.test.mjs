// D30 — Diyanet sitesi sağlama kapısı. Ağ yok: site sahte (bellek içi HTML/tablo), API sahte kapı. Site değerleri hiçbir dosyaya yazılmaz.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import * as S from "../scripts/resmi/site-sagiama.mjs";
import * as M from "../scripts/resmi/yurtdisi-vakit-motor.mjs";
import * as O from "../scripts/resmi/yurtdisi-ofset.mjs";
import { vakitCekCalistir } from "../scripts/yurtdisi-vakit-cek.mjs";
import { gunEkle, isoTarih } from "../scripts/v1-dogrulama.mjs";

const SOZ = JSON.parse(await fs.readFile("config/awqat-sozlesme.json", "utf8"));
const BUGUN = "2027-01-10";
const BERLIN = { lat: 52.52437, lon: 13.41053, tz: "Europe/Berlin" };
const AY = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const kisa = (iso) => iso.split("-").reverse().join(".");
const kis = (tz, iso) => O.ianaOfsetDk(tz, iso.slice(0, 4) + "-01-15");
const dkler = (konum, d, taban) => { const ogle = Math.round(O.gunesOglesiUtcDk(d, konum.lon) + 5 + taban); return [ogle - 390, ogle - 300, ogle, ogle + 180, ogle + 330, ogle + 420]; };

function hamYanit(g, konum) {
  return Array.from({ length: 365 }, (_, i) => {
    const d = gunEkle(g.ilk, i), v = dkler(konum, d, kis(konum.tz, d)).map(O.saatDk);
    return { cityId: g.cityId, gregorianDateShort: kisa(d), gregorianDateLongIso8601: `${d}T00:00:00.0000000+03:00`, hijriDateLong: "1 Recep 1448", fajr: v[0], sunrise: v[1], dhuhr: v[2], asr: v[3], maghrib: v[4], isha: v[5] };
  });
}
/** Sahte site tablosu: 2026-01-01..2027-02-28. mod: "dst" (yaz saatli saat, Diyanet sitesi gibi) | "ham" (DST'siz) | "bozuk" (+7 dk). */
function siteHtml(konum, mod, bitis = "2028-03-01") {
  const satir = [];
  for (let d = "2026-01-01"; d <= bitis; d = gunEkle(d, 1)) {
    const taban = kis(konum.tz, d), fark = mod === "dst" ? O.ianaOfsetDk(konum.tz, d) - taban : 0;
    const v = dkler(konum, d, taban).map((x) => O.saatDk(x + fark + (mod === "bozuk" ? 7 : 0)));
    const [y, m, g] = d.split("-").map(Number);
    satir.push(`<tr><td>${g} ${AY[m - 1]} ${y} Pazartesi</td><td>1 Recep 1448</td>${v.map((x) => `<td>${x}</td>`).join("")}</tr>`);
  }
  return `<html><body>${"x".repeat(1200)}<table><tbody>${satir.join("\n")}</tbody></table></body></html>`;
}
const KOLKATA = { lat: 28.6139, lon: 77.209, tz: "Asia/Kolkata" };
const siteKapisi = (mod, hata = null, konum = BERLIN) => ({ async oku(id) { if (hata) throw new S.SagiamaHatasi(hata, "site yok"); return { tablo: S.siteAyristir(siteHtml(konum, mod)), zaman: "2026-12-13T17:00:00.000Z", adres: S.siteAdresi(id) }; } });

async function kurulum(t, konum = BERLIN, idler = [11002]) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "sagiama-")); t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const k = path.join(dir, "katalog"), yaz = async (p, d) => { await fs.mkdir(path.dirname(path.join(k, p)), { recursive: true }); await fs.writeFile(path.join(k, p), JSON.stringify(d)); };
  await yaz("ulkeler.json", [{ id: 13, ad: "Almanya", adYerel: "ALMANYA", iso2: "DE" }]);
  await yaz("eyaletler/13.json", [{ id: 850, ad: "BERLIN", adYerel: "BERLIN" }]);
  await yaz("sehirler/850.json", idler.map((id) => ({ ad: `Y${id}`, adYerel: `Y${id}`, vakitIlceId: id })));
  await yaz("resmi/sehirler/13.json", idler.map((id, i) => ({ id: i + 1, vakitIlceId: id, nufus: 100 - i })));
  await yaz("resmi/meta.json", { surum: 1, capalar: idler.map((id) => ({ vakitIlceId: id, ...konum })) });
  return { k, c: path.join(dir, "cikti") };
}
const zaman = () => { let n = Date.parse("2026-12-04T10:00:00Z"); return () => new Date((n += 1000)).toISOString(); };
async function calistir(t, siteKapi, konum = BERLIN, idler = [11002]) {
  const { k, c } = await kurulum(t, konum, idler), kayit = { aralik: [], rezerv: [] };
  const kapiKur = async () => ({ istemci: { toplamIstek: 0 }, async kotaIzni() { return 100; }, parametreIzni: () => ({ izin: true }), async oncedenYaz(ids) { kayit.rezerv.push(...ids); },
    async aralik(g) { kayit.aralik.push(g.cityId); return hamYanit(g, konum); }, async kaydet() {} });
  const r = await vakitCekCalistir({ secenekler: { limit: 50, ulke: null, kuruCalis: false, katalogDizini: k, ciktiDizini: c }, sozlesme: SOZ, bugun: BUGUN, simdi: zaman(), kapiKur, log: () => {}, siteKapi });
  const oku = async (f) => JSON.parse(await fs.readFile(path.join(c, f), "utf8"));
  return { r, kayit, c, oku };
}

test("siteAyristir: tablo satırlarını (Türkçe ay adları, HTML varlıkları) iso → 6 dakika olarak okur; bozuk biçim SITE_BICIM", () => {
  const t = S.siteAyristir(siteHtml(BERLIN, "ham"));
  assert.ok(t.size > 400); assert.equal(t.get("2026-12-13").length, 6);
  assert.ok(t.has("2026-03-01") && t.has("2027-01-12"));
  assert.throws(() => S.siteAyristir("<html></html>"), (e) => e.kod === "SITE_BICIM");
  assert.throws(() => S.siteAyristir("<p>" + "x".repeat(2000) + "</p>"), (e) => e.kod === "SITE_BICIM");
  assert.equal(S.siteAyristir(siteHtml(BERLIN, "ham").replace(/Ağustos/g, "&#286;ustos&#x20;")).has("2026-08-05"), false); // tanınmayan ay satırı atlanır, sayfa yine ayrışır
});

test("hamKarar: yalnız TÜM günler sitede var ve birebir eşitse eşleşir; tolerans yok, başka yıl kıyası yok, sitede olmayan gün doğrulanmış sayılmaz", () => {
  const tablo = S.siteAyristir(siteHtml(BERLIN, "ham"));
  const gun = (d) => ({ t: kisa(d), v: dkler(BERLIN, d, 60).map(O.saatDk) });
  const gunler = Array.from({ length: 30 }, (_, i) => gun(gunEkle("2027-07-01", i)));
  assert.equal(S.hamKarar(gunler, tablo).sonuc, "eslesti");
  const bir = gunler.map((g, i) => (i === 3 ? { ...g, v: g.v.map((x, j) => (j === 2 ? O.saatDk(O.saatDk && Number(x.slice(0, 2)) * 60 + Number(x.slice(3)) + 1) : x)) } : g));
  const k = S.hamKarar(bir, tablo); assert.equal(k.sonuc, "eslesmedi"); assert.equal(k.tam.farkli, 1); // 1 dk bile eşit sayılmaz
  const kisaTablo = S.siteAyristir(siteHtml(BERLIN, "ham", "2027-07-10"));
  const kap = S.hamKarar(gunler, kisaTablo); assert.equal(kap.sonuc, "saglanamadi"); assert.equal(kap.tam.kapsamDisi, 20); // sitede olmayan gün doğrulanmadı
  assert.equal(S.eksikSiteGunu(["2027-07-01", "2029-01-01"], tablo), 1);
  assert.doesNotMatch(JSON.stringify(k), /"\d\d:\d\d"/);
});

test("gunHakemi: Monthly–yayındaki farkında sitede hangi API değeri görünüyorsa o seçilir; ikisi de yoksa çözülemeyen olarak bildirilir", () => {
  const t = S.siteAyristir(siteHtml(BERLIN, "ham"));
  const dogru = dkler(BERLIN, "2026-12-20", kis(BERLIN.tz, "2026-12-20")); // sitede görünen
  const gun = (dk) => [{ t: "20.12.2026", v: dk.map(O.saatDk) }];
  const degis = (dk, i, n) => dk.map((x, j) => (j === i ? x + n : x));
  // 1) Monthly 1 dk fazla; site yayındakini gösteriyor → yayındaki korunur.
  let r = S.gunHakemi(gun(dogru), gun(degis(dogru, 2, 1)), t);
  assert.deepEqual([r.degisti, r.korundu, r.cozulemeyen.length], [0, 1, 0]); assert.deepEqual(r.gunler[0].v, gun(dogru)[0].v);
  // 2) Yayındaki 1 dk eksik; site Monthly'yi gösteriyor → Monthly değeri alınır (yalnız o hücre).
  r = S.gunHakemi(gun(degis(dogru, 3, -1)), gun(dogru), t);
  assert.deepEqual([r.degisti, r.korundu, r.cozulemeyen.length], [1, 0, 0]); assert.deepEqual(r.gunler[0].v, gun(dogru)[0].v);
  // 3) Site ikisini de göstermiyor → çözülemeyen; değer değişmez.
  r = S.gunHakemi(gun(degis(dogru, 1, 3)), gun(degis(dogru, 1, 9)), t);
  assert.deepEqual(r.cozulemeyen, [{ tarih: "2026-12-20", vakit: 1 }]); assert.deepEqual(r.gunler[0].v, gun(degis(dogru, 1, 3))[0].v);
  // 4) Sitede o gün yok → çözülemeyen.
  assert.equal(S.gunHakemi([{ t: "20.12.2030", v: gun(dogru)[0].v }], [{ t: "20.12.2030", v: gun(degis(dogru, 0, 1))[0].v }], t).cozulemeyen.length, 1);
});

test("siteKapisiKur: hız sınırı, yalnız bellek önbelleği (diske yazmaz), hata ve sayfa sınırı", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "sagiama-onb-")); t.after(() => fs.rm(dir, { recursive: true, force: true }));
  let saat = 1_000_000, istek = 0; const beklemeler = [];
  const html = siteHtml(BERLIN, "ham");
  const fetchFn = async () => { istek++; return { ok: true, status: 200, text: async () => html }; };
  const kapi = S.siteKapisiKur({ fetchFn, simdi: () => saat, bekle: async (ms) => { beklemeler.push(ms); saat += ms; } });
  await kapi.oku(9206); await kapi.oku(9206); await kapi.oku(9207);
  assert.equal(istek, 2); assert.equal(kapi.istatistik().onbellekIsabet, 1);
  assert.ok(beklemeler.some((ms) => ms > 0)); // ardışık iki sayfa arası bekleme
  const k2 = S.siteKapisiKur({ fetchFn, simdi: () => saat, bekle: async () => {} }); await k2.oku(9206);
  assert.equal(istek, 3); // yeni kapı: diskten değil siteden
  assert.deepEqual(await fs.readdir(dir), []); // hiçbir dosya yazılmadı
  assert.ok(!/onbellekDizini|writeFile/.test(await fs.readFile(new URL("../scripts/resmi/site-sagiama.mjs", import.meta.url), "utf8")));
  const hataKapi = S.siteKapisiKur({ fetchFn: async () => ({ ok: false, status: 503, text: async () => "" }), simdi: () => saat, bekle: async () => {} });
  await assert.rejects(hataKapi.oku(1), (e) => e.kod === "SITE_ERISIM");
  const sinirli = S.siteKapisiKur({ fetchFn, simdi: () => saat, bekle: async () => {}, ayar: { sayfaSiniri: 1 } }); await sinirli.oku(1);
  await assert.rejects(sinirli.oku(2), (e) => e.kod === "SITE_SINIR");
});

test("ofsetDuzelt (D29): saatler HİÇBİR koşulda değişmez; yaz saatli günde de ham kalır, o verinin fiilî ofsetidir, kaydırma kaydı hep 0", () => {
  const g = Array.from({ length: 3 }, (_, i) => { const d = gunEkle("2027-07-10", i); return { t: kisa(d), v: dkler(BERLIN, d, 60).map(O.saatDk) }; });
  const r = O.ofsetDuzelt(g, BERLIN, isoTarih);
  assert.deepEqual(r.gunler.map((x) => x.v), g.map((x) => x.v)); assert.deepEqual(r.gunler.map((x) => x.o), [120, 120, 120]); // o = günün gerçek (IANA) ofseti; tahmini ofset (60) kesin veri değil
  assert.deepEqual(r.iz.tahminiOfset, { 60: 3 }); assert.equal(r.iz.hamOfset, undefined);
  assert.deepEqual(r.iz.kaydirma, { 0: 3 }); assert.equal(r.iz.yontem, O.OFSET_YONTEMI);
  assert.throws(() => O.hamOfsetlerDogrula(r.gunler, "Europe/Berlin", isoTarih, r.iz), /sağlama kaydı yok/);
  const w = Array.from({ length: 3 }, (_, i) => { const d = gunEkle("2027-01-10", i); return { t: kisa(d), v: dkler(BERLIN, d, 60).map(O.saatDk) }; });
  const rw = O.ofsetDuzelt(w, BERLIN, isoTarih), iz = { ...rw.iz, sagiama: { aday: "ham", sonuc: "eslesti", toplam: 3, tamGun: 3, tamFark: 0, kapsamDisi: 0 } };
  assert.equal(O.hamOfsetlerDogrula(rw.gunler, "Europe/Berlin", isoTarih, iz), true);
  assert.throws(() => O.hamOfsetlerDogrula(rw.gunler, "Europe/Berlin", isoTarih, { ...iz, sagiama: { ...iz.sagiama, toplam: 4, kapsamDisi: 1 } }), /sağlama kaydı yok/); // doğrulanmayan gün varsa kayıt geçersiz
  assert.throws(() => O.hamOfsetlerDogrula(rw.gunler.map((x) => ({ ...x, o: 90 })), "Europe/Berlin", isoTarih, iz), /tutarsız/);
});

test("yurt dışı akışı: site Awqat ham saatiyle birebir aynıysa dosya yayınlanır; saatler Diyanet'in verdiği gibi, kaydırma yok, sağlama kaydında yalnız sayılar", async (t) => {
  const { r, oku } = await calistir(t, siteKapisi("ham", null, KOLKATA), KOLKATA);
  assert.equal(r.yazilan, 1); assert.equal(r.reddedilen.length, 0);
  const d = await oku("vakitler/11002.json");
  assert.equal(d.kaynak.ofset.sagiama.aday, "ham"); assert.equal(d.kaynak.ofset.sagiama.kapsamDisi, 0); assert.equal(d.kaynak.ofset.sagiama.tamGun, 365);
  assert.deepEqual([...new Set(d.gunler.map((x) => x.o))], [330]); assert.deepEqual(d.kaynak.ofset.kaydirma, { 0: 365 });
  const hamGun = hamYanit({ cityId: 11002, ilk: gunEkle(BUGUN, -1) }, KOLKATA).find((x) => x.gregorianDateShort === "01.07.2027");
  assert.equal(d.gunler.find((x) => x.t === "01.07.2027").v[2], hamGun.dhuhr); // API'nin öğlesi değişmeden
  assert.doesNotMatch(JSON.stringify(d.kaynak), /"\d\d:\d\d"/);
  M.dosyaOfsetDogrula(d, "Asia/Kolkata");
});

test("yurt dışı akışı: sitede yaz saatli (yerel) değer görünüyorsa ham değer eşleşmez → dosya YAZILMAZ, kendi +60 dönüşümümüz seçilmez; karantina SAGLAMA, koşu durmaz", async (t) => {
  const { r, oku } = await calistir(t, siteKapisi("dst"));
  assert.equal(r.yazilan, 0); assert.equal(r.durdu, null); assert.equal(r.reddedilen.length, 1);
  await assert.rejects(oku("vakitler/11002.json"));
  const meta = await oku("vakit-meta.json"), k = meta.karantina[0];
  assert.deepEqual([k.id, k.kod, k.tani], [11002, "SAGLAMA", undefined]);
  assert.doesNotMatch(JSON.stringify(meta.karantina), /"\d\d:\d\d"/);
});

test("yurt dışı akışı: bozuk (+7 dk) site değeri → karantina SAGLAMA", async (t) => {
  const { r, oku } = await calistir(t, siteKapisi("bozuk"));
  assert.equal(r.yazilan, 0); assert.equal((await oku("vakit-meta.json")).karantina[0].kod, "SAGLAMA");
});

test("yurt dışı akışı: site 2027'nin tamamını göstermiyorsa (doğrulanamayan gün) API isteği ve kota rezervasyonu YOK, SITE_KAPSAM karantinası; veri varsayılmaz", async (t) => {
  const kisaSite = { async oku() { return { tablo: S.siteAyristir(siteHtml(BERLIN, "ham", "2027-02-28")), zaman: "2026-12-13T17:00:00.000Z", adres: "x" }; } };
  const { r, kayit, oku } = await calistir(t, kisaSite);
  assert.deepEqual(kayit.aralik, []); assert.deepEqual(kayit.rezerv, []); assert.equal(r.yazilan, 0);
  const k = (await oku("vakit-meta.json")).karantina[0];
  assert.deepEqual([k.id, k.kod, k.sonrakiDeneme], [11002, "SITE_KAPSAM", gunEkle(BUGUN, 1)]);
  await assert.rejects(oku("vakitler/11002.json"));
});

test("yurt dışı akışı: site okunamazsa API isteği ve kota rezervasyonu YOK, yer karantinada (SITE, 1 gün) bekler, koşu durmaz", async (t) => {
  const { r, kayit, oku } = await calistir(t, siteKapisi("dst", "SITE_ERISIM"));
  assert.deepEqual(kayit.aralik, []); assert.deepEqual(kayit.rezerv, []);
  assert.equal(r.yazilan, 0); assert.equal(r.durdu, null);
  const k = (await oku("vakit-meta.json")).karantina[0];
  assert.deepEqual([k.id, k.kod, k.sonrakiDeneme], [11002, "SITE", gunEkle(BUGUN, 1)]);
});

test("eski yayınlar yeniden çekime SÜRÜLMEZ (kota): dönüşümlü eski dosyaların durumu tarih kuralıyla belirlenir; denetim ayrı araçla yapılır", async () => {
  const berlin = JSON.parse(await fs.readFile("docs/v1/yurtdisi/vakitler/10122.json", "utf8"));
  assert.equal(M.dosyaDurumu(berlin, { bugun: "2026-12-13", simdi: "2026-12-13T18:00:00.000Z", tz: "Europe/Berlin" }).durum, "taze");
});

test("karantina sınıfı: SAGLAMA → Diyanet kaynak, SITE → geçici teknik (tanı sınıfı bozmaz)", async () => {
  const { karantinaSinifla } = await import("../scripts/resmi/olay-yonetimi.mjs");
  assert.equal(karantinaSinifla({ id: 1, kod: "SAGLAMA" }).sinif, "DIYANET_KAYNAK");
  assert.equal(karantinaSinifla({ id: 1, kod: "SITE" }).sinif, "GECICI_TEKNIK"); assert.equal(karantinaSinifla({ id: 1, kod: "SITE_KAPSAM" }).sinif, "GECICI_TEKNIK");
  assert.ok(M.KARANTINA_KODLARI.includes("SAGLAMA") && M.KARANTINA_KODLARI.includes("SITE"));
  assert.equal(M.geriCekilmeGun("SITE", 1), 1); assert.equal(M.geriCekilmeGun("SAGLAMA", 1), 30);
});

// ---- Türkiye (Monthly hakemi, dosya kapısı) ----
import * as A from "../scripts/resmi/aylik-dogrulama.mjs";
import { sozlesme2Dogrula, gecisTuru } from "../scripts/resmi/sozlesme2.mjs";

const TR_ID = "9239";
async function trEski() { return JSON.parse(await fs.readFile(`docs/v1/vakitler/${TR_ID}.json`, "utf8")); }
const dkSaat = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
/** Site tablosu: dosyanın gün değerleri (mevcut yayın), isteğe bağlı hücre değişiklikleriyle. 2026 yılının ortak günleri + 2027 başı. */
function trSite(eski, degisik = {}) {
  const t = new Map();
  for (const g of eski.gunler) { const v = g.v.map(dkSaat); const iso = isoTarih(g.t); if (degisik[iso]) for (const [i, d] of Object.entries(degisik[iso])) v[i] += d; t.set(iso, v); }
  for (let i = 0; i < 300; i++) { const d = gunEkle("2025-01-01", i); if (!t.has(d)) t.set(d, [1, 2, 3, 4, 5, 6]); }
  return t;
}
const monthly = (eski, ilk, n, ek = {}) => eski.gunler.filter((g) => isoTarih(g.t) >= ilk).slice(0, n).map((g) => ({ t: g.t, v: g.v.map((x, i) => (ek[isoTarih(g.t)]?.[i] ? O.saatDk(dkSaat(x) + ek[isoTarih(g.t)][i]) : x)), ...(g.h ? { h: g.h } : {}) }));
const karsi = (eski, ay) => A.karsilastir(eski, ay, { alindi: new Date(Date.parse(eski.guncelleme) + 3600_000).toISOString(), calisma: { runId: "t", commit: null }, simdi: new Date(Date.parse(eski.guncelleme) + 7200_000).toISOString() });

test("Türkiye Monthly hakemi: yayındaki 1 dk yanlış, site Monthly'yi gösteriyor → yalnız o hücre Monthly'den alınır; yeni sürüm sözleşmeye uyar ve fark sayılmaz (D28 tetiklenmez)", async () => {
  const eski = await trEski(), ilk = eski.gunler[3] && isoTarih(eski.gunler[3].t);
  const gun = isoTarih(eski.gunler[5].t);
  const ay = monthly(eski, ilk, 10, { [gun]: { 2: 1 } }); // Monthly öğle +1
  const k = karsi(eski, ay); assert.equal(k.sonuc, "degisti");
  const site = trSite(eski, { [gun]: { 2: 1 } }); // sitede Monthly değeri görünüyor
  const r = S.monthlyHakemi(k, eski, site, { alindi: k.dosya.dogrulama.zaman, calisma: { runId: "t", commit: null } });
  assert.equal(r.sonuc, "hakemli"); assert.deepEqual([r.hakem.degisti, r.hakem.korundu, r.hakem.cozulemeyen], [1, 0, 0]);
  assert.equal(r.dosya.gunler.find((g) => isoTarih(g.t) === gun).v[2], ay.find((g) => isoTarih(g.t) === gun).v[2]);
  assert.equal(r.dosya.dogrulama.sonuc, "duzeltildi"); assert.notEqual(r.dosya.surum, eski.surum);
  sozlesme2Dogrula(r.dosya, { simdi: new Date(Date.parse(r.dosya.guncelleme) + 1000).toISOString() });
  assert.equal(gecisTuru(eski, r.dosya), "yenilendi");
  // Değişen tek hücre dışında hiçbir değer değişmedi (Diyanet API değerleri korunur, kaydırma/uydurma yok).
  const fark = r.dosya.gunler.flatMap((g, i) => g.v.map((x, j) => (x !== eski.gunler[i].v[j] ? [g.t, j] : null))).filter(Boolean);
  assert.equal(fark.length, 1);
});

test("Türkiye Monthly hakemi: site yayındaki değeri gösteriyorsa yayındaki aynen korunur (dogrulama esit); site ikisini de göstermiyorsa D28'e kalır (sonuç değişmez)", async () => {
  const eski = await trEski(), gun = isoTarih(eski.gunler[5].t), ilk = isoTarih(eski.gunler[3].t);
  const ay = monthly(eski, ilk, 10, { [gun]: { 4: -1 } });
  const k = karsi(eski, ay), ek = { alindi: k.dosya.dogrulama.zaman, calisma: { runId: "t", commit: null } };
  const yayinda = S.monthlyHakemi(k, eski, trSite(eski), ek); // site yayındaki değeri gösteriyor
  assert.equal(yayinda.sonuc, "hakemli"); assert.equal(yayinda.hakem.degisti, 0); assert.deepEqual(yayinda.dosya.gunler, eski.gunler); assert.equal(yayinda.dosya.surum, eski.surum);
  const ucuncu = S.monthlyHakemi(k, eski, trSite(eski, { [gun]: { 4: 5 } }), ek); // sitede üçüncü bir değer
  assert.equal(ucuncu.sonuc, "degisti"); assert.equal(ucuncu.hakem.cozulemeyen, 1);
  assert.equal(S.monthlyHakemi({ sonuc: "esit" }, eski, new Map(), ek).sonuc, "esit");
});

test("dosyaKapisi: aynı tarihler birebir eşit olmalı; fark → SAGLAMA, yetersiz ortak gün → SITE_KAPSAM; Türkiye yolu bu kapıyı KULLANMAZ: orada site yalnız Monthly–DateRange uyuşmazlığında hakemdir", async () => {
  const eski = await trEski(), yeni = JSON.parse(JSON.stringify(eski));
  const gun = isoTarih(eski.gunler[5].t);
  const sag = S.dosyaKapisi(eski.gunler, trSite(eski)); assert.equal(sag.farkli, 0); assert.ok(sag.karsilastirilan >= 7);
  assert.throws(() => S.dosyaKapisi(eski.gunler, trSite(eski, { [gun]: { 0: 1 } })), (e) => e.kod === "SAGLAMA" && /1\/\d+ gün/.test(e.message) && !/\d\d:\d\d/.test(e.message));
  assert.throws(() => S.dosyaKapisi(eski.gunler, new Map()), (e) => e.kod === "SITE_KAPSAM");
  assert.throws(() => S.dosyaKapisi(eski.gunler, new Map([...trSite(eski)].slice(0, 20))), (e) => e.kod === "SITE_KAPSAM"); // sitede olmayan gün doğrulanmış sayılmaz
  assert.equal(yeni.gunler.length, 365);
});

test("iş akışları: Türkiye hatlarında (DateRange, Monthly) SITE_SAGLAMA=1 (yurt dışında kapatma anahtarı yok); belgelerde D30 kuralı yazılı", async () => {
  for (const f of ["guncelle.yml", "guncelle-aylik.yml"]) assert.match(await fs.readFile(`.github/workflows/${f}`, "utf8"), /SITE_SAGLAMA: "1"/, f);
  for (const f of ["DECISIONS.md", "CLAUDE.md", "AGENTS.md"]) assert.match(await fs.readFile(f, "utf8"), /D30/, f);
});

// ---- D29 izlenebilirlik / yetkisiz saat değişikliği regresyonu ----
test("yayın kapısı: yayınlanacak saatler Awqat'tan alınan ham imzayla birebir uyuşmalı; +1 dk ya da +60 dk değiştirilmiş gün yayını durdurur", () => {
  const g = Array.from({ length: 30 }, (_, i) => { const d = gunEkle("2027-07-01", i); return { t: kisa(d), v: dkler(BERLIN, d, 60).map(O.saatDk) }; });
  const r = O.ofsetDuzelt(g, BERLIN, isoTarih), iz = { ...r.iz, hamImza: M.hamImzasi(g) };
  const ortak = { resmiId: 11002, alindi: "2026-12-13T10:00:00.000Z", calisma: { runId: "t", commit: null }, bugun: "2026-12-13" };
  const sakla = (gunler) => Object.assign(gunler, { ofsetIzi: iz });
  const dk = (hhmm, n) => O.saatDk(Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)) + n);
  const oynak = (n) => r.gunler.map((x, i) => (i === 4 ? { ...x, v: x.v.map((y, j) => (j === 3 ? dk(y, n) : y)) } : x));
  for (const n of [1, 60]) assert.throws(() => M.yayinDosyasiUret({ ...ortak, gunler: sakla(oynak(n)), ofsetIzi: iz }), /ham değerlerle uyuşmuyor/, `+${n} dk`);
  assert.equal(M.hamImzasi(g), M.hamImzasi(r.gunler)); // değiştirilmemiş saatler imzayı korur
});

test("Türkiye yolu saat değiştirmez: vakitDonustur yalnız HH:MM'e keser, değer eklemez/çıkarmaz", async () => {
  const { vakitDonustur } = await import("../scripts/resmi/awqat-adaptor.mjs");
  const g = { gregorianDateShort: "20.12.2026", gregorianDateLongIso8601: "2026-12-20T00:00:00.0000000+03:00", fajr: "06:15:00", sunrise: "07:55", dhuhr: "12:40", asr: "14:50", maghrib: "17:20", isha: "18:49", hijriDateLong: "x" };
  const r = vakitDonustur(g, SOZ);
  assert.deepEqual(r.v, ["06:15", "07:55", "12:40", "14:50", "17:20", "18:49"]);
});

test("saat–ofset tutarlılık kapısı: günün gerçek (IANA) ofseti dışında bir `o` (ör. tahmini kış ofseti yaz günü) dosyayı reddeder (alarm/geri sayım 1 saat kayar)", () => {
  const g = Array.from({ length: 3 }, (_, i) => { const d = gunEkle("2027-07-10", i); return { t: kisa(d), v: dkler(BERLIN, d, 60).map(O.saatDk) }; });
  const r = O.ofsetDuzelt(g, BERLIN, isoTarih), sg = { aday: "ham", sonuc: "eslesti", toplam: 3, tamGun: 3, tamFark: 0, kapsamDisi: 0 };
  assert.equal(O.hamOfsetlerDogrula(r.gunler, "Europe/Berlin", isoTarih, { ...r.iz, sagiama: sg }), true); // o = 120 (IANA)
  assert.throws(() => O.hamOfsetlerDogrula(r.gunler.map((x) => ({ ...x, o: 60 })), "Europe/Berlin", isoTarih, { ...r.iz, sagiama: sg }), /tutarsız/); // tahmini ofset yaz günü
  assert.throws(() => O.hamOfsetlerDogrula(r.gunler, "Europe/Berlin", isoTarih, { ...r.iz, ofsetKaynagi: undefined, sagiama: sg }), /ofset kaynağı kaydı yok/);
});

// ---- Geçersiz kılma sinyali + sınıflandırma + kesici (bağımsız regresyon) ----
import * as G from "../scripts/resmi/gecersiz-sinyali.mjs";
const SH = (c) => `sha256:${c.repeat(64)}`;

test("geçersiz kılma sinyali (mobil taslağıyla hizalı kayitlar/vakitIlceId/sha256/guncelleme): yalnız KANITLI sürüm listelenir; kapsam dışı günler kanıt sayılmaz; yeni sürüm etkilenmez; saat değeri yok", () => {
  const denetim = [
    { id: 30, yayinFarkli: 0, kapsam: 20, hamEsit: 20 },            // yayın siteyle uyuşuyor → listelenmez
    { id: 20, yayinFarkli: 3, kapsam: 20, hamEsit: 20 },            // ham siteyle uyuşuyor, yayın uyuşmuyor → dönüşüm hatalı
    { id: 10, yayinFarkli: 2, kapsam: 20, hamEsit: 5 },             // ikisi de uyuşmuyor → site uyuşmazlığı
    { id: 40, yayinFarkli: 0, kapsam: 0, hamEsit: 0 },              // site hiç göstermedi → kanıt yok
  ];
  const g = G.gecersizListesi(denetim, new Map([[10, SH("a")], [20, SH("b")], [30, SH("c")], [40, SH("d")]]), { guncelleme: "2026-12-13T18:00:00.000Z" });
  assert.deepEqual(g.kayitlar.map((k) => [k.vakitIlceId, k.neden, k.guncelleme]), [[10, "SITE_UYUSMAZ", null], [20, "D29_DONUSUM", null]]);
  assert.equal(G.dosyaGecersizMi(g, 20, { surum: SH("b"), guncelleme: "2026-12-12T00:00:00.000Z" }), true);
  assert.equal(G.dosyaGecersizMi(g, 20, { surum: SH("z"), guncelleme: "2026-12-14T00:00:00.000Z" }), false); // aynı kimliğin yeni sürümü geçerli
  assert.equal(G.dosyaGecersizMi(g, 30, { surum: SH("c"), guncelleme: "2026-12-12T00:00:00.000Z" }), false);
  // sha256 null + guncelleme: o andan önceki her sürüm geçersiz; anlam eşleşmesi
  const t = { surum: 1, seri: 1, guncelleme: "2026-12-13T18:00:00.000Z", kayitlar: [{ kapsam: "yurtdisi", vakitIlceId: 5, sha256: null, guncelleme: "2026-12-13T00:00:00.000Z", anlam: "0123456789ab" }] };
  assert.equal(G.gecersizDogrula(t), t);
  assert.equal(G.dosyaGecersizMi(t, 5, { surum: SH("q"), guncelleme: "2026-12-12T00:00:00.000Z" }, "0123456789ab"), true);
  assert.equal(G.dosyaGecersizMi(t, 5, { surum: SH("q"), guncelleme: "2026-12-13T01:00:00.000Z" }, "0123456789ab"), false);
  assert.equal(G.dosyaGecersizMi(t, 5, { surum: SH("q"), guncelleme: "2026-12-12T00:00:00.000Z" }, "ffffffffffff"), false);
  assert.throws(() => G.gecersizDogrula({ ...g, kayitlar: [{ kapsam: "yurtdisi", vakitIlceId: 1, sha256: null, guncelleme: null }] }), /birlikte null/);
  assert.throws(() => G.gecersizDogrula({ ...g, kayitlar: [{ kapsam: "yurtdisi", vakitIlceId: 1, sha256: "x", guncelleme: null }] }), /sha256/);
});

test("siteKapisiKur kesici: ağ/5xx art arda hatada çalışma boyunca istek kesilir; tek sayfaya özgü 404 ve biçim hatası SAYAÇ ARTIRMAZ (bir yer diğerlerini durdurmaz)", async () => {
  let istek = 0;
  const html = siteHtml(BERLIN, "ham");
  const kapi404 = S.siteKapisiKur({ fetchFn: async () => { istek++; return { ok: false, status: 404, text: async () => "" }; }, bekle: async () => {}, ayar: { deneme: 1 } });
  for (let i = 1; i <= 12; i++) await assert.rejects(kapi404.oku(i), (e) => e.kod === "SITE_ERISIM");
  assert.equal(istek, 12); // 404'lerde kesici devreye girmedi: her yer için istek denendi
  let n = 0;
  const kapi = S.siteKapisiKur({ fetchFn: async () => { n++; if (n > 3) return { ok: true, status: 200, text: async () => html }; return { ok: false, status: 503, text: async () => "" }; }, bekle: async () => {}, ayar: { deneme: 1, kesiciEsik: 3 } });
  for (let i = 1; i <= 3; i++) await assert.rejects(kapi.oku(i), (e) => e.kod === "SITE_ERISIM");
  const once = n;
  await assert.rejects(kapi.oku(99), /kesici/); assert.equal(n, once); // kesici açıkken istek atılmadı
  const kapiBasari = S.siteKapisiKur({ fetchFn: async () => { istek++; return { ok: true, status: 200, text: async () => html }; }, bekle: async () => {}, ayar: { kesiciEsik: 2 } });
  assert.ok((await kapiBasari.oku(1)).tablo.size > 300);
});

test("üç durum AYRI sınıflanır ve birbirini durdurmaz: site erişim hatası (SITE), kapsam eksikliği (SITE_KAPSAM), gerçek uyuşmazlık (SAGLAMA); sağlamayı geçen yer yayınlanır; erişim/kapsam yerleri için API isteği ve kota yok", async (t) => {
  const tablo = (mod, bitis) => S.siteAyristir(siteHtml(KOLKATA, mod, bitis)), zaman2 = "2026-12-13T17:00:00.000Z";
  const site = { async oku(id) {
    if (id === 11002) throw new S.SagiamaHatasi("SITE_ERISIM", "site yok");
    if (id === 11003) return { tablo: tablo("ham", "2027-02-28"), zaman: zaman2, adres: "x" };
    if (id === 11004) return { tablo: tablo("bozuk"), zaman: zaman2, adres: "x" };
    return { tablo: tablo("ham"), zaman: zaman2, adres: "x" };
  } };
  const { r, kayit, oku } = await calistir(t, site, KOLKATA, [11002, 11003, 11004, 11005]);
  assert.equal(r.durdu, null);
  const meta = await oku("vakit-meta.json");
  assert.deepEqual(Object.fromEntries(meta.karantina.map((k) => [k.id, k.kod])), { 11002: "SITE", 11003: "SITE_KAPSAM", 11004: "SAGLAMA" });
  assert.equal(r.yazilan, 1); assert.deepEqual(kayit.aralik.sort(), [11004, 11005]); // yalnız sağlanabilen iki yer için API isteği
  assert.ok(!kayit.aralik.includes(11002) && !kayit.aralik.includes(11003) && !kayit.rezerv.includes(11002) && !kayit.rezerv.includes(11003));
  M.vakitMetaDogrula(meta);
});

// ---- gecersiz.json: ortak vektörler (Android/iOS aynı dosyayı kullanır), monotonluk, kimlik uzayları ----
test("gecersiz.json ortak vektörleri: dosya kararı ve liste geçişi (eski sürümle ezme, silme, gevşetme, çakışan kimlik)", async () => {
  const v = JSON.parse(await fs.readFile("test/vektorler/gecersiz-sinyali.json", "utf8"));
  G.gecersizDogrula(v.liste);
  for (const d of v.durumlar) assert.equal(G.dosyaGecersizMi(v.liste, d.vakitIlceId, d.dosya, d.anlam, d.kapsam), d.beklenen, d.ad);
  for (const g of v.gecisler) {
    if (g.beklenen === "ok") assert.doesNotThrow(() => G.gecersizGecisDogrula(g.onceki, g.yeni), g.ad); else assert.throws(() => G.gecersizGecisDogrula(g.onceki, g.yeni), g.ad);
  }
  assert.doesNotMatch(JSON.stringify(v), /"\d\d:\d\d"/);
});

test("gecersizBirlestir: yalnız ekler, seri monoton; değişiklik yoksa önceki aynen; önceki liste hiç bozulmaz", () => {
  const k = (id, c) => ({ kapsam: "yurtdisi", vakitIlceId: id, sha256: c.repeat(64), guncelleme: null, neden: "D29_DONUSUM" });
  const a = G.gecersizBirlestir(null, [k(2, "a")], { guncelleme: "2026-12-13T00:00:00.000Z" });
  assert.equal(a.seri, 1);
  assert.equal(G.gecersizBirlestir(a, [k(2, "a")], { guncelleme: "2026-12-14T00:00:00.000Z" }), a); // aynı kanıt tekrar: değişmez
  const b = G.gecersizBirlestir(a, [k(1, "b")], { guncelleme: "2026-12-14T00:00:00.000Z" });
  assert.deepEqual([b.seri, b.kayitlar.map((x) => x.vakitIlceId)], [2, [1, 2]]);
  assert.throws(() => G.gecersizGecisDogrula(b, a), /geriye gidemez/);
  assert.equal(a.kayitlar.length, 1); // önceki nesne değişmedi
});

test("kimlik uzayları: Türkiye ilçe kimlikleri ile yurt dışı vakitIlceId kümeleri çakışmaz; kayıt `kapsam` olmadan geçersizdir", async () => {
  const tr = new Set((await fs.readdir("docs/v1/vakitler")).map((f) => Number(f.replace(".json", ""))));
  const yd = (await fs.readdir("docs/v1/yurtdisi/vakitler")).map((f) => Number(f.replace(".json", "")));
  assert.deepEqual(yd.filter((i) => tr.has(i)), []);
  assert.throws(() => G.gecersizDogrula({ surum: 1, seri: 1, guncelleme: "2026-12-13T00:00:00.000Z", kayitlar: [{ vakitIlceId: 1, sha256: "a".repeat(64), guncelleme: null }] }), /kapsam/);
});

test("üretici (kuru çalışma): yalnız KANITLI dosyalar listelenir; katalogda olmayan kimlik hata; varsayılan dosya yazmaz", async (t) => {
  const { uret } = await import("../scripts/resmi/gecersiz-uret.mjs");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gec-")); t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.mkdir(path.join(dir, "v"));
  for (const id of [1, 2]) await fs.writeFile(path.join(dir, "v", `${id}.json`), JSON.stringify({ surum: `sha256:${String(id).repeat(64)}` }));
  const den = path.join(dir, "d.jsonl");
  await fs.writeFile(den, [{ id: 1, yayinFarkli: 2, kapsam: 10, hamEsit: 10 }, { id: 2, yayinFarkli: 0, kapsam: 10, hamEsit: 10 }].map((x) => JSON.stringify(x)).join("\n"));
  const r = await uret({ denetimDosyalari: [den], vakitDizini: path.join(dir, "v"), guncelleme: "2026-12-13T00:00:00.000Z" });
  assert.deepEqual(r.liste.kayitlar.map((x) => [x.kapsam, x.vakitIlceId]), [["yurtdisi", 1]]);
  await fs.writeFile(den, JSON.stringify({ id: 99, yayinFarkli: 1, kapsam: 5, hamEsit: 5 }));
  await assert.rejects(uret({ denetimDosyalari: [den], vakitDizini: path.join(dir, "v") }), /ENOENT/);
});

test("yayın tutarlılığı: docs/v1/gecersiz.json geçerli ve YAYINDAKİ hiçbir vakit dosyası listedeki geçersiz sürümde değil (kanıtlı hatalı dosya sunucudan çekilmiş olmalı)", async () => {
  const g = G.gecersizDogrula(JSON.parse(await fs.readFile("docs/v1/gecersiz.json", "utf8")));
  assert.ok(g.kayitlar.length >= 28);
  const dizinler = { yurtdisi: ["docs/v1/yurtdisi/vakitler", "docs/v1/yurtdisi/vakitler-ya", "docs/v1/yurtdisi/vakitler-anlam"], turkiye: ["docs/v1/vakitler"] };
  for (const k of g.kayitlar) for (const d of dizinler[k.kapsam]) {
    let adlar = []; try { adlar = await fs.readdir(d); } catch { continue; }
    for (const ad of adlar.filter((x) => x.startsWith(`${k.vakitIlceId}.json`) || x.startsWith(`${k.vakitIlceId}-`))) {
      const dosya = JSON.parse(await fs.readFile(path.join(d, ad), "utf8"));
      assert.equal(G.dosyaGecersizMi(g, k.vakitIlceId, dosya, undefined, k.kapsam), false, `${d}/${ad} geçersiz sürüm yayında`);
    }
  }
  // Sunucuda çekilen kimlikler yeniden yayına girerse (yeni sürüm) liste onu etkilemez; eski sürüm geri gelirse test başarısız olur.
  const meta = JSON.parse(await fs.readFile("docs/v1/yurtdisi/vakit-meta.json", "utf8"));
  const kar = new Map(meta.karantina.map((x) => [x.id, x.kod]));
  for (const k of g.kayitlar) assert.ok(["SITE_KAPSAM", "SAGLAMA"].includes(kar.get(k.vakitIlceId)), `${k.vakitIlceId} karantinada izlenmiyor`);
});

test("Türkiye geçersiz kılma: 1 dk tek başına neden değil (D28); >1 dk için >=7 gün VE >=%10; >=60 dk tek günde yeter; sınır durumları", async (t) => {
  const { uret } = await import("../scripts/resmi/gecersiz-uret.mjs");
  const { turkiyeSiteKarsilastir } = await import("../scripts/resmi/yayin-denetim.mjs");
  const { turkiyeAdayMi } = await import("../scripts/resmi/gecersiz-sinyali.mjs");
  // karşılaştırma sınıfları
  const tablo = new Map([["2026-12-14", [360, 400, 700, 800, 900, 1000]], ["2026-12-15", [360, 400, 700, 800, 900, 1000]], ["2026-12-16", [360, 400, 700, 800, 900, 1000]], ["2026-12-17", [360, 400, 700, 800, 900, 1000]]]);
  const gun = (t, v) => ({ t, v });
  const T = ["06:00", "06:40", "11:40", "13:20", "15:00", "16:40"];
  const d = { gunler: [gun("14.12.2026", T), gun("15.12.2026", ["06:01", ...T.slice(1)]), gun("16.12.2026", ["06:05", ...T.slice(1)]), gun("17.12.2026", ["07:00", ...T.slice(1)]), gun("18.12.2026", T)] };
  assert.deepEqual(turkiyeSiteKarsilastir(d, tablo), { kapsam: 4, kapsamDisi: 1, yayinEsit: 1, yayinFarkli: 3, bir: 1, buyuk: 2, ciddi: 1 });
  // eşikler
  assert.equal(turkiyeAdayMi({ kapsam: 30, bir: 30, buyuk: 0, ciddi: 0 }), false, "yalnız 1 dk: asla");
  assert.equal(turkiyeAdayMi({ kapsam: 30, buyuk: 6, ciddi: 0 }), false, "6 gün < 7");
  assert.equal(turkiyeAdayMi({ kapsam: 30, buyuk: 7, ciddi: 0 }), true, "7 gün ve %23");
  assert.equal(turkiyeAdayMi({ kapsam: 365, buyuk: 7, ciddi: 0 }), false, "7 gün ama %10'un altı");
  assert.equal(turkiyeAdayMi({ kapsam: 70, buyuk: 7, ciddi: 0 }), true, "tam %10 sınırı");
  assert.equal(turkiyeAdayMi({ kapsam: 30, buyuk: 1, ciddi: 1 }), true, "60 dk: 7 gün beklenmez");
  assert.equal(turkiyeAdayMi({ kapsam: 0, buyuk: 7, ciddi: 0 }), false);
  // üretici
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gect-")); t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.mkdir(path.join(dir, "v"));
  for (const id of [1, 2, 3]) await fs.writeFile(path.join(dir, "v", `${id}.json`), JSON.stringify({ surum: `sha256:${String(id).repeat(64)}` }));
  const den = path.join(dir, "d.jsonl");
  await fs.writeFile(den, [{ id: 1, kapsam: 30, buyuk: 0, bir: 30, ciddi: 0, yayinFarkli: 30 }, { id: 2, kapsam: 30, buyuk: 1, ciddi: 1, yayinFarkli: 1 }, { id: 3, kapsam: 30, buyuk: 7, ciddi: 0, yayinFarkli: 7 }].map((x) => JSON.stringify(x)).join("\n"));
  const r = await uret({ denetimDosyalari: [den], alan: "turkiye", vakitDizini: path.join(dir, "v"), guncelleme: "2026-12-13T00:00:00.000Z" });
  assert.deepEqual(r.liste.kayitlar.map((x) => [x.kapsam, x.vakitIlceId, x.neden, x.sha256 === String(x.vakitIlceId).repeat(64)]), [["turkiye", 2, "SITE_UYUSMAZ", true], ["turkiye", 3, "SITE_UYUSMAZ", true]]);
});
