import "./yardimci/ag-koruma.mjs";
// D25 otomatik uyuşmazlık iyileştirme: tamamen çevrimdışı. Ağ yalnız 127.0.0.1 sahte Awqat sunucusu; gerçek Diyanet isteği yok.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { gunEkle } from "../scripts/v1-dogrulama.mjs";
import * as U from "../scripts/resmi/uyusmazlik.mjs";
import { kapat, ozetiKapat } from "../scripts/resmi/uyusmazlik-kapat.mjs";
import { uyusmazlikMarkdown } from "../scripts/resmi/operasyon-raporu.mjs";
const exec = promisify(execFile), root = fileURLToPath(new URL("../", import.meta.url));
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
const dmy = (iso) => iso.split("-").reverse().join(".");
const git = (cwd, ...a) => execFileSync("git", a, { cwd, stdio: "pipe", encoding: "utf8" }).trim();
const IDS = Array.from({ length: 81 }, (_, i) => 1001 + i);
const HEDEF = IDS.slice(0, 30);               // dilim 30: D12 sınırı max(1, floor(30×5%)) = 1
const TARIH = gunEkle(today, 5);
const resmiGun = (iso, kay = 0) => ({ gregorianDateShort: dmy(iso), fajr: `06:${String(1 + kay).padStart(2, "0")}`, sunrise: "07:31", dhuhr: "12:31", asr: "15:01", maghrib: "17:31", isha: "19:01", hijriDateLong: "h " + iso });

// ---------- Saf birim testleri ----------
const kar = (id, farklar) => ({ id, sonuc: farklar.length ? "degisti" : "esit", farklar, azamiDakika: Math.max(0, ...farklar.map((f) => f.dakika)) });
const f1 = (vakit = 3, dakika = 1) => ({ tarih: TARIH, vakit, eski: "15:37", yeni: "15:36", dakika });
const kayitIcin = (karsilastirmalar, kontrol = 30) => U.kayitOlustur({ karsilastirmalar, adlar: new Map([[9340, { il: "Bursa", ilce: "İznik" }], [9342, { il: "Bursa", ilce: "Keles" }]]), kontrolEdilen: kontrol, calisma: { runId: "48861574893" }, zaman: "2026-12-11T19:45:30.000Z" });

test("yapılandırılmış kayıt: il/ilçe, kimlik, tarih, vakit adı, eski/yeni, dakika, sayılar, run, zaman; kimlik kararlı", () => {
  const k = kayitIcin([kar(9340, [f1(3)]), kar(9342, [f1(2, 1)]), kar(1, [])]);
  assert.equal(k.etkilenenIlce, 2); assert.equal(k.kontrolEdilenIlce, 30); assert.equal(k.runId, "48861574893");
  assert.deepEqual(k.ilceler[0], { id: 9340, il: "Bursa", ilce: "İznik", farklar: [{ tarih: TARIH, vakit: 3, vakitAdi: "İkindi", eski: "15:37", yeni: "15:36", dakika: 1 }] });
  assert.equal(k.ilceler[1].farklar[0].vakitAdi, "Öğle"); assert.deepEqual(k.kaynaklar, { eski: "DateRange (yıllık dosya)", yeni: "Monthly" });
  assert.equal(k.tespitZamani, "2026-12-11T19:45:30.000Z");
  assert.equal(kayitIcin([kar(9342, [f1(2, 1)]), kar(9340, [f1(3)])]).uyusmazlikId, k.uyusmazlikId, "sıra bağımsız");
  assert.notEqual(kayitIcin([kar(9340, [f1(3)])]).uyusmazlikId, k.uyusmazlikId);
  assert.equal(kayitIcin([kar(1, [])]).uyusmazlikId, null);
});

test("uygunluk: ≤2 ilçe, ilçe başına 1 vakit, ≤1 dk; aksi insan incelemesi", () => {
  assert.equal(U.uygunluk(kayitIcin([kar(9340, [f1()])])).uygun, true, "tek ilçe");
  assert.equal(U.uygunluk(kayitIcin([kar(9340, [f1()]), kar(9342, [f1(2)])])).uygun, true, "iki ilçe");
  assert.equal(U.uygunluk(kayitIcin([kar(9340, [f1()]), kar(9342, [f1(2)]), kar(7, [f1(1)])])).kod, "COK_ILCE");
  assert.equal(U.uygunluk(kayitIcin([kar(9340, [f1(3), f1(2)])])).kod, "COK_VAKIT");
  assert.equal(U.uygunluk(kayitIcin([kar(9340, [f1(3), { ...f1(3), tarih: gunEkle(today, 6) }])])).kod, "COK_VAKIT", "iki tarih");
  assert.equal(U.uygunluk(kayitIcin([kar(9340, [f1(3, 2)])])).kod, "BUYUK_FARK");
  assert.equal(U.uygunluk(kayitIcin([])).kod, "UYUSMAZLIK_YOK");
});

test("durum makinesi: geçerli yol, geçersiz geçiş ve son durumlar; yarım kalan çalışma tüketilmiş sayılır", () => {
  const z = "2026-12-11T20:00:00.000Z", k = kayitIcin([kar(9340, [f1()])]);
  let { defter } = U.olayKaydet(U.defterBos(), k, { zaman: z, calisma: "1" });
  assert.equal(defter.olaylar[0].durum, "DETECTED");
  defter = U.durumGec(defter, k.uyusmazlikId, "RECOVERY_IN_PROGRESS", { zaman: z, calisma: "1", deneme: 1 });
  assert.throws(() => U.durumGec(defter, k.uyusmazlikId, "PUBLISHED", { zaman: z }), /geçersiz durum geçişi/);
  const kapali = U.yarimlariKapat(defter, { zaman: z, calisma: "2" });
  assert.equal(kapali.olaylar[0].durum, "RECOVERY_FAILED"); assert.equal(kapali.olaylar[0].deneme, 1, "deneme sıfırlanmaz");
  assert.throws(() => U.durumGec(kapali, k.uyusmazlikId, "RECOVERY_IN_PROGRESS", { zaman: z }), /geçersiz durum geçişi/, "başarısız olay yeniden açılamaz");
  assert.equal(U.uygunluk(kayitIcin([kar(9340, [f1()])]), kapali).kod, "TEKRAR_BASARISIZ");
  // Aynı farkı içeren farklı bir küme de önceki başarısız denemeyle engellenir.
  assert.equal(U.uygunluk(kayitIcin([kar(9340, [f1()]), kar(9342, [f1(2)])]), kapali).kod, "TEKRAR_BASARISIZ");
});

function sahteKaynak({ hazir = { tamam: true, sebep: "ok" }, sonuc = (a) => a.map((x) => ({ id: x.id, sonuc: "esit", dosya: { id: x.id }, tur: "yenilendi", karsilastirma: {} })), oncedenYaz = async () => {}, hata = null } = {}) {
  const cagri = { hazir: 0, oncedenYaz: 0, kurtar: 0 }; let dr = 0, mo = 0;
  return { cagri, async kurtarmaHazir() { cagri.hazir++; return hazir; }, async kurtarmaOncedenYaz(i) { cagri.oncedenYaz++; await oncedenYaz(i); },
    async kurtar(a, c) { cagri.kurtar++; if (hata) throw hata; dr += a.length; mo += a.length; return sonuc(a, c); }, async apiSayilari() { return { dateRange: dr, monthly: mo }; } };
}
async function tmpDefter(t) { const d = await fs.mkdtemp(path.join(os.tmpdir(), "uyusmazlik-")); t.after(() => fs.rm(d, { recursive: true, force: true })); return path.join(d, "uyusmazlik.json"); }
const adayla = (k) => k.ilceler.map((i) => ({ id: i.id, eski: null, tarih: i.farklar[0].tarih }));

