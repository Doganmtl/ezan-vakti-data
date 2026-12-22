import "./yardimci/ag-koruma.mjs";
// D30 — Diyanet sitesi Türkiye sağlama ve hakem kapısı + D31 Türkiye geçersizlik sinyali + Pasif 2027 takibi.
// Ağ yok: site sahte (bellek içi HTML/tablo). Site değerleri hiçbir dosyaya yazılmaz.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import * as S from "../scripts/resmi/site-sagiama.mjs";
import * as A from "../scripts/resmi/aylik-dogrulama.mjs";
import * as G from "../scripts/resmi/gecersiz-sinyali.mjs";
import * as K27 from "../scripts/resmi/kapsam-2027-takip.mjs";
import * as OP from "../scripts/resmi/operasyon-izleme.mjs";
import { sozlesme2Dogrula, gecisTuru } from "../scripts/resmi/sozlesme2.mjs";
import { gunEkle, isoTarih } from "../scripts/v1-dogrulama.mjs";

const SOZ = JSON.parse(await fs.readFile("config/awqat-sozlesme.json", "utf8"));
const AY = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const kisa = (iso) => iso.split("-").reverse().join(".");
const saatDk = (dk) => {
  const m = ((dk % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};
const ankaraDkler = () => [350, 440, 780, 930, 1070, 1160];

function siteHtml(ekDk = 0, bitis = "2028-03-01") {
  const satir = [];
  for (let d = "2026-01-01"; d <= bitis; d = gunEkle(d, 1)) {
    const v = ankaraDkler().map((x) => saatDk(x + ekDk));
    const [y, m, g] = d.split("-").map(Number);
    satir.push(`<tr><td>${g} ${AY[m - 1]} ${y} Pazartesi</td><td>1 Recep 1448</td>${v.map((x) => `<td>${x}</td>`).join("")}</tr>`);
  }
  return `<html><body>${"x".repeat(1200)}<table><tbody>${satir.join("\n")}</tbody></table></body></html>`;
}

test("siteAyristir: tablo satırlarını (Türkçe ay adları, HTML varlıkları) iso → 6 dakika olarak okur; bozuk biçim SITE_BICIM", () => {
  const t = S.siteAyristir(siteHtml());
  assert.ok(t.size > 400); assert.equal(t.get("2026-12-13").length, 6);
  assert.ok(t.has("2026-03-01") && t.has("2027-01-12"));
  assert.throws(() => S.siteAyristir("<html></html>"), (e) => e.kod === "SITE_BICIM");
  assert.throws(() => S.siteAyristir("<p>" + "x".repeat(2000) + "</p>"), (e) => e.kod === "SITE_BICIM");
  assert.equal(S.siteAyristir(siteHtml().replace(/Ağustos/g, "&#286;ustos&#x20;")).has("2026-08-05"), false);
});

test("tamDogrula ve D30: zorunlu site kapısı fonksiyonları yoktur; cokluGunHakemi uyuşan hücrelerde siteye bakmaz", () => {
  assert.equal(S.hamKarar, undefined);
  assert.equal(S.eksikSiteGunu, undefined);
  assert.equal(S.ortakSiteGunu, undefined);
  assert.equal(S.sagiamaOzeti, undefined);
  assert.equal(S.dosyaKapisi, undefined);
  const tablo = S.siteAyristir(siteHtml());
  const gun = (d) => ({ t: kisa(d), v: ankaraDkler().map(saatDk) });
  const gunler = Array.from({ length: 10 }, (_, i) => gun(gunEkle("2027-07-01", i)));
  const tam = S.tamDogrula(gunler, tablo);
  assert.deepEqual(tam, { toplam: 10, karsilastirilan: 10, farkli: 0, kapsamDisi: 0 });
  const r = S.cokluGunHakemi(gunler, [{ uc: "Monthly", gunler: new Map(gunler.map((g) => [isoTarih(g.t), g])) }], new Map());
  assert.deepEqual([r.degisti, r.korundu, r.cozulemeyen.length], [0, 0, 0]);
});

test("gunHakemi: Monthly–yayındaki farkında sitede hangi API değeri görünüyorsa o seçilir; ikisi de yoksa çözülemeyen olarak bildirilir", () => {
  const t = S.siteAyristir(siteHtml());
  const dogru = ankaraDkler();
  const gun = (dk) => [{ t: "20.12.2026", v: dk.map(saatDk) }];
  const degis = (dk, i, n) => dk.map((x, j) => (j === i ? x + n : x));
  let r = S.gunHakemi(gun(dogru), gun(degis(dogru, 2, 1)), t);
  assert.deepEqual([r.degisti, r.korundu, r.cozulemeyen.length], [0, 1, 0]); assert.deepEqual(r.gunler[0].v, gun(dogru)[0].v);
  r = S.gunHakemi(gun(degis(dogru, 3, -1)), gun(dogru), t);
  assert.deepEqual([r.degisti, r.korundu, r.cozulemeyen.length], [1, 0, 0]); assert.deepEqual(r.gunler[0].v, gun(dogru)[0].v);
  r = S.gunHakemi(gun(degis(dogru, 1, 3)), gun(degis(dogru, 1, 9)), t);
  assert.deepEqual(r.cozulemeyen, [{ tarih: "2026-12-20", vakit: 1 }]); assert.deepEqual(r.gunler[0].v, gun(degis(dogru, 1, 3))[0].v);
  assert.equal(S.gunHakemi([{ t: "20.12.2030", v: gun(dogru)[0].v }], [{ t: "20.12.2030", v: gun(degis(dogru, 0, 1))[0].v }], t).cozulemeyen.length, 1);
});

test("siteKapisiKur: hız sınırı, yalnız bellek önbelleği (diske yazmaz), hata, sayfa sınırı ve kesici", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "sagiama-onb-")); t.after(() => fs.rm(dir, { recursive: true, force: true }));
  let saat = 1_000_000, istek = 0; const beklemeler = [];
  const html = siteHtml();
  const fetchFn = async () => { istek++; return { ok: true, status: 200, text: async () => html }; };
  const kapi = S.siteKapisiKur({ fetchFn, simdi: () => saat, bekle: async (ms) => { beklemeler.push(ms); saat += ms; } });
  await kapi.oku(9206); await kapi.oku(9206); await kapi.oku(9207);
  assert.equal(istek, 2); assert.equal(kapi.istatistik().onbellekIsabet, 1);
  assert.ok(beklemeler.some((ms) => ms > 0));
  assert.deepEqual(await fs.readdir(dir), []);
  assert.ok(!/onbellekDizini|writeFile/.test(await fs.readFile(new URL("../scripts/resmi/site-sagiama.mjs", import.meta.url), "utf8")));
  const hataKapi = S.siteKapisiKur({ fetchFn: async () => ({ ok: false, status: 503, text: async () => "" }), simdi: () => saat, bekle: async () => {} });
  await assert.rejects(hataKapi.oku(1), (e) => e.kod === "SITE_ERISIM");
  const sinirli = S.siteKapisiKur({ fetchFn, simdi: () => saat, bekle: async () => {}, ayar: { sayfaSiniri: 1 } }); await sinirli.oku(1);
  await assert.rejects(sinirli.oku(2), (e) => e.kod === "SITE_SINIR");
  let n = 0;
  const kesiciKapi = S.siteKapisiKur({ fetchFn: async () => { n++; return { ok: false, status: 503, text: async () => "" }; }, bekle: async () => {}, ayar: { deneme: 1, kesiciEsik: 3 } });
  for (let i = 1; i <= 3; i++) await assert.rejects(kesiciKapi.oku(i), (e) => e.kod === "SITE_ERISIM");
  const once = n;
  await assert.rejects(kesiciKapi.oku(99), /kesici/); assert.equal(n, once);
});

