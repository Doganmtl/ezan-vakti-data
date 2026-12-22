import "./yardimci/ag-koruma.mjs";
// 0 Diyanet API kotası koruması: bugünün geçerli ayet/hadis/dua kaydı zaten varsa DailyContent / web proxy çağrılmaz,
// ama Cuma hutbesi yine güncellenir. Tamamen çevrimdışı (yalnız 127.0.0.1 sahte sunucu).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { gecerliGunKaydi, gunlukZorlaMi, yilinGunu } from "../scripts/gunluk.mjs";

const exec = promisify(execFile);
const BUGUN = "2026-12-04"; // Cuma, yılın 338. günü

const kayit = (t, g, ek = "") => ({
  t,
  g,
  ayet: { m: `Ailene namazı emret ve kendin de ona devam et${ek}.`, k: "(Tâ-Hâ, 20/132)" },
  hadis: { m: `Mü’min ülfet eden kişidir${ek}.`, k: "(Ahmed b. Hanbel, II, 4)" },
  dua: { m: `Kirlerimizden arındır bizi Allah’ım${ek}.`, k: "" },
});
const dun = kayit("2026-12-03", 337, " (dün)");
const bugunGecerli = kayit(BUGUN, 338, " (mevcut)");
const eskiHutbe = { baslik: "Eski Hutbe", tarih: "2026-11-27", pdf: null, word: null, ses: null };

test("yilinGunu / gecerliGunKaydi / gunlukZorlaMi (saf)", () => {
  assert.equal(yilinGunu("2026-01-01"), 1);
  assert.equal(yilinGunu(BUGUN), 338);
  assert.equal(yilinGunu("2024-12-31"), 366);
  assert.deepEqual(gecerliGunKaydi([dun, bugunGecerli], BUGUN), bugunGecerli);
  assert.equal(gecerliGunKaydi([dun], BUGUN), null);                                   // bugünün kaydı yok
  assert.equal(gecerliGunKaydi([dun, { ...bugunGecerli, g: 337 }], BUGUN), null);       // g !== beklenen
  assert.equal(gecerliGunKaydi([{ ...bugunGecerli, hadis: { m: "kısa", k: "" } }], BUGUN), null); // eksik metin
  assert.equal(gecerliGunKaydi([{ ...bugunGecerli, dua: undefined }], BUGUN), null);
  assert.equal(gecerliGunKaydi([{ ...dun, g: 338 }, bugunGecerli], BUGUN), null);       // aynı g başka tarihte (aynı yıl)
  assert.deepEqual(gecerliGunKaydi([{ ...dun, t: "2025-12-04", g: 338 }, bugunGecerli], BUGUN), bugunGecerli); // geçen yıl serbest
  assert.equal(gecerliGunKaydi(undefined, BUGUN), null);
  assert.equal(gunlukZorlaMi(["node", "gunluk.mjs"], {}), false);
  assert.equal(gunlukZorlaMi(["node", "gunluk.mjs", "--gunluk-zorla"], {}), true);
  assert.equal(gunlukZorlaMi(["node", "gunluk.mjs"], { GUNLUK_ZORLA: "1" }), true);
  assert.equal(gunlukZorlaMi(["node", "gunluk.mjs"], { GUNLUK_ZORLA: "0" }), false);
});