test("orkestrasyon (sahte kaynak): uyuşmazlık yok → kaynak hiç çağrılmaz; iki ilçe 1 dk → VERIFIED; kota yok → PENDING_QUOTA ve kurtar çağrılmaz", async (t) => {
  const yol = await tmpDefter(t), k = kayitIcin([kar(9340, [f1()]), kar(9342, [f1(2)])]);
  // Kota/HTTP yetersiz
  const bekle = sahteKaynak({ hazir: { tamam: false, sebep: "HTTP tavanında yer yok" } });
  let r = await U.otomatikIyilestir({ kayit: k, defterYolu: yol, kaynak: bekle, adaylar: adayla(k), ctx: {}, calisma: "1" });
  assert.equal(r.sonuc, "BEKLEYEN"); assert.equal(r.ozet.durum, "AUTO_RECOVERY_PENDING_QUOTA"); assert.equal(bekle.cagri.kurtar, 0); assert.equal(bekle.cagri.oncedenYaz, 0);
  assert.equal((await U.defterOku(yol)).defter.olaylar[0].durum, "PENDING_QUOTA"); assert.equal((await U.defterOku(yol)).defter.olaylar[0].deneme, 0);
  // Sonraki normal çalışma: bekleyen olay işlenir
  const iyi = sahteKaynak();
  r = await U.otomatikIyilestir({ kayit: k, defterYolu: yol, kaynak: iyi, adaylar: adayla(k), ctx: {}, calisma: "2" });
  assert.equal(r.sonuc, "BASARILI"); assert.equal(r.ozet.durum, "AUTO_RECOVERY_VERIFIED"); assert.equal(r.ozet.otomatikIyilestirilen, 2); assert.deepEqual(r.ozet.ekApi, { dateRange: 2, monthly: 2, toplam: 4 });
  assert.deepEqual([...r.yenilenen.keys()], [9340, 9342]);
  const o = (await U.defterOku(yol)).defter.olaylar[0];
  assert.equal(o.durum, "VERIFIED"); assert.equal(o.deneme, 1); assert.deepEqual(o.apiHaklari, { dateRange: 2, monthly: 2 }); assert.deepEqual(o.calisma, ["1", "2"]); assert.equal(o.tespitSayisi, 2);
  // Yayın sonrası kapanış
  const kp = U.yayinKapat((await U.defterOku(yol)).defter, { yayinSonucu: "success", commit: "bbb", oncekiCommit: "aaa", zaman: "2026-12-11T21:00:00.000Z", calisma: "2" });
  assert.deepEqual(kp.yayinlanan, [k.uyusmazlikId]); assert.equal(kp.defter.olaylar[0].durum, "PUBLISHED"); assert.deepEqual(kp.defter.olaylar[0].commit, ["bbb"]);
  assert.equal(ozetiKapat(r.ozet, kp).durum, "AUTO_RECOVERY_SUCCESS");
  // Yayın başarısız → RECOVERY_FAILED, özet başarı demez
  const kf = U.yayinKapat((await U.defterOku(yol)).defter, { yayinSonucu: "failure", commit: "aaa", oncekiCommit: "aaa", zaman: "2026-12-11T21:00:00.000Z", calisma: "2" });
  assert.equal(kf.defter.olaylar[0].durum, "RECOVERY_FAILED"); assert.equal(ozetiKapat(r.ozet, kf).durum, "AUTO_RECOVERY_FAILED");
  // Çözülmüş olay yeniden işleme alınmaz
  await U.defterYaz(yol, kp.defter);
  const yine = sahteKaynak();
  r = await U.otomatikIyilestir({ kayit: k, defterYolu: yol, kaynak: yine, adaylar: adayla(k), ctx: {}, calisma: "3" });
  assert.equal(r.sonuc, "INSAN"); assert.equal(yine.cagri.hazir + yine.cagri.kurtar, 0); assert.equal((await U.defterOku(yol)).defter.olaylar[0].durum, "PUBLISHED");
});

test("orkestrasyon (sahte kaynak): başarısız deneme bir sonraki çalışmada sıfırlanmaz; 429/hata → RECOVERY_FAILED; devam eden uyuşmazlık ve kapsam dışı başarı sayılmaz; rezervasyon yazılamazsa istek yok", async (t) => {
  const k = kayitIcin([kar(9340, [f1()])]);
  for (const [ad, kaynak] of [
    ["429", sahteKaynak({ hata: Object.assign(new Error("429, Retry-After yok"), { kod: "KOTA" }) })],
    ["devam", sahteKaynak({ sonuc: (a) => a.map((x) => ({ id: x.id, sonuc: "devam" })) })],
    ["kapsam-dışı", sahteKaynak({ sonuc: (a) => a.map((x) => ({ id: x.id, sonuc: "kapsam-disi" })) })],
  ]) {
    const yol = await tmpDefter(t);
    let r = await U.otomatikIyilestir({ kayit: k, defterYolu: yol, kaynak, adaylar: adayla(k), ctx: {}, calisma: "1" });
    assert.equal(r.sonuc, "BASARISIZ", ad); assert.equal(r.yenilenen.size, 0, ad);
    assert.equal((await U.defterOku(yol)).defter.olaylar[0].durum, "RECOVERY_FAILED", ad);
    const yine = sahteKaynak();
    r = await U.otomatikIyilestir({ kayit: k, defterYolu: yol, kaynak: yine, adaylar: adayla(k), ctx: {}, calisma: "2" });
    assert.equal(r.sonuc, "BASARISIZ", ad + " tekrar"); assert.equal(yine.cagri.kurtar, 0, ad + ": kontrolsüz yeniden deneme yok"); assert.equal((await U.defterOku(yol)).defter.olaylar[0].deneme, 1);
  }
  const yol = await tmpDefter(t), kr = sahteKaynak({ oncedenYaz: async () => { throw new Error("push reddedildi"); } });
  const r = await U.otomatikIyilestir({ kayit: k, defterYolu: yol, kaynak: kr, adaylar: adayla(k), ctx: {}, calisma: "1" });
  assert.equal(r.sonuc, "BEKLEYEN"); assert.equal(kr.cagri.kurtar, 0); const o = (await U.defterOku(yol)).defter.olaylar[0]; assert.equal(o.durum, "PENDING_QUOTA"); assert.equal(o.deneme, 0);
});

test("orkestrasyon: bozuk olay defteri fail-closed (istek yok); >1 dk, çok ilçe, çok vakit → insan incelemesi, kaynak çağrılmaz", async (t) => {
  const yol = await tmpDefter(t); await fs.writeFile(yol, "{bozuk");
  const ks = sahteKaynak(), k = kayitIcin([kar(9340, [f1()])]);
  let r = await U.otomatikIyilestir({ kayit: k, defterYolu: yol, kaynak: ks, adaylar: adayla(k), ctx: {}, calisma: "1" });
  assert.equal(r.sonuc, "INSAN"); assert.match(r.ozet.sebep, /fail-closed/); assert.equal(ks.cagri.hazir, 0); assert.equal(await fs.readFile(yol, "utf8"), "{bozuk", "bozuk dosyanın üstüne yazılmaz");
  for (const kk of [kayitIcin([kar(9340, [f1(3, 5)])]), kayitIcin([kar(1, [f1()]), kar(2, [f1()]), kar(3, [f1()])]), kayitIcin([kar(9340, [f1(1), f1(3)])])]) {
    const y2 = await tmpDefter(t), k2 = sahteKaynak();
    r = await U.otomatikIyilestir({ kayit: kk, defterYolu: y2, kaynak: k2, adaylar: adayla(kk), ctx: {}, calisma: "1" });
    assert.equal(r.sonuc, "INSAN"); assert.equal(r.ozet.durum, "MANUAL_REVIEW_REQUIRED"); assert.equal(k2.cagri.hazir + k2.cagri.kurtar, 0);
    assert.equal((await U.defterOku(y2)).defter.olaylar[0].durum, "MANUAL_REVIEW_REQUIRED");
  }
});