// ---- Türkiye (Monthly hakemi) ----
const TR_ID = "9239";
async function trEski() { return JSON.parse(await fs.readFile(`docs/v1/vakitler/${TR_ID}.json`, "utf8")); }
const dkSaat = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
function trSite(eski, degisik = {}) {
  const t = new Map();
  for (const g of eski.gunler) { const v = g.v.map(dkSaat); const iso = isoTarih(g.t); if (degisik[iso]) for (const [i, d] of Object.entries(degisik[iso])) v[i] += d; t.set(iso, v); }
  for (let i = 0; i < 300; i++) { const d = gunEkle("2025-01-01", i); if (!t.has(d)) t.set(d, [1, 2, 3, 4, 5, 6]); }
  return t;
}
const monthly = (eski, ilk, n, ek = {}) => eski.gunler.filter((g) => isoTarih(g.t) >= ilk).slice(0, n).map((g) => ({ t: g.t, v: g.v.map((x, i) => (ek[isoTarih(g.t)]?.[i] ? saatDk(dkSaat(x) + ek[isoTarih(g.t)][i]) : x)), ...(g.h ? { h: g.h } : {}) }));
const karsi = (eski, ay) => A.karsilastir(eski, ay, { alindi: new Date(Date.parse(eski.guncelleme) + 3600_000).toISOString(), calisma: { runId: "t", commit: null }, simdi: new Date(Date.parse(eski.guncelleme) + 7200_000).toISOString() });

