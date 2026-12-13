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
function siteHtml(konum, mod) {
  const satir = [];
  for (let d = "2026-01-01"; d <= "2027-02-28"; d = gunEkle(d, 1)) {
    const taban = kis(konum.tz, d), fark = mod === "dst" ? O.ianaOfsetDk(konum.tz, d) - taban : 0;
    const v = dkler(konum, d, taban).map((x) => O.saatDk(x + fark + (mod === "bozuk" ? 7 : 0)));
    const [y, m, g] = d.split("-").map(Number);
    satir.push(`<tr><td>${g} ${AY[m - 1]} ${y} Pazartesi</td><td>1 Recep 1448</td>${v.map((x) => `<td>${x}</td>`).join("")}</tr>`);
  }
  return `<html><body>${"x".repeat(1200)}<table><tbody>${satir.join("\n")}</tbody></table></body></html>`;
}
const siteKapisi = (mod, hata = null) => ({ async oku(id) { if (hata) throw new S.SagiamaHatasi(hata, "site yok"); return { tablo: S.siteAyristir(siteHtml(BERLIN, mod)), zaman: "2026-12-13T17:00:00.000Z", adres: S.siteAdresi(id) }; } });

async function kurulum(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "sagiama-")); t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const k = path.join(dir, "katalog"), yaz = async (p, d) => { await fs.mkdir(path.dirname(path.join(k, p)), { recursive: true }); await fs.writeFile(path.join(k, p), JSON.stringify(d)); };
  await yaz("ulkeler.json", [{ id: 13, ad: "Almanya", adYerel: "ALMANYA", iso2: "DE" }]);
  await yaz("eyaletler/13.json", [{ id: 850, ad: "BERLIN", adYerel: "BERLIN" }]);
  await yaz("sehirler/850.json", [{ ad: "BERLIN", adYerel: "BERLIN", vakitIlceId: 11002 }]);
  await yaz("resmi/sehirler/13.json", [{ id: 1, vakitIlceId: 11002, nufus: 100 }]);
  await yaz("resmi/meta.json", { surum: 1, capalar: [{ vakitIlceId: 11002, ...BERLIN }] });
  return { k, c: path.join(dir, "cikti") };
}
const zaman = () => { let n = Date.parse("2026-12-04T10:00:00Z"); return () => new Date((n += 1000)).toISOString(); };
async function calistir(t, siteKapi) {
  const { k, c } = await kurulum(t), kayit = { aralik: [], rezerv: [] };
  const kapiKur = async () => ({ istemci: { toplamIstek: 0 }, async kotaIzni() { return 100; }, parametreIzni: () => ({ izin: true }), async oncedenYaz(ids) { kayit.rezerv.push(...ids); },
    async aralik(g) { kayit.aralik.push(g.cityId); return hamYanit(g, BERLIN); }, async kaydet() {} });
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

test("adayKarar: sitede dönüşümlü saat görünüyorsa dönüşümlü, ham saat görünüyorsa ham seçilir (kış penceresinde ikisi aynı; yıllar arası kıyas ayırır)", () => {
  const ham = JSON.parse(JSON.stringify(hamYanit({ cityId: 1, ilk: gunEkle(BUGUN, -1) }, BERLIN)));
  const a = M.aralikAdaylari(ham, SOZ, { ilk: gunEkle(BUGUN, -1), son: gunEkle(BUGUN, 363), resmiId: 1, konum: BERLIN });
  assert.ok(a.donusum && a.ham);
  const ad = [{ ad: "donusum", gunler: a.donusum }, { ad: "ham", gunler: a.ham }];
  const kabul = (iF, iS) => O.ianaOfsetDk("Europe/Berlin", iF) === O.ianaOfsetDk("Europe/Berlin", iS);
  assert.equal(S.adayKarar(ad, S.siteAyristir(siteHtml(BERLIN, "dst")), { karsilastirilabilir: kabul }).aday, "donusum");
  assert.equal(S.adayKarar(ad, S.siteAyristir(siteHtml(BERLIN, "ham")), { karsilastirilabilir: kabul }).aday, "ham");
  const kotu = S.adayKarar(ad, S.siteAyristir(siteHtml(BERLIN, "bozuk")), { karsilastirilabilir: kabul });
  assert.equal(kotu.sonuc, "eslesmedi"); assert.ok(kotu.tam.every((x) => x.farkli > 0));
  // Özet saat değeri taşımaz (D11).
  assert.doesNotMatch(JSON.stringify(S.sagiamaOzeti(S.adayKarar(ad, S.siteAyristir(siteHtml(BERLIN, "dst")), { karsilastirilabilir: kabul }), "2026-12-13T17:00:00.000Z")), /"\d\d:\d\d"/);
  // Ortak gün yoksa sağlanamaz.
  assert.equal(S.adayKarar(ad, new Map()).sonuc, "saglanamadi");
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

test("ham aday: Diyanet'in verdiği saatler değiştirilmeden yazılır, o verinin fiilî ofsetidir; sağlama kaydı olmadan ofset kapısı reddeder", () => {
  const g = Array.from({ length: 3 }, (_, i) => { const d = gunEkle("2027-07-10", i); return { t: kisa(d), v: dkler(BERLIN, d, 60).map(O.saatDk) }; });
  const ham = O.ofsetDuzelt(g, BERLIN, isoTarih, { ham: true });
  assert.deepEqual(ham.gunler.map((x) => x.v), g.map((x) => x.v)); assert.deepEqual(ham.gunler.map((x) => x.o), [60, 60, 60]);
  assert.deepEqual(ham.iz.kaydirma, { 0: 3 });
  const don = O.ofsetDuzelt(g, BERLIN, isoTarih);
  assert.deepEqual(don.gunler.map((x) => x.o), [120, 120, 120]); assert.notDeepEqual(don.gunler[0].v, g[0].v);
  assert.throws(() => O.hamOfsetlerDogrula(ham.gunler, "Europe/Berlin", isoTarih, ham.iz), /sağlama kaydı yok/);
  const iz = { ...ham.iz, sagiama: { aday: "ham", sonuc: "eslesti", tamGun: 20, tamFark: 0 } };
  assert.equal(O.hamOfsetlerDogrula(ham.gunler, "Europe/Berlin", isoTarih, iz), true);
  assert.throws(() => O.hamOfsetlerDogrula(ham.gunler.map((x) => ({ ...x, o: 90 })), "Europe/Berlin", isoTarih, { ...iz, hamOfset: { 90: 3 } }), /izinli değil/);
});

test("yurt dışı akışı (siteKapi açık): sitede yaz saatli değer görünüyorsa dönüşümlü dosya yayınlanır, kayıtta yalnız türetilmiş sağlama özeti vardır", async (t) => {
  const { r, c, oku } = await calistir(t, siteKapisi("dst"));
  assert.equal(r.yazilan, 1); assert.equal(r.reddedilen.length, 0);
  const d = await oku("vakitler/11002.json");
  assert.equal(d.kaynak.ofset.sagiama.aday, "donusum"); assert.equal(d.kaynak.ofset.sagiama.tamFark, 0);
  assert.equal(d.gunler.find((x) => x.t === "01.07.2027").o, 120);
  M.dosyaOfsetDogrula(d, "Europe/Berlin");
  assert.doesNotMatch(JSON.stringify(d.kaynak), /"\d\d:\d\d"/);
  assert.ok(c);
});

test("yurt dışı akışı: sitede DST'siz (ham) değer görünüyorsa ham aday yayınlanır; saatler Diyanet'in verdiği gibi, o = ham ofset; kapılar geçer", async (t) => {
  const { r, oku } = await calistir(t, siteKapisi("ham"));
  assert.equal(r.yazilan, 1); assert.equal(r.reddedilen.length, 0);
  const d = await oku("vakitler/11002.json");
  assert.equal(d.kaynak.ofset.sagiama.aday, "ham");
  assert.deepEqual([...new Set(d.gunler.map((x) => x.o))], [60]);
  assert.deepEqual(d.kaynak.ofset.kaydirma, { 0: 365 });
  const hamGun = hamYanit({ cityId: 11002, ilk: gunEkle(BUGUN, -1) }, BERLIN).find((x) => x.gregorianDateShort === "01.07.2027");
  assert.equal(d.gunler.find((x) => x.t === "01.07.2027").v[2], hamGun.dhuhr); // Diyanet'in API'de verdiği öğle, değişmeden
  M.dosyaOfsetDogrula(d, "Europe/Berlin");
  assert.equal(M.dosyaDurumu(d, { bugun: BUGUN, simdi: "2026-12-05T00:00:00.000Z", tz: "Europe/Berlin" }).durum, "taze");
});

test("yurt dışı akışı: hiçbir API adayı siteyle eşleşmezse dosya yazılmaz, karantina SAGLAMA (tanısız, saat değeri yok), koşu durmaz", async (t) => {
  const { r, oku } = await calistir(t, siteKapisi("bozuk"));
  assert.equal(r.yazilan, 0); assert.equal(r.durdu, null); assert.equal(r.reddedilen.length, 1);
  await assert.rejects(oku("vakitler/11002.json"));
  const meta = await oku("vakit-meta.json"), k = meta.karantina[0];
  assert.deepEqual([k.id, k.kod, k.tani], [11002, "SAGLAMA", undefined]);
  assert.doesNotMatch(JSON.stringify(meta.karantina), /"\d\d:\d\d"/);
});

test("yurt dışı akışı: site okunamazsa API isteği ve kota rezervasyonu YOK, yer karantinada (SITE, 1 gün) bekler, koşu durmaz", async (t) => {
  const { r, kayit, oku } = await calistir(t, siteKapisi("dst", "SITE_ERISIM"));
  assert.deepEqual(kayit.aralik, []); assert.deepEqual(kayit.rezerv, []);
  assert.equal(r.yazilan, 0); assert.equal(r.durdu, null);
  const k = (await oku("vakit-meta.json")).karantina[0];
  assert.deepEqual([k.id, k.kod, k.sonrakiDeneme], [11002, "SITE", gunEkle(BUGUN, 1)]);
});

test("sabit kaydırmalı yayın dosyası (Sahalin 16022) sağlama açıkken taze sayılmaz ve yeniden üretilmeye aday olur; kapalıyken eskisi gibi taze; yaz saati grubu etkilenmez", async () => {
  const sahalin = JSON.parse(await fs.readFile("docs/v1/yurtdisi/vakitler/16022.json", "utf8"));
  assert.deepEqual(Object.keys(sahalin.kaynak.ofset.kaydirma), ["60"]);
  const ek = { bugun: "2026-12-13", simdi: "2026-12-13T18:00:00.000Z", tz: "Asia/Sakhalin" };
  assert.equal(M.dosyaDurumu(sahalin, ek).durum, "taze");
  const d = M.dosyaDurumu(sahalin, { ...ek, sagiamaGerekli: true });
  assert.equal(d.durum, "eski"); assert.ok(d.dosya); // yayında kalır (hazır sayılır), yalnız yenileme adayı
  const berlin = JSON.parse(await fs.readFile("docs/v1/yurtdisi/vakitler/10122.json", "utf8"));
  assert.equal(M.dosyaDurumu(berlin, { bugun: "2026-12-13", simdi: "2026-12-13T18:00:00.000Z", tz: "Europe/Berlin", sagiamaGerekli: true }).durum, "taze");
});

test("karantina sınıfı: SAGLAMA → Diyanet kaynak, SITE → geçici teknik (tanı sınıfı bozmaz)", async () => {
  const { karantinaSinifla } = await import("../scripts/resmi/olay-yonetimi.mjs");
  assert.equal(karantinaSinifla({ id: 1, kod: "SAGLAMA" }).sinif, "DIYANET_KAYNAK");
  assert.equal(karantinaSinifla({ id: 1, kod: "SITE" }).sinif, "GECICI_TEKNIK");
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

test("dosyaKapisi: aynı tarihler birebir eşit olmalı; fark → SAGLAMA, yetersiz ortak gün → SITE_KAPSAM; Türkiye DateRange yenilemesi de bu kapıdan geçer", async () => {
  const eski = await trEski(), yeni = JSON.parse(JSON.stringify(eski));
  const gun = isoTarih(eski.gunler[5].t);
  const sag = S.dosyaKapisi(eski.gunler, trSite(eski)); assert.equal(sag.farkli, 0); assert.ok(sag.karsilastirilan >= 7);
  assert.throws(() => S.dosyaKapisi(eski.gunler, trSite(eski, { [gun]: { 0: 1 } })), (e) => e.kod === "SAGLAMA" && /1\/\d+ gün/.test(e.message) && !/\d\d:\d\d/.test(e.message));
  assert.throws(() => S.dosyaKapisi(eski.gunler, new Map()), (e) => e.kod === "SITE_KAPSAM");
  assert.equal(yeni.gunler.length, 365);
});

test("iş akışları: üç veri hattında (DateRange, Monthly, yurt dışı) SITE_SAGLAMA=1; belgelerde D30 kuralı yazılı", async () => {
  for (const f of ["guncelle.yml", "guncelle-aylik.yml", "yurtdisi-vakitler.yml"]) assert.match(await fs.readFile(`.github/workflows/${f}`, "utf8"), /SITE_SAGLAMA: "1"/, f);
  for (const f of ["DECISIONS.md", "CLAUDE.md", "AGENTS.md"]) assert.match(await fs.readFile(f, "utf8"), /D30/, f);
});