test("rapor: Actions özeti alanları", () => {
  const md = uyusmazlikMarkdown({ ...U.ozetBos(30), durum: "AUTO_RECOVERY_SUCCESS", uyusmazlikIlce: 2, ilceler: [9340, 9342], otomatikIyilestirilen: 2, ekApi: { dateRange: 2, monthly: 2, toplam: 4 }, nihaiDogrulama: "esit", yayin: "yayinlandi", olayId: "U-1" });
  for (const s of ["AUTO_RECOVERY_SUCCESS", "Kontrol edilen ilçe | 30", "Uyuşmazlık bulunan ilçe | 2 (9340, 9342)", "Otomatik iyileştirilen ilçe | 2", "Bekleyen uyuşmazlık", "Başarısız iyileştirme", "DateRange 2, Monthly 2 (toplam 4)", "Nihai doğrulama | esit", "Yayın | yayinlandi"]) assert.ok(md.includes(s), s);
});

// ---------- Uçtan uca (sahte Awqat sunucusu + bağımsız yayın doğrulayıcısı) ----------
async function kur(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "iyilestirme-e2e-")), repo = path.join(dir, "repo"), out = path.join(repo, "docs/v1"), tablo = path.join(dir, "tablo.json");
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const durum = { aylikKay: () => 0, aylikKay2: () => 0, aralikKay: () => 0, aralik429: false, aylikKaydirIkinci: new Set(), aylikKaydirHep: new Set(), kotaKullanim: 0 };
  const hits = { aralik: 0, aylik: 0, login: 0, kota: 0 }, aylikId = new Map();
  const server = http.createServer((req, res) => {
    const send = (c, b, h = {}) => { res.writeHead(c, { "Content-Type": "application/json", ...h }); res.end(JSON.stringify(b)); };
    const u = req.url;
    if (u === "/Auth/Login") { hits.login++; req.resume(); req.on("end", () => send(200, { success: true, data: { accessToken: "A", refreshToken: "R" } })); return; }
    if (u.startsWith("/api/Quota/My")) { hits.kota++; return send(200, { success: true, data: { date: `${today}T09:00:00+03:00`, daily: [{ controllerName: "PrayerTime", resultName: "PrayerTimeMonthly", period: "Daily", benefit: 1000, totalUsed: durum.kotaKullanim, totalExceeded: 0, lines: [] }, { controllerName: "PrayerTime", resultName: "PrayerTimeDateRange", period: "Daily", benefit: 1000, totalUsed: durum.kotaKullanim, totalExceeded: 0, lines: [] }] } }); }
    if (u === "/api/PrayerTime/DateRange") {
      let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => {
        hits.aralik++; if (durum.aralik429) return send(429, {});
        const j = JSON.parse(b), ilk = j.startDate.slice(0, 10), son = j.endDate.slice(0, 10), g = [];
        for (let d = ilk, i = 0; d <= son; d = gunEkle(d, 1), i++) g.push(resmiGun(d, i === 5 ? durum.aralikKay(j.cityId) : 0));
        send(200, { success: true, data: g });
      }); return;
    }
    const m = u.match(/^\/api\/PrayerTime\/Monthly\/(\d+)$/);
    if (m) {
      const id = Number(m[1]), n = (aylikId.get(id) ?? 0) + 1; aylikId.set(id, n); hits.aylik++;
      const bas = (n >= 2 && durum.aylikKaydirIkinci.has(id)) || durum.aylikKaydirHep.has(id) ? 10 : 0;
      return send(200, { success: true, data: Array.from({ length: 32 }, (_, i) => resmiGun(gunEkle(today, bas + i), bas + i === 5 ? durum.aylikKay(id) : bas + i === 6 ? durum.aylikKay2(id) : 0)) });
    }
    const [, kind, id] = u.split("/");
    if (kind === "sehirler") return send(200, Array.from({ length: 81 }, (_, i) => ({ SehirID: i + 1, SehirAdi: "İl " + i })));
    if (kind === "ilceler") return send(200, [{ IlceID: 1000 + Number(id), IlceAdi: "İlçe " + id }]);
    if (kind === "vakitler") return send(200, Array.from({ length: 15 }, (_, i) => ({ MiladiTarihKisa: dmy(gunEkle(today, i)), Imsak: "06:00", Gunes: "07:30", Ogle: "12:30", Ikindi: "15:00", Aksam: "17:30", Yatsi: "19:00" })));
    res.writeHead(404); res.end();
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  t.after(async () => { server.closeAllConnections(); await new Promise((ok) => server.close(ok)); });
  const url = "http://127.0.0.1:" + server.address().port;
  await fs.writeFile(tablo, JSON.stringify({ surum: 1, ilceler: Object.fromEntries(IDS.map((id, i) => [id, { ilId: i + 1, v1: id, resmi: id, dogrulama: { tarih: "2026-11-27" } }])) }));
  const dosyalar = { uyusmazlik: path.join(dir, "d/uyusmazlik.json"), kota: path.join(dir, "d/awqat-kota.json"), awqat: path.join(dir, "d/awqat.json"), ozet: path.join(dir, "ozet.json") };
  const base = { ...process.env, OUT_DIR: out, DELAY_MS: "0", RETRY_BASE_MS: "1", REQUEST_TIMEOUT_MS: "3000", SOURCE_URL: url, VERI_KAYNAGI: "ayna", ESLESME_TABLOSU: tablo, GITHUB_RUN_ID: "e2e" };
  const resmi = (uc, ek = {}) => ({ VERI_KAYNAGI: "resmi", RESMI_UC: uc, RESMI_KAYNAK_ONAYI: "evet", RESMI_TOPLAM_ISTEK_SINIRI: "400", GUNLUK_ISTEK_TAVANI: "yok", AWQAT_BASE_URL: url, AWQAT_EMAIL: "e@x.invalid", AWQAT_PASSWORD: "pw", AWQAT_TEST_HIZLI: "1", ...ek });
  const iyilestirme = (ek = {}) => ({ ...resmi("Monthly"), ILCE_LISTESI: HEDEF.join(","), DILIM_BOYUTU: "30", AWQAT_UYUSMAZLIK_DEFTERI: dosyalar.uyusmazlik, AWQAT_KOTA_DEFTERI: dosyalar.kota, AWQAT_DEFTER: dosyalar.awqat, UYUSMAZLIK_OZET: dosyalar.ozet, ...ek });
  const guncelle = (env = {}) => exec(process.execPath, [path.join(root, "scripts/guncelle.mjs")], { cwd: root, timeout: 90000, env: { ...base, ...env } });
  await fs.mkdir(path.join(repo, "scripts/resmi"), { recursive: true }); await fs.mkdir(path.join(repo, "config"));
  for (const f of ["yayin-dogrula.mjs", "v1-dogrulama.mjs", "kimlik.mjs", "esik.mjs", "bilinen-eksik.mjs", "resmi/sozlesme2.mjs", "resmi/gecersiz-sinyali.mjs", "resmi/yayin-kapsam.mjs"]) await fs.copyFile(path.join(root, "scripts", f), path.join(repo, "scripts", f));
  await fs.writeFile(path.join(repo, "config/bilinen-eksik.json"), JSON.stringify({ surum: 1, kaynaklar: { ayna: [], resmi: [] } }));
  git(dir, "init", "--initial-branch=main", repo); git(repo, "config", "user.name", "T"); git(repo, "config", "user.email", "t@example.invalid");
  const dogrula = () => { git(repo, "add", "-A", "docs"); return exec(process.execPath, ["scripts/yayin-dogrula.mjs", "prayer"], { cwd: repo }); };
  const kaydet = (m) => git(repo, "commit", "-q", "-m", m);
  const oku = async (id) => JSON.parse(await fs.readFile(path.join(out, `vakitler/${id}.json`), "utf8"));
  const anlik = async () => { const r = {}; for (const id of IDS) r[id] = await fs.readFile(path.join(out, `vakitler/${id}.json`), "utf8"); r.meta = await fs.readFile(path.join(out, "meta.json"), "utf8"); return r; };
  const defter = async () => (await U.defterOku(dosyalar.uyusmazlik)).defter;
  await guncelle(); git(repo, "add", "-A"); kaydet("seed");
  await guncelle(resmi("DateRange")); await dogrula(); kaydet("daterange");   // 81 ilçe yıllık resmi veri
  return { repo, out, durum, hits, dosyalar, resmi, iyilestirme, guncelle, dogrula, kaydet, oku, anlik, defter };
}
const IKI = new Set([1003, 1004]);
const sayim = (s) => ({ aralik: s.hits.aralik, aylik: s.hits.aylik });

