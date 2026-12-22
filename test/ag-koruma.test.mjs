import { engellenenBaglantiSayisi, loopbackHostMu, loopbackUrlMu, temizTestEnv } from "./yardimci/ag-koruma.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import fsp from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import tls from "node:tls";
import dns from "node:dns";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { AwqatIstemci } from "../scripts/resmi/awqat-adaptor.mjs";
import { siteKapisiKur } from "../scripts/resmi/site-sagiama.mjs";
import { ayetArapcaGetir } from "../scripts/gunluk-arapca.mjs";
import { yerelAdresDogrula } from "../scripts/resmi/golge.mjs";

const exec = promisify(execFile);
const SOZ = JSON.parse(fs.readFileSync("config/awqat-sozlesme.json", "utf8"));

test("N01–N11: global fetch, http/https, net, tls, dns, AwqatIstemci seçenek/eksik-mock ve dışa redirect engellenir", async (t) => {
  const baslangic = engellenenBaglantiSayisi();

  // N01: fetchFn hiç verilmedi + canlı baseUrl → kurucuda TEST_AG_KORUMA
  assert.throws(
    () => new AwqatIstemci({ sozlesme: SOZ, email: "a@b.invalid", sifre: "p", toplamIstekSiniri: 5 }),
    (e) => e.kod === "TEST_AG_KORUMA"
  );

  // N02: K50 birebir regresyon — fetchFn yerine fetchImpl yazıldı → kurucuda SECENEK
  assert.throws(
    () => new AwqatIstemci({ sozlesme: SOZ, email: "a@b.invalid", sifre: "p", toplamIstekSiniri: 5, fetchImpl: async () => ({ ok: true }) }),
    (e) => e.kod === "SECENEK" && /fetchImpl/.test(e.message)
  );

  // N03: Sahte istemci undefined döndü → ağ hatası, dış bağlantı yok
  const cUndef = new AwqatIstemci({
    sozlesme: { ...SOZ, baseUrl: "http://127.0.0.1:1" },
    email: "a@b.invalid", sifre: "p", toplamIstekSiniri: 3, tekrarYok: true,
    fetchFn: async () => undefined,
  });
  await assert.rejects(() => cUndef.getir("kotaTum", {}), (e) => e.kod === "GIRIS" || e.kod === "AG" || e instanceof TypeError);

  // N04: Sahte istemci hata verdi → AG hatası, dış bağlantı yok
  const cErr = new AwqatIstemci({
    sozlesme: { ...SOZ, baseUrl: "http://127.0.0.1:1" },
    email: "a@b.invalid", sifre: "p", toplamIstekSiniri: 3, tekrarYok: true,
    fetchFn: async () => { throw Object.assign(new Error("mock fail"), { code: "ECONNREFUSED" }); },
  });
  await assert.rejects(() => cErr.getir("kotaTum", {}), (e) => e.kod === "AG");

  // N05–N10: Canlı URL'ye doğrudan fetch / http / https / net / tls / dns (Login, Quota/My, DateRange, Monthly, DailyContent)
  for (const url of [
    "https://awqatsalah.diyanet.gov.tr/Auth/Login",
    "https://awqatsalah.diyanet.gov.tr/api/Quota/My?includeUnused=true",
    "https://awqatsalah.diyanet.gov.tr/api/PrayerTime/DateRange",
    "https://awqatsalah.diyanet.gov.tr/api/PrayerTime/Monthly/9515",
    "https://awqatsalah.diyanet.gov.tr/api/DailyContent",
    "https://namazvakitleri.diyanet.gov.tr/tr-TR/9515/x-icin-namaz-vakti",
    "https://127.0.0.1.nip.io/test",
    "http://127.0.0.1@awqatsalah.diyanet.gov.tr/Auth/Login",
  ]) {
    await assert.rejects(() => globalThis.fetch(url), (e) => e.code === "TEST_NET_BLOCKED", url);
  }
  assert.throws(() => http.get("http://example.invalid"), (e) => e.code === "TEST_NET_BLOCKED");
  assert.throws(() => https.get("https://awqatsalah.diyanet.gov.tr/Auth/Login"), (e) => e.code === "TEST_NET_BLOCKED");
  assert.throws(() => new net.Socket().connect(443, "1.1.1.1"), (e) => e.code === "TEST_NET_BLOCKED");
  assert.throws(() => tls.connect({ host: "awqatsalah.diyanet.gov.tr", port: 443, servername: "awqatsalah.diyanet.gov.tr" }), (e) => e.code === "TEST_NET_BLOCKED");
  await assert.rejects(() => dns.promises.lookup("awqatsalah.diyanet.gov.tr"), (e) => e.code === "TEST_NET_BLOCKED");
  await assert.rejects(() => dns.promises.resolve4("awqatsalah.diyanet.gov.tr"), (e) => e.code === "TEST_NET_BLOCKED");

  // Loopback taklitleri reddedilir
  for (const h of ["127.0.0.2", "0.0.0.0", "localhost.evil.com", "127.0.0.1.nip.io", "awqatsalah.diyanet.gov.tr"]) {
    assert.equal(loopbackHostMu(h), false, h);
  }
  assert.equal(loopbackUrlMu("http://127.0.0.1:8080/ok"), true);
  assert.equal(loopbackUrlMu("http://localhost:8080/ok"), true);
  assert.equal(loopbackUrlMu("http://[::1]:8080/ok"), true);

  // siteKapisiKur & ayetArapcaGetir bilinmeyen seçenek + canlı URL kilitleri
  assert.throws(() => siteKapisiKur({ fetchImpl: () => {} }), (e) => e.kod === "SECENEK");
  assert.throws(() => siteKapisiKur({}), (e) => e.kod === "TEST_AG_KORUMA");
  await assert.rejects(() => ayetArapcaGetir("(Bakara, 2/255)", { fetchFn: () => {} }), /bilinmeyen seçenek/);
  await assert.rejects(() => ayetArapcaGetir("(Bakara, 2/255)", { kuranBaseUrl: "https://kuran.diyanet.gov.tr" }), /loopback/);

  // N11: Otomatik yeniden deneme gerçek bağlantıya dönmez (kurucu ve katman kilidi)
  let cRetryCount = 0;
  const cRetry = new AwqatIstemci({
    sozlesme: { ...SOZ, baseUrl: "http://127.0.0.1:1" },
    email: "a@b.invalid", sifre: "p", toplamIstekSiniri: 5,
    bekle: async () => {},
    fetchFn: async () => {
      cRetryCount++;
      if (cRetryCount === 1) return { ok: true, status: 200, headers: new Headers(), json: async () => ({ success: true, data: { accessToken: "t" } }) };
      throw Object.assign(new Error("down"), { code: "ECONNRESET" });
    },
  });
  await assert.rejects(() => cRetry.getir("kotaTum", {}), (e) => e.kod === "AG");
  assert.equal(cRetryCount, 3); // 1 login + 1 ilk deneme + 1 tek tekrar, hepsi sahte fetchFn'de

  // N12 & N15: Yerel 127.0.0.1 sunucu normal çalışır; ancak dış adrese 302 redirect gelirse Undici net.connect katmanında engellenir
  const srv = http.createServer((req, res) => {
    if (req.url === "/ok") { res.writeHead(200, { "Content-Type": "application/json" }); res.end('{"ok":true}'); return; }
    if (req.url === "/redirect-out") { res.writeHead(302, { Location: "https://awqatsalah.diyanet.gov.tr/Auth/Login" }); res.end(); return; }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  t.after(() => new Promise((r) => srv.close(r)));
  const port = srv.address().port;

  // N15: geçerli yerel loopback isteği çalışır
  const okRes = await globalThis.fetch(`http://127.0.0.1:${port}/ok`);
  assert.equal(okRes.status, 200);
  assert.deepEqual(await okRes.json(), { ok: true });

  // N12: yerel sunucudan dış adrese 302 redirect engellenir (0 dış paket)
  await assert.rejects(
    () => globalThis.fetch(`http://127.0.0.1:${port}/redirect-out`, { redirect: "follow" }),
    (e) => e?.code === "TEST_NET_BLOCKED" || e?.cause?.code === "TEST_NET_BLOCKED" || /TEST_NET_BLOCKED/.test(String(e?.message) + String(e?.cause?.message))
  );

  assert.ok(engellenenBaglantiSayisi() > baslangic);
});

test("N13, N14, N16, N17, N18: alt süreç ağ mirası, eski CLI kilidi, yerel Git, üretim uyumu ve statik gardiyan", async (t) => {
  // N13: Alt Node süreci NODE_OPTIONS mirasıyla dış bağlantıyı engeller
  await assert.rejects(
    exec(process.execPath, ["-e", 'fetch("https://awqatsalah.diyanet.gov.tr/Auth/Login").then(()=>process.exit(0), (e)=>{ console.error(e.code||e.message); process.exit(9); })'], { env: temizTestEnv() }),
    (e) => e.code === 9 && /TEST_NET_BLOCKED/.test(e.stderr ?? "")
  );

  // N14: Eski tek seferlik CLI araçları canlı URL'ye karşı D24 gereği kilitli (exit 2, 0 ağ)
  for (const script of [
    "scripts/resmi/pilot.mjs",
    "scripts/resmi/daterange-test.mjs",
    "scripts/resmi/eslesme-esle.mjs",
    "scripts/resmi/eslesme-il.mjs",
    "scripts/resmi/golge.mjs",
    "scripts/resmi/gunluk-icerik-deneme.mjs",
  ]) {
    await assert.rejects(
      exec(process.execPath, [script], { env: temizTestEnv({ ALLOW_LIVE_API: "evet", ESLESME_IL: "502", AWQAT_EMAIL: "a@b.invalid", AWQAT_PASSWORD: "p" }) }),
      (e) => e.code === 2 && /kilitlidir/.test(e.stderr ?? ""),
      script
    );
  }
  // Loopback AWQAT_BASE_URL (127.0.0.1) ile kilit aşılır ancak sahte portta ağ hatası/0 dış paket oluşur (workflow.test.mjs kuralıyla uyumlu)
  await assert.rejects(
    exec(process.execPath, ["scripts/resmi/gunluk-icerik-deneme.mjs"], { env: temizTestEnv({ ALLOW_LIVE_API: "evet", AWQAT_BASE_URL: "http://127.0.0.1:1", AWQAT_EMAIL: "a@b.invalid", AWQAT_PASSWORD: "p" }) }),
    (e) => e.code !== 0 && !/kilitlidir/.test(e.stderr ?? "")
  );
  await assert.rejects(
    exec(process.execPath, ["scripts/resmi/yayin-denetim.mjs", "--site"], { env: temizTestEnv() }),
    (e) => e.code === 2 && /ALLOW_LIVE_SITE/.test(e.stderr ?? "")
  );

  // N16: Geçici Git deposu yalnızca yerel dosya taşımacılığı kullanır (remote https/git yok)
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), "ag-git-"));
  t.after(() => fsp.rm(tmpDir, { recursive: true, force: true }));
  const bare = path.join(tmpDir, "bare.git");
  const work = path.join(tmpDir, "work");
  await exec("git", ["init", "-q", "--bare", bare]);
  await exec("git", ["init", "-q", work]);
  await exec("git", ["remote", "add", "origin", bare], { cwd: work });
  const { stdout: remoteUrl } = await exec("git", ["remote", "get-url", "origin"], { cwd: work });
  assert.ok(!/^https?:\/\/|^git@|^ssh:\/\//.test(remoteUrl.trim()));

  // N17: NODE_TEST_CONTEXT yokken üretim AwqatIstemci yapılandırması sahte fetchFn ile normal çalışır
  const oncekiCtx = process.env.NODE_TEST_CONTEXT;
  delete process.env.NODE_TEST_CONTEXT;
  try {
    const prod = new AwqatIstemci({
      sozlesme: SOZ,
      email: "a@b.invalid", sifre: "p", toplamIstekSiniri: 5,
      fetchFn: async (u) => ({
        ok: true, status: 200, headers: new Headers(),
        json: async () => u.endsWith("/Auth/Login")
          ? { success: true, data: { accessToken: "tok" } }
          : { success: true, data: { date: "2026-12-21T09:00:00+03:00", daily: [] } },
      }),
    });
    const k = await prod.getir("kotaTum", {});
    assert.equal(k.date, "2026-12-21T09:00:00+03:00");
  } finally {
    if (oncekiCtx !== undefined) process.env.NODE_TEST_CONTEXT = oncekiCtx;
  }

  // N18: Statik + çalışma zamanı gardiyanı — hem tüm hukuk-dışı testler ag-koruma.mjs'yi import eder hem çalışma zamanı kalkanı aktiftir
  assert.equal(globalThis[Symbol.for("ezanVakti.testAgKoruma.v1")], true, "ag-koruma çalışma zamanı kalkanı aktif olmalı");
  assert.match(process.env.NODE_OPTIONS ?? "", /ag-koruma\.mjs/, "NODE_OPTIONS alt süreçlere ag-koruma.mjs miras bırakmalı");
  // EK-10: temizTestEnv canlı URL ve izin bayraklarını (AWQAT_BASE_URL, ALLOW_LIVE_SITE dahil) temizler, açık yerel değeri korur
  const eskiBase = process.env.AWQAT_BASE_URL, eskiLive = process.env.ALLOW_LIVE_SITE;
  process.env.AWQAT_BASE_URL = "https://awqatsalah.diyanet.gov.tr";
  process.env.ALLOW_LIVE_SITE = "evet";
  try {
    const temiz = temizTestEnv({ AWQAT_BASE_URL: "http://127.0.0.1:4321" });
    assert.equal(temiz.AWQAT_BASE_URL, "http://127.0.0.1:4321");
    assert.equal(temiz.ALLOW_LIVE_SITE, undefined);
    assert.equal(temizTestEnv().AWQAT_BASE_URL, undefined);
  } finally {
    if (eskiBase === undefined) delete process.env.AWQAT_BASE_URL; else process.env.AWQAT_BASE_URL = eskiBase;
    if (eskiLive === undefined) delete process.env.ALLOW_LIVE_SITE; else process.env.ALLOW_LIVE_SITE = eskiLive;
  }
  const dosyalar = fs.readdirSync("test").filter((f) => f.endsWith(".test.mjs") && f !== "gizlilik.test.mjs").sort();
  assert.ok(dosyalar.length >= 36);
  const eksikler = [];
  for (const f of dosyalar) {
    const icerik = fs.readFileSync(path.join("test", f), "utf8");
    if (!/from\s+["']\.\/yardimci\/ag-koruma\.mjs["']|import\s+["']\.\/yardimci\/ag-koruma\.mjs["']/.test(icerik)) eksikler.push(f);
  }
  assert.deepEqual(eksikler, [], `ag-koruma.mjs importu eksik testler: ${eksikler.join(", ")}`);
});

test("EK01-T01..T10: golge.mjs yalnız doğrulanmış yerel loopback sunucusuna gider; canlı yapılandırmaya asla geri dönmez", async (t) => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), "golge-ek01-"));
  t.after(() => fsp.rm(tmpDir, { recursive: true, force: true }));
  const tablo = path.join(tmpDir, "tablo.json");
  await fsp.writeFile(tablo, JSON.stringify({ surum: 1, ilceler: { 9541: { resmi: 9541 } } }));
  const ortakEnv = { ALLOW_LIVE_API: "evet", AWQAT_EMAIL: "ek01-kullanici@yerel.invalid", AWQAT_PASSWORD: "gizli-test-parolasi-ek01", RESMI_TOPLAM_ISTEK_SINIRI: "5", ESLESME_TABLOSU: tablo, GOLGE_DIR: path.join(tmpDir, "out") };

  // EK01-T01..T04: AWQAT_BASE_URL yok, gerçek Diyanet URL, harici URL veya bozuk/geçersiz yerel adres → istemci kurulmadan exit 2
  assert.equal(yerelAdresDogrula(undefined), null);
  assert.equal(yerelAdresDogrula("https://awqatsalah.diyanet.gov.tr"), null);
  assert.equal(yerelAdresDogrula("https://example.invalid"), null);
  for (const bad of ["", "http://127.0.0.1:0", "http://127.0.0.1:99999", "http://127.0.0.1:8080/yol", "http://127.0.0.2:8080", "https://127.0.0.1:8080"]) {
    assert.equal(yerelAdresDogrula(bad), null, bad);
  }
  for (const badUrl of [undefined, "https://awqatsalah.diyanet.gov.tr", "https://example.invalid", "http://127.0.0.1:0", "http://127.0.0.1:99999"]) {
    await assert.rejects(
      exec(process.execPath, ["scripts/resmi/golge.mjs", "9541"], { env: temizTestEnv({ ...ortakEnv, ...(badUrl !== undefined ? { AWQAT_BASE_URL: badUrl } : {}) }) }),
      (e) => e.code === 2 && /kilitlidir/.test(e.stderr ?? ""),
      String(badUrl)
    );
  }

  // EK01-T05, T06, T09, T10: config/awqat-sozlesme.json gerçek Diyanet adresi içerse de golge.mjs yalnız doğrulanmış yerel sunucuyu kullanır
  assert.equal(SOZ.baseUrl, "https://awqatsalah.diyanet.gov.tr");
  const istekler = [];
  const gun = (i) => { const d = new Date(Date.UTC(2026, 11, 21 + i)); return { gregorianDateShort: `${String(d.getUTCDate()).padStart(2, "0")}.${String(d.getUTCMonth() + 1).padStart(2, "0")}.${d.getUTCFullYear()}`, fajr: "06:10", sunrise: "07:40", dhuhr: "12:30", asr: "15:00", maghrib: "17:15", isha: "18:40", hijriDateLong: "h" }; };
  const srv = http.createServer((req, res) => {
    istekler.push({ host: req.headers.host, method: req.method, url: req.url });
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/Auth/Login") return res.end(JSON.stringify({ success: true, data: { accessToken: "AT-yerel" } }));
    if (req.url === "/api/PrayerTime/Monthly/9541") return res.end(JSON.stringify({ success: true, data: Array.from({ length: 15 }, (_, i) => gun(i)) }));
    res.writeHead(404); res.end("{}");
  });
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  const port = srv.address().port;
  const localUrl = `http://127.0.0.1:${port}`;
  try {
    const r = await exec(process.execPath, ["scripts/resmi/golge.mjs", "9541"], { env: temizTestEnv({ ...ortakEnv, AWQAT_BASE_URL: localUrl }) });
    const ozet = JSON.parse(r.stdout);
    assert.equal(ozet.ilce, 1);
    assert.deepEqual(ozet.hata, {});
    assert.deepEqual(istekler.map((x) => `${x.host} ${x.method} ${x.url}`), [`127.0.0.1:${port} POST /Auth/Login`, `127.0.0.1:${port} GET /api/PrayerTime/Monthly/9541`]);
  } finally {
    await new Promise((ok) => srv.close(ok));
  }

  // EK01-T07 & T08: Yerel sahte sunucu kapandıktan sonra hata verir ve gerçek Diyanet adresine asla geri dönmez (TEST_NET_BLOCKED tetiklenmez)
  const errClosed = await exec(process.execPath, ["scripts/resmi/golge.mjs", "9541"], { env: temizTestEnv({ ...ortakEnv, AWQAT_BASE_URL: localUrl, GOLGE_DIR: path.join(tmpDir, "out2") }) }).then(() => null, (e) => e);
  assert.equal(errClosed?.code, 1);
  assert.ok(!/TEST_NET_BLOCKED/.test(errClosed?.stderr ?? "") && !/TEST_NET_BLOCKED/.test(errClosed?.stdout ?? ""), "yerel hata sonrası canlı adrese düşülmemeli");
});
