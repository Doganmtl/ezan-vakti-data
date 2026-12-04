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
import { sozlesme2Dogrula, gunlerKesintisiz } from "../scripts/resmi/sozlesme2.mjs";
import { gunEkle } from "../scripts/v1-dogrulama.mjs";

const calistir = promisify(execFile);
const SOZ = JSON.parse(await fs.readFile("config/awqat-sozlesme.json", "utf8"));
const BUGUN = "2027-01-10"; // aralık Mart ve Ekim/Kasım DST geçişlerini içerir
const TZ = { 11002: "Europe/Berlin", 11003: "Europe/Berlin", 8573: "America/New_York", 8574: "America/New_York" };

/** ISO tarih için yerel öğle vaktindeki UTC ofseti (dk), Intl ile. */
function ofsetDk(iso, tz) {
  const s = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "longOffset" }).formatToParts(new Date(iso + "T12:00:00Z")).find((p) => p.type === "timeZoneName").value;
  const m = /GMT(?:([+-])(\d{2}):(\d{2}))?/.exec(s);
  return m[1] ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
}
const ofsetMetni = (dk) => `${dk < 0 ? "-" : "+"}${String(Math.floor(Math.abs(dk) / 60)).padStart(2, "0")}:${String(Math.abs(dk) % 60).padStart(2, "0")}`;
const kisa = (iso) => iso.split("-").reverse().join(".");