test("e2e: uyuşmazlık yok → ek API isteği yok; Monthly tam eşleşir", async (t) => {
  const s = await kur(t);
  await s.guncelle(s.iyilestirme());
  assert.equal(s.hits.aralik, 81, "yalnız ilk DateRange yayını");
  const o = JSON.parse(await fs.readFile(s.dosyalar.ozet, "utf8")); assert.equal(o.durum, "NONE"); assert.equal(o.uyusmazlikIlce, 0); assert.equal(o.kontrolEdilenIlce, 30);
  await assert.rejects(fs.readFile(s.dosyalar.uyusmazlik), "olay yok → defter dosyası da oluşmaz");
});

test("e2e: iki ilçede 1 dk fark → kontrollü otomatik iyileştirme → Monthly eşit → bağımsız doğrulayıcı → yayın hazır; diğer ilçeler değişmez", async (t) => {
  const s = await kur(t), once = await s.anlik(), eskiSurum = (await s.oku(1003)).surum;
  s.durum.aylikKay = (id) => (IKI.has(id) ? 1 : 0); s.durum.aralikKay = (id) => (IKI.has(id) ? 1 : 0); // Diyanet DateRange'i düzeltmiş
  const a0 = sayim(s);
  const r = await s.guncelle(s.iyilestirme());
  assert.match(r.stdout, /UYUSMAZLIK_KAYDI/); assert.match(r.stdout, /AUTO_RECOVERY_VERIFIED/);
  assert.equal(s.hits.aralik - a0.aralik, 2, "yalnız uyuşmazlık bulunan 2 ilçeye DateRange"); assert.equal(s.hits.aylik - a0.aylik, 30 + 2, "30 doğrulama + 2 yeniden doğrulama");
  for (const id of IKI) {
    const d = await s.oku(id); assert.equal(d.gunler.length, 365); assert.equal(d.gunler.find((g) => g.t === dmy(TARIH)).v[0], "06:02");
    assert.notEqual(d.surum, eskiSurum); assert.equal(d.dogrulama.uc, "Monthly"); assert.equal(d.dogrulama.sonuc, "esit"); assert.ok(d.dogrulama.ilk <= TARIH && TARIH <= d.dogrulama.son);
    assert.equal(d.dogrulama.gun, 32);
  }
  await s.dogrula();                                  // bağımsız yayın doğrulayıcısı (gevşetilmedi)
  const sonra = await s.anlik();
  for (const id of IDS.slice(30)) assert.equal(sonra[id], once[id], "hedef dışı ilçe dosyası değişmedi: " + id);
  for (const id of HEDEF.filter((x) => !IKI.has(x))) { const a = JSON.parse(once[id]), b = JSON.parse(sonra[id]); for (const k of ["gunler", "surum", "guncelleme", "kaynak"]) assert.deepEqual(b[k], a[k]); }
  const m = JSON.parse(sonra.meta); assert.equal(m.monthlyDogrulama.uyusmazlik.durum, "AUTO_RECOVERY_VERIFIED"); assert.equal(m.monthlyDogrulama.uyusmazlik.otomatikIyilestirilen, 2);
  assert.deepEqual(m.monthlyDogrulama.uyusmazlik.ekApi, { dateRange: 2, monthly: 2, toplam: 4 });
  const d = await s.defter(); assert.equal(d.olaylar[0].durum, "VERIFIED"); assert.equal(d.olaylar[0].deneme, 1);
  // Kota defteri: rezervasyonlar (ana + kurtarma) kapanıp gerçek tüketim yazıldı; kurtarma DateRange hakları sayıldı.
  const kd = JSON.parse(await fs.readFile(s.dosyalar.kota, "utf8")); assert.equal(kd.rezervasyonlar, undefined);
  assert.equal(kd.sayac.gun["PrayerTime/DateRange|1003"], 1); assert.equal(kd.sayac.gun["PrayerTime/Monthly|1003"], 2); assert.equal(kd.sayac.gun["PrayerTime/Monthly|1010"], 1);
  // Yayın sonrası kapanış: commit ilerlediyse PUBLISHED ve AUTO_RECOVERY_SUCCESS.
  const onceki = git(s.repo, "rev-parse", "HEAD"); s.kaydet("yayin"); const yeni = git(s.repo, "rev-parse", "HEAD");
  const k = await kapat({ defterYolu: s.dosyalar.uyusmazlik, ozetYolu: s.dosyalar.ozet, yayinSonucu: "success", oncekiCommit: onceki, commit: yeni, calisma: "e2e" });
  assert.equal(k.yayinlanan.length, 1); assert.equal((await s.defter()).olaylar[0].durum, "PUBLISHED");
  assert.equal(JSON.parse(await fs.readFile(s.dosyalar.ozet, "utf8")).durum, "AUTO_RECOVERY_SUCCESS");
});

test("e2e: DateRange yenilemesine rağmen uyuşmazlık sürüyor → yayın engellenir, canlı veri aynen kalır, ikinci çalışma yeni istek göndermez", async (t) => {
  const s = await kur(t), once = await s.anlik();
  s.durum.aylikKay = (id) => (IKI.has(id) ? 1 : 0);   // DateRange eski kalır
  await assert.rejects(s.guncelle(s.iyilestirme()), /Doğrulama durduruldu/);
  assert.deepEqual(await s.anlik(), once);
  assert.equal(s.hits.aralik, 81 + 1, "ilk ilçede devam eden fark görülünce diğerine DateRange gitmez");
  assert.equal((await s.defter()).olaylar[0].durum, "RECOVERY_FAILED");
  const o = JSON.parse(await fs.readFile(s.dosyalar.ozet, "utf8")); assert.equal(o.durum, "AUTO_RECOVERY_FAILED"); assert.equal(o.otomatikIyilestirilen, 0);
  const a = sayim(s);
  await assert.rejects(s.guncelle(s.iyilestirme()), /Doğrulama durduruldu/);       // aynı uyuşmazlık yeniden oluşuyor
  assert.equal(s.hits.aralik, a.aralik, "kontrolsüz yeniden deneme yok"); assert.equal((await s.defter()).olaylar[0].deneme, 1);
  assert.deepEqual(await s.anlik(), once);
});

test("e2e: 1 dakikadan büyük fark, çok sayıda ilçe ve çok vakit → insan incelemesi, DateRange isteği yok", async (t) => {
  for (const [ad, kay] of [["büyük", (id) => (IKI.has(id) ? 3 : 0)], ["çok ilçe", (id) => (HEDEF.slice(0, 5).includes(id) ? 1 : 0)]]) {
    const s = await kur(t), once = await s.anlik(); s.durum.aylikKay = kay;
    await assert.rejects(s.guncelle(s.iyilestirme()), /Doğrulama durduruldu/, ad);
    assert.equal(s.hits.aralik, 81, ad); assert.deepEqual(await s.anlik(), once, ad);
    assert.equal((await s.defter()).olaylar[0].durum, "MANUAL_REVIEW_REQUIRED", ad);
    assert.equal(JSON.parse(await fs.readFile(s.dosyalar.ozet, "utf8")).durum, "MANUAL_REVIEW_REQUIRED", ad);
  }
});

