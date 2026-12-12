// GEÇİCİ betiğin çevrimdışı testi (yerel sahte sunucu; canlı adres yok): 1 DateRange, tekrar yok, saat sızıntısı yok, karar kuralları.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { baoshanCalistir } from "../scripts/gecici-baoshan-dogrula.mjs";
import * as O from "../scripts/resmi/yurtdisi-ofset.mjs";
import { gunEkle } from "../scripts/v1-dogrulama.mjs";

const SOZ = JSON.parse(fs.readFileSync("config/awqat-sozlesme.json", "utf8"));
const BUGUN = "2026-12-12";
const kisa = (iso) => iso.split("-").reverse().join(".");
/** Gün uzunluğu enlemle tutarlı sentetik yanıt: öğle = güneş öğlesi(lon)+5+480; gün uzunluğu enleme göre. */
function yanit(g, lat, lon, id = 12430) {
  const rad = (d) => (d * Math.PI) / 180, a = [];
  for (let i = 0; i < 365; i++) {
    const d = gunEkle(g.ilk, i), t = Date.parse(d + "T00:00:00Z"), y = new Date(t).getUTCFullYear(), doy = Math.floor((t - Date.UTC(y, 0, 1)) / 864e5) + 1;
    const de = 23.44 * Math.sin(rad(360 / 365 * (doy - 81)));
    const c = (Math.sin(rad(-0.833)) - Math.sin(rad(lat)) * Math.sin(rad(de))) / (Math.cos(rad(lat)) * Math.cos(rad(de)));
    const D = 2 * Math.acos(Math.max(-1, Math.min(1, c))) * 180 / Math.PI / 15 * 60;
    const ogle = Math.round(O.gunesOglesiUtcDk(d, lon) + 5 + 480), s = O.saatDk;
    a.push({ cityId: id, gregorianDateShort: kisa(d), gregorianDateLongIso8601: `${d}T00:00:00.0000000+03:00`, hijriDateLong: "1 Recep 1448",
      fajr: s(Math.round(ogle - D / 2) - 90), sunrise: s(Math.round(ogle - D / 2)), dhuhr: s(ogle), asr: s(ogle + 180), maghrib: s(Math.round(ogle + D / 2)), isha: s(Math.round(ogle + D / 2) + 90) });
  }
  return a;
}
async function sunucu(t, uret, { dr500 = false } = {}) {
  const hits = [];
  const server = http.createServer((req, res) => {
    let b = ""; req.on("data", (x) => (b += x));
    req.on("end", () => {
      hits.push(`${req.method} ${req.url}`);
      const ok = (d) => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ success: true, data: d })); };
      if (req.url === "/Auth/Login") return ok({ accessToken: "erisim-xyz", refreshToken: "yenileme-xyz" });
      if (req.url.startsWith("/api/Quota/My")) return ok({ date: BUGUN + "T08:00:00", role: "User", daily: [], weekly: [], monthly: [], yearly: [] });
      if (req.url === "/api/PrayerTime/DateRange") { if (dr500) { res.statusCode = 500; return res.end("{}"); } const j = JSON.parse(b); return ok(uret({ ilk: j.startDate.slice(0, 10) })); }
      res.statusCode = 404; res.end("{}");
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => new Promise((r) => server.close(r)));
  return { url: "http://127.0.0.1:" + server.address().port, hits };
}
async function kos(t, uret, o = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bao-")); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { url, hits } = await sunucu(t, uret, o);
  fs.mkdirSync(path.join(dir, "d"));
  fs.writeFileSync(path.join(dir, "d", "k.json"), JSON.stringify({ surum: 1, gun: BUGUN, sayac: { gun: {}, ay: {}, yil: {} } }));
  const loglar = [];
  const env = { ONAY: o.onay ?? "BAOSHAN-12430", AWQAT_EMAIL: "k@example.invalid", AWQAT_PASSWORD: "pw-gizli", AWQAT_TEST_HIZLI: "1", KOTA_DEFTERI_ZORUNLU: "hayir",
    AWQAT_DEFTER: path.join(dir, "d", "a.json"), AWQAT_KOTA_DEFTERI: path.join(dir, "d", "k.json"), GITHUB_RUN_ID: "9" };
  let sonuc = null, hata = null;
  try { sonuc = await baoshanCalistir({ env, sozlesme: { ...SOZ, baseUrl: url }, bugun: BUGUN, log: (m) => loglar.push(String(m)), hazirlikDizini: path.join(dir, "h"), dalVarMi: () => !!o.dalVar }); }
  catch (e) { hata = e; }
  return { sonuc, hata, hits, loglar, dir, dr: hits.filter((h) => h.includes("DateRange")).length };
}
const saatYok = (x) => assert.ok(!/\b\d{1,2}:\d{2}\b/.test(x), "saat deseni sızdı");