test("Türkiye Monthly hakemi: yayındaki 1 dk yanlış, site Monthly'yi gösteriyor → yalnız o hücre Monthly'den alınır; yeni sürüm sözleşmeye uyar", async () => {
  const eski = await trEski(), ilk = eski.gunler[3] && isoTarih(eski.gunler[3].t);
  const gun = isoTarih(eski.gunler[5].t);
  const ay = monthly(eski, ilk, 10, { [gun]: { 2: 1 } });
  const k = karsi(eski, ay); assert.equal(k.sonuc, "degisti");
  const site = trSite(eski, { [gun]: { 2: 1 } });
  const r = S.monthlyHakemi(k, eski, site, { alindi: k.dosya.dogrulama.zaman, calisma: { runId: "t", commit: null } });
  assert.equal(r.sonuc, "hakemli"); assert.deepEqual([r.hakem.degisti, r.hakem.korundu, r.hakem.cozulemeyen], [1, 0, 0]);
  assert.equal(r.dosya.gunler.find((g) => isoTarih(g.t) === gun).v[2], ay.find((g) => isoTarih(g.t) === gun).v[2]);
  assert.equal(r.dosya.dogrulama.sonuc, "duzeltildi"); assert.notEqual(r.dosya.surum, eski.surum);
  sozlesme2Dogrula(r.dosya, { simdi: new Date(Date.parse(r.dosya.guncelleme) + 1000).toISOString() });
  assert.equal(gecisTuru(eski, r.dosya), "yenilendi");
  const fark = r.dosya.gunler.flatMap((g, i) => g.v.map((x, j) => (x !== eski.gunler[i].v[j] ? [g.t, j] : null))).filter(Boolean);
  assert.equal(fark.length, 1);
});

test("Türkiye Monthly hakemi: site yayındaki değeri gösteriyorsa yayındaki aynen korunur; site ikisini de göstermiyorsa D28'e kalır", async () => {
  const eski = await trEski(), gun = isoTarih(eski.gunler[5].t), ilk = isoTarih(eski.gunler[3].t);
  const ay = monthly(eski, ilk, 10, { [gun]: { 4: -1 } });
  const k = karsi(eski, ay), ek = { alindi: k.dosya.dogrulama.zaman, calisma: { runId: "t", commit: null } };
  const yayinda = S.monthlyHakemi(k, eski, trSite(eski), ek);
  assert.equal(yayinda.sonuc, "hakemli"); assert.equal(yayinda.hakem.degisti, 0); assert.deepEqual(yayinda.dosya.gunler, eski.gunler); assert.equal(yayinda.dosya.surum, eski.surum);
  const ucuncu = S.monthlyHakemi(k, eski, trSite(eski, { [gun]: { 4: 5 } }), ek);
  assert.equal(ucuncu.sonuc, "degisti"); assert.equal(ucuncu.hakem.cozulemeyen, 1);
  assert.equal(S.monthlyHakemi({ sonuc: "esit" }, eski, new Map(), ek).sonuc, "esit");
});

test("iş akışları: Türkiye hatlarında (DateRange, Monthly) SITE_SAGLAMA=1; belgelerde D30 kuralı yazılı", async () => {
  for (const f of ["guncelle.yml", "guncelle-aylik.yml"]) assert.match(await fs.readFile(`.github/workflows/${f}`, "utf8"), /SITE_SAGLAMA: "1"/, f);
  for (const f of ["DECISIONS.md", "CLAUDE.md", "AGENTS.md"]) assert.match(await fs.readFile(f, "utf8"), /D30/, f);
});