test("e2e: HTTP bütçesi ya da DateRange kotası yetersiz → PENDING_QUOTA, ek istek yok", async (t) => {
  let s = await kur(t); s.durum.aylikKay = (id) => (IKI.has(id) ? 1 : 0);
  await assert.rejects(s.guncelle(s.iyilestirme({ RESMI_TOPLAM_ISTEK_SINIRI: "33" })), /Doğrulama durduruldu/);
  assert.equal(s.hits.aralik, 81); assert.equal((await s.defter()).olaylar[0].durum, "PENDING_QUOTA");
  assert.equal(JSON.parse(await fs.readFile(s.dosyalar.ozet, "utf8")).durum, "AUTO_RECOVERY_PENDING_QUOTA");
  // Sonraki normal çalışmada bütçe yeterli: bekleyen olay işlenir (DateRange düzeldi).
  s.durum.aralikKay = (id) => (IKI.has(id) ? 1 : 0);
  await s.guncelle(s.iyilestirme()); assert.equal((await s.defter()).olaylar[0].durum, "VERIFIED"); assert.equal(s.hits.aralik, 83);
  // DateRange yer başına aylık hak: defter 9/10 → yetersiz
  s = await kur(t); s.durum.aylikKay = (id) => (IKI.has(id) ? 1 : 0);
  const ay = today.slice(0, 7); await fs.mkdir(path.dirname(s.dosyalar.kota), { recursive: true });
  await fs.writeFile(s.dosyalar.kota, JSON.stringify({ surum: 1, gun: today, sayac: { gun: {}, ay: { "PrayerTime/DateRange|1003": 9 }, yil: {} } }));
  void ay;
  await assert.rejects(s.guncelle(s.iyilestirme()), /Doğrulama durduruldu/);
  assert.equal(s.hits.aralik, 81, "DateRange isteği gönderilmedi"); assert.equal((await s.defter()).olaylar[0].durum, "PENDING_QUOTA");
});

test("e2e: DateRange 429 → güvenli duruş; bozuk olay defteri fail-closed; kapsam dışı eski tarih başarı sayılmaz", async (t) => {
  let s = await kur(t), once = await s.anlik(); s.durum.aylikKay = (id) => (IKI.has(id) ? 1 : 0); s.durum.aralik429 = true;
  await assert.rejects(s.guncelle(s.iyilestirme()), /Doğrulama durduruldu/);
  assert.equal(s.hits.aralik, 81 + 1, "429'da Retry-After yok: tekrar yok"); assert.deepEqual(await s.anlik(), once); assert.equal((await s.defter()).olaylar[0].durum, "RECOVERY_FAILED");
  s = await kur(t); once = await s.anlik(); s.durum.aylikKay = (id) => (IKI.has(id) ? 1 : 0);
  await fs.mkdir(path.dirname(s.dosyalar.uyusmazlik), { recursive: true }); await fs.writeFile(s.dosyalar.uyusmazlik, "bozuk");
  await assert.rejects(s.guncelle(s.iyilestirme()), /Doğrulama durduruldu/);
  assert.equal(s.hits.aralik, 81); assert.equal(await fs.readFile(s.dosyalar.uyusmazlik, "utf8"), "bozuk"); assert.deepEqual(await s.anlik(), once);
  s = await kur(t); once = await s.anlik(); s.durum.aylikKay = (id) => (IKI.has(id) ? 1 : 0); s.durum.aralikKay = (id) => (IKI.has(id) ? 1 : 0); s.durum.aylikKaydirIkinci = new Set(IKI);
  await assert.rejects(s.guncelle(s.iyilestirme()), /Doğrulama durduruldu/);
  assert.deepEqual(await s.anlik(), once, "yanlış başarı raporu ve yayın yok");
  const d = await s.defter(); assert.equal(d.olaylar[0].durum, "RECOVERY_FAILED"); assert.match(d.olaylar[0].sebep, /kapsam-disi/);
});

test("e2e: çalışma yarıda kesilirse (SIGKILL) rezervasyon ve IN_PROGRESS kalıcıdır; sonraki çalışma bunu tüketilmiş sayar ve yeniden denemez", async (t) => {
  const s = await kur(t); s.durum.aylikKay = (id) => (IKI.has(id) ? 1 : 0); s.durum.aralikKay = (id) => (IKI.has(id) ? 1 : 0);
  const once = await s.anlik();
  // 30 Monthly kapı kontrolünden sonra, ilk DateRange isteğinden hemen önce süreç ölür.
  await assert.rejects(s.guncelle(s.iyilestirme({ TEST_ANI_KESINTI_SONRASI: "30" })));
  assert.equal(s.hits.aralik, 81, "DateRange isteği gitmedi");
  const d = await s.defter(); assert.equal(d.olaylar[0].durum, "RECOVERY_IN_PROGRESS"); assert.equal(d.olaylar[0].deneme, 1);
  const kd = JSON.parse(await fs.readFile(s.dosyalar.kota, "utf8")), rez = kd.rezervasyonlar.map((r) => r.calisma).sort();
  assert.deepEqual(rez, ["e2e", "e2e:kurtarma"]); assert.deepEqual(await s.anlik(), once);
  await assert.rejects(s.guncelle(s.iyilestirme()), /Doğrulama durduruldu/);
  assert.equal(s.hits.aralik, 81, "yarım kalan deneme yeniden başlatılmadı"); assert.equal((await s.defter()).olaylar[0].durum, "RECOVERY_FAILED");
  assert.deepEqual(await s.anlik(), once);
});

test("workflow sözleşmesi: zamanlama, concurrency ve yayın korumaları değişmedi; iyileştirme aynı çalışmada, yeni workflow/tetikleme yok", async () => {
  const w = await fs.readFile(path.join(root, ".github/workflows/guncelle-aylik.yml"), "utf8");
  assert.match(w, /cron: "23 3 \* \* \*"/); assert.match(w, /group: veri-guncelleme\n\s+cancel-in-progress: false/);
  assert.match(w, /RESMI_TOPLAM_ISTEK_SINIRI: "40"/); assert.match(w, /KOTA_DEFTERI_ZORUNLU: evet/); assert.match(w, /bash scripts\/publish-data\.sh prayer/);
  assert.match(w, /uyusmazlik-kapat\.mjs/); assert.ok(!/gh workflow run|actions\/workflows\/.*dispatches|workflow_run:/.test(w), "başka workflow tetiklenmez");
  const dr = await fs.readFile(path.join(root, ".github/workflows/guncelle.yml"), "utf8");
  assert.match(dr, /cron: "13 23 \* \* \*"/); assert.match(dr, /cron: "13 7 \* \* \*"/); assert.match(dr, /cron: "43 17 \* \* \*"/);
  const yayin = await fs.readFile(path.join(root, "scripts/publish-data.sh"), "utf8");
  for (const s of ["DATA_PUBLISH: stale checkout", "scripts/resmi/yayin-koruma.mjs eylem", "scripts/yayin-dogrula.mjs"]) assert.ok(yayin.includes(s), s);
  const koruma = await fs.readFile(path.join(root, "scripts/resmi/yayin-koruma.mjs"), "utf8");
  for (const s of ["rerun forbidden", "invalid ref", "event SHA mismatch"]) assert.ok(koruma.includes(s), s);
  const files = (await fs.readdir(path.join(root, ".github/workflows"))).sort();
  assert.deepEqual(files, ["guncelle-aylik.yml", "guncelle.yml", "gunluk.yml", "kota-oku.yml", "offline-tests.yml"], "yeni (pilot/geçici) veya yurt dışı workflow yok");
});

// ---------- Regresyon: inceleme bulguları (kayıp defter, gizlenen kapanış hatası, budama) ----------
test("regresyon 1 (birim): ilk kurulum ile sonradan kaybolan olay defteri ayrılır; kayıp → fail-closed, istek yok, dosya yeniden yaratılmaz", async (t) => {
  const yol = await tmpDefter(t), k = kayitIcin([kar(9340, [f1()])]);
  // İlk kurulum: kurulum kaydı yok → defter oluşur ve kayıt işlenir.
  let kaydedilen = 0; const ilk = sahteKaynak();
  let r = await U.otomatikIyilestir({ kayit: k, defterYolu: yol, kaynak: ilk, adaylar: adayla(k), ctx: {}, calisma: "1", kurulum: { kayitli: false, kaydet: () => kaydedilen++ } });
  assert.equal(r.sonuc, "BASARILI"); assert.equal(kaydedilen, 1); assert.equal((await U.defterOku(yol)).defter.olaylar[0].deneme, 1);
  // Sonradan kayıp: kurulum kaydı var, dosya yok.
  await fs.rm(yol);
  const kayip = sahteKaynak(); kaydedilen = 0;
  r = await U.otomatikIyilestir({ kayit: k, defterYolu: yol, kaynak: kayip, adaylar: adayla(k), ctx: {}, calisma: "2", kurulum: { kayitli: true, kaydet: () => kaydedilen++ } });
  assert.equal(r.sonuc, "INSAN"); assert.match(r.ozet.sebep, /kayıp/); assert.equal(kayip.cagri.hazir + kayip.cagri.oncedenYaz + kayip.cagri.kurtar, 0); assert.equal(kaydedilen, 0);
  await assert.rejects(fs.readFile(yol), "kayıp defterin yerine boş defter yazılmadı");
});