async function ortam(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gunluk-sifir-kota-"));
  const hits = { proxy: 0, resmi: [], hutbe: 0 };
  let hutbeKaynak = [{ language: "tr", date: "2026-11-27", title: "Eski Hutbe" }];
  const proxy = {
    dayOfYear: 338,
    items: [
      { contentTypeCode: "ayet", title: "Proxy ayeti: yeryüzünde böbürlenerek yürüme.", source: "(İsrâ, 17/37)" },
      { contentTypeCode: "hadis", title: "Proxy hadisi: kolaylaştırınız, zorlaştırmayınız.", source: "(Buhârî, İlim, 11)" },
      { contentTypeCode: "dua", title: "Proxy duası: Rabbimiz, bize dünyada iyilik ver.", source: "" },
    ],
  };
  const resmi = {
    dayOfYear: 338,
    verse: "Resmî ayet: Allah sabredenlerle beraberdir.",
    verseSource: "(Bakara, 2/153)",
    hadith: "Resmî hadis: Ameller niyetlere göredir.",
    hadithSource: "(Buhârî, Bed’ü’l-vahy, 1)",
    pray: "Resmî dua: Allah’ım, bizi doğru yola ilet.",
    praySource: null,
  };
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, "http://127.0.0.1");
    res.setHeader("Content-Type", "application/json");
    if (u.pathname === "/daily") { hits.proxy++; return res.end(JSON.stringify(proxy)); }
    if (u.pathname === "/hutbe") { hits.hutbe++; return res.end(JSON.stringify(hutbeKaynak)); }
    if (u.pathname.startsWith("/kuran")) { res.writeHead(404); return res.end("{}"); }
    hits.resmi.push(req.url);
    const ok = (data) => res.end(JSON.stringify({ success: true, data }));
    if (req.url === "/Auth/Login") return ok({ accessToken: "AT-gizli-token-123", refreshToken: "RT-gizli-token-456" });
    if (req.url === "/api/Quota/My?includeUnused=true") {
      return ok({
        date: "2026-12-04T03:07:00+03:00",
        role: "Developer",
        daily: [{ controllerName: "DailyContent", resultName: "Get", period: "Daily", benefit: 100, totalUsed: 0, totalExceeded: 0, lines: [] }],
        weekly: [], monthly: [], yearly: [],
      });
    }
    if (req.url === "/api/DailyContent") return ok(resmi);
    res.writeHead(404);
    res.end();
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((ok) => server.close(ok));
    await fs.rm(dir, { recursive: true, force: true });
  });
  const base = "http://127.0.0.1:" + server.address().port;

  const hazirla = async (alt, gunler, hutbeKaynakAdi = "T.C. Diyanet İşleri Başkanlığı Din Hizmetleri Genel Müdürlüğü") => {
    const outDir = path.join(dir, alt);
    await fs.mkdir(outDir, { recursive: true });
    await fs.writeFile(path.join(outDir, "gunluk.json"), JSON.stringify({
      guncelleme: "2026-12-04T00:07:00.000Z",
      kaynak: {
        gunluk: "T.C. Diyanet İşleri Başkanlığı — diyanet.gov.tr (Günün Ayeti, Hadisi, Duası)",
        hutbe: hutbeKaynakAdi,
      },
      hutbe: eskiHutbe,
      hutbeler: [eskiHutbe],
      gunler,
    }, null, 1) + "\n");
    return outDir;
  };

  const calistir = async (outDir, { ekEnv = {}, args = [] } = {}) => {
    hits.proxy = 0; hits.resmi.length = 0; hits.hutbe = 0;
    const env = {
      ...process.env,
      OUT_DIR: outDir,
      TODAY: BUGUN,
      GUNLUK_URL: base + "/daily",
      HUTBE_TEST_MODE: "1", HUTBE_URL: base + "/hutbe",
      KURAN_BASE_URL: base + "/kuran",
      AWQAT_BASE_URL: base,
      AWQAT_EMAIL: "gizli@ornek.invalid",
      AWQAT_PASSWORD: "pw-gizli-sifre",
      RESMI_TOPLAM_ISTEK_SINIRI: "3",
      GUNLUK_ISTEK_TAVANI: "yok",
      AWQAT_DEFTER: path.join(outDir, "defter", "awqat.json"),
      AWQAT_KOTA_DEFTERI: path.join(outDir, "defter", "awqat-kota.json"),
      RETRY_BASE_MS: "1",
      REQUEST_TIMEOUT_MS: "2000",
      ...ekEnv,
    };
    delete env.GUNLUK_AR_URL;
    delete env.KOTA_DEFTERI_ZORUNLU;
    if (!("GUNLUK_ZORLA" in ekEnv)) delete env.GUNLUK_ZORLA;
    const sonuc = await exec(process.execPath, ["scripts/gunluk.mjs", ...args], { env })
      .then((r) => ({ kod: 0, ...r }), (e) => ({ kod: e.code, stdout: e.stdout ?? "", stderr: e.stderr ?? "" }));
    const ham = await fs.readFile(path.join(outDir, "gunluk.json"), "utf8");
    return { ...sonuc, ham, gunluk: JSON.parse(ham), hits: { proxy: hits.proxy, resmi: [...hits.resmi], hutbe: hits.hutbe } };
  };

  return { hazirla, calistir, yeniHutbe: (liste) => { hutbeKaynak = liste; } };
}