/** Sahte DateRange yanıtı (Awqat alan adlarıyla). bozuk: { ofsetYok: iso, ofsetBozuk: iso, sira: iso } */
function hamYanit(g, tz, bozuk = {}) {
  const gunler = [];
  for (let i = 0; i < 365; i++) {
    const d = gunEkle(g.ilk, i), o = ofsetDk(d, tz);
    const x = { cityId: g.cityId, gregorianDateShort: kisa(d), gregorianDateLongIso8601: `${d}T00:00:00.0000000${ofsetMetni(o)}`,
      hijriDateLong: "1 Recep 1448", fajr: "05:30", sunrise: "07:05", dhuhr: "12:31", asr: "15:20", maghrib: "17:58", isha: "19:27" };
    if (bozuk.ofsetYok === d) delete x.gregorianDateLongIso8601;
    if (bozuk.ofsetBozuk === d) x.gregorianDateLongIso8601 = `${d}T00:00:00+01:07`;
    if (bozuk.sira === d) x.asr = "12:00";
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
  await yaz("sehirler/850.json", [{ ad: "BERLIN", adYerel: "BERLIN", vakitIlceId: 11002 }, { ad: "POTSDAM", adYerel: "POTSDAM", vakitIlceId: 11003 }]);
  await yaz("sehirler/581.json", [{ ad: "AUBURN", adYerel: "AUBURN", vakitIlceId: 8573 }, { ad: "BIRMINGHAM", adYerel: "BIRMINGHAM", vakitIlceId: 8574 }]);
  // Çapalar: 8574 üç yerleşime, 11002 iki yerleşime hizmet eder; 8573 ve 11003 çapa değil. ABD resmî kataloğu daha büyük.
  await yaz("resmi/sehirler/13.json", [{ id: 1, vakitIlceId: 11002, nufus: 100 }, { id: 2, vakitIlceId: 11002, nufus: 50 }]);
  await yaz("resmi/sehirler/33.json", [{ id: 3, vakitIlceId: 8574, nufus: 10 }, { id: 4, vakitIlceId: 8574, nufus: 10 }, { id: 5, vakitIlceId: 8574, nufus: 10 }, { id: 6, vakitIlceId: null }]);
  return k;
}
const geciciDizin = async (t, ad) => { const d = await fs.mkdtemp(path.join(os.tmpdir(), ad)); t.after(() => fs.rm(d, { recursive: true, force: true })); return d; };
const zamanSayaci = () => { let n = Date.parse("2026-12-04T10:00:00Z"); return () => new Date((n += 1000)).toISOString(); };
/** Bellek içi sahte kapı: istek yok; çağrıları kaydeder. */
function sahteKapi(kayit, uret = (g) => hamYanit(g, TZ[g.cityId])) {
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

test("hedef listesi: tekil vakitIlceId, aktif çapa önceliği ve deterministik sıra; --ulke süzgeci", async (t) => {
  const k = await katalogKur(await geciciDizin(t, "yd-vakit-hedef-"));
  const h = await M.hedefleriOku(k);
  assert.deepEqual(h.map((x) => x.vakitIlceId), [8574, 11002, 8573, 11003]);
  assert.deepEqual(h.map((x) => x.aktif), [true, true, false, false]);
  assert.deepEqual((await M.hedefleriOku(k)).map((x) => x.vakitIlceId), h.map((x) => x.vakitIlceId));
  assert.deepEqual(M.ulkeSuz(h, "de").map((x) => x.vakitIlceId), [11002, 11003]);
  assert.deepEqual(M.ulkeSuz(h, "33").map((x) => x.vakitIlceId), [8574, 8573]);
  assert.throws(() => M.ulkeSuz(h, "FR"), /hedef yok/);
  await fs.writeFile(path.join(k, "sehirler/581.json"), JSON.stringify([{ ad: "X", vakitIlceId: 11002 }]));
  await assert.rejects(M.hedefleriOku(k), /tekrarlanan vakitIlceId/);
});

test("DST geçişli 365 günlük ofsetli dosyalar (Avrupa +60↔+120, ABD −300↔−240) sözleşme 2 ile üretilir", async (t) => {
  const dir = await geciciDizin(t, "yd-vakit-dst-");
  const k = await katalogKur(dir), c = path.join(dir, "cikti"), kayit = yeniKayit();
  const r = await vakitCekCalistir({ secenekler: secenek(k, c), sozlesme: SOZ, bugun: BUGUN, simdi: zamanSayaci(), kapiKur: sahteKapi(kayit), log: () => {} });
  assert.equal(r.yazilan, 4); assert.equal(r.reddedilen.length, 0); assert.equal(r.durdu, null); assert.equal(cikisKodu(r), 0);
  assert.deepEqual(kayit.aralik, [8574, 11002, 8573, 11003]); // öncelik sırası
  for (const [id, beklenen] of [[11002, [60, 120]], [8573, [-300, -240]]]) {
    const d = await oku(path.join(c, "vakitler", `${id}.json`));
    const s = sozlesme2Dogrula(d, { simdi: new Date().toISOString(), ofsetZorunlu: true });
    assert.equal(s.gun, 365); assert.equal(s.ofsetli, true); assert.equal(s.dstGecis, 2);
    assert.deepEqual(s.ilk, gunEkle(BUGUN, -1)); assert.deepEqual(s.son, gunEkle(BUGUN, 363));
    assert.deepEqual([...new Set(d.gunler.map((g) => g.o))].sort((a, b) => a - b), beklenen);
    assert.equal(d.kaynak.tur, "resmi-yillik"); assert.equal(d.kaynak.uc, "DateRange"); assert.equal(d.kaynak.resmiId, id);
    assert.match(d.surum, /^sha256:[0-9a-f]{64}$/);
    assert.equal(d.gunler.find((g) => g.t === "01.07.2027").o, beklenen[1]); // yaz saati
    assert.equal(d.gunler.find((g) => g.t === "10.01.2027").o, beklenen[0]); // kış saati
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

test("fail-closed: eksik ofset, geçersiz ofset, bozuk vakit sırası ve kısa aralık reddedilir; dosya yazılmaz", async (t) => {
  const dir = await geciciDizin(t, "yd-vakit-red-");
  const k = await katalogKur(dir), c = path.join(dir, "cikti"), kayit = yeniKayit();
  const orta = gunEkle(BUGUN, 100);
  const uret = (g) => {
    const tz = TZ[g.cityId];
    if (g.cityId === 8574) return hamYanit(g, tz, { ofsetYok: orta });
    if (g.cityId === 11002) return hamYanit(g, tz, { ofsetBozuk: orta });
    if (g.cityId === 8573) return hamYanit(g, tz, { sira: orta });
    return hamYanit(g, tz).slice(0, 364);
  };
  const r = await vakitCekCalistir({ secenekler: secenek(k, c), sozlesme: SOZ, bugun: BUGUN, simdi: zamanSayaci(), kapiKur: sahteKapi(kayit, uret), log: () => {} });
  assert.equal(r.yazilan, 0); assert.equal(r.reddedilen.length, 4); assert.equal(cikisKodu(r), 2);
  const sebep = Object.fromEntries(r.reddedilen.map((x) => [x.vakitIlceId, x.sebep]));
  assert.match(sebep[8574], /ISO ofseti|ofset/); assert.match(sebep[11002], /ofset dakikası/);
  assert.match(sebep[8573], /sıralı değil/); assert.match(sebep[11003], /365 gün değil/);
  await assert.rejects(fs.access(path.join(c, "vakitler")));
  const meta = M.vakitMetaDogrula(await oku(path.join(c, "vakit-meta.json")));
  assert.deepEqual([meta.hazir, meta.hataSayisi, meta.enErkenBitis], [0, 4, null]);
  // Motor düzeyi: ofsetsiz gün listesi ve 90 dk DST sıçraması reddedilir.
  assert.throws(() => gunlerKesintisiz([{ t: "01.01.2027", v: ["05:00", "06:00", "12:00", "15:00", "17:00", "19:00"] }], { ofsetZorunlu: true }), /ofset/);
  const g = M.aralikIstegi(11002, BUGUN), h = hamYanit(g, "Europe/Berlin");
  h[50].gregorianDateLongIso8601 = h[50].gregorianDateLongIso8601.replace("+01:00", "+02:30");
  assert.throws(() => M.aralikAyristir(h, SOZ, { ilk: g.ilk, son: g.son, resmiId: 11002 }), /DST ofset sıçraması/);
  const h2 = hamYanit(g, "Europe/Berlin"); h2[3].cityId = 999;
  assert.throws(() => M.aralikAyristir(h2, SOZ, { ilk: g.ilk, son: g.son, resmiId: 11002 }), /başka bir yer/);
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
        return ok(hamYanit({ cityId: b.cityId, ilk }, TZ[b.cityId] ?? "Europe/Berlin"));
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

test("CLI --kuru-calis gerçek yerel katalogda 0 HTTP isteğiyle 4.164 hedefi raporlar; 0 adayda CLI erken çıkar", async (t) => {
  const dir = await geciciDizin(t, "yd-vakit-cli-");
  const { url, hits } = await sahteSunucu(t);
  const env = { ...process.env, AWQAT_BASE_URL: url, AWQAT_EMAIL: "", AWQAT_PASSWORD: "", TODAY: BUGUN };
  const { stdout } = await calistir(process.execPath, ["scripts/yurtdisi-vakit-cek.mjs", "--kuru-calis", "--cikti-dizini", path.join(dir, "bos")], { env });
  assert.match(stdout, /toplam hedef 4164, aday 4164, bu çalışmada seçilecek 50/);
  assert.match(stdout, /HTTP isteği: 0/);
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
});

test("yurtdisi-vakitler.yml: yalnız elle tetikleme (cron yok), awqat-uretim, ortak concurrency, kuru çalışmada defter/yayın yok", async () => {
  const s = await fs.readFile(".github/workflows/yurtdisi-vakitler.yml", "utf8");
  assert.match(s, /on:\n  workflow_dispatch:\n    inputs:\n      limit:/);
  assert.doesNotMatch(s, /\n  (push|schedule|pull_request):|cron:/);
  for (const g of ["limit:", "ulke:", "kuru_calis:"]) assert.ok(s.includes("      " + g), g);
  assert.match(s, /\n    environment: awqat-uretim\n/); assert.doesNotMatch(s, /actions\/cache/);
  assert.match(s, /group: veri-guncelleme\n\s+cancel-in-progress: false/);
  for (const bad of ["git push", "git pull", "-X theirs", "--force", "git commit", "ALLOW_LIVE_API", "[skip ci]"]) assert.ok(!s.includes(bad), bad);
  assert.match(s, /KOTA_DEFTERI_ZORUNLU: evet/); assert.match(s, /AWQAT_DEFTER: \.defter\/awqat\.json/); assert.match(s, /AWQAT_KOTA_DEFTERI: \.defter\/awqat-kota\.json/);
  const adimlar = s.split(/\n      - /);
  const gizli = adimlar.filter((a) => /secrets\./.test(a));
  assert.equal(gizli.length, 1); assert.ok(gizli[0].includes("run: node scripts/yurtdisi-vakit-cek.mjs"));
  const pos = (x) => { const i = s.indexOf(x); assert.ok(i >= 0, x); return i; };
  assert.ok(pos("node --test test/*.test.mjs") < pos("defter-dali.sh al") && pos("defter-dali.sh al") < pos("node scripts/yurtdisi-vakit-cek.mjs")
    && pos("node scripts/yurtdisi-vakit-cek.mjs") < pos("defter-dali.sh kaydet") && pos("defter-dali.sh kaydet") < pos("publish-data.sh yurtdisi-vakit"));
  assert.match(s, /name: Defteri kaydet\n        if: always\(\)/);
  const al = adimlar.find((a) => a.includes("defter-dali.sh al")), yayin = adimlar.find((a) => a.includes("publish-data.sh yurtdisi-vakit"));
  assert.match(al, /if: \$\{\{ inputs\.kuru_calis != true \}\}/);
  assert.match(yayin, /inputs\.kuru_calis != true/);
  assert.match(s, /KURU_CALIS: \$\{\{ inputs\.kuru_calis \}\}/);
  const pub = await fs.readFile("scripts/publish-data.sh", "utf8");
  assert.match(pub, /yurtdisi-vakit\) scope=\(docs\/v1\/yurtdisi\/vakitler docs\/v1\/yurtdisi\/vakit-meta\.json\);;/);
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
  // Katalog dışı kimlik reddedilir.
  await fs.copyFile(f, path.join(yd, "vakitler", "99999.json")); g("add", "-A", "docs/v1/yurtdisi/vakitler");
  assert.throws(dogrula, /outside catalog/);
});