test("regresyon 1 (e2e): kurulum kaydı kota defterine yazılır; olay defteri silinirse sonraki çalışma DateRange göndermez", async (t) => {
  const s = await kur(t); s.durum.aylikKay = (id) => (IKI.has(id) ? 1 : 0);          // DateRange eski kalır → deneme başarısız
  await assert.rejects(s.guncelle(s.iyilestirme()), /Doğrulama durduruldu/);
  const kd = JSON.parse(await fs.readFile(s.dosyalar.kota, "utf8")); assert.ok(kd.uyusmazlikKurulum?.zaman, "kurulum kaydı kota defterinde");
  const a = sayim(s), once = await s.anlik();
  await fs.rm(s.dosyalar.uyusmazlik);                                                 // defter kayboldu
  await assert.rejects(s.guncelle(s.iyilestirme()), /Doğrulama durduruldu/);
  assert.equal(s.hits.aralik, a.aralik, "geçmiş deneme sıfırlanmadı: yeni API tüketimi yok"); assert.deepEqual(await s.anlik(), once);
  await assert.rejects(fs.readFile(s.dosyalar.uyusmazlik));
  const o = JSON.parse(await fs.readFile(s.dosyalar.ozet, "utf8")); assert.equal(o.durum, "MANUAL_REVIEW_REQUIRED"); assert.match(o.sebep, /kayıp/);
});

test("regresyon 2: kapanış hatası gizlenmez (adım kırmızı, özet ve rapor açıkça belirtir); workflow'da `|| true` yok", async (t) => {
  const yol = await tmpDefter(t), ozetYolu = path.join(path.dirname(yol), "ozet.json");
  const dogrulanmis = { ...U.ozetBos(30), durum: "AUTO_RECOVERY_VERIFIED", olayId: "U-x", ilceler: [9340], otomatikIyilestirilen: 1, nihaiDogrulama: "esit", yayin: "hazir" };
  await fs.writeFile(ozetYolu, JSON.stringify(dogrulanmis));
  // Defter yok (kapanış yapılamaz) → hata fırlatır ve özete işler.
  await assert.rejects(kapat({ defterYolu: yol, ozetYolu, yayinSonucu: "success", oncekiCommit: "a", commit: "b", calisma: "1" }), /VERIFIED olay bulunamadı/);
  const o = JSON.parse(await fs.readFile(ozetYolu, "utf8")); assert.match(o.kapanisHatasi, /VERIFIED/); assert.equal(o.durum, "AUTO_RECOVERY_VERIFIED", "başarı ilan edilmedi");
  const md = uyusmazlikMarkdown(o); assert.match(md, /Olay defteri kapanışı \| \*\*BAŞARISIZ\*\*/); assert.ok(!md.includes("| Durum | AUTO_RECOVERY_SUCCESS"));
  // Kapanış hiç çalışmadıysa da (özet VERIFIED kalmış) rapor uyarır.
  assert.match(uyusmazlikMarkdown(dogrulanmis), /BAŞARISIZ/);
  assert.ok(!/BAŞARISIZ/.test(uyusmazlikMarkdown({ ...dogrulanmis, durum: "AUTO_RECOVERY_SUCCESS" })));
  // Bozuk defter + doğrulanmış olay → hata (sessiz atlama yok).
  await fs.writeFile(yol, "bozuk"); await fs.writeFile(ozetYolu, JSON.stringify(dogrulanmis));
  await assert.rejects(kapat({ defterYolu: yol, ozetYolu, yayinSonucu: "success", oncekiCommit: "a", commit: "b", calisma: "1" }), /okunamadı/);
  // CLI: sıfırdan farklı çıkış kodu.
  await fs.writeFile(ozetYolu, JSON.stringify(dogrulanmis));
  await assert.rejects(exec(process.execPath, [path.join(root, "scripts/resmi/uyusmazlik-kapat.mjs")], { cwd: root, env: { ...process.env, AWQAT_UYUSMAZLIK_DEFTERI: yol, UYUSMAZLIK_OZET: ozetYolu, YAYIN_SONUCU: "success", ONCEKI_COMMIT: "a" } }), (e) => e.code === 1 && /Uyuşmazlık kapanışı başarısız/.test(e.stderr));
  const w = await fs.readFile(path.join(root, ".github/workflows/guncelle-aylik.yml"), "utf8");
  const satir = w.split("\n").find((l) => l.includes("uyusmazlik-kapat.mjs")); assert.ok(satir && !/\|\|\s*true/.test(satir), "kapanış hatası gizlenmez");
  assert.match(w, /Uyuşmazlık olayını kapat\n\s+if: always\(\)/);
});

test("regresyon 3: PUBLISHED olay budansa bile çözülmüş uyuşmazlık kalıcı olarak yeniden işlenmez (API tüketimi yok)", async (t) => {
  const yol = await tmpDefter(t), z = (i) => new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString();
  const eskiKayit = kayitIcin([kar(9340, [f1()])]);
  let d = U.defterBos();
  // En eski olay: gerçek uyuşmazlık, PUBLISHED; ardından sınırı aşan sayıda başka çözülmüş olay.
  for (let i = 0; i < U.ESIK.azamiOlay + 5; i++) {
    const kk = i === 0 ? eskiKayit : kayitIcin([kar(100000 + i, [{ ...f1(), eski: `10:${String(i % 60).padStart(2, "0")}` }])]);
    d = U.olayKaydet(d, kk, { zaman: z(i), calisma: "r" + i }).defter;
    for (const durum of ["RECOVERY_IN_PROGRESS", "VERIFIED", "PUBLISHED"]) d = U.durumGec(d, kk.uyusmazlikId, durum, { zaman: z(i), calisma: "r" + i });
  }
  await U.defterYaz(yol, d);
  const okunan = (await U.defterOku(yol)).defter;
  assert.equal(okunan.olaylar.length, U.ESIK.azamiOlay, "budandı"); assert.ok(!okunan.olaylar.some((o) => o.id === eskiKayit.uyusmazlikId), "en eski olay budandı");
  assert.ok(okunan.kalici.includes(U.anahtarOzeti(eskiKayit.anahtarlar[0])), "kalıcı engel korundu");
  assert.equal(U.uygunluk(eskiKayit, okunan).kod, "COZULMUS_TEKRAR");
  const ks = sahteKaynak(), r = await U.otomatikIyilestir({ kayit: eskiKayit, defterYolu: yol, kaynak: ks, adaylar: adayla(eskiKayit), ctx: {}, calisma: "yeni", kurulum: { kayitli: true, kaydet: () => {} } });
  assert.equal(r.sonuc, "INSAN"); assert.equal(ks.cagri.hazir + ks.cagri.oncedenYaz + ks.cagri.kurtar, 0, "API tüketimi yok");
  // Eski biçim (kalici alanı olmayan, budanmış sonrası) dosya okunurken PUBLISHED olaylardan geri doldurulur.
  const { kalici, ...eskiBicim } = okunan; void kalici;
  await fs.writeFile(yol, JSON.stringify(eskiBicim));
  assert.ok((await U.defterOku(yol)).defter.kalici.length >= U.ESIK.azamiOlay);
  // Kalıcı liste sonraki yazımlarda (yeni olay + yeniden budama) da silinmez.
  await U.defterYaz(yol, okunan);
  const yeniKayit = kayitIcin([kar(777777, [f1()])]), yeni = U.olayKaydet((await U.defterOku(yol)).defter, yeniKayit, { zaman: z(9999), calisma: "z" }).defter;
  await U.defterYaz(yol, yeni);
  assert.ok((await U.defterOku(yol)).defter.kalici.includes(U.anahtarOzeti(eskiKayit.anahtarlar[0])));
});