test("gunluk.mjs 0 kota: bugünün geçerli kaydı varken DailyContent/proxy 0 kez çağrılır, yeni Cuma hutbesi yine güncellenir; değişiklik yoksa dosya yazılmaz", async (t) => {
  const o = await ortam(t);
  o.yeniHutbe([
    { language: "tr", date: "2026-11-27", title: "Eski Hutbe" },
    { language: "tr", date: BUGUN, title: "Üç Aylar ve Manevi Hazırlık", pdf_url: "https://dinhizmetleri.diyanet.gov.tr/x.pdf" },
  ]);
  const outDir = await o.hazirla("gecerli", [dun, bugunGecerli]);

  const r1 = await o.calistir(outDir);
  assert.equal(r1.kod, 0, r1.stderr);
  assert.equal(r1.hits.proxy, 0, "web proxy çağrılmamalı");
  assert.deepEqual(r1.hits.resmi, [], "resmî Awqat (giriş/kota/DailyContent) çağrılmamalı");
  assert.equal(r1.hits.hutbe, 1, "hutbe kaynağı kontrol edilmeli");
  assert.match(r1.stdout, /zaten geçerli.*0 Diyanet API kotası/);
  assert.deepEqual(r1.gunluk.gunler, [dun, bugunGecerli]);            // günün kaydı aynen korunur
  assert.equal(r1.gunluk.hutbe.tarih, BUGUN);
  assert.equal(r1.gunluk.hutbe.baslik, "Üç Aylar ve Manevi Hazırlık");
  assert.equal(r1.gunluk.hutbe.pdf, "https://dinhizmetleri.diyanet.gov.tr/x.pdf");
  assert.deepEqual(r1.gunluk.hutbeler.map((h) => h.tarih), [BUGUN, "2026-11-27"]);
  assert.notEqual(r1.gunluk.guncelleme, "2026-12-04T00:07:00.000Z");
  assert.deepEqual(Object.keys(r1.gunluk), ["guncelleme", "kaynak", "hutbe", "hutbeler", "gunler"]);
  await assert.rejects(fs.access(path.join(outDir, "defter")), "kota defteri hiç oluşturulmamalı");

  // İkinci çalışma: ne gün ne hutbe değişti → dosya byte byte aynı kalır (boş commit yok), yine 0 resmî istek.
  const r2 = await o.calistir(outDir);
  assert.equal(r2.kod, 0, r2.stderr);
  assert.equal(r2.hits.proxy, 0);
  assert.deepEqual(r2.hits.resmi, []);
  assert.equal(r2.ham, r1.ham);
  assert.match(r2.stdout, /gunluk\.json yazılmadı/);
});

test("gunluk.mjs 0 kota: bugünün kaydı yoksa ya da g yanlışsa normal çekim sürer; --gunluk-zorla / GUNLUK_ZORLA=1 geçerli kaydı da yeniden çeker", async (t) => {
  const o = await ortam(t);
  const beklenenIstek = ["/Auth/Login", "/api/Quota/My?includeUnused=true", "/api/DailyContent"];

  // 1) Bugünün kaydı yok → proxy + resmî DailyContent (3 istek), bugün g 338 ile yazılır.
  const r1 = await o.calistir(await o.hazirla("kayit-yok", [dun]));
  assert.equal(r1.kod, 0, r1.stderr);
  assert.equal(r1.hits.proxy, 1);
  assert.deepEqual(r1.hits.resmi, beklenenIstek);
  assert.equal(r1.gunluk.gunler.length, 2);
  assert.equal(r1.gunluk.gunler[1].t, BUGUN);
  assert.equal(r1.gunluk.gunler[1].g, 338);
  assert.match(r1.gunluk.gunler[1].ayet.m, /Resmî ayet/);

  // 2) Bugünün kaydı var ama g !== beklenen (337) → yeniden çekilir, kayıt g 338 ile değişir.
  const r2 = await o.calistir(await o.hazirla("g-yanlis", [{ ...bugunGecerli, g: 337 }]));
  assert.equal(r2.kod, 0, r2.stderr);
  assert.equal(r2.hits.proxy, 1);
  assert.deepEqual(r2.hits.resmi, beklenenIstek);
  assert.equal(r2.gunluk.gunler.length, 1);
  assert.equal(r2.gunluk.gunler[0].g, 338);
  assert.match(r2.gunluk.gunler[0].hadis.m, /Resmî hadis/);

  // 3) Geçerli kayıt + --gunluk-zorla → yeniden çekilir.
  const r3 = await o.calistir(await o.hazirla("zorla-arg", [dun, bugunGecerli]), { args: ["--gunluk-zorla"] });
  assert.equal(r3.kod, 0, r3.stderr);
  assert.equal(r3.hits.proxy, 1);
  assert.deepEqual(r3.hits.resmi, beklenenIstek);
  assert.match(r3.stdout, /zorla yeniden çekiliyor/);
  assert.match(r3.gunluk.gunler.at(-1).dua.m, /Resmî dua/);

  // 4) Geçerli kayıt + GUNLUK_ZORLA=1 → yeniden çekilir.
  const r4 = await o.calistir(await o.hazirla("zorla-env", [dun, bugunGecerli]), { ekEnv: { GUNLUK_ZORLA: "1" } });
  assert.equal(r4.kod, 0, r4.stderr);
  assert.equal(r4.hits.proxy, 1);
  assert.deepEqual(r4.hits.resmi, beklenenIstek);
});