test("Türkiye yolu saat değiştirmez: vakitDonustur yalnız HH:MM'e keser, değer eklemez/çıkarmaz", async () => {
  const { vakitDonustur } = await import("../scripts/resmi/awqat-adaptor.mjs");
  const g = { gregorianDateShort: "20.12.2026", gregorianDateLongIso8601: "2026-12-20T00:00:00.0000000+03:00", fajr: "06:15:00", sunrise: "07:55", dhuhr: "12:40", asr: "14:50", maghrib: "17:20", isha: "18:49", hijriDateLong: "x" };
  const r = vakitDonustur(g, SOZ);
  assert.deepEqual(r.v, ["06:15", "07:55", "12:40", "14:50", "17:20", "18:49"]);
});

// ---- gecersiz.json: Türkiye ortak vektörleri ve üretim tutarlılığı ----
test("gecersiz.json Türkiye ortak vektörleri: dosya kararı ve liste geçişi (eski sürümle ezme, silme, gevşetme)", async () => {
  const v = JSON.parse(await fs.readFile("test/vektorler/gecersiz-sinyali.json", "utf8"));
  G.gecersizDogrula(v.liste);
  for (const d of v.durumlar) assert.equal(G.dosyaGecersizMi(v.liste, d.vakitIlceId, d.dosya, d.kapsam), d.beklenen, d.ad);
  for (const g of v.gecisler) {
    if (g.beklenen === "ok") assert.doesNotThrow(() => G.gecersizGecisDogrula(g.onceki, g.yeni), g.ad); else assert.throws(() => G.gecersizGecisDogrula(g.onceki, g.yeni), g.ad);
  }
  assert.doesNotMatch(JSON.stringify(v), /"\d\d:\d\d"/);
  assert.throws(() => G.gecersizDogrula({ surum: 1, seri: 1, guncelleme: "2026-12-15T00:00:00.000Z", kayitlar: [{ kapsam: "yurtdisi", vakitIlceId: 1, sha256: "a".repeat(64), guncelleme: null }] }), /kapsam/);
});

test("gecersizBirlestir: yalnız ekler, seri monoton; değişiklik yoksa önceki aynen", () => {
  const k = (id, c) => ({ kapsam: "turkiye", vakitIlceId: id, sha256: c.repeat(64), guncelleme: null, neden: "SITE_UYUSMAZ" });
  const a = G.gecersizBirlestir(null, [k(9541, "a")], { guncelleme: "2026-12-13T00:00:00.000Z" });
  assert.equal(a.seri, 1);
  assert.equal(G.gecersizBirlestir(a, [k(9541, "a")], { guncelleme: "2026-12-14T00:00:00.000Z" }), a);
  const b = G.gecersizBirlestir(a, [k(9206, "b")], { guncelleme: "2026-12-14T00:00:00.000Z" });
  assert.deepEqual([b.seri, b.kayitlar.map((x) => x.vakitIlceId)], [2, [9206, 9541]]);
  assert.throws(() => G.gecersizGecisDogrula(b, a), /geriye gidemez/);
});

test("yayın tutarlılığı: docs/v1/gecersiz.json yalnız Türkiye kapsamında geçerli ve yayındaki hiçbir Türkiye dosyası geçersiz sürümde değil", async () => {
  const g = G.gecersizDogrula(JSON.parse(await fs.readFile("docs/v1/gecersiz.json", "utf8")));
  for (const k of g.kayitlar) {
    assert.equal(k.kapsam, "turkiye");
    const dosya = JSON.parse(await fs.readFile(path.join("docs/v1/vakitler", `${k.vakitIlceId}.json`), "utf8"));
    assert.equal(G.dosyaGecersizMi(g, k.vakitIlceId, dosya, "turkiye"), false);
  }
});