// ---------- Regresyon: bekleyen olayların önceliği ve güvenli yayın politikası ----------
const SON30 = IDS.slice(51, 81), UC = new Set([1080, 1081]);   // doğal dilim sırasının DIŞINDAki ilçeler
test("birim: bekleyen olay uzlaştırma — geçmiş/kapsam dışı → insan incelemesi, eşit → SUPERSEDED, devredilen → SUPERSEDED, karşılaştırılmayan → bekler", () => {
  const z = "2026-12-11T20:00:00.000Z", bugun = today;
  const bekleyen = (kk) => { let { defter } = U.olayKaydet(U.defterBos(), kk, { zaman: z, calisma: "1" }); return U.durumGec(defter, kk.uyusmazlikId, "PENDING_QUOTA", { zaman: z, calisma: "1", sebep: "kota" }); };
  const kk = kayitIcin([kar(9340, [f1()])]), d = bekleyen(kk);
  const durum = (u) => u.defter.olaylar[0].durum;
  const ortak = { ilk: TARIH, son: gunEkle(TARIH, 30), gun: 31 };
  assert.equal(durum(U.bekleyenleriUzlastir(d, { karsilastirmalar: [], bugun, zaman: z, calisma: "2" })), "PENDING_QUOTA", "karşılaştırılmadı → bekler");
  assert.equal(U.bekleyenleriUzlastir(d, { karsilastirmalar: [], bugun, zaman: z, calisma: "2" }).bekleyenIlce, 1);
  assert.equal(durum(U.bekleyenleriUzlastir(d, { karsilastirmalar: [], bugun: gunEkle(TARIH, 1), zaman: z, calisma: "2" })), "MANUAL_REVIEW_REQUIRED", "tarih geçti → unutulmaz");
  assert.equal(durum(U.bekleyenleriUzlastir(d, { karsilastirmalar: [{ id: 9340, sonuc: "esit", ortak: { ilk: gunEkle(TARIH, 3), son: gunEkle(TARIH, 40), gun: 38 } }], bugun, zaman: z, calisma: "2" })), "MANUAL_REVIEW_REQUIRED", "kapsam dışı");
  assert.equal(durum(U.bekleyenleriUzlastir(d, { karsilastirmalar: [{ id: 9340, sonuc: "ortak-yok", ortak: null }], bugun, zaman: z, calisma: "2" })), "MANUAL_REVIEW_REQUIRED");
  assert.equal(durum(U.bekleyenleriUzlastir(d, { karsilastirmalar: [{ id: 9340, sonuc: "esit", ortak }], bugun, zaman: z, calisma: "2" })), "SUPERSEDED");
  const aktif = kayitIcin([kar(9340, [f1()]), kar(9342, [f1(2)])]);
  assert.equal(durum(U.bekleyenleriUzlastir(d, { karsilastirmalar: [], bugun, zaman: z, calisma: "2", aktifKayit: aktif })), "SUPERSEDED", "alt küme yeni olaya devredildi");
  assert.equal(durum(U.bekleyenleriUzlastir(d, { karsilastirmalar: [], bugun, zaman: z, calisma: "2", aktifKayit: kk })), "PENDING_QUOTA", "aynı olay: orkestrasyon işler");
  assert.deepEqual([...U.bekleyenIlceler(d)], [9340]);
});

test("e2e: PENDING_QUOTA olayının ilçeleri sonraki normal çalışmada doğal sıra dışında dilime ÖNCELİKLİ alınır, iyileştirilir ve yayın doğrulayıcısı kabul eder", async (t) => {
  const s = await kur(t); s.durum.aylikKay = (id) => (UC.has(id) ? 1 : 0);
  await assert.rejects(s.guncelle(s.iyilestirme({ ILCE_LISTESI: SON30.join(","), RESMI_TOPLAM_ISTEK_SINIRI: "33" })), /Doğrulama durduruldu/);
  assert.equal((await s.defter()).olaylar[0].durum, "PENDING_QUOTA"); assert.equal(s.hits.aralik, 81);
  // Sonraki NORMAL çalışma (ILCE_LISTESI yok, dilim 5): doğal sıra 1001..1005; bekleyenler zorunlu eklenir.
  s.durum.aralikKay = (id) => (UC.has(id) ? 1 : 0);
  const r = await s.guncelle(s.iyilestirme({ ILCE_LISTESI: "", DILIM_BOYUTU: "5" }));
  assert.match(r.stdout, /öncelikli alındı: 1080,1081/);
  assert.equal(s.hits.aralik, 83); assert.equal((await s.defter()).olaylar[0].durum, "VERIFIED");
  const m = JSON.parse(await fs.readFile(path.join(s.out, "meta.json"), "utf8")); assert.equal(m.dilim.hedefli, true); assert.equal(m.dilim.secilen, 5);
  for (const id of UC) assert.equal((await s.oku(id)).dogrulama.sonuc, "esit");
  await s.dogrula();
});

test("e2e: bekleyen olay sonraki çalışmada kendiliğinden eşitlenirse SUPERSEDED (istek yok); tarih Monthly kapsamından çıkarsa MANUAL_REVIEW_REQUIRED (unutulmaz)", async (t) => {
  for (const [ad, hazirla, beklenen] of [["eşit", () => {}, "SUPERSEDED"], ["kapsam dışı", (s) => { s.durum.aylikKaydirHep = new Set(UC); }, "MANUAL_REVIEW_REQUIRED"]]) {
    const s = await kur(t); s.durum.aylikKay = (id) => (UC.has(id) ? 1 : 0);
    await assert.rejects(s.guncelle(s.iyilestirme({ ILCE_LISTESI: SON30.join(","), RESMI_TOPLAM_ISTEK_SINIRI: "33" })), /Doğrulama durduruldu/);
    s.durum.aylikKay = () => 0; hazirla(s);
    await s.guncelle(s.iyilestirme({ ILCE_LISTESI: "", DILIM_BOYUTU: "5" }));
    const o = (await s.defter()).olaylar[0]; assert.equal(o.durum, beklenen, ad); assert.equal(s.hits.aralik, 81, ad + ": ek DateRange yok");
    assert.ok(o.gecmis.at(-1).sebep, ad + ": gerekçe kayıtlı");
    await s.dogrula();
  }
});

test("e2e: D12 sınırı aşılmasa bile >1 dk ya da çok vakit/tarih farkı otomatik yayınlanmaz (insan incelemesi, DateRange yok); tek ilçe 1 dk mevcut kuralla sürer", async (t) => {
  for (const [ad, ayar] of [["3 dk", (s) => { s.durum.aylikKay = (id) => (id === 1003 ? 3 : 0); }], ["iki tarih", (s) => { s.durum.aylikKay = (id) => (id === 1003 ? 1 : 0); s.durum.aylikKay2 = (id) => (id === 1003 ? 1 : 0); }]]) {
    const s = await kur(t), once = await s.anlik(); ayar(s);
    await assert.rejects(s.guncelle(s.iyilestirme()), /güvenli yayın politikası/, ad);
    assert.deepEqual(await s.anlik(), once, ad); assert.equal(s.hits.aralik, 81, ad);
    assert.equal((await s.defter()).olaylar[0].durum, "MANUAL_REVIEW_REQUIRED", ad);
    assert.equal(JSON.parse(await fs.readFile(s.dosyalar.ozet, "utf8")).durum, "MANUAL_REVIEW_REQUIRED", ad);
  }
  const s = await kur(t); s.durum.aylikKay = (id) => (id === 1003 ? 1 : 0);          // tek ilçe, 1 dk, tek vakit: mevcut güvenli kural (Monthly düzeltmesi)
  await s.guncelle(s.iyilestirme()); assert.equal(s.hits.aralik, 81); await s.dogrula();
  assert.equal((await s.oku(1003)).dogrulama.sonuc, "duzeltildi");
});

test("workflow: offline CI main hedefli PR'ları da kapsar", async () => {
  const w = await fs.readFile(path.join(root, ".github/workflows/offline-tests.yml"), "utf8");
  assert.match(w, /branches: \[develop, main, 'feature\/\*\*'\]/);
});