test("doğrudan doğrulanmamış arşiv kaynak boş olsa da tekrar yayımlanmaz; günlük kayıtlar ve 0 kota korunur", async (t) => {
  const o = await ortam(t);
  o.yeniHutbe([]);
  const out = await o.hazirla("eski-arsiv", [dun, bugunGecerli], "Eski doğrulanmamış kaynak");
  const r = await o.calistir(out);
  assert.equal(r.kod, 0, r.stderr);
  assert.deepEqual(r.gunluk.hutbeler, []);
  assert.equal(r.gunluk.hutbe, null);
  assert.deepEqual(r.gunluk.gunler, [dun, bugunGecerli]);
  assert.deepEqual(r.hits.resmi, []);
  o.yeniHutbe([{ language: "tr", date: BUGUN, title: "Resmî yeni hutbe", pdf_url: "https://dinhizmetleri.diyanet.gov.tr/yeni.pdf" }]);
  const yeni = await o.calistir(out);
  assert.deepEqual(yeni.gunluk.hutbeler.map(h => h.tarih), [BUGUN]);
  assert.deepEqual(yeni.hits.resmi, []);
});


test("Yalnız hutbe: boş gün, zorla ve eski arşivde günlük istek yok", async t => {
  const o = await ortam(t);
  o.yeniHutbe([{ language: "tr", date: BUGUN, title: "Yeni Hutbe", pdf_url: "https://dinhizmetleri.diyanet.gov.tr/x.pdf" }]);
  for (const [ad, gunler, args, ekEnv] of [
    ["arsiv", [dun], ["--yalniz-hutbe", "--gunluk-zorla"], { GUNLUK_ZORLA: "1" }],
    ["bos", [], ["--yalniz-hutbe"], {}],
    ["varsayilan", [dun], ["--gunluk-zorla"], { GUNLUK_URL: "", GUNLUK_ZORLA: "1" }],
  ]) {
    const dir = await o.hazirla(ad, gunler);
    const r = await o.calistir(dir, { args, ekEnv });
    assert.equal(r.kod, 0, r.stderr);
    assert.deepEqual(r.hits, { proxy: 0, resmi: [], hutbe: 1 });
    assert.deepEqual(r.gunluk.gunler, gunler);
    assert.equal(r.gunluk.hutbe.baslik, "Yeni Hutbe");
    assert.deepEqual(r.gunluk.hutbeler.map(x => x.tarih), [BUGUN, "2026-11-27"]);
    assert.deepEqual(Object.keys(r.gunluk), ["guncelleme", "kaynak", "hutbe", "hutbeler", "gunler"]);
    const ikinci = await o.calistir(dir, { args, ekEnv });
    assert.equal(ikinci.kod, 0, ikinci.stderr);
    assert.equal(ikinci.ham, r.ham);
  }
});