test("Yunnan verisi: yunnan-guclu, 1 DateRange, yıllık dosya hazır, log/sonuçta saat yok", async (t) => {
  const r = await kos(t, (g) => yanit(g, 25.116, 99.164));
  assert.equal(r.hata, null); assert.equal(r.sonuc.karar, "yunnan-guclu"); assert.equal(r.dr, 1);
  assert.equal(r.hits.filter((h) => h.includes("Login")).length, 1); assert.equal(r.hits.filter((h) => h.includes("Quota")).length, 1);
  assert.equal(r.sonuc.yillikDosya.hazir, true); assert.equal(r.sonuc.yillikDosya.gun, 365);
  assert.equal(r.sonuc.adaylar.yunnan.kapi, "gecti"); assert.match(r.sonuc.adaylar.sanghay.kapi, /^RED/);
  saatYok(r.loglar.filter((l) => !l.startsWith("KOTA_OZET")).join("\n")); // KOTA_OZET Quota/My tarih damgası taşır (vakit değil)
  saatYok(fs.readFileSync(path.join(r.dir, "h", "sonuc.json"), "utf8"));
  assert.ok(fs.existsSync(path.join(r.dir, "h", "12430.json")));
  assert.ok(!/pw-gizli|erisim-xyz|yenileme-xyz/.test(r.loglar.join("\n")));
});
test("Şanghay verisi: sanghay-guclu, dosya hazırlanmaz", async (t) => {
  const r = await kos(t, (g) => yanit(g, 31.408, 121.49));
  assert.equal(r.sonuc.karar, "sanghay-guclu"); assert.equal(r.sonuc.yillikDosya.hazir, false); assert.equal(r.dr, 1);
  assert.ok(!fs.existsSync(path.join(r.dir, "h", "12430.json")));
});
test("belirsiz veri: durdur, dosya yok", async (t) => {
  const r = await kos(t, (g) => yanit(g, 36, 110));
  assert.equal(r.sonuc.karar, "belirsiz-durduruldu"); assert.equal(r.sonuc.yillikDosya.hazir, false);
});
test("başka kimlik taşıyan yanıt: Yunnan verisi bile kabul edilmez", async (t) => {
  const r = await kos(t, (g) => yanit(g, 25.116, 99.164, 9999));
  assert.notEqual(r.sonuc.karar, "yunnan-guclu"); assert.equal(r.sonuc.yillikDosya.hazir, false);
});
test("DateRange 500: otomatik tekrar yok (1 istek), hata kaydı yazılır, dosya yok", async (t) => {
  const r = await kos(t, () => [], { dr500: true });
  assert.equal(r.dr, 1); assert.ok(r.sonuc.hata); assert.equal(r.sonuc.karar, "belirsiz-durduruldu");
  assert.ok(!fs.existsSync(path.join(r.dir, "h", "12430.json")));
});
test("yanlış onay ya da hazırlık dalı varsa 0 istek", async (t) => {
  const a = await kos(t, (g) => yanit(g, 25.116, 99.164), { onay: "x" }); assert.ok(a.hata); assert.equal(a.hits.length, 0);
  const b = await kos(t, (g) => yanit(g, 25.116, 99.164), { dalVar: true }); assert.match(b.hata.message, /ikinci istek yok/); assert.equal(b.hits.length, 0);
});