// ---------- D28: 1 dk fark → yayındaki veri korunur, koşu durmaz ----------
import * as T from "../scripts/resmi/dakika-tutma.mjs";
const tutma = (s, ek = {}) => s.iyilestirme({ TUTMA_UYUSMAZLIK: "evet", AWQAT_TUTULAN_DEFTERI: path.join(path.dirname(s.dosyalar.uyusmazlik), "monthly-tutulan.json"), TUTULAN_OZET: path.join(path.dirname(s.dosyalar.ozet), "tutulan-ozet.json"), ...ek });

test("D28 birim: uyuşmazlık bulunan HER ilçe tutulur (büyüklük, vakit ve tarih sayısı fark etmez); eşit ilçe tutulmaz; beklemedekiler 7 günle sınırlıdır", () => {
  const tut = T.tutulacaklar([kar(1, [f1(3, 1)]), kar(2, [f1(3, 40)]), kar(3, [f1(3), f1(2)]), kar(4, [f1(3), { ...f1(3), tarih: gunEkle(today, 6) }]), kar(5, []), kar(6, [f1(0, 1)])]);
  assert.deepEqual(tut.map((x) => x.id), [1, 2, 3, 4, 6]);
  assert.equal(tut.find((x) => x.id === 2).azamiDakika, 40); assert.equal(tut.find((x) => x.id === 3).farkSayisi, 2);
  const z = "2026-12-12T20:00:00.000Z", k = T.kayitaEkle(T.kayitBos(), tut, { zaman: z, calisma: "1" });
  assert.deepEqual([...T.beklemedekiler(k, "2026-12-15T00:00:00.000Z")].sort((a, b) => a - b), [1, 2, 3, 4, 6]);
  assert.equal(T.beklemedekiler(k, "2026-12-20T00:00:00.000Z").size, 0);
  assert.equal(T.kayitaEkle(k, tut, { zaman: z, calisma: "2" }).ilceler[1].sayi, 2);
});

test("D28 e2e: çok ilçede 1 dk fark → koşu durmaz, ek istek yok, yayındaki dosyalar aynen kalır, kayıt ve özet yazılır, bağımsız doğrulayıcı kabul eder", async (t) => {
  const s = await kur(t), once = await s.anlik();
  const BES = HEDEF.slice(0, 5);
  s.durum.aylikKay = (id) => (BES.includes(id) ? 1 : 0);
  const a0 = sayim(s);
  const r = await s.guncelle(tutma(s));
  assert.equal(s.hits.aralik, a0.aralik, "ek DateRange isteği yok"); assert.equal(s.hits.aylik - a0.aylik, 30);
  assert.match(r.stdout, /TUTULAN_UYUSMAZLIK/); await assert.rejects(fs.readFile(s.dosyalar.uyusmazlik), "D25 olayı açılmadı");
  await s.dogrula();
  const sonra = await s.anlik();
  for (const id of BES) assert.equal(sonra[id], once[id], "tutulan ilçe dosyası aynen: " + id);
  const yeni = JSON.parse(sonra[HEDEF[10]]); assert.equal(yeni.dogrulama.sonuc, "esit", "diğer ilçeler normal doğrulandı");
  const kay = JSON.parse(await fs.readFile(path.join(path.dirname(s.dosyalar.uyusmazlik), "monthly-tutulan.json"), "utf8"));
  assert.deepEqual(Object.keys(kay.ilceler).map(Number).sort(), BES); assert.equal(kay.olaylar.length, 5);
  const ozet = JSON.parse(await fs.readFile(path.join(path.dirname(s.dosyalar.ozet), "tutulan-ozet.json"), "utf8"));
  assert.equal(ozet.tutulan.length, 5); assert.match(T.ozetMetni(ozet), /yayındaki veri korundu/);
});

test("D28 e2e: büyük fark (40 dk), çok vakit, çok tarih ve çok ilçe → hepsi tutulur; koşu durmaz, ek istek yok, hiçbir yayın dosyası değişmez, diğer ilçeler doğrulanır", async (t) => {
  const s = await kur(t), once = await s.anlik();
  const A = HEDEF.slice(0, 12), a0 = sayim(s);
  s.durum.aylikKay = (id) => (A.includes(id) ? (id === A[0] ? 40 : id === A[1] ? 3 : 1) : 0);   // 40 dk, 3 dk, çok ilçede 1 dk
  s.durum.aylikKay2 = (id) => (id === A[2] || id === A[0] ? 1 : 0);                           // ikinci tarih: çok vakit/tarih
  const r = await s.guncelle(tutma(s));
  assert.equal(s.hits.aralik, a0.aralik, "uyuşmazlık nedeniyle ek DateRange yok"); assert.doesNotMatch(r.stdout, /OTOMATIK_IYILESTIRME|güvenli yayın politikası/);
  await s.dogrula(); const sonra = await s.anlik();
  for (const id of A) assert.equal(sonra[id], once[id], "tutulan: " + id);
  assert.equal(JSON.parse(sonra[HEDEF[20]]).dogrulama.sonuc, "esit", "diğer ilçeler doğrulandı");
  const kay = JSON.parse(await fs.readFile(path.join(path.dirname(s.dosyalar.uyusmazlik), "monthly-tutulan.json"), "utf8"));
  assert.equal(Object.keys(kay.ilceler).length, 12); assert.equal(kay.ilceler[A[0]].azamiDakika, 40); assert.ok(kay.ilceler[A[0]].farkSayisi >= 2);
});

test("D28 e2e: geçersiz (biçimi bozuk) Monthly vakti uyuşmazlık değil doğrulama hatasıdır → mevcut güvenlik mekanizması durdurur, hiçbir dosya değişmez", async (t) => {
  const s = await kur(t), once = await s.anlik();
  s.durum.aylikKay = (id) => (id === HEDEF[0] ? 90 : 0);          // "06:91": geçerli saat değil
  await assert.rejects(s.guncelle(tutma(s)));
  assert.deepEqual(await s.anlik(), once, "yayın dosyaları değişmedi");
});

test("D28 e2e: tutulan ilçe 7 gün dilimi tıkamaz (dilime alınmaz), sonraki dilimde bir sonraki ilçe seçilir; yayın doğrulayıcısı kabul eder", async (t) => {
  const s = await kur(t);
  s.durum.aylikKay = (id) => (id === 1003 ? 1 : 0);
  const normal = (ek = {}) => tutma(s, { ILCE_LISTESI: "", ...ek });
  await s.guncelle(normal()); await s.dogrula(); s.kaydet("tutma1");
  const meta1 = JSON.parse(await fs.readFile(path.join(s.out, "meta.json"), "utf8")); assert.equal(meta1.monthlyDogrulama.durum.planliBekleyen.includes(1003), true, "tutulan ilçe planlı bekleyen; kaynak hatası sayılmaz"); assert.equal(meta1.dilim.hedefli, true);
  const r = await s.guncelle(normal()); await s.dogrula();
  assert.match(r.stdout, /bekleme süresindeki ilçeler dilime alınmadı: 1003/);
  const m = JSON.parse(await fs.readFile(path.join(s.out, "meta.json"), "utf8")); assert.equal(m.dilim.hedefli, true);
});

test("D28 workflow: Monthly uyuşmazlık tutma açık, kayıt kota-defteri dalında, özet Actions'ta; yayın adımı ve zamanlama aynı", async () => {
  const w = await fs.readFile(path.join(root, ".github/workflows/guncelle-aylik.yml"), "utf8");
  assert.match(w, /TUTMA_UYUSMAZLIK: evet/); assert.match(w, /AWQAT_TUTULAN_DEFTERI: \.defter\/monthly-tutulan\.json/); assert.match(w, /dakika-tutma\.mjs >> "\$GITHUB_STEP_SUMMARY"/);
  assert.match(w, /cron: "23 3 \* \* \*"/); assert.match(w, /bash scripts\/publish-data\.sh prayer/);
  const sh = await fs.readFile(path.join(root, "scripts/defter-dali.sh"), "utf8"); assert.ok(sh.includes("monthly-tutulan.json"));
});