test("Üretim simülasyonu (ag-koruma sembolü olmadan): --yalniz-hutbe olmadan ve zorla/env tanımlı olsa da 0 günlük/Awqat isteği, yalnız hutbe çalışır", async (t) => {
  const o = await ortam(t);
  o.yeniHutbe([
    { language: "tr", date: "2026-11-27", title: "Eski Hutbe" },
    { language: "tr", date: BUGUN, title: "Üretim Simülasyonu Hutbesi", pdf_url: "https://dinhizmetleri.diyanet.gov.tr/u.pdf" },
  ]);
  const outDir = await o.hazirla("uretim-sim", [dun]);
  // Tüm URL'ler yalnız yerel 127.0.0.1 sunucusuna işaret eder; NODE_OPTIONS içindeki ag-koruma kaldırılarak gerçek üretim sembolsüz ortamı sınanır.
  const r = await o.calistir(outDir, {
    args: ["--gunluk-zorla"],
    ekEnv: { NODE_OPTIONS: "", GUNLUK_ZORLA: "1" },
  });
  assert.equal(r.kod, 0, r.stderr);
  assert.deepEqual(r.hits, { proxy: 0, resmi: [], hutbe: 1 });
  assert.deepEqual(r.gunluk.gunler, [dun]);
  assert.equal(r.gunluk.hutbe.baslik, "Üretim Simülasyonu Hutbesi");
  assert.deepEqual(Object.keys(r.gunluk), ["guncelleme", "kaynak", "hutbe", "hutbeler", "gunler"]);
});