test("Türkiye geçersiz kılma: 1 dk tek başına neden değil (D28); >1 dk için >=7 gün VE >=%10; >=60 dk tek günde yeter", async (t) => {
  const { uret } = await import("../scripts/resmi/gecersiz-uret.mjs");
  const { turkiyeSiteKarsilastir } = await import("../scripts/resmi/yayin-denetim.mjs");
  const { turkiyeAdayMi } = await import("../scripts/resmi/gecersiz-sinyali.mjs");
  const tablo = new Map([["2026-12-14", [360, 400, 700, 800, 900, 1000]], ["2026-12-15", [360, 400, 700, 800, 900, 1000]], ["2026-12-16", [360, 400, 700, 800, 900, 1000]], ["2026-12-17", [360, 400, 700, 800, 900, 1000]]]);
  const gun = (t, v) => ({ t, v });
  const T = ["06:00", "06:40", "11:40", "13:20", "15:00", "16:40"];
  const d = { gunler: [gun("14.12.2026", T), gun("15.12.2026", ["06:01", ...T.slice(1)]), gun("16.12.2026", ["06:05", ...T.slice(1)]), gun("17.12.2026", ["07:00", ...T.slice(1)]), gun("18.12.2026", T)] };
  assert.deepEqual(turkiyeSiteKarsilastir(d, tablo), { kapsam: 4, kapsamDisi: 1, yayinEsit: 1, yayinFarkli: 3, bir: 1, buyuk: 2, ciddi: 1 });
  assert.equal(turkiyeAdayMi({ kapsam: 30, bir: 30, buyuk: 0, ciddi: 0 }), false);
  assert.equal(turkiyeAdayMi({ kapsam: 30, buyuk: 6, ciddi: 0 }), false);
  assert.equal(turkiyeAdayMi({ kapsam: 30, buyuk: 7, ciddi: 0 }), true);
  assert.equal(turkiyeAdayMi({ kapsam: 365, buyuk: 7, ciddi: 0 }), false);
  assert.equal(turkiyeAdayMi({ kapsam: 70, buyuk: 7, ciddi: 0 }), true);
  assert.equal(turkiyeAdayMi({ kapsam: 30, buyuk: 1, ciddi: 1 }), true);
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gect-")); t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.mkdir(path.join(dir, "v"));
  for (const id of [1, 2, 3]) await fs.writeFile(path.join(dir, "v", `${id}.json`), JSON.stringify({ surum: `sha256:${String(id).repeat(64)}` }));
  const den = path.join(dir, "d.jsonl");
  await fs.writeFile(den, [{ id: 1, kapsam: 30, buyuk: 0, bir: 30, ciddi: 0, yayinFarkli: 30 }, { id: 2, kapsam: 30, buyuk: 1, ciddi: 1, yayinFarkli: 1 }, { id: 3, kapsam: 30, buyuk: 7, ciddi: 0, yayinFarkli: 7 }].map((x) => JSON.stringify(x)).join("\n"));
  const r = await uret({ denetimDosyalari: [den], alan: "turkiye", vakitDizini: path.join(dir, "v"), guncelleme: "2026-12-13T00:00:00.000Z" });
  assert.deepEqual(r.liste.kayitlar.map((x) => [x.kapsam, x.vakitIlceId, x.neden, x.sha256 === String(x.vakitIlceId).repeat(64)]), [["turkiye", 2, "SITE_UYUSMAZ", true], ["turkiye", 3, "SITE_UYUSMAZ", true]]);
});

test("Türkiye pasif 2027 kapsam takibi ve operasyonel izleme: D11 uyumlu, kota defterini korur, normal sıfır yayını hatadan ayırır", () => {
  const oz = K27.tarihlerden2027Hesapla([{ t: "31.12.2026", v: ["06:00", "07:30", "12:30", "15:00", "17:30", "19:00"] }, { t: "01.01.2027", v: ["06:00", "07:30", "12:30", "15:00", "17:30", "19:00"] }]);
  assert.equal(oz.gun2027, 1);
  let defter = K27.gozlemKaydet(K27.takipBos(), { cityId: 9206, uc: "DateRange", ...oz, zaman: "2026-12-15T10:00:00.000Z", runId: "1" });
  assert.equal(defter.kayitlar["9206"].bolge, "turkiye");
  assert.equal(defter.kayitlar["9206"].ulke, "TR");
  assert.doesNotThrow(() => K27.takipDogrula(defter));
  const normal = OP.operasyonSayaclari({ secilen: 0, cekilen: 0, yayimlanan: 0 });
  assert.equal(normal.normalSifirYayin, true);
  assert.equal(normal.gercekSifirYayinHatasi, false);
  const hatali = OP.operasyonSayaclari({ secilen: 5, cekilen: 5, dogrulanan: 0, yayimlanan: 0, reddedilen: 5 });
  assert.equal(hatali.gercekSifirYayinHatasi, true);
  assert.equal(hatali.actionsYesilOperasyonBasarisiz, true);
});