test("Yalnız hutbe hata ve arşiv güvenliği (H03–H20): kaynak hatası, ENOENT, bozuk JSON/arşiv, eksik gunler ve 52 kayıt sınırı", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "hutbe-guvenlik-"));
  let mod = "500";
  const server = http.createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/hutbe") {
      if (mod === "500") { res.writeHead(500); return res.end("{}"); }
      if (mod === "guncel") {
        return res.end(JSON.stringify([
          { language: "tr", date: BUGUN, title: "Güncel Hutbe Rev2", pdf_url: "https://dinhizmetleri.diyanet.gov.tr/rev2.pdf", doc_url: "http://evil.invalid/x.doc" },
        ]));
      }
      if (mod === "yeni53") {
        return res.end(JSON.stringify([
          { language: "tr", date: BUGUN, title: "Elli Üçüncü Hutbe", pdf_url: "https://dinhizmetleri.diyanet.gov.tr/h53.pdf" },
        ]));
      }
    }
    res.writeHead(404); res.end("{}");
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((ok) => server.close(ok));
    await fs.rm(dir, { recursive: true, force: true });
  });
  const base = "http://127.0.0.1:" + server.address().port;
  const run = async (outDir) => exec(process.execPath, ["scripts/gunluk.mjs", "--yalniz-hutbe"], {
    env: {
      ...process.env,
      OUT_DIR: outDir,
      TODAY: BUGUN,
      HUTBE_TEST_MODE: "1",
      HUTBE_URL: base + "/hutbe",
      RETRY_BASE_MS: "1",
      REQUEST_TIMEOUT_MS: "2000",
    },
  }).then((r) => ({ kod: 0, ...r }), (e) => ({ kod: e.code, stdout: e.stdout ?? "", stderr: e.stderr ?? "" }));

  const baz = {
    guncelleme: "2026-12-03T00:07:00.000Z",
    kaynak: { gunluk: "T.C. Diyanet İşleri Başkanlığı — diyanet.gov.tr (Günün Ayeti, Hadisi, Duası)", hutbe: "T.C. Diyanet İşleri Başkanlığı Din Hizmetleri Genel Müdürlüğü" },
    hutbe: eskiHutbe,
    hutbeler: [eskiHutbe],
    gunler: [dun],
  };

  // H04: Hutbe kaynağı 500 → hata ile durur, mevcut dosya bayt bayt korunur.
  const d500 = path.join(dir, "h500");
  await fs.mkdir(d500, { recursive: true });
  const hamBaz = JSON.stringify(baz, null, 1) + "\n";
  await fs.writeFile(path.join(d500, "gunluk.json"), hamBaz);
  const r500 = await run(d500);
  assert.notEqual(r500.kod, 0);
  assert.equal(await fs.readFile(path.join(d500, "gunluk.json"), "utf8"), hamBaz);

  // H10: gunluk.json yok (ENOENT) → reddedilir, yeni boş dosya yazılmaz.
  const dYok = path.join(dir, "yok");
  await fs.mkdir(dYok, { recursive: true });
  const rYok = await run(dYok);
  assert.notEqual(rYok.kod, 0);
  await assert.rejects(fs.access(path.join(dYok, "gunluk.json")));

  // H11/H13/H14: Geçersiz JSON, eksik gunler, bozuk hutbeler, doğrulanmamış kaynak.hutbe → reddedilir.
  for (const [ad, icerik] of [
    ["bozuk-json", "{bozuk"],
    ["eksik-gunler", JSON.stringify({ ...baz, gunler: undefined })],
    ["bozuk-hutbeler", JSON.stringify({ ...baz, hutbeler: [{ tarih: "gecersiz", baslik: "" }] })],
    ["dogrulanmamis-kaynak", JSON.stringify({ ...baz, kaynak: { ...baz.kaynak, hutbe: "Harici Kaynak" } })],
  ]) {
    const dBoz = path.join(dir, ad);
    await fs.mkdir(dBoz, { recursive: true });
    await fs.writeFile(path.join(dBoz, "gunluk.json"), icerik);
    const rb = await run(dBoz);
    assert.notEqual(rb.kod, 0, `${ad} reddedilmeliydi`);
    assert.equal(await fs.readFile(path.join(dBoz, "gunluk.json"), "utf8"), icerik);
  }

  // H05/H08: Geçersiz harici doc_url null olarak süzülür, resmî pdf_url korunur; aynı tarih revizyonu uygulanır.
  mod = "guncel";
  const dGuncel = path.join(dir, "guncel");
  await fs.mkdir(dGuncel, { recursive: true });
  await fs.writeFile(path.join(dGuncel, "gunluk.json"), JSON.stringify({ ...baz, hutbe: { ...eskiHutbe, tarih: BUGUN, baslik: "Eski Başlık" }, hutbeler: [{ ...eskiHutbe, tarih: BUGUN, baslik: "Eski Başlık" }] }));
  const rGun = await run(dGuncel);
  assert.equal(rGun.kod, 0, rGun.stderr);
  const jGun = JSON.parse(await fs.readFile(path.join(dGuncel, "gunluk.json"), "utf8"));
  assert.equal(jGun.hutbe.baslik, "Güncel Hutbe Rev2");
  assert.equal(jGun.hutbe.pdf, "https://dinhizmetleri.diyanet.gov.tr/rev2.pdf");
  assert.equal(jGun.hutbe.word, null, "dış origin doc_url reddedilmeli");

  // H15/H16/H18: 52 kayıt varken 53. yeni hutbe geldiğinde en yeni 52 tutulur ve 31 günlük arşiv dokunulmaz.
  mod = "yeni53";
  const d52 = path.join(dir, "h52");
  await fs.mkdir(d52, { recursive: true });
  const elliIki = Array.from({ length: 52 }, (_, i) => {
    const dt = new Date(Date.UTC(2026, 10, 27) - i * 7 * 86_400_000).toISOString().slice(0, 10);
    return { baslik: `Hutbe ${i + 1}`, tarih: dt, pdf: null, word: null, ses: null };
  });
  await fs.writeFile(path.join(d52, "gunluk.json"), JSON.stringify({ ...baz, hutbe: elliIki[0], hutbeler: elliIki, gunler: [dun] }));
  const r53 = await run(d52);
  assert.equal(r53.kod, 0, r53.stderr);
  const j53 = JSON.parse(await fs.readFile(path.join(d52, "gunluk.json"), "utf8"));
  assert.equal(j53.hutbeler.length, 52);
  assert.equal(j53.hutbe.tarih, BUGUN);
  assert.equal(j53.hutbeler[0].baslik, "Elli Üçüncü Hutbe");
  assert.equal(j53.hutbeler.at(-1).tarih, elliIki[50].tarih, "en eski 52. kayıt düşmeli");
  assert.deepEqual(j53.gunler, [dun]);
});

test("Bölüm 18 (proxyAyniMetin algoritmik koruma): aynı Türkçe metin farklı veya eksik kaynak referansında proxy Arapçası/kaynağı birleştirmez", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "proxy-kaynak-"));
  const AR_PROXY = "اَللّٰهُمَّ إِنِّي أَعُوذُ بِكَ";
  let resmiKaynak = "(Ebû Dâvûd, Vitr, 32)";
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, "http://127.0.0.1");
    res.setHeader("Content-Type", "application/json");
    if (u.pathname === "/hutbe") return res.end(JSON.stringify([{ language: "tr", date: "2026-11-27", title: "Eski Hutbe" }]));
    if (u.pathname === "/daily") {
      return res.end(JSON.stringify({
        dayOfYear: 338,
        items: [
          { contentTypeCode: "ayet", title: "Ortak Türkçe ayet metni örnek satırı.", source: "(Bakara, 2/153)" },
          { contentTypeCode: "hadis", title: "Ortak Türkçe hadis metni örnek satırı.", source: "(Buhârî, İlim, 11)", arabicText: AR_PROXY },
          { contentTypeCode: "dua", title: "Ortak Türkçe dua metni örnek satırı.", source: "(Tirmizî, Deavât, 1)", arabicText: AR_PROXY },
        ],
      }));
    }
    const ok = (data) => res.end(JSON.stringify({ success: true, data }));
    if (req.url === "/Auth/Login") return ok({ accessToken: "AT-test" });
    if (req.url === "/api/Quota/My?includeUnused=true") {
      return ok({
        date: "2026-12-04T03:07:00+03:00",
        daily: [{ controllerName: "DailyContent", resultName: "Get", period: "Daily", benefit: 10, totalUsed: 0, totalExceeded: 0, lines: [] }],
        weekly: [], monthly: [], yearly: [],
      });
    }
    if (req.url === "/api/DailyContent") {
      return ok({
        dayOfYear: 338,
        verse: "Ortak Türkçe ayet metni örnek satırı.",
        verseSource: "(Bakara, 2/153)",
        hadith: "Ortak Türkçe hadis metni örnek satırı.",
        hadithSource: resmiKaynak,
        pray: "Ortak Türkçe dua metni örnek satırı.",
        praySource: "",
      });
    }
    res.writeHead(404); res.end("{}");
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((ok) => server.close(ok));
    await fs.rm(dir, { recursive: true, force: true });
  });
  const base = "http://127.0.0.1:" + server.address().port;
  const runCase = async (ad) => {
    const outDir = path.join(dir, ad);
    await fs.mkdir(outDir, { recursive: true });
    await exec(process.execPath, ["scripts/gunluk.mjs"], {
      env: {
        ...process.env,
        OUT_DIR: outDir, TODAY: BUGUN,
        GUNLUK_URL: base + "/daily", HUTBE_TEST_MODE: "1", HUTBE_URL: base + "/hutbe",
        AWQAT_BASE_URL: base, AWQAT_EMAIL: "a@b.invalid", AWQAT_PASSWORD: "p",
        RESMI_TOPLAM_ISTEK_SINIRI: "3", GUNLUK_ISTEK_TAVANI: "yok",
        RETRY_BASE_MS: "1", REQUEST_TIMEOUT_MS: "2000",
      },
    });
    return JSON.parse(await fs.readFile(path.join(outDir, "gunluk.json"), "utf8")).gunler[0];
  };

  // 1) Farklı kaynak (hadis: Ebû Dâvûd vs Buhârî) ve eksik kaynak (dua: "" vs Tirmizî) → proxy Arapçası/kaynağı taşınmamalı!
  const g1 = await runCase("farkli-eksik");
  assert.equal(g1.hadis.k, "(Ebû Dâvûd, Vitr, 32)");
  assert.equal("ar" in g1.hadis, false, "farklı kaynak referansında proxy Arapçası taşınmamalı");
  assert.equal(g1.dua.k, "", "eksik resmî kaynakta proxy kaynağı taşınmamalı");
  assert.equal("ar" in g1.dua, false, "eksik kaynak referansında proxy Arapçası taşınmamalı");

  // 2) Eşleşen kaynak (hadis: Buhârî == Buhârî) → pozitif sınırda aynı kaynaklı Arapça eşleşir.
  resmiKaynak = "(Buhârî, İlim, 11)";
  const g2 = await runCase("ayni-kaynak");
  assert.equal(g2.hadis.ar, AR_PROXY);
});
